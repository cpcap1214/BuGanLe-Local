import asyncio
import copy
import uuid
import pytest
import engine
import app as service
from models import FitRequest, FitReview
from test_resume import client, doc

def request_for(doc, **kw):
    return FitRequest(resume=doc.resume, job=doc.job, consent=True, **kw)

def test_fit_uses_quotes_and_preserves_resume(doc, monkeypatch):
    doc.job.description = 'Build Python APIs. Write tests.'
    before=doc.model_dump()
    async def fake(prompt,payload):
        assert 'resume_evidence' in payload
        assert doc.resume.email not in payload['resume_evidence']
        return {'criteria':[
            {'requirement_id':'0','evidence':'Built 3 Python APIs.','status':'matched','advice':'符合。'},
            {'requirement_id':'1','evidence':'Invented test experience','status':'matched','advice':'invented'}]}
    monkeypatch.setattr(engine,'ask',fake)
    result=asyncio.run(engine.check_fit(request_for(doc)))
    assert result.score==50
    assert result.criteria[1].status=='not_shown'
    assert result.criteria[1].evidence==''
    assert doc.model_dump()==before

def test_fit_keeps_specific_advice_for_genuine_gaps(doc, monkeypatch):
    doc.job.description = 'Build Python APIs. Deploy on Kubernetes. Mentor juniors.'
    async def fake(prompt,payload):
        return {'summary':'Python API 對得上，Kubernetes 看不到。','criteria':[
            {'requirement_id':'0','title':'x'*80,'importance':'preferred','evidence':'Built 3 Python APIs.','status':'matched','reason':'你做過 Python API。','advice':''},
            {'requirement_id':'1','title':'Kubernetes 部署','evidence':'','status':'not_shown','reason':'履歷沒有容器部署經驗。','advice':'在專案經歷寫出部署方式。'},
            {'requirement_id':'2','title':'帶新人','evidence':'','status':'not_shown'}]}
    monkeypatch.setattr(engine,'ask',fake)
    result=asyncio.run(engine.check_fit(request_for(doc)))
    assert result.summary=='Python API 對得上，Kubernetes 看不到。'
    assert len(result.criteria[0].title)==60
    assert result.criteria[0].importance=='preferred'
    assert result.criteria[1].importance=='required'
    assert result.criteria[1].reason=='履歷沒有容器部署經驗。'
    assert result.criteria[1].advice=='在專案經歷寫出部署方式。'
    assert result.criteria[2].reason and result.criteria[2].advice

def test_fit_unverified_quote_voids_explanation_and_overview(doc, monkeypatch):
    doc.job.description = 'Build Python APIs. Write tests.'
    async def fake(prompt,payload):
        return {'summary':'測試經驗很強。','criteria':[{'requirement_id':'1','title':'測試','evidence':'Invented test experience','status':'matched','reason':'你寫過很多測試。','advice':'繼續保持。'}]}
    monkeypatch.setattr(engine,'ask',fake)
    result=asyncio.run(engine.check_fit(request_for(doc)))
    assert result.summary==''
    assert result.criteria[0].status=='not_shown'
    assert '你寫過很多測試' not in result.criteria[0].reason
    assert '繼續保持' not in result.criteria[0].advice

def test_fit_rejects_invented_job_requirement(doc, monkeypatch):
    async def fake(*args):
        return {'criteria':[{'requirement_id':'invalid','evidence':'Built 3 Python APIs.','status':'matched'}]}
    monkeypatch.setattr(engine,'ask',fake)
    with pytest.raises(ValueError,match='職缺依據'):
        asyncio.run(engine.check_fit(request_for(doc)))

def test_fit_api_consent_charge_refund_and_document_unchanged(doc,monkeypatch):
    monkeypatch.setenv('RESUME_OPENAI_API_KEY','test-only')
    c=client()
    created=c.post('/api/resume/documents',json=doc.model_dump()).json()
    payload=request_for(doc,source_name='Existing CV').model_dump()
    assert c.post('/api/resume/fit-check',json={**payload,'consent':False}).status_code==403
    async def fail(payload): raise ValueError('測試失敗')
    monkeypatch.setattr(service,'check_fit',fail)
    assert c.post('/api/resume/fit-check',json=payload).status_code==422
    assert c.get('/api/resume/credits').json()['full']['free_remaining']==1
    async def success(payload):
        return FitReview(score=100,criteria=[{'requirement':'Build Python APIs','evidence':'Built 3 Python APIs.','status':'matched'}],generated_at='2026-11-02',job_title=payload.job.title,company=payload.job.company,source_name=payload.source_name)
    monkeypatch.setattr(service,'check_fit',success)
    result=c.post('/api/resume/fit-check',json=payload)
    assert result.status_code==200
    assert result.json()['source_name']=='Existing CV'
    assert c.get('/api/resume/credits').json()['full']['free_remaining']==0
    assert c.post('/api/resume/fit-check',json=payload).status_code==429
    assert c.get('/api/resume/documents/'+created['id']).json()==created

