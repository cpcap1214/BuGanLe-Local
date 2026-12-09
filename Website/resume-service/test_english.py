import asyncio
import json
import os
from pathlib import Path
import pytest
from english import english_resume, assert_english, visible_fields, has_non_english_letters
from models import Resume, Entry, Bullet
import engine
import worker
from test_resume import client, doc
from test_batch import setup, payload, process_item


def chinese_resume():
    return Resume(name='王小明', email='alex@example.com', phone='02-12345678 分機 9', location='臺北市', summary='以 Python 建立 3 個 API。', skills='Python, 資料分析', website='https://履歷.example/專案?分類=作品#聯絡', entries=[
        Entry(id='work', section='Experience', title='軟體工程實習生', organization='範例公司', date='2025年01月 - 至今', location='臺北市', bullets=[Bullet(id='b1', text='以 Python 建立 3 個 API。', source='以 Python 建立 3 個 API。', reason='保留中文說明', requirement='原始職缺依據')]),
        Entry(id='school', section='Education', title='資訊工程學士', organization='範例大學', date='2021年09月 - 2025年06月', location='新竹市', included=False, bullets=[Bullet(id='b2', text='完成資料庫課程專案。', source='完成資料庫課程專案。')]),
    ])

VALUES = {
    'name':'Wang Xiaoming', 'phone':'02-12345678 ext. 9', 'location':'Taipei',
    'summary':'Built 3 APIs using Python.', 'skills':'Python, Data analysis',
    'entries.0.title':'Software Engineering Intern', 'entries.0.organization':'Example Company',
    'entries.0.date':'2025-01 - Present', 'entries.0.location':'Taipei', 'entries.0.bullets.0.text':'Built 3 APIs using Python.',
    'entries.1.title':'Bachelor of Computer Science', 'entries.1.organization':'Example University',
    'entries.1.date':'2021-09 - 2025-06', 'entries.1.location':'Hsinchu', 'entries.1.bullets.0.text':'Completed a database course project.',
}


def translator(prompt, data):
    if prompt.startswith('Translate every'):
        return {'translations': {key: VALUES[key] for key in data['fields']}}
    return {'supported':True,'checked_keys':list(data['fields']),'unsupported_keys':[]}


def test_translates_all_visible_fields_without_changing_structure_contacts_or_provenance():
    original = chinese_resume(); before=original.model_dump(); calls=[]
    async def ask(prompt,data):
        calls.append(prompt); return translator(prompt,data)
    result=asyncio.run(english_resume(original,ask))
    assert_english(result)
    assert len(calls)==2
    assert result.name=='Wang Xiaoming' and result.email==original.email
    assert result.website.startswith('https://xn--') and '%E5' in result.website
    assert result.entries[1].title=='Bachelor of Computer Science'
    assert not result.entries[1].included
    assert [e.id for e in result.entries]==[e.id for e in original.entries]
    assert result.entries[0].bullets[0].source==original.entries[0].bullets[0].source
    assert result.entries[0].bullets[0].reason=='保留中文說明'
    assert original.model_dump()==before


@pytest.mark.parametrize('failure',['chinese','missing','new_number','invented_skill'])
def test_never_accepts_partial_language_missing_fields_or_unsupported_facts(failure):
    calls=[]
    async def ask(prompt,data):
        calls.append(prompt); value=translator(prompt,data)
        if prompt.startswith('Translate every'):
            if failure=='chinese':value['translations']['skills']='Python, 資料分析'
            if failure=='missing':del value['translations']['entries.1.title']
            if failure=='new_number':value['translations']['summary']='Built 30 APIs using Python.'
            if failure=='invented_skill':value['translations']['skills']='Python, Data analysis, Kubernetes'
        elif failure in ('invented_skill', 'new_number'):value['supported']=False;value['unsupported_keys']=['skills' if failure=='invented_skill' else 'summary']
        return value
    with pytest.raises(ValueError,match='英文翻譯未通過'):
        asyncio.run(english_resume(chinese_resume(),ask))
    assert sum(p.startswith('Translate every') for p in calls)==2


def test_retries_a_rejected_translation_before_returning_english():
    attempts=0
    async def ask(prompt,data):
        nonlocal attempts
        value=translator(prompt,data)
        if prompt.startswith('Translate every'):
            attempts+=1
            if attempts==1:value['translations']['name']='王小明'
        return value
    result=asyncio.run(english_resume(chinese_resume(),ask))
    assert attempts==2
    assert_english(result)


def test_english_resume_does_not_spend_extra_translation_calls(doc):
    async def unexpected(*args):raise AssertionError('English content requires no translation calls')
    result=asyncio.run(english_resume(doc.resume,unexpected))
    assert result==doc.resume and result is not doc.resume


