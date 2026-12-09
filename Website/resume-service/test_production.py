"""Run by scripts/verify-postgres.py against a disposable local PostgreSQL."""
import os
import uuid
import time
from contextlib import contextmanager
from concurrent.futures import ThreadPoolExecutor
import pytest

pytestmark = pytest.mark.skipif(os.environ.get('RESUME_MODE') != 'production', reason='isolated PostgreSQL required')

@contextmanager
def admin_db():
    import psycopg
    from psycopg.rows import dict_row
    from store import Postgres
    with psycopg.connect(os.environ['RESUME_TEST_ADMIN_DATABASE_URL'], row_factory=dict_row, options='-c search_path=resume,public') as db:
        yield Postgres(db)

@pytest.fixture
def clients(monkeypatch):
    import app as service
    import httpx
    from fastapi.testclient import TestClient
    users = [str(uuid.uuid4()), str(uuid.uuid4())]
    with admin_db() as db:
        for uid in users:
            db.execute('INSERT INTO auth.users(id) VALUES(?)', (uid,))
    original = httpx.AsyncClient
    def auth(request):
        token = request.headers.get('authorization','').removeprefix('Bearer ')
        return httpx.Response(200, json={'id':token}) if token in users else httpx.Response(401,json={'error':'invalid'})
    monkeypatch.setattr(service.httpx, 'AsyncClient', lambda **kwargs: original(transport=httpx.MockTransport(auth), **kwargs))
    yield service, [TestClient(service.app, headers={'Authorization':'Bearer '+u, 'Origin':'https://www.buganle.com'}) for u in users], users
    with admin_db() as db:
        for uid in users:
            db.execute('DELETE FROM auth.users WHERE id=?', (uid,))


def sample():
    from models import Document, Resume, Entry, Bullet
    r = Resume(name='Production Test', entries=[Entry(id='e',section='Projects',title='API',bullets=[Bullet(id='b',text='Built 3 APIs.',source='Built 3 APIs.')])])
    return Document(base=r,resume=r,job={'description':'Build APIs with Python and write automated tests for endpoints.'}).model_dump()


def test_production_auth_and_cors(clients):
    from fastapi.testclient import TestClient
    service, (a,b), _ = clients
    guest = TestClient(service.app)
    assert guest.get('/api/resume/health').json()['mode'] == 'production'
    assert not guest.cookies
    assert guest.get('/api/resume/documents').status_code == 401
    assert guest.get('/api/resume/documents', headers={'Authorization':'Bearer forged'}).status_code == 401
    assert guest.get('/api/resume/documents', headers={'x-resume-preview-key': service.SECRET}).status_code == 401
    assert a.get('/api/resume/documents', headers={'origin':'https://evil.example'}).status_code == 403
    preflight = guest.options('/api/resume/documents', headers={'Origin':'https://www.buganle.com','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type'})
    assert preflight.status_code == 200
    assert preflight.headers['access-control-allow-origin'] == 'https://www.buganle.com'
    unauthorized = guest.get('/api/resume/documents', headers={'Origin':'https://www.buganle.com'})
    assert unauthorized.headers['access-control-allow-origin'] == 'https://www.buganle.com'
    assert a.post('/api/resume/preview',json=sample()).status_code == 404


def test_isolation_concurrency_queue_and_account_erasure(clients):
    import worker
    import pymupdf
    service, (a,b), users = clients
    record = a.post('/api/resume/documents',json=sample()).json()
    did = record['id']; route = '/api/resume/documents/' + did
    for suffix in ('','/history'):
        assert b.get(route+suffix).status_code == 404
    assert b.delete(route).status_code == 404
    assert b.get('/api/resume/documents').json() == []
    # Two processes/tabs editing the same revision: exactly one wins.
    edited = sample(); edited['title'] = 'Edited concurrently'
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda _: a.put(route,json={'revision':1,'document':edited}).status_code, range(2)))
    assert sorted(results) == [200,409]
    with ThreadPoolExecutor(2) as pool:
        jobs = list(pool.map(lambda _: a.post(route+'/tasks',json={'kind':'render','revision':2}).json()['id'], range(2)))
    assert jobs[0] == jobs[1]
    task = worker.claim()
    assert task['id'] == jobs[0]
    worker.process(task)
    assert a.get('/api/resume/tasks/'+task['id']).json()['status'] == 'succeeded'
    assert b.get('/api/resume/tasks/'+task['id']).status_code == 404
    assert b.get('/api/resume/tasks/'+task['id']+'/file/pdf').status_code == 404
    pdf = a.get('/api/resume/tasks/'+task['id']+'/file/pdf')
    with pymupdf.open(stream=pdf.content,filetype='pdf') as parsed:
        assert 'Production Test' in parsed[0].get_text()
    with admin_db() as db:
        db.execute('DELETE FROM auth.users WHERE id=?', (users[0],))
        assert not db.execute('SELECT * FROM documents WHERE id=?',(did,)).fetchone()
        assert not db.execute('SELECT * FROM revisions WHERE id=?',(did,)).fetchone()
        assert not db.execute('SELECT * FROM tasks WHERE id=?',(task['id'],)).fetchone()
        assert not db.execute('SELECT * FROM artifacts WHERE task_id=?',(task['id'],)).fetchone()