def test_fit_report_roundtrip_does_not_touch_resume(doc):
    c=client()
    before=copy.deepcopy(doc.resume.model_dump())
    doc.fit_review=FitReview(score=0,criteria=[{'requirement':'Write tests.','evidence':'','status':'not_shown'}],generated_at='2026-11-02',job_title='Engineer',company='Example',source_name='Uploaded.pdf')
    r=c.post('/api/resume/documents',json=doc.model_dump()).json()
    saved=c.get('/api/resume/documents/'+r['id']).json()['document']
    assert saved['fit_review']['source_name']=='Uploaded.pdf'
    assert saved['resume']==before

def test_pdf_import_for_check_does_not_create_resume(doc,monkeypatch):
    import pymupdf
    monkeypatch.setenv('RESUME_OPENAI_API_KEY','test-only')
    async def extract(text):
        assert 'Python' in text
        return doc.resume
    monkeypatch.setattr(service,'extract',extract)
    pdf=pymupdf.open();page=pdf.new_page()
    page.insert_text((50,50),'Sample CV: Built Python APIs, wrote API tests and documented database schemas.')
    c=client()
    count=len(c.get('/api/resume/documents').json())
    response=c.post('/api/resume/import',files={'file':('sample.pdf',pdf.tobytes(),'application/pdf')},headers={'x-ai-consent':'yes'})
    assert response.status_code==200
    assert response.json()['entries'][0]['bullets'][0]['text']=='Built 3 Python APIs.'
    assert len(c.get('/api/resume/documents').json())==count


def test_fit_pdf_text_skips_ai_extraction(monkeypatch):
    import pymupdf
    monkeypatch.setenv('RESUME_OPENAI_API_KEY','test-only')
    async def forbidden(text):
        raise AssertionError('PDF text extraction must not call AI')
    monkeypatch.setattr(service,'extract',forbidden)
    pdf=pymupdf.open();page=pdf.new_page()
    page.insert_text((50,50),'Sample CV: Built Python APIs and automated tests with PostgreSQL.')
    c=client()
    result=c.post('/api/resume/import?text_only=true',files={'file':('sample.pdf',pdf.tobytes(),'application/pdf')},headers={'x-ai-consent':'yes'})
    assert result.status_code == 200
    assert 'Python' in result.json()['text']


def test_fit_uses_source_ids_and_tolerates_pdf_whitespace(doc, monkeypatch):
    async def fake(prompt, payload):
        assert 'Built 3 Python\nAPIs.' == payload['resume_evidence']
        return {'criteria':[{'requirement_id':next(iter(payload['job_requirements'])), 'evidence':'Built 3 Python APIs.', 'status':'matched'}]}
    monkeypatch.setattr(engine,'ask',fake)
    result=asyncio.run(engine.check_fit(request_for(doc,resume_text='Built 3 Python\nAPIs.')))
    assert result.score == 100
    assert result.criteria[0].requirement in doc.job.description

def test_fit_saved_upload_is_atomic_and_retry_is_idempotent(doc, monkeypatch):
    monkeypatch.setenv('RESUME_OPENAI_API_KEY','test-only')
    calls=[]
    async def combined(payload, *, include_resume=False):
        assert include_resume
        calls.append(payload)
        report=FitReview(score=100,criteria=[{'requirement':'Build Python APIs','evidence':'Built 3 Python APIs.','status':'matched'}],generated_at='2026-11-02',job_title=payload.job.title,company=payload.job.company,source_name=payload.source_name)
        return report, doc.resume.model_copy(deep=True)
    monkeypatch.setattr(service,'check_fit',combined)
    c=client()
    payload=request_for(doc,resume_text='Uploaded resume with Python APIs experience.',save_result=True,operation_id=str(uuid.uuid4()),source_name='My CV.pdf').model_dump()
    first=c.post('/api/resume/fit-check',json=payload)
    assert first.status_code==200,first.text
    saved=first.json()
    assert saved['document']['title']=='My CV'
    assert saved['document']['resume']==doc.resume.model_dump()
    assert saved['document']['fit_review']['score']==100
    assert saved['document']['job']==doc.job.model_dump()
    second=c.post('/api/resume/fit-check',json=payload)
    assert second.status_code==200
    assert second.json()['id']==saved['id']
    assert len(calls)==1
    assert len(c.get('/api/resume/documents').json())==1
    assert c.get('/api/resume/credits').json()['full']['free_remaining']==0


