import asyncio
import json
import os
import tempfile
from pathlib import Path
os.environ['RESUME_DATA_DIR'] = tempfile.mkdtemp(prefix='resume-tests-')
from fastapi.testclient import TestClient
import pymupdf
import pytest
import app as service
import engine
from models import Document, Resume, Entry, Bullet

@pytest.fixture
def doc():
    resume = Resume(name='Alex Chen', email='alex@example.com', skills='Python, SQL', entries=[Entry(id='e1', section='Projects', title='API project', organization='Personal project', date='2025 – Present', bullets=[Bullet(id='b1', text='Built 3 Python APIs.', source='Built 3 Python APIs.')])])
    return Document(base=resume.model_copy(deep=True), resume=resume, job={'title':'Engineer','description':'Build Python APIs and collaborate with engineers. Write tests.'})

def client():
    c = TestClient(service.app, headers={'x-resume-preview-key':service.SECRET})
    c.get('/api/resume/health')
    return c

def test_unchanged_saves_do_not_write_or_create_history(doc):
    c = client()
    created = c.post('/api/resume/documents', json=doc.model_dump()).json()
    route = '/api/resume/documents/'+created['id']
    # Older clients omit the optional review defaults and may reorder keys.
    draft = {key: value for key, value in reversed(list(created['document'].items()))
             if not key.startswith('review_')}
    for _ in range(3):
        response = c.put(route, json={'revision':1, 'document':draft})
        assert response.status_code == 200
        assert response.json() == created
    changed = {**draft, 'title':'Actually edited'}
    updated = c.put(route, json={'revision':1, 'document':changed}).json()
    assert updated['revision'] == 2
    assert c.put(route, json={'revision':1, 'document':draft}).status_code == 409
    assert c.get(route).json() == updated
    assert c.get(route+'/history').status_code == 404
    with service.connect() as db:
        assert db.execute('SELECT COUNT(*) AS count FROM revisions WHERE id=?', (created['id'],)).fetchone()['count'] == 0

def test_streamed_body_limit_without_content_length():
    c = client()
    chunks = (b' ' * (1024 * 1024) for _ in range(12))
    response = c.post('/api/resume/documents', content=chunks, headers={'content-type':'application/json'})
    assert 'content-length' not in response.request.headers
    assert response.status_code == 413
    assert c.get('/api/resume/documents').json() == []

def test_auth_ownership_conflicts_and_delete(doc):
    a,b = client(),client()
    assert TestClient(service.app).get('/api/resume/health').status_code == 403
    r=a.post('/api/resume/documents',json=doc.model_dump()).json(); did=r['id']
    assert b.get(f'/api/resume/documents/{did}').status_code==404
    assert b.get('/api/resume/documents').json()==[]
    assert b.delete(f'/api/resume/documents/{did}').status_code==404
    d=doc.model_dump();d['resume']['name']='Updated name'
    assert a.put(f'/api/resume/documents/{did}',json={'revision':1,'document':d}).json()['revision']==2
    assert a.put(f'/api/resume/documents/{did}',json={'revision':1,'document':d}).status_code==409
    assert a.get(f'/api/resume/documents/{did}').json()['document']['resume']['name']=='Updated name'
    assert a.get(f'/api/resume/documents/{did}/history').status_code==404
    assert a.delete(f'/api/resume/documents/{did}').status_code==200
    assert a.get(f'/api/resume/documents/{did}/history').status_code==404

def test_task_snapshot_dedup_and_scope(doc,monkeypatch):
    monkeypatch.setattr(service.POOL,'submit',lambda *args:None)
    a,b=client(),client();r=a.post('/api/resume/documents',json=doc.model_dump()).json();did=r['id']
    route=f'/api/resume/documents/{did}/tasks'
    payload={'revision':1,'kind':'render'}
    first=a.post(route,json=payload).json()['id']
    assert a.post(route,json=payload).json()['id']==first
    assert b.get(f'/api/resume/tasks/{first}').status_code==404
    assert b.get(f'/api/resume/tasks/{first}/file/pdf').status_code==404
    assert a.post(route,json={'revision':2,'kind':'render'}).status_code==409
    assert a.post(route,json={'revision':1,'kind':'tailor','consent':False}).status_code==403

