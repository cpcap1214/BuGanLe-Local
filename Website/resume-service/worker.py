"""Database-backed jobs with leases. Run separately with `python worker.py`.

AI tasks (tailor/analyze) and PDF renders use separate pools, so a large batch never
queues PDFs behind AI work. AI calls are I/O-bound and run many at a time; renders
are CPU-bound and keep a small pool with a reused Chromium per thread.
"""
import asyncio
import json
import logging
import os
import queue
import traceback
import secrets
from contextlib import contextmanager
import tempfile
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import engine
from engine import render, analyze, tailor, tailor_batch, task_cache_key
from models import Document
from english import assert_english
from batch_translation import batch_scope
from pydantic import ValidationError
from store import connect, initialize, DATABASE_URL, lock_owner

LEASE_SECONDS = 600
# Renew well before expiry so a slow but live task is never reclaimed and re-run.
HEARTBEAT_SECONDS = 60
# Hard ceiling on one AI task, so renewal cannot keep a stuck chain alive forever.
TASK_DEADLINE_SECONDS = int(os.environ.get('RESUME_TASK_DEADLINE_SECONDS', '1200'))
ARTIFACT_TTL = 7 * 86400
AI_KINDS = ('tailor', 'analyze')
RENDER_KINDS = ('render',)
# In-flight AI tasks per process, and the share one account may hold while others wait.
AI_CONCURRENCY = max(1, int(os.environ.get('RESUME_AI_CONCURRENCY', '12')))
AI_PER_OWNER = max(1, int(os.environ.get('RESUME_AI_PER_OWNER', '10')))
RENDER_CONCURRENCY = max(1, int(os.environ.get('RESUME_RENDER_CONCURRENCY', '2')))
# Release an idle render thread's Chromium so it does not hold memory between batches.
BROWSER_IDLE_SECONDS = 120
IDLE_POLL_SECONDS = 5 if DATABASE_URL else 0.5
perf = logging.getLogger('resume.perf')
_listeners = {'ai': [], 'render': []}
_listeners_lock = threading.Lock()


def _pool(kind):
    return 'render' if kind == 'render' else 'ai'


def _listen(pool):
    event = threading.Event()
    with _listeners_lock:
        _listeners[pool].append(event)
    return event


def notify(kind=None):
    """Wake this process's idle workers after work is queued; other processes poll."""
    with _listeners_lock:
        events = [e for name, items in _listeners.items() if kind is None or name == _pool(kind) for e in items]
    for event in events:
        event.set()


def _age(created):
    try:
        if isinstance(created, datetime):
            stamp = created.timestamp() if created.tzinfo else created.replace(tzinfo=timezone.utc).timestamp()
        else:
            stamp = datetime.strptime(str(created)[:19], '%Y-%m-%d %H:%M:%S').replace(tzinfo=timezone.utc).timestamp()
        return max(0.0, time.time() - stamp)
    except (TypeError, ValueError):
        return -1.0


@contextmanager
def lease_heartbeat(tid, token):
    done = threading.Event()

    def beat():
        while not done.wait(HEARTBEAT_SECONDS):
            try:
                with connect() as db:
                    changed = db.execute("UPDATE tasks SET lease_until=? WHERE id=? AND status='running' AND lease_token=?",
                                         (time.time() + LEASE_SECONDS, tid, token))
                if not changed.rowcount:
                    # Finished, deleted or reclaimed: the fenced final write decides the outcome.
                    return
            except Exception:
                # Keep trying; one missed renewal still leaves most of the lease.
                logging.getLogger(__name__).warning('Resume lease renewal failed: task=%s', tid)

    thread = threading.Thread(target=beat, name=f'lease-{tid}', daemon=True)
    thread.start()
    try:
        yield
    finally:
        done.set()


async def _ai(operation):
    try:
        return await bounded(operation)
    finally:
        # The keep-alive client belongs to this task's event loop, which closes next.
        await engine.close_client()


async def bounded(operation):
    try:
        return await asyncio.wait_for(operation, TASK_DEADLINE_SECONDS)
    except TimeoutError:
        raise ValueError('AI 處理時間過長，已停止這次產生；草稿已保留，額度會退回，請重試。') from None

# Expired-lease recovery costs several database round trips; the pools run it at most
# this often instead of on every lease. claim() keeps running it every time.
SWEEP_SECONDS = 30
_last_sweep = 0.0
# Candidates read per lease transaction, so several accounts can be interleaved.
CLAIM_CANDIDATES = 50


