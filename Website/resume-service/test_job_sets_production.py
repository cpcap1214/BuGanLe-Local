"""Job Set access through the actual restricted PostgreSQL backend role."""
import os
import pytest
from test_production import clients, admin_db, sample

pytestmark = pytest.mark.skipif(os.environ.get('RESUME_MODE') != 'production', reason='isolated PostgreSQL required')


def test_production_sets_auth_isolation_membership_and_batch(clients, monkeypatch):
    service, (a,b), users = clients
    monkeypatch.setenv('RESUME_OPENAI_API_KEY','test-only')
    async def pro(*args): return 'pro'
    monkeypatch.setattr(service.credits,'tier',pro)
    key='2027-internships'
    assert a.get('/api/resume/job-sets').status_code == 200
    assert b.get('/api/resume/job-sets').status_code == 200
    source=a.post('/api/resume/documents',json=sample()).json()
    job={**source['document']['job'],'id':'pg-job'}
    added=a.patch('/api/resume/job-sets/'+key,json={'action':'add','job':job})
    assert added.status_code == 200
    selected=a.patch('/api/resume/job-sets/'+key,json={'action':'source','document_id':source['id'],'revision':added.json()['revision']})
    assert selected.status_code == 200
    assert b.patch('/api/resume/job-sets/'+key,json={'action':'source','document_id':source['id'],'revision':1}).status_code == 404
    assert b.get('/api/resume/job-sets').json()[0]['data']['jobs'] == []
    import uuid
    result=a.post('/api/resume/batches',json={'job_set_key':key,'request_id':str(uuid.uuid4()),'document_id':source['id'],'revision':source['revision'],'jobs':[job],'consent':True})
    assert result.status_code == 200, result.text
    assert a.get('/api/resume/batches').json()[0]['set_key'] == key
    assert b.get('/api/resume/batches').json() == []
    with admin_db() as db:
        assert db.execute("SELECT relrowsecurity FROM pg_class WHERE oid='resume.job_sets'::regclass").fetchone()['relrowsecurity']
        assert not db.execute("SELECT has_table_privilege('authenticated','resume.job_sets','SELECT') AS allowed").fetchone()['allowed']
        db.execute('DELETE FROM auth.users WHERE id=?',(users[0],))
        assert db.execute('SELECT COUNT(*) AS n FROM resume.job_sets WHERE owner=?',(users[0],)).fetchone()['n'] == 0
