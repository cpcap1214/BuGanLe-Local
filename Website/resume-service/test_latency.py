"""Round trips and event-loop blocking: the database is ~80 ms away in production."""
import asyncio
import threading
import time
import uuid
from contextlib import contextmanager
from types import SimpleNamespace

import pytest

import app as service
import credits
import store
import worker
from test_batch import payload, setup
from test_resume import client, doc  # noqa: F401  (fixture)


@pytest.fixture(autouse=True)
def empty_queue():
    with service.connect() as db:
        db.execute("DELETE FROM tasks WHERE status IN ('queued','running')")
    yield


def test_source_listing_leaves_out_batch_outputs(doc, monkeypatch):
    c = client()
    setup(monkeypatch, c)
    source = c.post('/api/resume/documents', json=doc.model_dump()).json()
    c.post('/api/resume/batches', json=payload(doc, 3))
    outputs = [i['id'] for i in c.get('/api/resume/batches').json()[0]['items']]
    assert len(c.get('/api/resume/documents').json()) == 4
    listed = c.get('/api/resume/documents?sources=1').json()
    assert [r['id'] for r in listed] == [source['id']]
    # A batch output still chosen as the source stays listed.
    kept = c.get(f'/api/resume/documents?sources=1&include={outputs[0]}').json()
    assert sorted(r['id'] for r in kept) == sorted([source['id'], outputs[0]])


def test_job_sets_read_existing_rows_without_writing(monkeypatch):
    c = client()
    first = c.get('/api/resume/job-sets').json()
    writes = []
    real = service.connect

    @contextmanager
    def tracking(autocommit=False):
        writes.append(autocommit)
        with real(autocommit) as db:
            yield db
    monkeypatch.setattr('job_sets.connect', tracking)
    assert c.get('/api/resume/job-sets').json() == first
    # Only the read-only connection was opened: no lock, no INSERT ... ON CONFLICT.
    assert writes == [True]


def test_claim_many_interleaves_accounts_with_unique_leases(doc, monkeypatch):
    a, b = client(), client()
    setup(monkeypatch, a)
    setup(monkeypatch, b)
    a.post('/api/resume/batches', json=payload(doc, 4))
    b.post('/api/resume/batches', json=payload(doc, 2))
    leased = worker.claim_many(worker.AI_KINDS, owner_cap=3, limit=6)
    owners = [t['owner'] for t in leased]
    # Round-robin while both have work, and the big account stops at its cap.
    assert len(leased) == 5 and owners[0] != owners[1] and owners[2] != owners[3]
    assert max(owners.count(o) for o in set(owners)) == 3
    assert len({t['lease_token'] for t in leased}) == 5
    with service.connect() as db:
        stored = {r['id']: r['lease_token'] for r in db.execute("SELECT id,lease_token FROM tasks WHERE status='running'")}
    assert stored == {t['id']: t['lease_token'] for t in leased}
    assert all('owner_running' not in t for t in leased)


def test_pools_sweep_expired_leases_at_most_every_interval(doc, monkeypatch):
    c = client()
    setup(monkeypatch, c)
    c.post('/api/resume/batches', json=payload(doc, 1))
    sweeps = []
    monkeypatch.setattr(worker, '_sweep_expired', lambda db, now: sweeps.append(now))
    monkeypatch.setattr(worker, '_last_sweep', 0.0)
    for _ in range(3):
        worker.claim_many(worker.RENDER_KINDS)
    assert len(sweeps) == 1
    worker.claim()  # the single-task API still sweeps every time
    assert len(sweeps) == 2


class Subscription:
    def __init__(self, answers):
        self.answers, self.calls = list(answers), 0

    def client(self, **kwargs):
        outer = self

        class Client:
            async def __aenter__(self): return self
            async def __aexit__(self, *args): pass
            async def post(self, *args, **kwargs):
                outer.calls += 1
                answer = outer.answers.pop(0)
                if isinstance(answer, Exception):
                    raise answer
                return SimpleNamespace(raise_for_status=lambda: None, json=lambda: answer)
        return Client()


def test_confirmed_tier_is_reused_briefly_and_failures_are_not(monkeypatch):
    import httpx
    subscription = Subscription([httpx.ConnectError('down'), {'is_pro': True, 'is_ultra': False}])
    monkeypatch.setattr(credits, 'MODE', 'production')
    monkeypatch.setattr(credits.httpx, 'AsyncClient', subscription.client)
    request = SimpleNamespace(headers={'authorization': 'Bearer cached'})
    with pytest.raises(service.HTTPException):
        asyncio.run(credits.tier(request, 'https://test', 'key'))
    assert asyncio.run(credits.tier(request, 'https://test', 'key')) == 'pro'
    assert asyncio.run(credits.tier(request, 'https://test', 'key')) == 'pro'
    assert subscription.calls == 2
    monkeypatch.setattr(credits, 'TIER_CACHE_SECONDS', 0)
    credits._tiers.clear()
    subscription.answers.append({'is_pro': False, 'is_ultra': False})
    assert asyncio.run(credits.tier(request, 'https://test', 'key')) == 'free'


def test_database_work_does_not_block_other_requests(monkeypatch):
    c = client()
    c.get('/api/resume/documents/index')
    real = service.connect

    @contextmanager
    def slow(autocommit=False):
        time.sleep(0.3)  # a slow database round trip, on whichever thread runs it
        with real(autocommit) as db:
            yield db
    monkeypatch.setattr(service, 'connect', slow)
    results = []
    started = time.monotonic()
    threads = [threading.Thread(target=lambda: results.append(c.get('/api/resume/documents/index').status_code)) for _ in range(4)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    elapsed = time.monotonic() - started
    assert results == [200] * 4
    # On the event loop these ran one after another (1.2 s); in threads they overlap.
    assert elapsed < 0.9, elapsed


def test_pool_checks_only_connections_idle_long_enough(monkeypatch):
    checked = []
    import psycopg_pool
    monkeypatch.setattr(psycopg_pool.ConnectionPool, 'check_connection', staticmethod(lambda conn: checked.append(conn)))
    fresh, idle, new = SimpleNamespace(), SimpleNamespace(), SimpleNamespace()
    store._returned(fresh)
    idle._resume_returned = time.monotonic() - store.CHECK_IDLE_SECONDS - 1
    for conn in (fresh, idle, new):
        store._check(conn)
    assert checked == [idle, new]
