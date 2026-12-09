"""Durable per-account credits. Reservations and document/task writes share a lock."""
import hashlib
import os
import time
import uuid
from datetime import datetime
from zoneinfo import ZoneInfo
import httpx
from fastapi import HTTPException
from store import connect, lock_owner, MODE

FREE_LIMITS = {'full': 1, 'rewrite': 5}
MONTHLY_LIMITS = {'free': {'full': 0, 'rewrite': 0}, 'pro': {'full': 30, 'rewrite': 100}, 'ultra': {'full': 100, 'rewrite': 500}}

def month():
    return datetime.now(ZoneInfo('Asia/Taipei')).strftime('%Y-%m')

# Opening the batch page and then creating a batch would each call the subscription
# function (a cross-region round trip plus function time). Reuse a confirmed tier per
# access token briefly; failures are never cached, so an outage still fails closed.
TIER_CACHE_SECONDS = float(os.environ.get('RESUME_TIER_CACHE_SECONDS', '30'))
_tiers = {}


async def tier(request, supabase_url, supabase_key):
    if os.environ.get('BUGANLE_LOCAL') == '1':
        from app.main import user
        from app.compat import tier as local_tier
        from app.db import pool
        uid=user(request)['user_id']
        with pool.connection() as db:return local_tier(db,uid)
    if MODE == 'local' and not request.headers.get('authorization'):
        return 'free'
    key = hashlib.sha256(request.headers.get('authorization', '').encode()).hexdigest()
    cached = _tiers.get(key)
    if cached and cached[1] > time.monotonic():
        return cached[0]
    result = await _fetch_tier(request, supabase_url, supabase_key)
    if len(_tiers) >= 2000:
        _tiers.clear()
    _tiers[key] = (result, time.monotonic() + TIER_CACHE_SECONDS)
    return result


async def _fetch_tier(request, supabase_url, supabase_key):
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.post(supabase_url + '/functions/v1/subscription-status', headers={
                'Authorization': request.headers.get('authorization', ''), 'apikey': supabase_key})
        response.raise_for_status()
        body = response.json()
        if not isinstance(body.get('is_ultra'), bool) or not isinstance(body.get('is_pro'), bool):
            raise ValueError()
        return 'ultra' if body['is_ultra'] else 'pro' if body['is_pro'] else 'free'
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        # Never treat an unavailable paid entitlement as a free account.
        raise HTTPException(503, '暫時無法確認訂閱，請稍後重試；尚未扣除額度。') from None

def balance(db, uid, paid):
    plan = paid if paid in MONTHLY_LIMITS else 'free'
    period = month()
    rows = db.execute('SELECT kind, period, COUNT(*) AS n FROM resume_credits WHERE owner=? GROUP BY kind, period', (uid,))
    used = {(r['kind'], r['period']): r['n'] for r in rows}
    grants = {r['kind']: r['amount'] for r in db.execute('SELECT kind, amount FROM local_credit_grants WHERE owner=?', (uid,))} if MODE == 'local' else {}
    return {'is_ultra': plan == 'ultra', 'is_pro': plan in ('pro', 'ultra'), 'tier': plan, 'period': period, 'reset_timezone': 'Asia/Taipei', 'free_renews': False,
            **{kind: {'free_remaining': max(0, free + grants.get(kind, 0) - used.get((kind, 'free'), 0)),
                       'monthly_remaining': max(0, MONTHLY_LIMITS[plan][kind] - used.get((kind, period), 0))}
               for kind, free in FREE_LIMITS.items()}}

def reserve(db, uid, kind, paid, reservation_id=None):
    status = balance(db, uid, paid)[kind]
    period = 'free' if status['free_remaining'] else month()
    if not status['free_remaining'] and not status['monthly_remaining']:
        raise HTTPException(429, 'AI 額度已用完')
    token = reservation_id or str(uuid.uuid4())
    db.execute('INSERT INTO resume_credits(id,owner,kind,period,created) VALUES(?,?,?,?,?)',
               (token, uid, kind, period, time.time()))
    return token

def reserve_many(db, uid, kind, paid, reservation_ids, status=None):
    """Reserve one credit per ID in one balance check and one insert; free credits
    are used first, exactly as repeated reserve() calls would. status: this kind's
    balance when the caller already read it."""
    status = status or balance(db, uid, paid)[kind]
    free, monthly = status['free_remaining'], status['monthly_remaining']
    if len(reservation_ids) > free + monthly:
        raise HTTPException(429, 'AI 額度已用完')
    if not reservation_ids:
        return
    now, current = time.time(), month()
    rows = [(token, uid, kind, 'free' if i < free else current, now) for i, token in enumerate(reservation_ids)]
    db.execute('INSERT INTO resume_credits(id,owner,kind,period,created) VALUES' + ','.join(['(?,?,?,?,?)'] * len(rows)),
               tuple(value for row in rows for value in row))


def refund(token):
    with connect() as db:
        db.execute('DELETE FROM resume_credits WHERE id=?', (token,))