def test_unanswered_marker_is_english_and_contact_address_is_not_fabricated():
    resume=Resume(summary='Built [數字] APIs.',email='alex@範例.example')
    async def unexpected(*args):raise AssertionError('No translation needed after reversible normalization')
    result=asyncio.run(english_resume(resume,unexpected))
    assert result.summary=='Built [NUMBER] APIs.' and result.email.startswith('alex@xn--')
    resume.email='小明@example.com'
    with pytest.raises(ValueError,match='英文 Email'):
        asyncio.run(english_resume(resume,unexpected))


def test_batch_translates_audit_fallbacks_and_restored_education(doc,monkeypatch):
    doc.resume=chinese_resume(); doc.base=doc.resume.model_copy(deep=True)
    async def base(source,instruction):return source.model_copy(deep=True)
    async def ask(prompt,data):
        if 'skill_groups' in data:return {'skill_indices':[0,1],'summary':'Invented manager'}
        if prompt.startswith('Check the proposed'):return {'supported':False}
        return translator(prompt,data)
    monkeypatch.setattr(engine,'tailor',base);monkeypatch.setattr(engine,'ask',ask)
    result=asyncio.run(engine.tailor_batch(doc))
    assert_english(result.resume)
    assert result.resume.entries[1].organization=='Example University'
    assert result.review_original==doc.resume
    assert 'Invented' not in result.resume.summary


def test_worker_rejects_non_english_before_marking_complete_and_refunds(doc,monkeypatch):
    c=client();uid=setup(monkeypatch,c)
    c.post('/api/resume/batches',json=payload(doc,1))
    item=c.get('/api/resume/batches').json()[0]['items'][0]
    async def bad(source):
        result=source.model_copy(deep=True);result.resume.entries[0].organization='沒有翻譯的公司';return result
    monkeypatch.setattr(worker,'tailor_batch',bad)
    with engine.ai_meter.connect() as db:
        task=dict(db.execute("SELECT * FROM tasks WHERE document_id=? AND status='queued'",(item['id'],)).fetchone())
        db.execute("UPDATE tasks SET status='running',lease_token='english-test' WHERE id=?",(task['id'],))
    task['lease_token']='english-test';worker.process(task)
    saved=c.get('/api/resume/documents/'+item['id']).json()
    assert saved['document']['batch_status']=='failed'
    assert saved['document']['resume']==doc.resume.model_dump()
    with engine.ai_meter.connect() as db:
        assert not db.execute('SELECT * FROM resume_credits WHERE owner=?',(uid,)).fetchone()


def test_local_tests_never_use_preview_database():
    from store import DB
    assert '.runtime' not in Path(DB).parts


@pytest.mark.parametrize('original,expected',[('2021.09 - 至今','2021-09 - Present'),('2021/09/01 - 至今','2021-09-01 - Present')])
def test_numeric_date_punctuation_does_not_change_dates(original,expected):
    resume=Resume(entries=[Entry(id='e',section='Education',title='Degree',date=original)])
    async def ask(prompt,data):
        if prompt.startswith('Translate every'):return {'translations':{'entries.0.date':expected}}
        return {'supported':True,'checked_keys':['entries.0.date'],'unsupported_keys':[]}
    result=asyncio.run(english_resume(resume,ask))
    assert result.entries[0].date==expected


def test_full_rewrite_translates_before_modifying_and_preserves_original(doc,monkeypatch):
    doc.single_content=True;doc.resume=chinese_resume();doc.base=doc.resume.model_copy(deep=True)
    async def ask(prompt,data):return translator(prompt,data)
    seen=[]
    async def rewrite(prepared,instruction,**kwargs):
        assert_english(prepared.base)
        seen.append(prepared.base.model_dump())
        return prepared.model_copy(deep=True,update={'resume':prepared.base.model_copy(deep=True)})
    monkeypatch.setattr(engine,'ask',ask);monkeypatch.setattr(engine,'_tailor',rewrite)
    result=asyncio.run(engine.tailor(doc))
    assert seen and result.base==doc.resume
    assert_english(result.resume)
    assert result.resume.entries[0].bullets[0].source==doc.resume.entries[0].bullets[0].text


def test_selected_chinese_bullet_translates_only_that_text_before_rewrite(doc,monkeypatch):
    doc.base=chinese_resume()
    doc.base.entries=doc.base.entries[:1]
    before=doc.model_dump();calls=[]
    async def ask(prompt,data):
        calls.append(data)
        assert set(data['fields'])=={'entries.0.bullets.0.text'}
        return translator(prompt,data)
    async def rewrite(prepared,instruction,**kwargs):
        assert prepared.base.entries[0].bullets[0].text=='Built 3 APIs using Python.'
        assert prepared.base.entries[0].title=='軟體工程實習生'
        return prepared.model_copy(deep=True,update={'resume':prepared.base.model_copy(deep=True)})
    monkeypatch.setattr(engine,'ask',ask);monkeypatch.setattr(engine,'_tailor',rewrite)
    result=asyncio.run(engine.tailor(doc,preserve_order=True))
    assert len(calls)==2
    assert result.resume.entries[0].bullets[0].source=='以 Python 建立 3 個 API。'
    assert doc.model_dump()==before