def test_queue_recovers_expired_lease_and_rejects_old_worker(clients,monkeypatch):
    import worker
    service, (a,b), _ = clients
    r = a.post('/api/resume/documents',json=sample()).json()
    tid = a.post('/api/resume/documents/'+r['id']+'/tasks',json={'kind':'render','revision':1}).json()['id']
    first = worker.claim()
    assert first['id'] == tid
    with service.connect() as db:
        db.execute('UPDATE tasks SET lease_until=0 WHERE id=?',(tid,))
    second = worker.claim()
    assert first['lease_token'] != second['lease_token']
    worker.process(first)
    assert a.get('/api/resume/tasks/'+tid).json()['status'] == 'running'
    worker.process(second)
    assert a.get('/api/resume/tasks/'+tid).json()['status'] == 'succeeded'


def test_database_roles_cannot_bypass_api(clients):
    import psycopg
    service, (a,b), _ = clients
    a.post('/api/resume/documents',json=sample())
    for role in ('anon','authenticated'):
        for table in ('documents','revisions','tasks','artifacts','ai_usage'):
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                with admin_db() as db:
                    db.execute('SET LOCAL ROLE '+role)
                    db.execute('SELECT * FROM resume.'+table)


def test_backend_role_has_no_administrative_or_auth_access(clients):
    import psycopg
    service, _, _ = clients
    with service.connect() as db:
        role = db.execute('SELECT current_user AS name, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname=current_user').fetchone()
        assert role['name'] == 'resume_backend'
        assert not any(role[key] for key in ('rolsuper','rolbypassrls','rolcreaterole','rolcreatedb'))
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        with service.connect() as db:
            db.execute('SELECT id FROM auth.users LIMIT 1')


def test_cloud_preview_requires_loopback_proxy_and_real_account(clients, monkeypatch):
    from fastapi.testclient import TestClient
    service, _, users = clients
    monkeypatch.setattr(service, 'LOCAL_PROXY', True)
    preview = TestClient(service.app, base_url='http://127.0.0.1:8766', client=('127.0.0.1', 50000))
    headers = {'Origin': 'http://127.0.0.1:3100', 'x-resume-preview-key': service.SECRET}
    assert preview.get('/api/resume/health', headers=headers).json()['storage'] == 'postgresql'
    assert preview.get('/api/resume/documents', headers=headers).status_code == 401
    headers['Authorization'] = 'Bearer '+users[0]
    assert preview.get('/api/resume/documents', headers=headers).status_code == 200
    assert preview.get('/api/resume/documents', headers={**headers, 'Origin':'https://evil.example'}).status_code == 403
    assert preview.get('/api/resume/documents', headers={**headers, 'x-resume-preview-key':'wrong'}).status_code == 403
    external = TestClient(service.app, base_url='http://127.0.0.1:8766', client=('203.0.113.9', 50000))
    assert external.get('/api/resume/documents', headers=headers).status_code == 403


def test_same_account_new_device_and_conflict_copy(clients):
    from fastapi.testclient import TestClient
    service, (first, other_user), users = clients
    second = TestClient(service.app, headers={'Authorization': 'Bearer '+users[0], 'Origin': 'https://www.buganle.com'})
    created = first.post('/api/resume/documents', json=sample()).json()
    route = '/api/resume/documents/' + created['id']
    assert second.get('/api/resume/documents').json()[0]['document'] == created['document']
    assert second.get(route).json()['revision'] == 1
    remote = sample(); remote['resume']['name'] = 'Updated on second device'
    assert second.put(route, json={'revision': 1, 'document': remote}).status_code == 200
    index = first.get('/api/resume/documents/index').json()
    assert len(index) == 1
    assert set(index[0]) == {'id', 'revision', 'updated'}
    assert index[0]['revision'] == 2
    assert first.get(route).json()['document'] == remote
    mine = sample(); mine['resume']['name'] = 'Unsynced first device'
    assert first.put(route, json={'revision': 1, 'document': mine}).status_code == 409
    assert second.get(route).json()['document'] == remote
    duplicate = first.post('/api/resume/documents', json=mine).json()
    assert duplicate['id'] != created['id']
    assert second.get('/api/resume/documents/'+duplicate['id']).json()['document'] == mine
    assert other_user.get('/api/resume/documents/index').json() == []
    assert other_user.put(route, json={'revision': 2, 'document': mine}).status_code == 404
    assert other_user.get(route+'/history').status_code == 404


