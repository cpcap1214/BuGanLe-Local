import os
import pytest
from test_production import clients
pytestmark = pytest.mark.skipif(os.environ.get('RESUME_MODE') != 'production', reason='isolated PostgreSQL required')

def test_pg_worker_persists_completed_batch(clients, monkeypatch):
    import uuid,json,worker
    from test_production import sample
    service,(c,_),_=clients
    monkeypatch.setenv('RESUME_OPENAI_API_KEY','test-only')
    async def pro(*a):return 'pro'
    monkeypatch.setattr(service.credits,'tier',pro)
    r=c.post('/api/resume/batches',json={'request_id':str(uuid.uuid4()),'uploaded':sample(),'jobs':[sample()['job']],'consent':True})
    assert r.status_code==200,r.text
    with service.connect() as db:
        task=dict(db.execute("select * from tasks where status='queued'").fetchone())
        db.execute("update tasks set status='running',lease_token='diagnostic' where id=?",(task['id'],))
    task['lease_token']='diagnostic'
    async def generate(doc):return doc
    monkeypatch.setattr(worker,'tailor_batch',generate)
    worker.process(task)
    with service.connect() as db:
        result=db.execute('select status,error from tasks where id=?',(task['id'],)).fetchone()
    assert result['status']=='succeeded',result
    with service.connect() as db:
        document=db.execute('select revision,body from documents where id=?',(task['document_id'],)).fetchone()
        charged=db.execute('select count(*) as n from resume_credits where id=?',(task['id'],)).fetchone()['n']
    assert document['revision']==2
    assert json.loads(document['body'])['batch_status']=='succeeded'
    assert charged==1


def test_pg_claim_fairness_pools_and_prepared_pdf(clients, monkeypatch):
    import uuid, worker
    from test_production import sample
    service, (a, b), users = clients
    monkeypatch.setenv('RESUME_OPENAI_API_KEY', 'test-only')
    async def pro(*args): return 'pro'
    monkeypatch.setattr(service.credits, 'tier', pro)
    with service.connect() as db:
        db.execute("DELETE FROM tasks WHERE status IN ('queued','running')")
    job = sample()['job']
    jobs = [{**job, 'id': str(i), 'title': f'Engineer {i}'} for i in range(3)]
    for c, chosen in ((a, jobs), (b, jobs[:1])):
        r = c.post('/api/resume/batches', json={'request_id': str(uuid.uuid4()), 'uploaded': sample(), 'jobs': chosen, 'consent': True})
        assert r.status_code == 200, r.text
    first = worker.claim(worker.AI_KINDS, owner_cap=2)
    second = worker.claim(worker.AI_KINDS, owner_cap=2)
    assert first['owner'] != second['owner']
    assert worker.claim(worker.RENDER_KINDS) is None
    with service.connect() as db:
        big = db.execute("SELECT owner FROM tasks WHERE status='queued' LIMIT 1").fetchone()['owner']
    third = worker.claim(worker.AI_KINDS, owner_cap=2)
    assert third['owner'] == big
    assert worker.claim(worker.AI_KINDS, owner_cap=2) is None
    async def generate(doc): return doc
    monkeypatch.setattr(worker, 'tailor_batch', generate)
    worker.process(third)
    pdf = worker.claim(worker.RENDER_KINDS)
    assert pdf and pdf['document_id'] == third['document_id'] and pdf['revision'] == 2
    owner_client = (a, b)[users.index(str(big))]
    asked = owner_client.post(f"/api/resume/documents/{third['document_id']}/tasks", json={'kind': 'render', 'revision': 2})
    assert asked.status_code == 200 and asked.json()['id'] == pdf['id']


def test_pg_source_listing_and_multi_lease(clients, monkeypatch):
    import uuid, worker
    from test_production import sample
    service, (a, _), _ = clients
    monkeypatch.setenv('RESUME_OPENAI_API_KEY', 'test-only')
    async def pro(*args): return 'pro'
    monkeypatch.setattr(service.credits, 'tier', pro)
    with service.connect() as db:
        db.execute("DELETE FROM tasks WHERE status IN ('queued','running')")
    source = a.post('/api/resume/documents', json=sample()).json()
    jobs = [{**sample()['job'], 'id': str(i), 'title': f'Engineer {i}'} for i in range(3)]
    r = a.post('/api/resume/batches', json={'request_id': str(uuid.uuid4()), 'document_id': source['id'], 'revision': 1, 'jobs': jobs, 'consent': True})
    assert r.status_code == 200, r.text
    assert [d['id'] for d in a.get('/api/resume/documents?sources=1').json()] == [source['id']]
    assert len(a.get('/api/resume/documents').json()) == 4
    leased = worker.claim_many(worker.AI_KINDS, owner_cap=10, limit=3)
    assert len(leased) == 3 and len({t['lease_token'] for t in leased}) == 3
    with service.connect() as db:
        stored = {row['id']: row['lease_token'] for row in db.execute("SELECT id,lease_token FROM tasks WHERE status='running'")}
    assert stored == {t['id']: t['lease_token'] for t in leased}