def _sweep_expired(db, now):
    expired = db.execute("SELECT document_id FROM tasks WHERE status='running' AND lease_until < ? AND attempts >= 3", (now,)).fetchall()
    for item in expired:
        row = db.execute('SELECT body FROM documents WHERE id=?', (item['document_id'],)).fetchone()
        if row:
            failed = Document.model_validate_json(row['body'])
            if failed.batch_pending:
                failed.batch_pending = False
                failed.batch_status, failed.batch_error = 'failed', '處理中斷，請重試此份履歷。'
                db.execute('UPDATE documents SET body=? WHERE id=?', (failed.model_dump_json(), item['document_id']))
    db.execute("DELETE FROM resume_credits WHERE id IN (SELECT id FROM tasks WHERE status='running' AND lease_until < ? AND attempts >= 3)", (now,))
    db.execute("UPDATE tasks SET status='failed',error='處理中斷，請重新產生；草稿已保留。' WHERE status='running' AND lease_until < ? AND attempts >= 3", (now,))


def claim(kinds=None, owner_cap=None):
    """Lease the next task. Accounts with fewer running tasks of the same pool go first,
    and an account at owner_cap waits while others have work, so one large batch
    cannot hold every slot."""
    tasks = claim_many(kinds, owner_cap, 1, sweep=True)
    return tasks[0] if tasks else None


def claim_many(kinds=None, owner_cap=None, limit=1, sweep=None):
    """Lease up to `limit` tasks in one transaction (a fixed number of round trips,
    however many slots are free). Accounts are interleaved by how many tasks they
    already run, each lease gets its own fencing token, and an account at owner_cap
    gets nothing more while it holds that many. sweep=None sweeps expired leases at
    most every SWEEP_SECONDS."""
    global _last_sweep
    now = time.time()
    with connect() as db:
        if not DATABASE_URL:
            db.execute('BEGIN IMMEDIATE')
        if sweep or (sweep is None and time.monotonic() - _last_sweep > SWEEP_SECONDS):
            _sweep_expired(db, now)
            _last_sweep = time.monotonic()
        suffix = ' FOR UPDATE OF tasks SKIP LOCKED' if DATABASE_URL else ''
        kinds = tuple(kinds or ())
        marks = ','.join('?' * len(kinds))
        where = " AND kind IN (" + marks + ")" if kinds else ''
        running = ("(SELECT COUNT(*) FROM tasks AS r WHERE r.owner=tasks.owner AND r.status='running' AND r.lease_until >= ?"
                   + (" AND r.kind IN (" + marks + ")" if kinds else '') + ")")
        running_params = (now, *kinds)
        cap = f' AND {running} < ?' if owner_cap else ''
        cap_params = (*running_params, owner_cap) if owner_cap else ()
        rows = db.execute(f"SELECT tasks.*, {running} AS owner_running FROM tasks WHERE snapshot IS NOT NULL AND attempts < 3 AND (status='queued' OR (status='running' AND lease_until < ?))"
                          + where + cap + " ORDER BY owner_running, created, id LIMIT ?" + suffix,
                          (*running_params, now, *kinds, *cap_params, max(limit, min(CLAIM_CANDIDATES, limit * 4)))).fetchall()
        # Round-robin: repeatedly take the oldest task of the account running the fewest.
        load = {}
        queues = {}
        for row in rows:
            row = dict(row)
            load.setdefault(row['owner'], row.pop('owner_running'))
            row.pop('owner_running', None)
            queues.setdefault(row['owner'], []).append(row)
        chosen = []
        while len(chosen) < limit and queues:
            owner = min(queues, key=lambda o: (load[o], queues[o][0]['created'], queues[o][0]['id']))
            if owner_cap and load[owner] >= owner_cap:
                del queues[owner]
                continue
            chosen.append(queues[owner].pop(0))
            load[owner] += 1
            if not queues[owner]:
                del queues[owner]
        if not chosen:
            return []
        prefix = secrets.token_hex(16)
        db.execute("UPDATE tasks SET status='running',attempts=attempts+1,lease_until=?,lease_token=? || id WHERE id IN (" + ','.join('?' * len(chosen)) + ")",
                   (now + LEASE_SECONDS, prefix, *[t['id'] for t in chosen]))
        return [{**t, 'lease_token': prefix + t['id']} for t in chosen]


