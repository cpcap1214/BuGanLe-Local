import uuid
import pytest
import app as service
from test_resume import client, doc
from test_batch import setup, payload

KEY = '2027-internships'
OTHER = '2027-new-grad'

def test_defaults_idempotency_and_account_isolation():
    a, b = client(), client()
    first = a.get('/api/resume/job-sets').json()
    assert [item['name'] for item in first] == ['2027 實習', '2027 New Grad']
    assert a.get('/api/resume/job-sets').json() == first
    assert b.get('/api/resume/job-sets').json() == first
    assert a.get('/api/resume/documents').json() == []
    assert a.patch('/api/resume/job-sets/custom', json={'action':'remove', 'job_id':'x'}).status_code == 422


def test_collections_persist_more_than_twenty_and_allow_shared_jobs(doc):
    a, b = client(), client()
    a.get('/api/resume/job-sets'); b.get('/api/resume/job-sets')
    job = doc.job.model_dump()
    for i in range(25):
        response = a.patch('/api/resume/job-sets/' + KEY, json={'action':'add', 'job':{**job,'id':str(i)}})
        assert response.status_code == 200
    snapshot = response.json()
    assert len(snapshot['data']['jobs']) == 25
    assert a.patch('/api/resume/job-sets/' + KEY, json={'action':'add','job':{**job,'id':'24'}}).json() == snapshot
    a.patch('/api/resume/job-sets/' + OTHER, json={'action':'add','job':{**job,'id':'24'}})
    stored = a.get('/api/resume/job-sets').json()
    assert len(stored[0]['data']['jobs']) == 25 and len(stored[1]['data']['jobs']) == 1
    a.patch('/api/resume/job-sets/' + KEY, json={'action':'remove','job_id':'24'})
    assert a.get('/api/resume/job-sets').json()[1]['data']['jobs'][0]['id'] == '24'
    assert all(not item['data']['jobs'] for item in b.get('/api/resume/job-sets').json())


def test_saved_and_uploaded_sources_are_independent_and_revision_guarded(doc):
    a, b = client(), client()
    a.get('/api/resume/job-sets'); b.get('/api/resume/job-sets')
    source = a.post('/api/resume/documents', json=doc.model_dump()).json()
    route = '/api/resume/job-sets/' + KEY
    selected = a.patch(route, json={'action':'source','document_id':source['id'],'revision':1})
    assert selected.status_code == 200
    assert selected.json()['data']['document_id'] == source['id']
    assert a.patch(route, json={'action':'source','uploaded':doc.model_dump(),'revision':1}).status_code == 409
    assert b.patch(route, json={'action':'source','document_id':source['id'],'revision':1}).status_code == 404
    uploaded = a.patch('/api/resume/job-sets/' + OTHER, json={'action':'source','uploaded':doc.model_dump(),'revision':1})
    assert uploaded.status_code == 200
    stored = a.get('/api/resume/job-sets').json()
    assert stored[0]['data']['document_id'] == source['id']
    assert stored[1]['data']['uploaded']['resume'] == doc.resume.model_dump()
    assert stored[1]['data']['document_id'] == ''


def test_batch_checks_membership_source_and_records_set_history(doc, monkeypatch):
    c = client(); setup(monkeypatch,c)
    c.get('/api/resume/job-sets')
    for key in [KEY, OTHER]:
        c.patch('/api/resume/job-sets/' + key, json={'action':'add','job':{**doc.job.model_dump(),'id':'target'}})
        revision = next(item for item in c.get('/api/resume/job-sets').json() if item['key'] == key)['revision']
        c.patch('/api/resume/job-sets/' + key, json={'action':'source','uploaded':doc.model_dump(),'revision':revision})
    body = payload(doc, 1, job_set_key=KEY)
    assert c.post('/api/resume/batches', json=body).status_code == 409
    body['jobs'][0]['id'] = 'target'
    wrong = doc.model_copy(deep=True); wrong.resume.name = 'Another CV'
    assert c.post('/api/resume/batches', json={**body,'uploaded':wrong.model_dump()}).status_code == 409
    response = c.post('/api/resume/batches', json=body)
    assert response.status_code == 200
    group = c.get('/api/resume/batches').json()[0]
    assert group['set_key'] == KEY and group['items'][0]['job_id'] == 'target'
    result = c.get('/api/resume/documents/' + group['items'][0]['id']).json()
    assert result['document']['job_set_key'] == KEY
    assert len(c.get('/api/resume/job-sets').json()[1]['data']['jobs']) == 1