def test_library_actions_preserve_content_and_guard_deletion(doc):
    a, b = client(), client()
    original = a.post('/api/resume/documents', json=doc.model_dump()).json()
    assert original['updated']
    copied = a.post('/api/resume/documents', json={**original['document'], 'title':'Copy'}).json()
    route = '/api/resume/documents/'+copied['id']
    renamed = {**copied['document'], 'title':'Renamed'}
    saved = a.put(route, json={'revision':1,'document':renamed}).json()
    assert saved['updated'] and saved['revision'] == 2
    assert saved['document']['resume'] == original['document']['resume']
    assert b.delete(route+'?revision=2').status_code == 404
    assert a.delete(route+'?revision=0').status_code == 422
    assert a.delete(route+'?revision=1').status_code == 409
    assert a.get(route).json()['document']['title'] == 'Renamed'
    assert a.get(route+'/history').status_code == 404
    assert a.delete(route+'?revision=2').status_code == 200
    assert a.get(route).status_code == 404
    assert a.get(route+'/history').status_code == 404
    assert a.get('/api/resume/documents/'+original['id']).json() == {**original, 'updated':original['updated']}

def test_real_render_both_themes_and_text(doc,tmp_path):
    for theme in ['engineeringresumes','classic']:
        doc.theme=theme
        out=tmp_path/f'{theme}.pdf'
        result=engine.render(doc,out)
        assert result=={'pages':1,'overflow':False}
        with pymupdf.open(out) as pdf:
            text=''.join(p.get_text() for p in pdf)
            assert 'Alex Chen' in text and 'Built 3 Python APIs.' in text
        assert out.with_suffix('.png').is_file()

def test_render_plain_text_is_not_executed(doc,tmp_path):
    doc.resume.entries[0].bullets[0].text='#read("/etc/passwd") **hello** @ref $x$ [link](https://example.com)'
    out=tmp_path/'escaped.pdf'
    engine.render(doc,out)
    with pymupdf.open(out) as pdf:
        text=''.join(p.get_text() for p in pdf)
        assert 'root:' not in text
        assert '/etc/passwd' in text

@pytest.mark.parametrize('theme', ['engineeringresumes', 'classic'])
def test_rendercv_entry_columns_preserve_fields_and_emphasis(doc, tmp_path, theme):
    """RenderCV company/role ordering plus the requested two-row education layout."""
    doc.theme = theme
    doc.resume.entries = [
        Entry(id='work', section='Experience', title='Software Engineer', organization='Sample Studio', location='Taipei', date='2025 – Present'),
        Entry(id='school', section='Education', title='Computer Science', organization='Example University', location='Taiwan', date='Sep 2023 – Expected Jun 2027'),
        Entry(id='project', section='Projects', title='API project', organization='Personal project'),
    ]
    output = tmp_path / f'{theme}-entries.pdf'
    engine.render(doc, output)
    with pymupdf.open(output) as pdf:
        page = pdf[0]
        def rect(text):
            matches = page.search_for(text)
            assert matches, text
            return matches[0]
        role, company = rect('Software Engineer'), rect('Sample Studio')
        school, degree = rect('Example University'), rect('Computer Science')
        assert 0 < role.y0 - company.y0 < 22
        assert school.y0 < degree.y0
        assert abs(school.x0 - degree.x0) < 1
        # Chromium's embedded CFF dash can have its own search rectangle;
        # compare the actual date words' baselines instead of rectangle count.
        date_start = rect('Sep 2023')
        date_end = page.search_for('Expected Jun 2027')
        assert len(date_end) == 1
        assert abs(date_start.y0 - date_end[0].y0) < 1
        assert abs(date_start.y0 - school.y0) < 1
        assert abs(role.x0 - company.x0) < 1
        location = rect('Taipei')
        assert location.x0 > company.x0
        assert rect('Personal project').y0 > rect('API project').y0
        spans = [s for b in page.get_text('dict')['blocks'] for line in b.get('lines', []) for s in line['spans']]
        def font(text):
            return next(s['font'] for s in spans if text in s['text'])
        assert font('Software Engineer') != font('Sample Studio')
        assert font('Example University') != font('Computer Science')