def test_only_latest_document_survives_new_sessions_and_deletion_is_visible(clients):
    from fastapi.testclient import TestClient
    service, (first, _), users = clients
    created = first.post('/api/resume/documents', json=sample()).json()
    route = '/api/resume/documents/'+created['id']
    for revision in range(1, 33):
        document = sample(); document['title'] = 'Revision '+str(revision+1)
        response = first.put(route, json={'revision': revision, 'document': document})
        assert response.status_code == 200
    second = TestClient(service.app, headers={'Authorization': 'Bearer '+users[0]})
    assert second.get(route).json()['document']['title'] == 'Revision 33'
    latest = second.get(route).json()
    for _ in range(3):
        assert second.put(route, json={'revision':33, 'document':document}).json() == latest
    assert second.get(route+'/history').status_code == 404
    with service.connect() as db:
        assert not db.execute('SELECT * FROM revisions WHERE id=?',(created['id'],)).fetchone()
    assert second.delete(route).status_code == 200
    assert first.get(route).status_code == 404
    assert first.get('/api/resume/documents/index').json() == []
    assert first.put(route, json={'revision': 33, 'document': document}).status_code == 404


def test_local_import_is_owner_scoped_and_never_overwrites_cloud(clients, tmp_path):
    import sqlite3
    import json
    from migrate_local import copy_owned
    service, (a, b), users = clients
    source = tmp_path/'source.sqlite'
    did, other = str(uuid.uuid4()), str(uuid.uuid4())
    with sqlite3.connect(source) as db:
        db.executescript('CREATE TABLE documents(id TEXT,owner TEXT,revision INTEGER,body TEXT,updated TEXT); CREATE TABLE revisions(id TEXT,revision INTEGER,body TEXT);')
        for identifier, uid in ((did,users[0]),(other,users[1])):
            db.execute('INSERT INTO documents VALUES(?,?,?,?,?)',(identifier,'user:'+uid,2,json.dumps(sample()),'2026-10-30 18:00:00'))
            for revision in (1,2):
                db.execute('INSERT INTO revisions VALUES(?,?,?)',(identifier,revision,json.dumps(sample())))
    assert copy_owned(source, users[0])['new_documents'] == 1
    assert a.get('/api/resume/documents').json() == []
    assert copy_owned(source, users[0], True)['new_documents'] == 1
    assert b.get('/api/resume/documents').json() == []
    assert a.get('/api/resume/documents/'+did).json()['revision'] == 2
    assert a.get('/api/resume/documents/'+did+'/history').status_code == 404
    with service.connect() as db:
        assert not db.execute('SELECT * FROM revisions WHERE id=?',(did,)).fetchone()
    changed = sample(); changed['title'] = 'Cloud edit after migration'
    assert a.put('/api/resume/documents/'+did,json={'revision':2,'document':changed}).status_code == 200
    assert copy_owned(source,users[0],True)['existing_documents_preserved'] == 1
    assert a.get('/api/resume/documents/'+did).json()['document']['title'] == changed['title']


def test_confirmed_delete_rejects_a_newer_revision(clients):
    _, (first, other), _ = clients
    saved = first.post('/api/resume/documents', json=sample()).json()
    assert saved['updated']
    route = '/api/resume/documents/'+saved['id']
    changed = sample(); changed['title'] = 'Changed while delete dialog was open'
    updated = first.put(route, json={'revision':1,'document':changed}).json()
    assert updated['updated'] and updated['revision'] == 2
    assert other.delete(route+'?revision=2').status_code == 404
    assert first.delete(route+'?revision=1').status_code == 409
    assert first.get(route).json()['document'] == changed
    assert first.delete(route+'?revision=2').status_code == 200
    assert first.get(route).status_code == 404