def test_fit_existing_saves_report_without_overwriting_and_refunds_conflict(doc, monkeypatch):
    monkeypatch.setenv('RESUME_OPENAI_API_KEY','test-only')
    c=client()
    saved=c.post('/api/resume/documents',json=doc.model_dump()).json()
    payload=request_for(doc,save_result=True,operation_id=str(uuid.uuid4()),document_id=saved['id'],revision=saved['revision']).model_dump()
    async def combined(request, *, include_resume=False):
        # A simultaneous edit must never be overwritten by an old AI result.
        edited=doc.model_dump();edited['title']='Edited while checking'
        assert c.put('/api/resume/documents/'+saved['id'],json={'revision':saved['revision'],'document':edited}).status_code==200
        return FitReview(score=100,criteria=[{'requirement':'Build Python APIs','status':'matched'}],generated_at='now',job_title='Engineer',company='',source_name='Existing'),doc.resume
    monkeypatch.setattr(service,'check_fit',combined)
    response=c.post('/api/resume/fit-check',json=payload)
    assert response.status_code==409
    current=c.get('/api/resume/documents/'+saved['id']).json()
    assert current['document']['title']=='Edited while checking'
    assert current['document']['fit_review'] is None
    assert c.get('/api/resume/credits').json()['full']['free_remaining']==1
    async def success(request, *, include_resume=False):
        return FitReview(score=100,criteria=[{'requirement':'Build Python APIs','status':'matched'}],generated_at='now',job_title='Engineer',company='',source_name='Existing'),doc.resume
    monkeypatch.setattr(service,'check_fit',success)
    payload['revision']=current['revision']
    result=c.post('/api/resume/fit-check',json=payload)
    assert result.status_code==200,result.text
    assert result.json()['document']['resume']==current['document']['resume']
    assert result.json()['document']['job']==current['document']['job']
    assert len(c.get('/api/resume/documents').json())==1


def test_combined_fit_extracts_once_and_preserves_source(doc, monkeypatch):
    calls=[]
    async def fake(prompt,payload):
        calls.append(prompt)
        resume=doc.resume.model_dump()
        resume['website']='example.com'
        return {'resume':resume,'criteria':[{'requirement_id':'0','evidence':'Built 3 Python APIs.','status':'matched'}]}
    monkeypatch.setattr(engine,'ask',fake)
    report,parsed=asyncio.run(engine.check_fit(request_for(doc,resume_text='Built 3 Python APIs. Skills: Python.'),include_resume=True))
    assert len(calls)==1
    assert 'schema' in calls[0]
    assert parsed.website=='https://example.com'
    assert parsed.entries[0].bullets[0].source==parsed.entries[0].bullets[0].text
    assert report.score==100

def test_prepare_upload_waits_for_explicit_create(doc, monkeypatch):
    monkeypatch.setenv('RESUME_OPENAI_API_KEY','test-only')
    async def combined(payload, *, include_resume=False):
        return FitReview(score=100,criteria=[{'requirement':'Build Python APIs','status':'matched'}],generated_at='now',job_title='Engineer',company='',source_name='Upload.pdf'),doc.resume
    monkeypatch.setattr(service,'check_fit',combined)
    c=client()
    result=c.post('/api/resume/fit-check',json=request_for(doc,prepare_document=True,resume_text='Built Python APIs and tested PostgreSQL services.').model_dump())
    assert result.status_code==200,result.text
    assert c.get('/api/resume/documents').json()==[]
    assert c.get('/api/resume/credits').json()['full']['free_remaining']==0
    draft=result.json()['document']
    assert draft['fit_review']['score']==100
    token=str(uuid.uuid4())
    first=c.post('/api/resume/documents?request_id='+token,json=draft)
    again=c.post('/api/resume/documents?request_id='+token,json=draft)
    assert first.status_code==again.status_code==200
    assert first.json()['id']==again.json()['id']
    assert len(c.get('/api/resume/documents').json())==1

def test_fit_omits_enrollment_and_working_days(doc, monkeypatch):
    doc.job.description='Build Python APIs. Student status required, 3 days per week.'
    async def fake(*args):
        return {'summary':'You must be a student.', 'criteria':[
            {'requirement_id':'0','evidence':'Built 3 Python APIs.','status':'matched'},
            {'requirement_id':'1','title':'在學身分與可工作天數','status':'not_shown'}]}
    monkeypatch.setattr(engine,'ask',fake)
    result=asyncio.run(engine.check_fit(request_for(doc)))
    assert len(result.criteria)==1
    assert result.score==100
    assert not result.summary
