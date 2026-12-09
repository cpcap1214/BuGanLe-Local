import asyncio
import io
import json
import time
import uuid
import zipfile
import pytest
import app as service
import engine
import worker
from models import Document
from test_resume import client, doc


def setup(monkeypatch, c, amount=30):
    monkeypatch.setenv('RESUME_OPENAI_API_KEY', 'test-only')
    uid = 'local:' + service.hashlib.sha256(c.cookies['resume_preview'].encode()).hexdigest()
    with service.connect() as db:
        db.execute("INSERT INTO local_credit_grants(owner,kind,amount) VALUES(?,'full',?)", (uid, amount))
        db.execute("INSERT INTO local_credit_grants(owner,kind,amount) VALUES(?,'daily_limit',100)", (uid,))
    return uid


def payload(doc, n=2, **kw):
    return {'request_id': str(uuid.uuid4()), 'uploaded': doc.model_dump(), 'jobs': [{**doc.job.model_dump(), 'id': str(i), 'title': f'Engineer {i}'} for i in range(n)], 'consent': True, **kw}


def process_item(c, item, monkeypatch, fail=False):
    async def fake(doc):
        if fail:
            raise ValueError('測試失敗')
        result = doc.model_copy(deep=True)
        result.resume.summary = 'Tailored summary'
        return result
    monkeypatch.setattr(worker, 'tailor_batch', fake)
    with service.connect() as db:
        row = dict(db.execute("SELECT * FROM tasks WHERE document_id=? AND status='queued'", (item['id'],)).fetchone())
        db.execute("UPDATE tasks SET status='running',lease_token='test' WHERE id=?", (row['id'],))
    row['lease_token'] = 'test'
    worker.process(row)
    return c.get('/api/resume/tasks/' + row['id']).json()


def test_twenty_limit_ownership_consent_and_idempotency(doc, monkeypatch):
    c, other = client(), client()
    setup(monkeypatch, c)
    source = c.post('/api/resume/documents', json=doc.model_dump()).json()
    body = payload(doc, 20)
    del body['uploaded']
    body.update(document_id=source['id'], revision=source['revision'])
    assert c.post('/api/resume/batches', json={**body, 'consent': False}).status_code == 403
    assert c.post('/api/resume/batches', json={**body, 'jobs': body['jobs'] + [body['jobs'][0]]}).status_code == 422
    assert c.post('/api/resume/batches', json={**body, 'jobs': [body['jobs'][0]] * 2}).status_code == 422
    assert c.post('/api/resume/batches', json={**body, 'revision': 2}).status_code == 409
    assert c.post('/api/resume/batches', json=body).status_code == 200
    assert c.post('/api/resume/batches', json=body).status_code == 200
    groups = c.get('/api/resume/batches').json()
    assert len(groups) == 1 and len(groups[0]['items']) == 20
    assert c.get('/api/resume/documents/' + source['id']).json() == source
    assert other.get('/api/resume/batches').json() == []
    assert other.get('/api/resume/batches/' + groups[0]['id'] + '/zip').status_code == 404
    assert len(c.get('/api/resume/documents').json()) == 21


def test_reservations_rollback_atomically(doc, monkeypatch):
    c = client()
    uid = setup(monkeypatch, c, 0)
    assert c.post('/api/resume/batches', json=payload(doc)).status_code == 429
    assert c.get('/api/resume/documents').json() == []
    with service.connect() as db:
        assert not db.execute('SELECT * FROM resume_credits WHERE owner=?', (uid,)).fetchone()
        assert not db.execute('SELECT * FROM ai_usage WHERE owner=?', (uid,)).fetchone()