def test_tailor_rejects_invented_metrics_and_keeps_identity(doc,monkeypatch):
    async def fake(prompt,payload):
        if 'Evaluate the ORIGINAL' in prompt:return assessment_fixture()
        if 'Audit every' in prompt:return {'unsupported_ids':[]}
        return {'bullets':[{'id':'b1','text':'Built 300 Python APIs.','reason':'','requirement':''}],'order':['e1'],'notes':[]}
    monkeypatch.setattr(engine,'ask',fake)
    result=asyncio.run(engine.tailor(doc))
    assert result.resume.entries[0].bullets[0].text=='Built 3 Python APIs.'
    assert result.resume.name==doc.base.name
    assert result.notes

def test_tailor_audit_rejects_unsupported_scope(doc,monkeypatch):
    async def fake(prompt,payload):
        if 'Evaluate the ORIGINAL' in prompt:return assessment_fixture()
        if 'Audit every' in prompt:return {'unsupported_ids':['b1']}
        return {'bullets':[{'id':'b1','text':'Led a team building 3 Python APIs.','reason':'','requirement':''}],'order':['e1'],'notes':[]}
    monkeypatch.setattr(engine,'ask',fake)
    result=asyncio.run(engine.tailor(doc))
    assert result.resume.entries[0].bullets[0].text==doc.base.entries[0].bullets[0].text

def test_tailor_rejects_unknown_source(doc,monkeypatch):
    async def fake(*args):return {'bullets':[{'id':'invented','text':'Made up'}]}
    monkeypatch.setattr(engine,'ask',fake)
    with pytest.raises(ValueError,match='來源'):asyncio.run(engine.tailor(doc))

def test_page_overflow_is_reported_not_truncated(doc,tmp_path):
    doc.resume.entries=[Entry(id=f'e{i}',section='Experience',title=f'Role {i}',organization='Example',bullets=[Bullet(id=f'b{i}-{j}',text='Implemented documented API endpoints and wrote automated tests using Python and SQL. '*3,source='source') for j in range(5)]) for i in range(5)]
    output=tmp_path/'long.pdf';result=engine.render(doc,output)
    assert result['pages']>1 and result['overflow']
    with pymupdf.open(output) as pdf: assert 'Role 4' in ''.join(p.get_text() for p in pdf)

def test_review_proposals_and_decisions_persist_without_applying(doc):
    c=client()
    doc.review_original=doc.resume.model_copy(deep=True)
    doc.review_resume=doc.resume.model_copy(deep=True)
    doc.review_resume.entries[0].bullets[0].text='Developed 3 Python APIs.'
    doc.review_decisions={'bullet:e1:b1':False}
    saved=c.post('/api/resume/documents',json=doc.model_dump()).json()
    loaded=c.get('/api/resume/documents/'+saved['id']).json()['document']
    assert loaded['resume']['entries'][0]['bullets'][0]['text']=='Built 3 Python APIs.'
    assert loaded['review_resume']['entries'][0]['bullets'][0]['text']=='Developed 3 Python APIs.'
    assert loaded['review_decisions']['bullet:e1:b1'] is False

def test_inline_rewrite_scoped_and_does_not_save(doc, monkeypatch):
    monkeypatch.setenv('RESUME_OPENAI_API_KEY', 'test-only')
    captured = {}
    async def fake(scoped, instruction, *, preserve_order=False, entry_context=None):
        assert preserve_order is True
        captured['doc'] = scoped
        captured['instruction'] = instruction
        scoped.resume = scoped.base.model_copy(deep=True)
        scoped.resume.entries[0].bullets[0].text = 'Implemented 3 Python APIs.'
        return scoped
    monkeypatch.setattr(service, 'tailor', fake)
    a, b = client(), client()
    record = a.post('/api/resume/documents', json=doc.model_dump()).json()
    route = f"/api/resume/documents/{record['id']}/rewrite"
    payload = {'revision': 1, 'version': 'tailored', 'entry_id': 'e1', 'bullet_id': 'b1', 'style': 'concise', 'consent': True}
    assert b.post(route, json=payload).status_code == 404
    assert a.post(route, json={**payload, 'consent': False}).status_code == 403
    assert a.post(route, json={**payload, 'revision': 2}).status_code == 409
    assert a.post(route, json={**payload, 'bullet_id': 'missing'}).status_code == 404
    result = a.post(route, json=payload)
    assert result.status_code == 200
    assert result.json()['text'] == 'Implemented 3 Python APIs.'
    assert captured['doc'].base.name == ''
    assert captured['doc'].base.email == ''
    assert len(captured['doc'].base.entries[0].bullets) == 1
    assert 'concise' in captured['instruction']
    saved = a.get(f"/api/resume/documents/{record['id']}").json()
    assert saved['revision'] == 1
    assert saved['document']['resume']['entries'][0]['bullets'][0]['text'] == 'Built 3 Python APIs.'

