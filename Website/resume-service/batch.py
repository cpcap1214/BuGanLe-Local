"""Batch orchestration on the existing durable document/task store; no schema change."""
import hashlib
import io
import json
import re
import time
import uuid
import zipfile
from fastapi import HTTPException, Request
from fastapi.responses import Response
from models import BatchRequest, Document
from engine import MODEL, RENDER_VERSION
from store import connect, lock_owner, pipeline
import credits
from job_sets import get_set
from worker import notify
from starlette.concurrency import run_in_threadpool


def records(db, uid, bid):
    # LIKE narrows the read to this batch's documents in both SQLite and PostgreSQL
    # (bodies are compact pydantic JSON); the parsed check below stays authoritative.
    pattern = '%"batch_id":"' + re.sub(r'([%_\\])', r'\\\1', bid) + '"%'
    return [dict(r) for r in db.execute("SELECT * FROM documents WHERE owner=? AND body LIKE ? ESCAPE '\\' ORDER BY updated,id", (uid, pattern))
            if json.loads(r['body']).get('batch_id') == bid]


def prepared(db, uid, rows, kinds=('pdf', 'png')):
    """Succeeded render task per document at its current revision whose artifacts of
    every given kind are unexpired, in two queries for the whole batch instead of two
    per document. The render endpoint reuses a task only when both PDF and PNG exist."""
    if not rows:
        return {}
    revisions = {r['id']: r['revision'] for r in rows}
    marks = ','.join('?' * len(revisions))
    tasks = {}
    for task in db.execute(f"SELECT id,document_id,revision,result FROM tasks WHERE owner=? AND kind='render' AND status='succeeded' AND document_id IN ({marks}) ORDER BY created DESC",
                           (uid, *revisions)):
        if task['revision'] == revisions[task['document_id']]:
            tasks.setdefault(task['document_id'], task)
    if not tasks:
        return {}
    ids = [t['id'] for t in tasks.values()]
    complete = {r['task_id'] for r in db.execute(f"SELECT task_id FROM artifacts WHERE task_id IN ({','.join('?' * len(ids))}) AND kind IN ({','.join('?' * len(kinds))}) AND expires > ? GROUP BY task_id HAVING COUNT(*) = ?",
                                                (*ids, *kinds, time.time(), len(kinds)))}
    return {did: task for did, task in tasks.items() if task['id'] in complete}


