"""Transient AI failures retry; long tasks keep their lease; stuck tasks stop and refund."""
import asyncio
import time

import httpx
import pytest

import batch_translation
import engine
import store
import worker
from test_batch import payload, setup
from test_resume import client, doc


def ok_body(content='{"ok": true}'):
    return {'id': 'r', 'model': 'gpt-6-luna', 'choices': [{'message': {'content': content}}]}


@pytest.fixture
def openai(tmp_path, monkeypatch):
    """Serve scripted responses to ask() and record each attempt and backoff."""
    monkeypatch.setattr(store, 'DB', tmp_path / 'usage.sqlite')
    store.initialize()
    monkeypatch.setattr(engine, 'ai_key', lambda: 'test-key')
    delays = []

    async def no_sleep(seconds):
        delays.append(seconds)
    monkeypatch.setattr(engine, '_sleep', no_sleep)
    script = []
    calls = []
    real_client = httpx.AsyncClient

    def respond(request):
        calls.append(request)
        step = script[min(len(calls), len(script)) - 1]
        if isinstance(step, Exception):
            raise step
        return step
    monkeypatch.setattr(engine.httpx, 'AsyncClient', lambda **kw: real_client(transport=httpx.MockTransport(respond), **kw))
    return script, calls, delays


def test_rate_limit_then_success_is_retried(openai):
    script, calls, delays = openai
    script[:] = [httpx.Response(429, json={'error': {'code': 'rate_limit_exceeded'}}, headers={'retry-after': '2'}),
                 httpx.Response(200, json=ok_body())]
    assert asyncio.run(engine.ask('Tailor the resume', {})) == {'ok': True}
    assert len(calls) == 2
    assert delays == [2.0]
    with store.connect() as db:
        assert [r['http_status'] for r in db.execute('SELECT http_status FROM ai_call_usage ORDER BY created')] == [429, 200]


def test_server_errors_give_up_after_three_attempts(openai):
    script, calls, delays = openai
    script[:] = [httpx.Response(503, json={})]
    with pytest.raises(ValueError, match='暫時無法完成'):
        asyncio.run(engine.ask('Tailor the resume', {}))
    assert len(calls) == engine.AI_MAX_ATTEMPTS == 3
    assert len(delays) == 2 and all(0 < d <= engine.AI_RETRY_DELAY_CAP for d in delays)


def test_exhausted_quota_is_not_retried(openai):
    script, calls, _ = openai
    script[:] = [httpx.Response(429, json={'error': {'code': 'insufficient_quota'}})]
    with pytest.raises(ValueError, match='額度不足'):
        asyncio.run(engine.ask('Tailor the resume', {}))
    assert len(calls) == 1


@pytest.mark.parametrize('status', [400, 401])
def test_client_errors_are_not_retried(openai, status):
    script, calls, _ = openai
    script[:] = [httpx.Response(status, json={})]
    with pytest.raises(ValueError):
        asyncio.run(engine.ask('Tailor the resume', {}))
    assert len(calls) == 1


def test_connection_failure_is_retried(openai):
    script, calls, _ = openai
    script[:] = [httpx.ConnectError('refused'), httpx.Response(200, json=ok_body())]
    assert asyncio.run(engine.ask('Tailor the resume', {})) == {'ok': True}
    assert len(calls) == 2


def test_read_timeout_is_not_retried(openai):
    script, calls, _ = openai
    script[:] = [httpx.ReadTimeout('slow')]
    with pytest.raises(httpx.ReadTimeout):
        asyncio.run(engine.ask('Tailor the resume', {}))
    assert len(calls) == 1


def test_retry_after_hint_is_capped(openai):
    script, _, delays = openai
    script[:] = [httpx.Response(429, json={}, headers={'retry-after': '3600'}), httpx.Response(200, json=ok_body())]
    asyncio.run(engine.ask('Tailor the resume', {}))
    assert delays == [engine.AI_RETRY_DELAY_CAP]


def queued_task(c, doc, monkeypatch):
    uid = setup(monkeypatch, c)
    c.post('/api/resume/batches', json=payload(doc, 1))
    item = c.get('/api/resume/batches').json()[0]['items'][0]
    with store.connect() as db:
        task = dict(db.execute("SELECT * FROM tasks WHERE document_id=? AND status='queued'", (item['id'],)).fetchone())
        db.execute("UPDATE tasks SET status='running',lease_token='live',lease_until=? WHERE id=?", (time.time() + 1, task['id']))
    task['lease_token'] = 'live'
    return uid, item, task


def test_live_task_renews_its_lease(doc, monkeypatch):
    c = client()
    _, _, task = queued_task(c, doc, monkeypatch)
    monkeypatch.setattr(worker, 'HEARTBEAT_SECONDS', 0.05)
    with worker.lease_heartbeat(task['id'], 'live'):
        time.sleep(0.3)
    with store.connect() as db:
        lease = db.execute('SELECT lease_until FROM tasks WHERE id=?', (task['id'],)).fetchone()['lease_until']
    assert lease > time.time() + worker.LEASE_SECONDS - 5


def test_heartbeat_never_extends_a_reclaimed_lease(doc, monkeypatch):
    c = client()
    _, _, task = queued_task(c, doc, monkeypatch)
    monkeypatch.setattr(worker, 'HEARTBEAT_SECONDS', 0.05)
    with worker.lease_heartbeat(task['id'], 'stale-worker'):
        time.sleep(0.2)
    with store.connect() as db:
        lease = db.execute('SELECT lease_until FROM tasks WHERE id=?', (task['id'],)).fetchone()['lease_until']
    assert lease < time.time() + 5


def test_task_past_deadline_fails_and_refunds(doc, monkeypatch):
    c = client()
    uid, item, task = queued_task(c, doc, monkeypatch)
    monkeypatch.setattr(worker, 'TASK_DEADLINE_SECONDS', 0.1)

    async def stuck(source):
        await asyncio.sleep(30)
    monkeypatch.setattr(worker, 'tailor_batch', stuck)
    started = time.monotonic()
    worker.process(task)
    assert time.monotonic() - started < 5
    result = c.get('/api/resume/tasks/' + task['id']).json()
    assert result['status'] == 'failed' and '時間過長' in result['error']
    assert c.get('/api/resume/documents/' + item['id']).json()['document']['batch_status'] == 'failed'
    with store.connect() as db:
        assert not db.execute('SELECT * FROM resume_credits WHERE owner=?', (uid,)).fetchone()


class Source:
    def model_dump(self):
        return {'name': 'source'}


def test_waiter_translates_itself_when_producer_is_cancelled(monkeypatch):
    calls = []

    async def translate(source, ask):
        calls.append(source)
        if len(calls) == 1:
            await asyncio.sleep(30)
        return 'translated-by-waiter'
    monkeypatch.setattr(batch_translation, 'english_resume', translate)

    async def run():
        with batch_translation.batch_scope('owner', 'batch'):
            producer = asyncio.create_task(batch_translation.prepare_resume(Source(), None, 'model'))
            await asyncio.sleep(0)
            waiter = asyncio.create_task(batch_translation.prepare_resume(Source(), None, 'model'))
            await asyncio.sleep(0)
            producer.cancel()
            with pytest.raises(asyncio.CancelledError):
                await producer
            return await waiter

    assert asyncio.run(run()) == 'translated-by-waiter'
    assert len(calls) == 2
