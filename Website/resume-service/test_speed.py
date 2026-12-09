"""Batch throughput: pools, fairness, eager PDFs, call gate and cheaper AI calls."""
import asyncio
import json
import threading
import time

import httpx
import pytest

import app as service
import batch_translation
import credits
import engine
import worker
from test_batch import payload, setup
from test_resume import client, doc  # noqa: F401  (fixture)


@pytest.fixture(autouse=True)
def empty_queue():
    # The SQLite test database is shared by the session; claim() is global.
    with service.connect() as db:
        db.execute("DELETE FROM tasks WHERE status IN ('queued','running')")
    yield


def queued(c):
    with service.connect() as db:
        return [dict(r) for r in db.execute("SELECT * FROM tasks WHERE status='queued' ORDER BY created,id")]


def fake_render(doc, output, keep_browser=False):
    output.write_bytes(b'%PDF-fake')
    output.with_suffix('.png').write_bytes(b'png')
    return {'pages': 2, 'overflow': True}


def test_claim_alternates_accounts_and_caps_one_account(doc, monkeypatch):
    a, b = client(), client()
    setup(monkeypatch, a)
    setup(monkeypatch, b)
    assert a.post('/api/resume/batches', json=payload(doc, 4)).status_code == 200
    assert b.post('/api/resume/batches', json=payload(doc, 1)).status_code == 200
    owners = {t['owner'] for t in queued(a)}
    assert len(owners) == 2
    first = worker.claim(worker.AI_KINDS, owner_cap=2)
    second = worker.claim(worker.AI_KINDS, owner_cap=2)
    # The account with nothing running goes next, even though its task is newer.
    assert first['owner'] != second['owner']
    big = first['owner'] if sum(t['owner'] == first['owner'] for t in queued(a)) else second['owner']
    third = worker.claim(worker.AI_KINDS, owner_cap=2)
    assert third['owner'] == big
    # The large account now holds its cap: nothing else is claimable for it.
    assert worker.claim(worker.AI_KINDS, owner_cap=2) is None
    # Without a cap (or after a slot frees) its remaining work proceeds.
    assert worker.claim(worker.AI_KINDS)['owner'] == big


def test_render_and_ai_pools_claim_only_their_kinds(doc, monkeypatch):
    c = client()
    setup(monkeypatch, c)
    source = c.post('/api/resume/documents', json=doc.model_dump()).json()
    c.post('/api/resume/batches', json=payload(doc, 1))
    render = c.post(f"/api/resume/documents/{source['id']}/tasks", json={'kind': 'render', 'revision': 1}).json()['id']
    assert worker.claim(worker.RENDER_KINDS)['id'] == render
    assert worker.claim(worker.RENDER_KINDS) is None
    assert worker.claim(worker.AI_KINDS)['kind'] == 'tailor'


def test_finished_batch_item_queues_its_pdf_for_the_download(doc, monkeypatch):
    c = client()
    setup(monkeypatch, c)
    bid = payload(doc, 1)
    c.post('/api/resume/batches', json=bid)
    async def tailored(source):
        result = source.model_copy(deep=True)
        result.resume.summary = 'Tailored summary'
        return result
    monkeypatch.setattr(worker, 'tailor_batch', tailored)
    monkeypatch.setattr(worker, 'render', fake_render)
    worker.process(worker.claim(worker.AI_KINDS))
    item = c.get('/api/resume/batches').json()[0]['items'][0]
    assert item['status'] == 'succeeded' and item['revision'] == 2
    pending = worker.claim(worker.RENDER_KINDS)
    assert pending and pending['document_id'] == item['id'] and pending['revision'] == 2
    # The download asks for the same PDF and gets the prepared task, not a new one.
    asked = c.post(f"/api/resume/documents/{item['id']}/tasks", json={'kind': 'render', 'revision': 2}).json()['id']
    assert asked == pending['id']
    exported = c.post(f"/api/resume/batches/{bid['request_id']}/export").json()
    assert exported == [{'id': item['id'], 'revision': 2, 'ready': False, 'pages': None, 'overflow': False}]
    worker.process(pending)
    exported = c.post(f"/api/resume/batches/{bid['request_id']}/export").json()
    assert exported == [{'id': item['id'], 'revision': 2, 'ready': True, 'pages': 2, 'overflow': True}]
    assert c.get(f"/api/resume/batches/{bid['request_id']}/zip").status_code == 200