def test_background_persistence_refund_retry_and_zip(doc, monkeypatch):
    c = client()
    uid = setup(monkeypatch, c)
    body = payload(doc)
    assert c.post('/api/resume/batches', json=body).status_code == 200
    group = c.get('/api/resume/batches').json()[0]
    first, second = group['items']
    assert process_item(c, first, monkeypatch)['status'] == 'succeeded'
    assert process_item(c, second, monkeypatch, fail=True)['status'] == 'failed'
    saved = c.get('/api/resume/documents/' + first['id']).json()
    assert saved['revision'] == 2 and saved['document']['resume']['summary'] == 'Tailored summary'
    assert saved['document']['review_original']['summary'] == doc.resume.summary
    with service.connect() as db:
        assert db.execute('SELECT COUNT(*) AS n FROM resume_credits WHERE owner=?', (uid,)).fetchone()['n'] == 1
    route = '/api/resume/documents/' + second['id'] + '/tasks'
    assert c.post(route, json={'revision': 1, 'kind': 'tailor', 'consent': True, 'batch': True}).status_code == 200
    assert process_item(c, second, monkeypatch)['status'] == 'succeeded'
    assert all(item['status'] == 'succeeded' for item in c.get('/api/resume/batches').json()[0]['items'])
    exports = c.post('/api/resume/batches/' + group['id'] + '/export').json()
    assert len(exports) == 2
    assert c.get('/api/resume/batches/' + group['id'] + '/zip').status_code == 409
    for item in exports:
        tid = str(uuid.uuid4())
        with service.connect() as db:
            db.execute("INSERT INTO tasks(id,owner,document_id,revision,kind,status) VALUES(?,?,?,?,'render','succeeded')", (tid, uid, item['id'], item['revision']))
            db.execute("INSERT INTO artifacts(task_id,kind,body,expires) VALUES(?,'pdf',?,?)", (tid, b'%PDF-test', time.time() + 1000))
    response = c.get('/api/resume/batches/' + group['id'] + '/zip')
    assert response.status_code == 200
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        assert len(archive.namelist()) == 2
        assert all(archive.read(name).startswith(b'%PDF') for name in archive.namelist())


def test_concurrent_edit_is_preserved(doc, monkeypatch):
    c = client()
    setup(monkeypatch, c)
    c.post('/api/resume/batches', json=payload(doc, 1))
    item = c.get('/api/resume/batches').json()[0]['items'][0]
    saved = c.get('/api/resume/documents/' + item['id']).json()
    saved['document']['resume']['name'] = 'User edit'
    c.put('/api/resume/documents/' + item['id'], json={'revision': 1, 'document': saved['document']})
    assert process_item(c, item, monkeypatch)['status'] == 'failed'
    assert c.get('/api/resume/documents/' + item['id']).json()['document']['resume']['name'] == 'User edit'


def test_skills_are_verbatim_and_summary_is_audited(doc, monkeypatch):
    doc.resume.summary = 'Built Python APIs.'
    async def base(source, instruction):
        return source.model_copy(deep=True)
    async def ask(prompt, data):
        if 'skill_groups' in data:
            return {'skill_indices': [1, 0], 'summary': 'Managed 100 engineers.'}
        return {'supported': False}
    monkeypatch.setattr(engine, 'tailor', base)
    monkeypatch.setattr(engine, 'ask', ask)
    result = asyncio.run(engine.tailor_batch(doc))
    assert result.resume.skills == 'SQL, Python'
    assert result.resume.summary == doc.resume.summary
    async def malicious(prompt, data):
        return {'skill_indices': [999], 'summary': ''}
    monkeypatch.setattr(engine, 'ask', malicious)
    assert asyncio.run(engine.tailor_batch(doc)).resume.skills == doc.resume.skills


def test_expired_worker_lease_marks_batch_failed_and_refunds(doc, monkeypatch):
    c = client()
    uid = setup(monkeypatch, c)
    c.post('/api/resume/batches', json=payload(doc, 1))
    item = c.get('/api/resume/batches').json()[0]['items'][0]
    with service.connect() as db:
        db.execute("UPDATE tasks SET status='running',attempts=3,lease_until=0 WHERE document_id=?", (item['id'],))
    worker.claim()
    saved = c.get('/api/resume/documents/' + item['id']).json()
    assert saved['document']['batch_status'] == 'failed'
    with service.connect() as db:
        assert not db.execute('SELECT * FROM resume_credits WHERE owner=?', (uid,)).fetchone()


def test_manual_rewrite_of_batch_result_does_not_autosave(doc, monkeypatch):
    c = client()
    setup(monkeypatch, c)
    c.post('/api/resume/batches', json=payload(doc, 1))
    item = c.get('/api/resume/batches').json()[0]['items'][0]
    process_item(c, item, monkeypatch)
    saved = c.get('/api/resume/documents/' + item['id']).json()
    response = c.post('/api/resume/documents/' + item['id'] + '/tasks', json={'revision':2,'kind':'tailor','consent':True})
    assert response.status_code == 200
    with service.connect() as db:
        task = dict(db.execute('SELECT * FROM tasks WHERE id=?', (response.json()['id'],)).fetchone())
        assert not json.loads(task['snapshot'])['batch_pending']
        db.execute("UPDATE tasks SET status='running',lease_token='manual' WHERE id=?", (task['id'],))
    task['lease_token'] = 'manual'
    async def fake(source): return source.model_copy(deep=True)
    monkeypatch.setattr(worker, 'tailor', fake)
    worker.process(task)
    assert c.get('/api/resume/documents/' + item['id']).json() == saved