def process(task, keep_browser=False):
    started = time.monotonic()
    waited = _age(task.get('created'))
    outcome = 'error'
    try:
        with lease_heartbeat(task['id'], task['lease_token']):
            outcome = _process(task, keep_browser)
    finally:
        perf.info('task_done task=%s kind=%s waited=%.1f seconds=%.1f outcome=%s attempt=%s', task['id'], task['kind'], waited,
                  time.monotonic() - started, outcome, (task.get('attempts') or 0) + 1)


def _queue_render(db, owner, document_id, revision, body):
    """Prepare the PDF as soon as a batch item finishes, under the same cache key the
    render endpoint computes, so the later download reuses it."""
    doc = Document.model_validate_json(body)
    doc.batch_pending = False
    cache = task_cache_key(doc, 'render')
    existing = db.execute("SELECT id FROM tasks WHERE owner=? AND document_id=? AND revision=? AND kind='render' AND cache_key=? AND status IN ('queued','running','succeeded')",
                          (owner, document_id, revision, cache)).fetchone()
    if existing:
        return False
    db.execute("INSERT INTO tasks(id,owner,document_id,revision,kind,status,cache_key,snapshot) VALUES(?,?,?,?,'render','queued',?,?)",
               (str(uuid.uuid4()), owner, document_id, revision, cache, doc.model_dump_json()))
    return True


def _process(task, keep_browser=False):
    tid, token = task['id'], task['lease_token']
    artifacts = {}
    doc = None
    rendered = False
    try:
        doc = Document.model_validate_json(task['snapshot'])
        if task['kind'] == 'render':
            with tempfile.TemporaryDirectory(prefix='resume-render-') as directory:
                output = Path(directory) / 'resume.pdf'
                result = render(doc, output, keep_browser=keep_browser)
                artifacts = {'pdf': output.read_bytes(), 'png': output.with_suffix('.png').read_bytes()}
        else:
            with batch_scope(task['owner'], doc.batch_id if doc.batch_pending else ''):
                generated = asyncio.run(_ai(analyze(doc) if task['kind'] == 'analyze' else tailor_batch(doc) if doc.batch_pending else tailor(doc)))
            if task['kind'] == 'tailor':
                assert_english(generated.resume)
            result = {'document': generated.model_dump()}
        with connect() as db:
            if doc.batch_pending and task['kind'] == 'tailor':
                lock_owner(db, task['owner'])
            # The lease fences stale workers, including a worker finishing after deletion.
            changed = db.execute("UPDATE tasks SET status='succeeded',result=?,error=NULL WHERE id=? AND status='running' AND lease_token=?", (json.dumps(result), tid, token))
            if changed.rowcount:
                if doc.batch_pending and task['kind'] == 'tailor':
                    generated = Document.model_validate(result['document'])
                    generated.batch_pending = False
                    generated.review_resume = generated.resume.model_copy(deep=True)
                    generated.batch_status, generated.batch_error = 'succeeded', ''
                    saved = db.execute('UPDATE documents SET body=?,revision=revision+1,updated=CURRENT_TIMESTAMP WHERE id=? AND owner=? AND revision=?', (generated.model_dump_json(), task['document_id'], task['owner'], task['revision']))
                    if not saved.rowcount:
                        raise ValueError('產生期間履歷已被編輯，請重試以保留最新內容。')
                    rendered = _queue_render(db, task['owner'], task['document_id'], task['revision'] + 1, generated.model_dump_json())
                for kind, body in artifacts.items():
                    db.execute('INSERT INTO artifacts(task_id,kind,body,expires) VALUES(?,?,?,?) ON CONFLICT(task_id,kind) DO UPDATE SET body=excluded.body,expires=excluded.expires', (tid, kind, body, time.time() + ARTIFACT_TTL))
        if rendered:
            notify('render')
        return 'succeeded' if changed.rowcount else 'stale'
    except Exception as error:
        # Keep diagnosis useful without logging CV text, prompts or AI replies.
        frames = [(Path(frame.filename).name, frame.name, frame.lineno)
                  for frame in traceback.extract_tb(error.__traceback__)]
        locations = [(item['loc'], item['type']) for item in error.errors(include_input=False, include_context=False)] if isinstance(error, ValidationError) else []
        logging.getLogger(__name__).error('Resume task failed: task=%s kind=%s error_type=%s frames=%s schema=%s',
            tid, task['kind'], type(error).__name__, frames, locations)
        safe = type(error) is ValueError and len(str(error)) <= 200
        message = str(error) if safe else '處理失敗，草稿已保留，請重試。'
        with connect() as db:
            changed = db.execute("UPDATE tasks SET status='failed',error=? WHERE id=? AND status='running' AND lease_token=?", (message, tid, token))
            if changed.rowcount:
                db.execute('DELETE FROM resume_credits WHERE id=?', (tid,))
                if doc is not None and doc.batch_pending and task['kind'] == 'tailor':
                    row = db.execute('SELECT body FROM documents WHERE id=? AND owner=?', (task['document_id'], task['owner'])).fetchone()
                    if row:
                        failed = Document.model_validate_json(row['body'])
                        failed.batch_pending = False
                        failed.batch_status, failed.batch_error = 'failed', message
                        db.execute('UPDATE documents SET body=? WHERE id=? AND owner=?', (failed.model_dump_json(), task['document_id'], task['owner']))
        return 'failed'