def test_live_preview_preserves_pdf_geometry_and_does_not_save(doc):
    a = client()
    before = a.get('/api/resume/documents').json()
    response = a.post('/api/resume/preview', json=doc.model_dump())
    assert response.status_code == 200
    pages = response.json()['pages']
    assert pages and abs(pages[0]['width'] / pages[0]['height'] - 210/297) < .001
    regions = [r for p in pages for r in p['regions']]
    assert {'contact', 'entry:e1', 'skills'} <= {r['id'] for r in regions}
    assert all(0 <= r['top'] < 1 and 0 < r['height'] <= 1-r['top']+.001 for r in regions)
    assert a.get('/api/resume/documents').json() == before
    unauthorized = TestClient(service.app, headers={'x-resume-preview-key':service.SECRET})
    assert unauthorized.post('/api/resume/preview', json=doc.model_dump()).status_code == 401

def test_interactive_preview_contains_every_pdf_page(doc):
    import base64
    doc.resume.entries = [Entry(id=f'e{i}', section='Experience', title=f'Role {i}', bullets=[Bullet(id=f'b{i}-{j}', text='Implemented documented APIs and automated tests using Python and SQL. '*3, source='source') for j in range(5)]) for i in range(5)]
    result = engine.interactive_preview(doc)
    with pymupdf.open(stream=base64.b64decode(result['pdf']), filetype='pdf') as pdf:
        assert len(result['pages']) == len(pdf) > 1
        assert 'Role 4' in ''.join(page.get_text() for page in pdf)
    assert any(r['id'] == 'entry:e4' for page in result['pages'] for r in page['regions'])

def test_html_pdf_links_embedded_fonts_and_literal_text(doc, tmp_path):
    doc.resume.website = 'https://example.com/portfolio'
    doc.resume.summary = '<script>alert("unsafe")</script> & literal text'
    output = tmp_path / 'html.pdf'
    engine.render(doc, output)
    with pymupdf.open(output) as pdf:
        text = ''.join(p.get_text() for p in pdf)
        assert '<script>' in text and '& literal text' in text
        links = [link.get('uri','') for p in pdf for link in p.get_links()]
        assert 'https://example.com/portfolio' in links
        assert 'mailto:alex@example.com' in links
        for page in pdf:
            for font in page.get_fonts():
                # Chromium embeds CFF outlines as Type3 glyph programs plus Unicode maps.
                obj = pdf.xref_object(font[0])
                assert pdf.extract_font(font[0])[3] or ('/CharProcs' in obj and '/ToUnicode' in obj)

def test_long_single_block_is_paginated_without_losing_tail(doc, tmp_path):
    doc.resume.summary = ('Long summary with measurable detail. ' * 250) + 'FINAL_SUMMARY_MARKER'
    output = tmp_path / 'long-block.pdf'
    result = engine.render(doc, output)
    with pymupdf.open(output) as pdf:
        text = ''.join(p.get_text() for p in pdf)
        assert result['pages'] == len(pdf) > 1
        assert 'FINAL_SUMMARY_MARKER' in text and 'Built 3 Python APIs.' in text
        for page in pdf:
            assert all(block[3] <= page.rect.height - 40 for block in page.get_text('blocks'))


def test_saved_text_roundtrips_without_autosave_loop(doc):
    c = client()
    doc.base.name = 'Alex Chen '
    doc.base.entries[0].bullets[0].text = 'First line\n'
    body = doc.model_dump()
    record = c.post('/api/resume/documents', json=body).json()
    assert record['document'] == body
    saved = c.put('/api/resume/documents/' + record['id'], json={'revision': 1, 'document': body})
    assert saved.json()['document'] == body