def test_queued_pdfs_do_not_block_ai_work(doc, monkeypatch):
    c = client()
    setup(monkeypatch, c)
    source = c.post('/api/resume/documents', json=doc.model_dump()).json()
    for _ in range(3):
        with service.connect() as db:
            db.execute("INSERT INTO tasks(id,owner,document_id,revision,kind,status,cache_key,snapshot) VALUES(?,?,?,1,'render','queued',?,?)",
                       (str(service.uuid.uuid4()), queued_owner(c), source['id'], str(service.uuid.uuid4()), '{}'))
    assert c.post('/api/resume/batches', json=payload(doc, 1)).status_code == 200
    response = c.post(f"/api/resume/documents/{source['id']}/tasks", json={'kind': 'tailor', 'revision': 1, 'consent': True})
    assert response.status_code == 200


def queued_owner(c):
    return 'local:' + service.hashlib.sha256(c.cookies['resume_preview'].encode()).hexdigest()


def test_bulk_reservation_uses_free_credits_first(doc, monkeypatch):
    c = client()
    uid = setup(monkeypatch, c, amount=3)
    with service.connect() as db:
        status = credits.balance(db, uid, False)['full']
    assert c.post('/api/resume/batches', json=payload(doc, status['free_remaining'] + status['monthly_remaining'] + 1)).status_code == 429
    assert c.post('/api/resume/batches', json=payload(doc, 2)).status_code == 200
    with service.connect() as db:
        periods = [r['period'] for r in db.execute("SELECT period FROM resume_credits WHERE owner=? ORDER BY period", (uid,))]
        assert db.execute('SELECT COUNT(*) AS count FROM ai_usage WHERE owner=?', (uid,)).fetchone()['count'] == 2
    free = min(2, status['free_remaining'])
    assert sorted(periods) == sorted(['free'] * free + [credits.month()] * (2 - free))


def test_no_audit_call_when_no_rewrite_survives(doc, monkeypatch):
    prompts = []
    async def ask(prompt, data):
        prompts.append(prompt[:20])
        return {'bullets': [], 'order': ['e1'], 'notes': []}
    monkeypatch.setattr(engine, 'ask', ask)
    result = asyncio.run(engine._rewrite(doc))
    assert prompts == ['Tailor the resume to']
    assert result.resume.entries[0].bullets[0].text == doc.base.entries[0].bullets[0].text


def test_shared_resume_leads_the_payload_for_prompt_caching(doc, monkeypatch):
    payloads = []
    async def ask(prompt, data):
        payloads.append(list(data))
        return {'bullets': [], 'order': ['e1'], 'notes': []}
    monkeypatch.setattr(engine, 'ask', ask)
    asyncio.run(engine._rewrite(doc))
    assert payloads[0][0] == 'resume' and payloads[0][-1] == 'job'


def capture_requests(monkeypatch, status=200):
    sent = []
    real_client = httpx.AsyncClient
    def respond(request):
        sent.append(json.loads(request.content))
        return httpx.Response(status, json={'choices': [{'message': {'content': '{"ok": true}'}}]})
    monkeypatch.setattr(engine, 'ai_key', lambda: 'test-key')
    monkeypatch.setattr(engine.httpx, 'AsyncClient', lambda **kw: real_client(transport=httpx.MockTransport(respond), **kw))
    async def no_sleep(_):
        pass
    monkeypatch.setattr(engine, '_sleep', no_sleep)
    return sent