def cleanup():
    with connect() as db:
        # Expired PDFs may be regenerated; retain task history for inspection.
        db.execute("UPDATE tasks SET status='failed',error='PDF 已過期，請重新產生。' WHERE kind='render' AND status='succeeded' AND id IN (SELECT task_id FROM artifacts WHERE expires < ?)", (time.time(),))
        db.execute('DELETE FROM artifacts WHERE expires < ?', (time.time(),))
        db.execute('DELETE FROM ai_usage WHERE created < ?', (time.time() - 86400,))
        cutoff = (datetime.now(timezone.utc) - timedelta(days=7)).strftime('%Y-%m-%d %H:%M:%S')
        db.execute("DELETE FROM tasks WHERE status IN ('failed','succeeded') AND created < ?", (cutoff,))


def _log_storage_error():
    # Never log database URLs, document bodies or provider responses.
    logging.getLogger('resume.worker').error('Worker storage unavailable; retrying')


def _run_ai(stop):
    """One dispatcher leases AI tasks while a slot is free; runner threads execute them.
    Only the dispatcher polls an idle queue, keeping database load flat."""
    wake = _listen('ai')
    slots = threading.Semaphore(AI_CONCURRENCY)
    jobs = queue.Queue()

    def runner():
        while True:
            task = jobs.get()
            try:
                process(task)
            except Exception:
                _log_storage_error()
            finally:
                slots.release()
                # A finished task may let a capped account, or another account, claim.
                wake.set()

    for index in range(AI_CONCURRENCY):
        threading.Thread(target=runner, name=f'resume-ai-{index}', daemon=True).start()
    last_cleanup = 0
    while not stop.is_set():
        if not slots.acquire(timeout=1):
            continue
        free = 1
        try:
            if time.monotonic() - last_cleanup > 3600:
                cleanup()
                last_cleanup = time.monotonic()
            # Fill every free slot with one lease transaction.
            while slots.acquire(blocking=False):
                free += 1
            # Clear before claiming: work queued during the claim sets it again.
            wake.clear()
            tasks = claim_many(AI_KINDS, AI_PER_OWNER, free)
        except Exception:
            for _ in range(free):
                slots.release()
            _log_storage_error()
            stop.wait(5)
            continue
        for task in tasks:
            jobs.put(task)
        for _ in range(free - len(tasks)):
            slots.release()
        if not tasks:
            wake.wait(IDLE_POLL_SECONDS)


def _run_render(stop):
    wake = _listen('render')
    idle_since = time.monotonic()
    try:
        while not stop.is_set():
            try:
                wake.clear()
                task = next(iter(claim_many(RENDER_KINDS)), None)
            except Exception:
                _log_storage_error()
                stop.wait(5)
                continue
            if task:
                try:
                    process(task, keep_browser=True)
                except Exception:
                    _log_storage_error()
                idle_since = time.monotonic()
                continue
            if time.monotonic() - idle_since > BROWSER_IDLE_SECONDS:
                engine.close_browser()
            wake.wait(IDLE_POLL_SECONDS)
    finally:
        engine.close_browser()


def run(stop):
    """Run both pools until stop is set. Threads are daemons: an interrupted task keeps
    its durable lease and is retried after it expires."""
    threads = [threading.Thread(target=_run_ai, args=(stop,), name='resume-ai-dispatch', daemon=True)]
    threads += [threading.Thread(target=_run_render, args=(stop,), name=f'resume-render-{i}', daemon=True) for i in range(RENDER_CONCURRENCY)]
    for thread in threads:
        thread.start()
    stop.wait()


if __name__ == '__main__':
    import signal
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(name)s %(levelname)s %(message)s')
    initialize()
    stop = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stop.set())
    run(stop)