def test_export_selected_version_and_durable_artifact(doc):
    import worker
    c = client()
    doc.base.name = 'BASE ONLY'
    doc.resume.name = 'TAILORED ONLY'
    r = c.post('/api/resume/documents', json=doc.model_dump()).json()
    route = '/api/resume/documents/' + r['id'] + '/tasks'
    tasks = [c.post(route, json={'kind':'render', 'revision':1, 'version':v}).json()['id'] for v in ('base','tailored')]
    assert tasks[0] != tasks[1]
    for tid, name in zip(tasks, ('BASE ONLY','TAILORED ONLY')):
        with service.connect() as db:
            row = dict(db.execute('SELECT * FROM tasks WHERE id=?', (tid,)).fetchone())
            db.execute("UPDATE tasks SET status='running',lease_token='test' WHERE id=?", (tid,))
        row['lease_token'] = 'test'
        worker.process(row)
        pdf = c.get('/api/resume/tasks/' + tid + '/file/pdf')
        assert pdf.status_code == 200
        with pymupdf.open(stream=pdf.content, filetype='pdf') as parsed:
            text = ''.join(p.get_text() for p in parsed)
            assert name in text
        result = c.get('/api/resume/tasks/' + tid).json()
        assert result['status'] == 'succeeded'
        assert 'snapshot' not in result and 'lease_token' not in result
    assert c.get('/api/resume/documents/' + r['id']).json()['revision'] == 1
    assert c.delete('/api/resume/documents/' + r['id']).status_code == 200
    with service.connect() as db:
        assert db.execute('SELECT COUNT(*) AS count FROM artifacts WHERE task_id=?', (tasks[0],)).fetchone()['count'] == 0


def test_worker_lease_fences_late_result(doc, monkeypatch):
    import worker
    c = client()
    r = c.post('/api/resume/documents', json=doc.model_dump()).json()
    tid = c.post('/api/resume/documents/' + r['id'] + '/tasks', json={'kind':'render','revision':1}).json()['id']
    with service.connect() as db:
        row = dict(db.execute('SELECT * FROM tasks WHERE id=?', (tid,)).fetchone())
        db.execute("UPDATE tasks SET status='running',lease_token='replacement' WHERE id=?", (tid,))
    row['lease_token'] = 'old-worker'
    def fake_render(doc, path):
        path.write_bytes(b'pdf')
        path.with_suffix('.png').write_bytes(b'png')
        return {'pages':1,'overflow':False}
    monkeypatch.setattr(worker, 'render', fake_render)
    worker.process(row)
    with service.connect() as db:
        assert db.execute('SELECT status FROM tasks WHERE id=?', (tid,)).fetchone()['status'] == 'running'
        assert not db.execute('SELECT * FROM artifacts WHERE task_id=?', (tid,)).fetchone()


def test_import_requires_consent_and_key_and_does_not_save(doc, monkeypatch):
    c = client()
    before = c.get('/api/resume/documents').json()
    with pymupdf.open() as pdf:
        page = pdf.new_page()
        page.insert_text((40,40), 'Alex Chen built 3 Python APIs and wrote automated tests.')
        data = pdf.tobytes()
    files = {'file': ('test.pdf', data, 'application/pdf')}
    assert c.post('/api/resume/import', files=files).status_code == 403
    for name in ('RESUME_OPENAI_API_KEY','OPENAI_CV_API_KEY','OPENAI_API_KEY'):
        monkeypatch.delenv(name, raising=False)
    assert c.post('/api/resume/import', files=files, headers={'x-ai-consent':'yes'}).status_code == 503
    monkeypatch.setenv('RESUME_OPENAI_API_KEY', 'test-only')
    async def fake_extract(text):
        assert '3 Python APIs' in text
        return doc.base
    monkeypatch.setattr(service, 'extract', fake_extract)
    parsed = c.post('/api/resume/import', files=files, headers={'x-ai-consent':'yes'})
    assert parsed.status_code == 200 and parsed.json()['name'] == 'Alex Chen'
    assert c.get('/api/resume/documents').json() == before
    assert c.post('/api/resume/import', files={'file':('bad.pdf',b'not a PDF')}, headers={'x-ai-consent':'yes'}).status_code == 422


def test_ai_daily_quota_deduplicates_before_charging(doc, monkeypatch):
    monkeypatch.setenv('RESUME_OPENAI_API_KEY','test-only')
    monkeypatch.setattr(service,'AI_DAILY_LIMIT',1)
    c = client()
    r = c.post('/api/resume/documents', json=doc.model_dump()).json()
    route = '/api/resume/documents/' + r['id'] + '/tasks'
    payload = {'kind':'analyze','revision':1,'consent':True}
    first = c.post(route,json=payload)
    assert first.status_code == 200
    assert c.post(route,json=payload).json() == first.json()
    assert c.post(route,json={**payload,'kind':'tailor'}).status_code == 429
    assert c.post(route,json={'kind':'render','revision':1}).status_code == 200