def install(service):
    app = service.app

    @app.post('/api/resume/batches')
    async def create_batch(payload: BatchRequest, request: Request):
        uid = await service.owner(request)
        if not payload.consent:
            raise HTTPException(403, '請先同意 AI 處理。')
        if not service.ai_key():
            raise HTTPException(503, 'AI 暫時無法使用。')
        paid = await credits.tier(request, service.SUPABASE_URL, service.SUPABASE_KEY)
        bid = str(payload.request_id)
        def work():
            with connect() as db:
                lock_owner(db, uid)
                # Every limit, plus the idempotency check, in one round trip. The LIKE
                # matches this batch's compact JSON ID; records() re-checks it parsed.
                counts = db.execute(
                    "SELECT (SELECT COUNT(*) FROM documents WHERE owner=? AND body LIKE ?) AS existing,"
                    " (SELECT COUNT(*) FROM documents WHERE owner=?) AS documents,"
                    " (SELECT COUNT(*) FROM tasks WHERE owner=? AND status IN ('queued','running') AND kind<>'render') AS mine,"
                    " (SELECT COUNT(*) FROM tasks WHERE status IN ('queued','running')) AS active,"
                    " (SELECT COUNT(*) FROM ai_usage WHERE owner=? AND created > ?) AS ai_used",
                    (uid, '%"batch_id":"' + bid + '"%', uid, uid, uid, time.time() - 86400)).fetchone()
                if counts['existing'] and records(db, uid, bid):
                    return {'id': bid}
                if payload.job_set_key:
                    _, collection = get_set(db, uid, payload.job_set_key)
                    stored = {job.id: job for job in collection.jobs}
                    if any(job.id not in stored for job in payload.jobs):
                        raise HTTPException(409, '所選職缺已不在 Set 中，請重新載入。')
                    payload.jobs = [stored[job.id] for job in payload.jobs]
                    if any(len(job.description.strip()) < 40 for job in payload.jobs):
                        raise HTTPException(422, 'Set 中有職缺說明不足，請移除後重新加入。')
                    if payload.document_id != collection.document_id or payload.uploaded != collection.uploaded:
                        raise HTTPException(409, 'Set 的原始履歷已更新，請重新選擇。')
                if payload.document_id:
                    row = service.document(db, payload.document_id, uid)
                    if row['revision'] != payload.revision:
                        raise HTTPException(409, '原始履歷已更新，請重新選取。')
                    source = Document.model_validate_json(row['body'])
                else:
                    source = payload.uploaded.model_copy(deep=True)
                # Recover legacy base-only documents, preserving edited content.
                if not source.single_content and not (source.resume.entries or source.resume.name or source.resume.skills or source.resume.summary):
                    source.resume = source.base.model_copy(deep=True)
                if not source.resume.entries:
                    raise HTTPException(422, '請先確認履歷中至少有一筆經歷。')
                n = len(payload.jobs)
                if counts['documents'] + n > service.DOCUMENT_LIMIT:
                    raise HTTPException(429, '履歷空間不足，請先整理文件或減少職缺。')
                # PDFs being prepared for an earlier batch do not block the next one.
                if counts['mine']:
                    raise HTTPException(429, '請等待目前的產生工作完成再建立批次。')
                if counts['active'] + n > 500:
                    raise HTTPException(429, '目前使用人數較多，請稍後再試。')
                status = credits.balance(db, uid, paid)['full']
                ids = [(str(uuid.uuid4()), str(uuid.uuid4())) for _ in payload.jobs]
                documents, tasks = [], []
                for job, (tid, did) in zip(payload.jobs, ids):
                    doc = source.model_copy(deep=True)
                    doc.job_set_key = payload.job_set_key
                    doc.batch_pending = True
                    doc.batch_id, doc.batch_status, doc.batch_error = bid, 'queued', ''
                    doc.title = f'{job.company} · {job.title}'[:300]
                    doc.job, doc.single_content, doc.demo = job, True, False
                    doc.base = doc.resume.model_copy(deep=True)
                    doc.review_original = doc.base.model_copy(deep=True)
                    doc.fit_review = doc.review_assessment = doc.review_resume = None
                    doc.review_decisions, doc.questions, doc.notes = {}, [], []
                    body = doc.model_dump_json()
                    documents += [did, uid, body]
                    cache = hashlib.sha256((body + MODEL + RENDER_VERSION).encode()).hexdigest()
                    tasks += [tid, uid, did, cache, body]
                # All reservations and writes commit together, or none do: one statement
                # per table, sent as one pipelined round trip.
                with pipeline(db):
                    service.consume_ai(db, uid, n, used=counts['ai_used'])
                    credits.reserve_many(db, uid, 'full', paid, [tid for tid, _ in ids], status=status)
                    db.execute('INSERT INTO documents(id,owner,revision,body) VALUES' + ','.join(['(?,?,1,?)'] * n), tuple(documents))
                    db.execute("INSERT INTO tasks(id,owner,document_id,revision,kind,status,cache_key,snapshot) VALUES" + ','.join(["(?,?,?,1,'tailor','queued',?,?)"] * n), tuple(tasks))
            notify('tailor')
            return {'id': bid}
        return await run_in_threadpool(work)

    @app.get('/api/resume/batches')
    async def batches(request: Request):
        uid = await service.owner(request)
        def work():
            with connect(autocommit=True) as db:
                rows = db.execute('SELECT id,revision,body FROM documents WHERE owner=? ORDER BY updated DESC,id', (uid,)).fetchall()
                # Latest tailor task per document in one query instead of one per document.
                latest = {}
                for task in db.execute("SELECT document_id,status,error FROM tasks WHERE owner=? AND kind='tailor' ORDER BY created DESC,id DESC", (uid,)):
                    latest.setdefault(task['document_id'], task)
            groups = {}
            set_keys = {}
            for row in rows:
                doc = json.loads(row['body'])
                bid = doc.get('batch_id')
                if not bid:
                    continue
                set_keys[bid] = doc.get('job_set_key', '')
                task = latest.get(row['id'])
                status = doc.get('batch_status', '')
                if status == 'queued' and task and task['status'] in ('queued', 'running'):
                    status = task['status']
                groups.setdefault(bid, []).append({'id': row['id'], 'revision': row['revision'], 'title': doc['title'], 'job_id': doc['job'].get('id', ''), 'status': status, 'error': (task['error'] if task else None) or doc.get('batch_error', '')})
            return [{'id': bid, 'set_key': set_keys[bid], 'items': items} for bid, items in groups.items()]
        return await run_in_threadpool(work)

    @app.post('/api/resume/batches/{bid}/export')
    async def export_batch(bid: str, request: Request):
        uid = await service.owner(request)
        def work():
            with connect(autocommit=True) as db:
                rows = records(db, uid, bid)
                if not rows:
                    raise HTTPException(404, '找不到批次。')
                if any(json.loads(r['body']).get('batch_status') == 'queued' for r in rows):
                    raise HTTPException(409, '請等待批次完成後下載。')
                done = [r for r in rows if json.loads(r['body']).get('batch_status') == 'succeeded']
                # PDFs the worker already prepared need no render request: report them
                # (with their page counts) so the client only renders what is missing.
                ready = {did: json.loads(task['result']) if task['result'] else {} for did, task in prepared(db, uid, done).items()}
            # Missing PDFs go through the normal quota and cache checks.
            return [{'id': r['id'], 'revision': r['revision'], 'ready': r['id'] in ready,
                     'pages': ready.get(r['id'], {}).get('pages'), 'overflow': bool(ready.get(r['id'], {}).get('overflow'))} for r in done]
        return await run_in_threadpool(work)

    @app.get('/api/resume/batches/{bid}/zip')
    async def download_batch(bid: str, request: Request):
        uid = await service.owner(request)
        def work():
            output = io.BytesIO()
            with connect(autocommit=True) as db, zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as archive:
                rows = records(db, uid, bid)
                if not rows:
                    raise HTTPException(404, '找不到批次。')
                done = [(row, json.loads(row['body'])) for row in rows]
                done = [(row, doc) for row, doc in done if doc.get('batch_status') == 'succeeded']
                tasks = prepared(db, uid, [row for row, _ in done], kinds=('pdf',))
                if len(tasks) < len(done):
                    raise HTTPException(409, '部分 PDF 尚未完成或已過期，請重新下載。')
                ids = [tasks[row['id']]['id'] for row, _ in done]
                bodies = {r['task_id']: r['body'] for r in db.execute(f"SELECT task_id,body FROM artifacts WHERE kind='pdf' AND task_id IN ({','.join('?' * len(ids))})", tuple(ids))} if ids else {}
                count = 0
                for row, doc in done:
                    body = bodies.get(tasks[row['id']]['id'])
                    if body is None:
                        raise HTTPException(409, '部分 PDF 尚未完成或已過期，請重新下載。')
                    count += 1
                    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]', '-', doc['title'])[:120]
                    archive.writestr(f'{count:02d}-{name}.pdf', bytes(body))
                if not count:
                    raise HTTPException(409, '尚無完成的履歷。')
            return Response(output.getvalue(), media_type='application/zip', headers={'Content-Disposition': 'attachment; filename="resumes.zip"'})
        return await run_in_threadpool(work)