def test_reasoning_effort_and_cache_key_only_where_intended(monkeypatch):
    sent = capture_requests(monkeypatch)
    async def run():
        await engine.ask('Evaluate the ORIGINAL submitted resume', {})
        await engine.ask('Tailor the resume to this job', {})
        with batch_translation.batch_scope('owner-123', 'batch-9'):
            await engine.ask('Tailor the resume to this job', {})
        await engine.close_client()
    asyncio.run(run())
    assert sent[0]['reasoning_effort'] == engine.FAST_EFFORT
    assert 'reasoning_effort' not in sent[1] and 'prompt_cache_key' not in sent[1]
    key = sent[2]['prompt_cache_key']
    assert key.endswith('-rewrite') and 'owner-123' not in key and 'batch-9' not in key


def test_keep_alive_client_is_reused_within_a_task(monkeypatch):
    capture_requests(monkeypatch)
    made = []
    factory = engine.httpx.AsyncClient
    monkeypatch.setattr(engine.httpx, 'AsyncClient', lambda **kw: made.append(1) or factory(**kw))
    async def run():
        await engine.parallel(engine.ask('Tailor the resume', {}), engine.ask('Tailor the resume', {}))
        await engine.ask('Tailor the resume', {})
        await engine.close_client()
    asyncio.run(run())
    assert len(made) == 1


def test_call_gate_backs_off_on_throttling_and_recovers():
    gate = engine._CallGate(8)
    assert all(gate.try_enter() for _ in range(8)) and not gate.try_enter()
    gate.leave(throttled=True)
    assert gate.limit == 4
    for _ in range(7):
        gate.leave()
    assert gate.active == 0 and 4 < gate.limit < 8
    for _ in range(200):
        assert gate.try_enter()
        gate.leave()
    assert gate.limit == 8


def test_provider_429_lowers_the_shared_gate(monkeypatch):
    capture_requests(monkeypatch, status=429)
    gate = engine._CallGate(8)
    monkeypatch.setattr(engine, 'gate', gate)
    with pytest.raises(ValueError):
        asyncio.run(engine.ask('Tailor the resume', {}))
    assert gate.limit < 8 and gate.active == 0


def test_notify_wakes_only_the_matching_pool():
    ai, render = worker._listen('ai'), worker._listen('render')
    worker.notify('render')
    assert render.is_set() and not ai.is_set()
    worker.notify('tailor')
    assert ai.is_set()


def test_ai_pool_runs_batch_items_concurrently_and_prepares_pdfs(doc, monkeypatch):
    c = client()
    setup(monkeypatch, c)
    bid = payload(doc, 8)
    c.post('/api/resume/batches', json=bid)
    running, peak = [0], [0]
    lock = threading.Lock()
    async def slow(source):
        with lock:
            running[0] += 1
            peak[0] = max(peak[0], running[0])
        await asyncio.sleep(0.4)
        with lock:
            running[0] -= 1
        return source.model_copy(deep=True)
    monkeypatch.setattr(worker, 'tailor_batch', slow)
    monkeypatch.setattr(worker, 'render', fake_render)
    monkeypatch.setattr(worker, 'AI_CONCURRENCY', 8)
    monkeypatch.setattr(worker, 'AI_PER_OWNER', 8)
    stop = threading.Event()
    started = time.monotonic()
    threading.Thread(target=worker.run, args=(stop,), daemon=True).start()
    try:
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            exported = c.post(f"/api/resume/batches/{bid['request_id']}/export")
            if exported.status_code == 200 and len(exported.json()) == 8 and all(i['ready'] for i in exported.json()):
                break
            time.sleep(0.1)
        elapsed = time.monotonic() - started
    finally:
        stop.set()
    assert all(i['ready'] for i in exported.json())
    # Two workers took four rounds (1.6 s of AI); the pool runs them together.
    assert peak[0] >= 6 and elapsed < 3, (peak[0], elapsed)