def test_expired_pdf_can_be_regenerated(doc):
    c = client()
    r = c.post('/api/resume/documents', json=doc.model_dump()).json()
    route = '/api/resume/documents/' + r['id'] + '/tasks'
    payload = {'kind':'render','revision':1}
    tid = c.post(route,json=payload).json()['id']
    with service.connect() as db:
        db.execute("UPDATE tasks SET status='succeeded' WHERE id=?", (tid,))
        db.execute("INSERT INTO artifacts VALUES(?,'pdf',?,0)", (tid,b'expired'))
    assert c.get('/api/resume/tasks/' + tid + '/file/pdf').status_code == 410
    assert c.post(route,json=payload).json()['id'] != tid


def test_cjk_and_long_unbroken_text_are_not_clipped(doc,tmp_path):
    doc.resume.name = '王小明'
    doc.resume.summary = '設計資料庫並實作完整測試。' * 300 + 'FINAL_CJK_MARKER'
    output = tmp_path/'cjk.pdf'
    result = engine.render(doc,output)
    with pymupdf.open(output) as pdf:
        text = ''.join(p.get_text() for p in pdf)
        assert '王小明' in text and 'FINAL_CJK_MARKER' in text
        assert result['pages'] > 1
        assert all(block[3] <= p.rect.height - 40 for p in pdf for block in p.get_text('blocks'))
    doc.resume.summary = 'A' * 12000 + 'FINAL_TOKEN_MARKER'
    engine.render(doc,output)
    with pymupdf.open(output) as pdf:
        text = ''.join(p.get_text() for p in pdf).replace('\n','')
        assert 'FINAL_TOKEN_MARKER' in text
        assert all(block[3] <= p.rect.height - 40 for p in pdf for block in p.get_text('blocks'))

@pytest.mark.parametrize('theme', ['engineeringresumes', 'classic', 'engineeringclassic', 'moderncv', 'sb2nov'])
def test_layout_theme_pdf_preserves_content(doc, tmp_path, theme):
    from models import Layout
    doc.theme = theme
    doc.layout = Layout(header_alignment='right', margins='wide')
    output = tmp_path / f'{theme}.pdf'
    engine.render(doc, output)
    with pymupdf.open(output) as pdf:
        text = ''.join(page.get_text() for page in pdf)
        assert 'Alex Chen' in text and 'Built 3 Python APIs.' in text
        name = pymupdf.Rect()
        for part in pdf[0].search_for('Alex Chen'):
            name |= part
        assert name.x0 > pdf[0].rect.width / 2
        assert abs(name.x1 - (pdf[0].rect.width - 24 * 72 / 25.4)) < 3

@pytest.mark.parametrize('margins,mm', [('narrow',12), ('normal',17.78), ('wide',24)])
def test_layout_margin_and_persistence(doc, tmp_path, margins, mm):
    from models import Layout
    doc.layout = Layout(header_alignment='left', margins=margins)
    c = client()
    created = c.post('/api/resume/documents', json=doc.model_dump()).json()
    assert c.get('/api/resume/documents/' + created['id']).json()['document']['layout'] == doc.layout.model_dump()
    output = tmp_path / f'{margins}.pdf'
    engine.render(doc, output)
    with pymupdf.open(output) as pdf:
        name = pdf[0].search_for('Alex Chen')[0]
        assert abs(name.x0 - mm * 72 / 25.4) < 2


def test_custom_order_survives_save_and_pdf(doc, tmp_path):
    doc.resume.summary = 'Summary marker'
    doc.resume.skills = 'Skills marker'
    doc.resume.entries[0].bullets = [
        Bullet(id='second', text='Second bullet first', source='Second bullet first'),
        Bullet(id='first', text='First bullet second', source='First bullet second'),
    ]
    doc.section_order = ['skills', 'Projects', 'summary', 'contact', 'Education', 'Experience']
    c = client()
    created = c.post('/api/resume/documents', json=doc.model_dump()).json()
    saved = c.get('/api/resume/documents/' + created['id']).json()['document']
    assert saved['section_order'] == doc.section_order
    from engine import render
    output = tmp_path / 'ordered.pdf'
    render(Document.model_validate(saved), output)
    import pymupdf
    with pymupdf.open(output) as pdf:
        text = ''.join(page.get_text() for page in pdf)
    markers = ['Skills marker', 'API project', 'Second bullet first', 'First bullet second', 'Summary marker', doc.resume.name]
    positions = [text.index(marker) for marker in markers]
    assert positions == sorted(positions)