@pytest.mark.parametrize('single',[False,True])
def test_english_rewrites_do_not_add_translation_calls(doc,monkeypatch,single):
    async def unexpected(*args):raise AssertionError('English source must not be translated')
    async def rewrite(prepared,instruction,**kwargs):
        return prepared.model_copy(deep=True,update={'resume':prepared.base.model_copy(deep=True)})
    monkeypatch.setattr(engine,'ask',unexpected);monkeypatch.setattr(engine,'_tailor',rewrite)
    result=asyncio.run(engine.tailor(doc,preserve_order=single))
    assert result.resume==doc.base


def test_pdf_import_creates_english_cv_with_original_bullet_evidence(monkeypatch):
    source=chinese_resume()
    async def ask(prompt,data):
        if prompt.startswith('Extract this resume'):return source.model_dump()
        return translator(prompt,data)
    monkeypatch.setattr(engine,'ask',ask)
    result=asyncio.run(engine.extract('Chinese PDF resume evidence'))
    assert_english(result)
    assert result.entries[0].bullets[0].source==source.entries[0].bullets[0].text


def test_single_bullet_endpoint_returns_english_without_updating_other_content(doc,monkeypatch):
    import app as service
    monkeypatch.setenv('RESUME_OPENAI_API_KEY','test-only')
    doc.resume.entries[0].bullets[0].text='以 Python 建立 3 個 API。'
    c=client();created=c.post('/api/resume/documents',json=doc.model_dump()).json()
    async def ask(prompt,data):return translator(prompt,data)
    async def rewrite(prepared,instruction,**kwargs):
        return prepared.model_copy(deep=True,update={'resume':prepared.base.model_copy(deep=True)})
    monkeypatch.setattr(engine,'ask',ask);monkeypatch.setattr(engine,'_tailor',rewrite)
    response=c.post('/api/resume/documents/'+created['id']+'/rewrite',json={'revision':1,'version':'tailored','entry_id':'e1','bullet_id':'b1','style':'concise','consent':True})
    assert response.status_code==200,response.text
    assert response.json()['text']=='Built 3 APIs using Python.'
    assert response.json()['source']=='以 Python 建立 3 個 API。'
    assert c.get('/api/resume/documents/'+created['id']).json()==created


@pytest.mark.parametrize('save_result', [False, True])
def test_fit_import_defers_translation_and_keeps_review_evidence(doc,monkeypatch,save_result):
    import app as service
    from models import FitReview
    from test_fit_check import request_for
    monkeypatch.setenv('RESUME_OPENAI_API_KEY','test-only')
    original=chinese_resume()
    report=FitReview(score=100,criteria=[{'requirement':'Python APIs','status':'matched','evidence':'以 Python 建立 3 個 API。'}],generated_at='now',job_title='Engineer',company='',source_name='Upload.pdf')
    async def check(*args,**kwargs):return report,original
    async def ask(prompt,data):raise AssertionError('Fit results must not wait for translation')
    monkeypatch.setattr(service,'check_fit',check);monkeypatch.setattr(engine,'ask',ask)
    import uuid
    c=client();response=c.post('/api/resume/fit-check',json=request_for(doc,prepare_document=not save_result,save_result=save_result,operation_id=str(uuid.uuid4()),resume_text='Chinese PDF resume evidence with enough source context.').model_dump())
    assert response.status_code==200,response.text
    result=response.json()['document']
    assert result['resume']==original.model_dump()
    assert result['base']==original.model_dump()
    assert result['fit_review']['criteria'][0]['evidence']=='以 Python 建立 3 個 API。'


def test_equivalent_numeric_units_and_audit_without_redundant_checklist():
    resume = Resume(summary='處理 1萬 筆資料。')
    async def ask(prompt, data):
        if prompt.startswith('Translate every'):
            return {'translations': {'summary': 'Processed 10,000 records.'}}
        return {'supported': True, 'unsupported_keys': []}
    assert asyncio.run(english_resume(resume, ask)).summary == 'Processed 10,000 records.'
    assert resume.summary == '處理 1萬 筆資料。'


def test_automatic_retry_receives_specific_audit_corrections():
    resume = Resume(summary='以 Python 建立 3 個 API。')
    attempts = 0
    async def ask(prompt, data):
        nonlocal attempts
        if prompt.startswith('Translate every'):
            attempts += 1
            if attempts == 1:
                return {'translations': {'summary': 'Built 30 APIs using Python.'}}
            assert data['retry_reason']['issues']['summary'] == 'Preserve 3 APIs, not 30.'
            assert data['previous_translations']['summary'] == 'Built 30 APIs using Python.'
            return {'translations': {'summary': 'Built 3 APIs using Python.'}}
        if attempts == 1:
            return {'supported': False, 'unsupported_keys': ['summary'], 'issues': {'summary': 'Preserve 3 APIs, not 30.'}}
        return {'supported': True, 'unsupported_keys': []}
    assert asyncio.run(english_resume(resume, ask)).summary == 'Built 3 APIs using Python.'
    assert attempts == 2