def assessment_fixture():
    return {**{key: {'score': 18, 'reason': 'Evidence from the submitted resume.'} for key in ['relevance', 'evidence', 'clarity', 'completeness']}, 'improvements': ['Clarify the supported contribution.']}

def test_full_rewrite_scores_current_resume_and_keeps_source(doc, monkeypatch):
    doc.single_content = True
    doc.resume.entries[0].bullets[0].text = 'Built 4 Python APIs.'
    calls = []
    async def fake(prompt, payload):
        calls.append((prompt, payload))
        if 'Evaluate the ORIGINAL' in prompt: return assessment_fixture()
        if 'Audit every' in prompt: return {'unsupported_ids': []}
        return {'bullets': [{'id': 'b1', 'text': 'Developed 4 Python APIs.'}], 'order': ['e1'], 'notes': []}
    monkeypatch.setattr(engine, 'ask', fake)
    result = asyncio.run(engine.tailor(doc))
    assert len(calls) == 3
    assert calls[-1][1]['resume']['entries'][0]['bullets'][0]['text'] == 'Built 4 Python APIs.'
    assert doc.resume.entries[0].bullets[0].text == 'Built 4 Python APIs.'
    assert result.review_assessment.relevance.score == 18
    assert result.review_assessment.job_title == doc.job.title
    assert result.review_assessment.generated_at
    c = client()
    created = c.post('/api/resume/documents', json=result.model_dump()).json()
    restored = c.get('/api/resume/documents/' + created['id']).json()['document']
    assert restored['review_assessment'] == result.review_assessment.model_dump()

@pytest.mark.parametrize('score', [26, -1, '20', 1.5])
def test_rewrite_rejects_invalid_assessment(doc, monkeypatch, score):
    async def fake(prompt, payload):
        if 'Evaluate the ORIGINAL' in prompt:
            value = assessment_fixture(); value['clarity']['score'] = score; return value
        if 'Audit every' in prompt: return {'unsupported_ids': []}
        return {'bullets': [], 'order': ['e1'], 'notes': []}
    monkeypatch.setattr(engine, 'ask', fake)
    with pytest.raises(ValueError): asyncio.run(engine.tailor(doc))


@pytest.mark.parametrize('order', [None, [], 'e1', ['b1'], ['e1', 'e1'], [{'id': 'e1'}], ['e1', 'unknown']])
def test_tailor_invalid_order_preserves_entries_and_finishes_scoring(doc, monkeypatch, order):
    async def fake(prompt, payload):
        if 'Evaluate the ORIGINAL' in prompt: return assessment_fixture()
        if 'Audit every' in prompt: return {'unsupported_ids': []}
        return {'bullets': [{'id': 'b1', 'text': 'Developed 3 Python APIs.'}], 'order': order, 'notes': []}
    monkeypatch.setattr(engine, 'ask', fake)
    result = asyncio.run(engine.tailor(doc))
    assert [e.id for e in result.resume.entries] == [e.id for e in doc.base.entries]
    assert [e.included for e in result.resume.entries] == [e.included for e in doc.base.entries]
    assert result.resume.entries[0].bullets[0].text == 'Developed 3 Python APIs.'
    assert result.review_assessment is not None
    assert any('排序' in note for note in result.notes)


def test_tailor_invalid_order_keeps_excluded_entries(doc, monkeypatch):
    extra = doc.base.entries[0].model_copy(deep=True)
    extra.id = 'e2'; extra.included = False; extra.bullets[0].id = 'b2'
    doc.base.entries.append(extra)
    async def fake(prompt, payload):
        if 'Evaluate the ORIGINAL' in prompt: return assessment_fixture()
        if 'Audit every' in prompt: return {'unsupported_ids': []}
        return {'bullets': [], 'notes': []}
    monkeypatch.setattr(engine, 'ask', fake)
    result = asyncio.run(engine.tailor(doc))
    assert [(e.id, e.included) for e in result.resume.entries] == [('e1', True), ('e2', False)]
    assert result.review_assessment


def test_tailor_valid_order_still_applies(doc, monkeypatch):
    extra = doc.base.entries[0].model_copy(deep=True)
    extra.id = 'e2'; extra.bullets[0].id = 'b2'
    doc.base.entries.append(extra)
    async def fake(prompt, payload):
        if 'Evaluate the ORIGINAL' in prompt: return assessment_fixture()
        if 'Audit every' in prompt: return {'unsupported_ids': []}
        return {'bullets': [], 'order': ['e2', 'e1'], 'notes': []}
    monkeypatch.setattr(engine, 'ask', fake)
    result = asyncio.run(engine.tailor(doc))
    assert [e.id for e in result.resume.entries] == ['e2', 'e1']
    assert not any('排序' in note for note in result.notes)


def test_tailor_partial_order_never_excludes_experience(doc, monkeypatch):
    for idx, included in [(2, True), (3, False)]:
        extra = doc.base.entries[0].model_copy(deep=True)
        extra.id = f'e{idx}'; extra.included = included
        extra.bullets[0].id = f'b{idx}'
        doc.base.entries.append(extra)
    async def fake(prompt, payload):
        if 'Evaluate the ORIGINAL' in prompt: return assessment_fixture()
        if 'Audit every' in prompt: return {'unsupported_ids': []}
        return {'bullets': [], 'order': ['e2'], 'notes': []}
    monkeypatch.setattr(engine, 'ask', fake)
    result = asyncio.run(engine.tailor(doc))
    assert [(e.id, e.included) for e in result.resume.entries] == [('e2', True), ('e1', True), ('e3', False)]


@pytest.mark.parametrize('original, rejected', [('Built Python APIs.', False), ('Built 3 Python APIs.', True)])
def test_tailor_metric_placeholder_preserves_verified_numbers(doc, monkeypatch, original, rejected):
    doc.base.entries[0].bullets[0].text = original
    async def fake(prompt, payload):
        if 'Evaluate the ORIGINAL' in prompt: return assessment_fixture()
        if 'Audit every' in prompt: return {'unsupported_ids': []}
        return {'bullets': [{'id': 'b1', 'text': 'Built [數字] Python APIs.'}], 'order': ['e1'], 'notes': []}
    monkeypatch.setattr(engine, 'ask', fake)
    result = asyncio.run(engine.tailor(doc))
    bullet = result.resume.entries[0].bullets[0]
    assert bullet.text == (original if rejected else 'Built [NUMBER] Python APIs.')
    if not rejected:
        assert '真實數據' in bullet.reason
    assert result.review_assessment

def test_rewrite_and_audit_share_entry_context(doc, monkeypatch):
    context = doc.base.entries[0].model_copy(deep=True)
    context.bullets.append(Bullet(id='b2',text='Used PostgreSQL for this project.',source='Used PostgreSQL for this project.'))
    doc.base.entries[0].bullets[0].text = 'Wrote automated API tests.'
    context.bullets[0].text = 'Wrote automated API tests.'
    calls=[]
    async def fake(prompt,payload):
        calls.append((prompt,payload))
        if 'Audit every' in prompt: return {'unsupported_ids':[]}
        return {'bullets':[{'id':'b1','text':'Wrote [數字] automated API tests for the PostgreSQL project.'}],'order':['e1']}
    monkeypatch.setattr(engine,'ask',fake)
    result=asyncio.run(engine.tailor(doc,preserve_order=True,entry_context=[context]))
    assert calls[0][1]['entry_context'][0] == calls[1][1][0]['entry_context']
    assert len(calls[0][1]['resume']['entries'][0]['bullets']) == 1
    assert calls[1][1][0]['entry_context']['bullets'][1]['text'] == 'Used PostgreSQL for this project.'
    assert '[NUMBER]' in result.resume.entries[0].bullets[0].text
    assert len(result.resume.entries[0].bullets) == 1

def test_blank_source_cannot_be_filled_by_ai(doc, monkeypatch):
    doc.base.entries[0].bullets[0].text=''
    async def fake(prompt,payload):
        if 'Audit every' in prompt:
            assert payload == []
            return {'unsupported_ids':[]}
        return {'bullets':[{'id':'b1','text':'Invented achievement'}],'order':['e1']}
    monkeypatch.setattr(engine,'ask',fake)
    result=asyncio.run(engine.tailor(doc,preserve_order=True))
    assert result.resume.entries[0].bullets[0].text == ''
