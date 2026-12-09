"""Authenticated resume API. Local previews require a private loopback proxy."""
import asyncio
import base64
import hashlib
import json
import logging
import os
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone
from contextlib import asynccontextmanager
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from fastapi import FastAPI, Request, Response, HTTPException, UploadFile, File, Query
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from starlette.middleware.gzip import DEFAULT_EXCLUDED_CONTENT_TYPES
import pymupdf as fitz
import httpx
from models import Document, Save, TaskRequest, RewriteRequest, FitRequest
from engine import tailor, extract, check_fit, MODEL, RENDER_VERSION
import engine
from store import ROOT, DB, MODE, connect, initialize, lock_owner
from worker import run as run_worker, notify as notify_worker
from starlette.concurrency import run_in_threadpool
from engine import task_cache_key
from settings import ai_key
from pydantic import ValidationError
import credits
from limits import RequestBodyLimit, MAX_BODY_BYTES

SECRET_FILE = ROOT / 'proxy-key'
if not SECRET_FILE.exists():
    SECRET_FILE.write_text(secrets.token_urlsafe(32))
    SECRET_FILE.chmod(0o600)
SECRET = SECRET_FILE.read_text().strip()
POOL = ThreadPoolExecutor(max_workers=2)
SUPABASE_URL = os.environ.get('SUPABASE_URL', 'https://sbqsuwtakuotkaeklxht.supabase.co').rstrip('/')
SUPABASE_KEY = os.environ.get('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_spQmVNVxNw9BJ9Tnpj6aPw_G_9NM0hA')
ORIGINS = [v.strip() for v in os.environ.get('RESUME_ALLOWED_ORIGINS', '').split(',') if v.strip()]
LOCAL_PROXY = os.environ.get('RESUME_LOCAL_PROXY') == '1'
LOOPBACK_ORIGINS = {'http://localhost:3100', 'http://127.0.0.1:3100'}
AI_DAILY_LIMIT = int(os.environ.get('RESUME_AI_DAILY_LIMIT', '40'))
DOCUMENT_LIMIT = int(os.environ.get('RESUME_DOCUMENT_LIMIT', '50'))
PDF_DAILY_LIMIT = int(os.environ.get('RESUME_PDF_DAILY_LIMIT', '100'))
if MODE == 'production' and (not ORIGINS or any(not o.startswith('https://') for o in ORIGINS)):
    raise RuntimeError('Production requires explicit HTTPS RESUME_ALLOWED_ORIGINS')
initialize()

@asynccontextmanager
async def lifespan(app):
    stop = threading.Event()
    if os.environ.get('RESUME_RUN_WORKER', '1') == '1':
        # Queue timing and AI call latency go to stdout (no CV text, prompts or replies).
        perf = logging.getLogger('resume.perf')
        if not perf.handlers:
            handler = logging.StreamHandler()
            handler.setFormatter(logging.Formatter('%(asctime)s %(name)s %(levelname)s %(message)s'))
            perf.addHandler(handler)
            perf.setLevel(logging.INFO)
            perf.propagate = False
        threading.Thread(target=run_worker, args=(stop,), name='resume-worker', daemon=True).start()
    yield
    stop.set()
    # In-flight jobs keep their durable lease and can be retried after expiration.

app = FastAPI(docs_url=None, redoc_url=None, lifespan=lifespan)
app.add_middleware(RequestBodyLimit)
# Document listings carry every resume body; JSON compresses roughly tenfold.
app.add_middleware(GZipMiddleware, minimum_size=2048, compresslevel=5,
                   exclude_content_types=(*DEFAULT_EXCLUDED_CONTENT_TYPES, 'application/pdf'))
@app.middleware('http')
async def guard(request, call_next):
    if os.environ.get('BUGANLE_LOCAL') == '1':
        if request.url.path != '/api/resume/health':
            from app.main import user
            try: request.state.resume_owner = 'user:' + str(user(request)['user_id'])
            except HTTPException as error: return JSONResponse({'detail':error.detail},status_code=error.status_code)
        return await call_next(request)
    trusted_proxy = (
        LOCAL_PROXY and request.client and request.client.host in ('127.0.0.1', '::1')
        and request.url.hostname in ('localhost', '127.0.0.1', '::1')
        and secrets.compare_digest(request.headers.get('x-resume-preview-key', ''), SECRET)
    )
    if LOCAL_PROXY and not trusted_proxy:
        return Response(status_code=403)
    if MODE == 'local' and not secrets.compare_digest(request.headers.get('x-resume-preview-key', ''), SECRET):
        return Response(status_code=403)
    if (MODE == 'production' and request.headers.get('origin') and request.headers['origin'] not in ORIGINS
            and not (trusted_proxy and request.headers['origin'] in LOOPBACK_ORIGINS)):
        return Response(status_code=403)
    try:
        length = int(request.headers.get('content-length', '0'))
    except ValueError:
        return Response(status_code=400)
    if length > MAX_BODY_BYTES:
        return Response(status_code=413)
    if MODE == 'production' and request.method != 'OPTIONS' and request.url.path != '/api/resume/health':
        try:
            request.state.resume_owner = await owner(request)
        except HTTPException as error:
            return JSONResponse({'detail': error.detail}, status_code=error.status_code, headers={'Cache-Control': 'no-store'})
    response = await call_next(request)
    response.headers['Cache-Control'] = 'no-store'
    response.headers['X-Content-Type-Options'] = 'nosniff'
    return response

# Verified access tokens, keyed by hash, for a short time. Opening a resume page sends
# several requests at once; each used to make its own Supabase Auth round trip.
AUTH_CACHE_SECONDS = float(os.environ.get('RESUME_AUTH_CACHE_SECONDS', '60'))
_verified_tokens: dict[str, tuple[str, float]] = {}

def _token_seconds_left(token):
    """Remaining lifetime from the JWT's own exp claim; never extends a token."""
    try:
        payload = token.split('.')[1]
        exp = json.loads(base64.urlsafe_b64decode(payload + '=' * (-len(payload) % 4)))['exp']
        return float(exp) - time.time()
    except (IndexError, ValueError, KeyError, TypeError):
        return AUTH_CACHE_SECONDS

def _remember_token(key, uid, token):
    now = time.monotonic()
    ttl = min(AUTH_CACHE_SECONDS, _token_seconds_left(token))
    if ttl <= 0:
        return
    if len(_verified_tokens) >= 2000:
        for stale in [k for k, (_, until) in _verified_tokens.items() if until <= now]:
            del _verified_tokens[stale]
        if len(_verified_tokens) >= 2000:
            _verified_tokens.clear()
    _verified_tokens[key] = (uid, now + ttl)

async def owner(request):
    if hasattr(request.state, 'resume_owner'):
        return request.state.resume_owner
    auth = request.headers.get('authorization', '')
    if auth:
        if not auth.startswith('Bearer '):
            raise HTTPException(401, '請重新登入。')
        key = hashlib.sha256(auth.encode()).hexdigest()
        cached = _verified_tokens.get(key)
        if cached and cached[1] > time.monotonic():
            uid = cached[0]
            return uid if MODE == 'production' else 'user:' + uid
        try:
            async with httpx.AsyncClient(timeout=15) as c:
                r = await c.get(SUPABASE_URL + '/auth/v1/user', headers={'Authorization': auth, 'apikey': SUPABASE_KEY})
        except httpx.HTTPError:
            raise HTTPException(503, '暫時無法驗證登入，請稍後重試。') from None
        if r.status_code != 200:
            raise HTTPException(401 if r.status_code < 500 else 503, '登入驗證暫時無法完成，請重新登入或稍後重試。')
        try:
            uid = str(uuid.UUID(r.json()['id']))
        except (ValueError, KeyError, TypeError):
            raise HTTPException(401, '登入回應無效，請重新登入。') from None
        _remember_token(key, uid, auth.removeprefix('Bearer '))
        return uid if MODE == 'production' else 'user:' + uid
    if MODE == 'production':
        raise HTTPException(401, '請先登入以使用履歷功能。')
    token = request.cookies.get('resume_preview')
    if not token or len(token) != 64:
        raise HTTPException(401, '請重新整理以建立本機預覽工作階段。')
    return 'local:' + hashlib.sha256(token.encode()).hexdigest()

@app.get('/api/resume/health')
async def health(request: Request, response: Response):
    if MODE == 'local' and not request.cookies.get('resume_preview'):
        response.set_cookie('resume_preview', secrets.token_hex(32), httponly=True, samesite='strict', max_age=60*60*24*30, path='/api/resume')
    return {'mode': 'authenticated-local' if os.environ.get('BUGANLE_LOCAL') == '1' else MODE, 'storage': 'postgresql' if MODE == 'production' else 'sqlite', 'ai': bool(ai_key()), 'model': MODEL, 'renderer': RENDER_VERSION}

def document(db, did, uid):
    row = db.execute('SELECT * FROM documents WHERE id=? AND owner=?', (did, uid)).fetchone()
    if not row:
        raise HTTPException(404, '找不到履歷。')
    return row

@app.get('/api/resume/documents')
async def listing(request: Request, sources: bool = False, include: str | None = Query(default=None, max_length=64)):
    """sources=1 leaves out batch outputs (all but `include`), so the batch page does
    not download every generated resume just to list the source resumes."""
    uid = await owner(request)
    def work():
        sql, params = 'SELECT * FROM documents WHERE owner=?', [uid]
        if sources:
            # Bodies are compact pydantic JSON that always carries batch_id; the parsed
            # check below stays authoritative.
            sql += ' AND (body LIKE ? OR body NOT LIKE ? OR id=?)'
            params += ['%"batch_id":""%', '%"batch_id":%', include or '']
        with connect(autocommit=True) as db:
            rows = [{'id': r['id'], 'revision': r['revision'], 'updated': r['updated'], 'document': json.loads(r['body'])}
                    for r in db.execute(sql + ' ORDER BY updated DESC', tuple(params))]
        if sources:
            rows = [r for r in rows if not r['document'].get('batch_id') or r['id'] == include]
        return rows
    return await run_in_threadpool(work)

@app.post('/api/resume/documents')
async def create(payload: Document, request: Request, request_id: uuid.UUID | None = None):
    uid, did = await owner(request), str(request_id or uuid.uuid4())
    body = payload.model_dump_json()
    if len(body.encode()) > 2_000_000:
        raise HTTPException(422, '履歷內容過長，請分成多份文件。')
    def work():
        with connect() as db:
            lock_owner(db, uid)
            if request_id:
                existing = db.execute('SELECT * FROM documents WHERE id=? AND owner=?', (did, uid)).fetchone()
                if existing:
                    return {'id': did, 'revision': existing['revision'], 'document': json.loads(existing['body']), 'updated': existing['updated']}
            if db.execute('SELECT COUNT(*) AS count FROM documents WHERE owner=?', (uid,)).fetchone()['count'] >= DOCUMENT_LIMIT:
                raise HTTPException(429, '履歷數量已達上限，請先刪除不需要的文件。')
            created = db.execute('INSERT INTO documents(id,owner,revision,body) VALUES(?,?,1,?) RETURNING updated', (did, uid, body)).fetchone()
        return {'id': did, 'revision': 1, 'document': payload, 'updated': created['updated']}
    return await run_in_threadpool(work)

@app.get('/api/resume/documents/index')
async def document_index(request: Request):
    """Small authenticated revision index for cross-device refreshes."""
    uid = await owner(request)
    def work():
        with connect(autocommit=True) as db:
            return [dict(row) for row in db.execute(
                'SELECT id,revision,updated FROM documents WHERE owner=? ORDER BY updated DESC,id', (uid,))]
    return await run_in_threadpool(work)

@app.get('/api/resume/documents/{did}')
async def get(did: str, request: Request):
    uid = await owner(request)
    def work():
        with connect(autocommit=True) as db:
            row = document(db, did, uid)
            return {'id': did, 'revision': row['revision'], 'updated': row['updated'], 'document': json.loads(row['body'])}
    return await run_in_threadpool(work)

@app.put('/api/resume/documents/{did}')
async def save(did: str, payload: Save, request: Request):
    uid, body = await owner(request), payload.document.model_dump_json()
    if len(body.encode()) > 2_000_000:
        raise HTTPException(422, '履歷內容過長，請分成多份文件。')
    def work():
        with connect() as db:
            lock_owner(db, uid)
            row = document(db, did, uid)
            if row['revision'] != payload.revision:
                raise HTTPException(409, '這份履歷已在其他裝置更新；目前修改仍保留，請選擇要保留的版本。')
            # A retry or client serialization difference is not an edit. Keep the
            # concurrency counter and timestamp stable when content is unchanged.
            if Document.model_validate_json(row['body']) == payload.document:
                return {'id': did, 'revision': row['revision'], 'document': payload.document, 'updated': row['updated']}
            revision = payload.revision + 1
            changed = db.execute('UPDATE documents SET revision=?,body=?,updated=CURRENT_TIMESTAMP WHERE id=? AND owner=? AND revision=? RETURNING updated', (revision, body, did, uid, payload.revision)).fetchone()
            if not changed:
                raise HTTPException(409, '履歷版本已更新，請重新載入。')
        return {'id': did, 'revision': revision, 'document': payload.document, 'updated': changed['updated']}
    return await run_in_threadpool(work)

@app.delete('/api/resume/documents/{did}')
async def delete(did: str, request: Request, revision: int | None = Query(default=None, ge=1)):
    uid = await owner(request)
    def work():
        with connect() as db:
            lock_owner(db, uid)
            current = document(db, did, uid)
            if revision is not None and current['revision'] != revision:
                raise HTTPException(409, '這份履歷剛剛已更新，尚未刪除。請取消後重新確認最新內容。')
            for row in db.execute('SELECT id FROM tasks WHERE document_id=?', (did,)):
                for ext in ('.pdf', '.png'):
                    (ROOT / (row['id'] + ext)).unlink(missing_ok=True)
            db.execute('DELETE FROM artifacts WHERE task_id IN (SELECT id FROM tasks WHERE document_id=?)', (did,))
            db.execute('DELETE FROM tasks WHERE document_id=?', (did,))
            db.execute('DELETE FROM revisions WHERE id=?', (did,))
            db.execute('DELETE FROM documents WHERE id=? AND owner=?', (did, uid))
        return {'ok': True}
    return await run_in_threadpool(work)

def consume_ai(db, uid, n=1, used=None):
    """used: today's count when the caller already read it in a combined query."""
    count = used if used is not None else db.execute('SELECT COUNT(*) AS count FROM ai_usage WHERE owner=? AND created > ?', (uid, time.time() - 86400)).fetchone()['count']
    limit = AI_DAILY_LIMIT
    if MODE == 'local':
        override = db.execute("SELECT amount FROM local_credit_grants WHERE owner=? AND kind='daily_limit'", (uid,)).fetchone()
        if override:
            limit = max(limit, override['amount'])
    if count + n > limit:
        raise HTTPException(429, '今日 AI 使用次數已達上限，仍可編輯與匯出 PDF。')
    now = time.time()
    db.execute('INSERT INTO ai_usage(id,owner,created) VALUES' + ','.join(['(?,?,?)'] * n),
               tuple(value for _ in range(n) for value in (str(uuid.uuid4()), uid, now)))


def reserve_ai(uid):
    with connect() as db:
        lock_owner(db, uid)
        consume_ai(db, uid)

@app.post('/api/resume/documents/{did}/tasks')
async def start_task(did: str, payload: TaskRequest, request: Request):
    uid = await owner(request)
    if payload.kind != 'render' and not payload.consent:
        raise HTTPException(403, '請先同意將履歷與職缺內容傳送給 AI 處理。')
    if payload.kind != 'render' and not ai_key():
        raise HTTPException(503, '尚未設定 AI 金鑰；可先編輯或使用示範履歷。')
    paid = await credits.tier(request, SUPABASE_URL, SUPABASE_KEY) if payload.kind == 'tailor' else False
    def work():
        with connect() as db:
            lock_owner(db, uid)
            row = document(db, did, uid)
            if row['revision'] != payload.revision:
                raise HTTPException(409, '履歷版本已更新，請重新載入。')
            doc = Document.model_validate_json(row['body'])
            if payload.batch and (not doc.batch_id or payload.kind != 'tailor' or doc.batch_status != 'failed'):
                raise HTTPException(422, '只能重試失敗的批次項目。')
            doc.batch_pending = payload.batch
            if payload.kind == 'render' and payload.version == 'base':
                doc.resume = doc.base.model_copy(deep=True)
            if payload.kind != 'render' and doc.single_content:
                doc.base = doc.resume.model_copy(deep=True)
            if payload.kind != 'render' and len(doc.job.description.strip()) < 40:
                raise HTTPException(422, '請補充完整職缺說明後再產生履歷。')
            if payload.kind != 'render' and not doc.base.entries:
                raise HTTPException(422, '請至少新增一筆基本經歷。')
            cache = task_cache_key(doc, payload.kind, payload.version)
            existing = db.execute("SELECT id,status FROM tasks WHERE owner=? AND document_id=? AND revision=? AND kind=? AND cache_key=? AND status IN ('queued','running','succeeded')", (uid, did, payload.revision, payload.kind, cache)).fetchone()
            if existing and payload.kind == 'render' and existing['status'] == 'succeeded':
                valid = db.execute('SELECT COUNT(*) AS count FROM artifacts WHERE task_id=? AND expires > ?', (existing['id'], time.time())).fetchone()['count'] == 2
                legacy = MODE == 'local' and all((ROOT / (existing['id'] + ext)).is_file() for ext in ('.pdf', '.png'))
                if not valid and not legacy:
                    db.execute("UPDATE tasks SET status='failed',error='PDF 已過期，請重新產生。' WHERE id=?", (existing['id'],))
                    existing = None
            if existing:
                return {'id': existing['id']}
            # Renders and AI work are separate pools; PDFs queued for a finished batch must
            # not block an AI request, and vice versa.
            kind_filter = "kind='render'" if payload.kind == 'render' else "kind<>'render'"
            count = db.execute(f"SELECT COUNT(*) AS count FROM tasks WHERE owner=? AND status IN ('queued','running') AND {kind_filter}", (uid,)).fetchone()['count']
            if count >= 3:
                raise HTTPException(429, '請等待目前的產生工作完成。')
            if payload.kind == 'render':
                cutoff = (datetime.now(timezone.utc) - timedelta(days=1)).strftime('%Y-%m-%d %H:%M:%S')
                used = db.execute("SELECT COUNT(*) AS count FROM tasks WHERE owner=? AND kind='render' AND created > ?", (uid, cutoff)).fetchone()['count']
                if used >= PDF_DAILY_LIMIT:
                    raise HTTPException(429, '今日 PDF 匯出次數已達上限，請稍後再試。')
            if db.execute("SELECT COUNT(*) AS count FROM tasks WHERE status IN ('queued','running')").fetchone()['count'] >= 500:
                raise HTTPException(429, '目前使用人數較多，請稍後再試。')
            if payload.kind != 'render':
                consume_ai(db, uid)
            tid = str(uuid.uuid4())
            if payload.kind == 'tailor':
                credits.reserve(db, uid, 'full', paid, tid)
            if payload.batch:
                doc.batch_status, doc.batch_error = 'queued', ''
                db.execute('UPDATE documents SET body=? WHERE id=? AND owner=?', (doc.model_dump_json(), did, uid))
            db.execute("INSERT INTO tasks(id,owner,document_id,revision,kind,status,cache_key,snapshot) VALUES(?,?,?,?,?,'queued',?,?)", (tid, uid, did, payload.revision, payload.kind, cache, doc.model_dump_json()))
        notify_worker(payload.kind)
        return {'id': tid}
    return await run_in_threadpool(work)

@app.get('/api/resume/tasks/{tid}')
async def task(tid: str, request: Request):
    uid = await owner(request)
    def work():
        with connect(autocommit=True) as db:
            row = db.execute('SELECT * FROM tasks WHERE id=? AND owner=?', (tid, uid)).fetchone()
            if not row:
                raise HTTPException(404, '找不到任務。')
            return {**{k: row[k] for k in ('id','document_id','revision','kind','status','error')}, 'result': json.loads(row['result']) if row['result'] else None}
    return await run_in_threadpool(work)

@app.get('/api/resume/tasks/{tid}/file/{kind}')
async def file(tid: str, kind: str, request: Request):
    uid = await owner(request)
    def work():
        if kind not in ('pdf', 'png'):
            raise HTTPException(404)
        # One round trip: ownership check and artifact read together.
        with connect(autocommit=True) as db:
            row = db.execute("SELECT t.id, a.body FROM tasks t LEFT JOIN artifacts a ON a.task_id=t.id AND a.kind=? AND a.expires > ? WHERE t.id=? AND t.owner=? AND t.kind='render' AND t.status='succeeded'",
                             (kind, time.time(), tid, uid)).fetchone()
        if not row:
            raise HTTPException(404)
        artifact = row if row['body'] is not None else None
        if artifact:
            return Response(bytes(artifact['body']), media_type='application/pdf' if kind == 'pdf' else 'image/png')
        # Read pre-upgrade local PDFs; production never reads arbitrary filesystem paths.
        path = ROOT / (tid + '.' + kind)
        if MODE == 'local' and path.is_file():
            return Response(path.read_bytes(), media_type='application/pdf' if kind == 'pdf' else 'image/png')
        raise HTTPException(410, 'PDF 已過期，請重新產生。')
    return await run_in_threadpool(work)

@app.post('/api/resume/import')
async def import_pdf(request: Request, file: UploadFile = File(...), text_only: bool = False):
    uid = await owner(request)
    if request.headers.get('x-ai-consent') != 'yes':
        raise HTTPException(403, '請先同意 AI 處理。')
    if not ai_key():
        raise HTTPException(503, '本機尚未設定 AI 金鑰。請先設定後再匯入 PDF。')
    data = await file.read(10 * 1024 * 1024 + 1)
    if len(data) > 10 * 1024 * 1024 or not data.startswith(b'%PDF-'):
        raise HTTPException(422, '請上傳 10 MB 以內的 PDF。')
    try:
        with fitz.open(stream=data, filetype='pdf') as pdf:
            if pdf.needs_pass:
                raise ValueError('這份 PDF 有密碼保護，請先解除密碼後再匯入。')
            if len(pdf) > 20:
                raise ValueError('請使用 20 頁以內的履歷。')
            text = '\n'.join(p.get_text() for p in pdf)
            if len(text) > 60000:
                raise ValueError('PDF 文字超過 60,000 字元，請縮減內容後再匯入。')
        if len(text.strip()) < 40:
            raise ValueError('PDF 沒有可辨識文字，請使用文字型 PDF 或手動填寫。')
        if text_only:
            return {'text': text}
        reserve_ai(uid)
        return await extract(text)
    except HTTPException:
        raise
    except ValidationError as e:
        # Record only schema locations and error types, never CV text or model output.
        logging.getLogger(__name__).warning('Resume import validation failed: %s',
            [(issue['loc'], issue['type']) for issue in e.errors(include_input=False, include_context=False)])
        raise HTTPException(422, 'AI 已讀取 PDF，但辨識內容的格式不符合履歷欄位規格。請重試。') from None
    except httpx.TimeoutException:
        raise HTTPException(504, 'CV 辨識逾時，請稍後重新上傳。') from None
    except httpx.RequestError:
        raise HTTPException(503, '暫時無法連線至 AI 辨識服務，請稍後重試。') from None
    except Exception as e:
        logging.getLogger(__name__).warning('Resume import failed: %s', type(e).__name__)
        raise HTTPException(422, str(e) if isinstance(e, ValueError) and not isinstance(e, ValidationError) and len(str(e)) < 200 else '無法解析 PDF，請改用手動填寫。') from None

@app.post('/api/resume/documents/{did}/rewrite')
async def rewrite_bullet(did: str, payload: RewriteRequest, request: Request):
    uid = await owner(request)
    if not payload.consent:
        raise HTTPException(403, '請先同意 AI 處理。')
    if not ai_key():
        raise HTTPException(503, '本機尚未設定 AI 金鑰。可先手動編輯與匯出 PDF。')
    with connect() as db:
        row = document(db, did, uid)
        if row['revision'] != payload.revision:
            raise HTTPException(409, '履歷已更新，請重新產生建議。')
        doc = Document.model_validate_json(row['body'])
    source = doc.base if payload.version == 'base' else doc.resume
    entry = next((e for e in source.entries if e.id == payload.entry_id), None)
    bullet = next((b for b in entry.bullets if b.id == payload.bullet_id), None) if entry else None
    if not bullet:
        raise HTTPException(404, '找不到這段成果。')
    if payload.style == 'job' and len(doc.job.description.strip()) < 40:
        raise HTTPException(422, '請先補充職缺說明。')
    # Rewrite only the selected bullet; use its complete entry as shared evidence.
    # Never send unrelated entries or contact information.
    from models import Resume
    scoped = doc.model_copy(deep=True)
    selected = entry.model_copy(deep=True)
    selected.bullets = [bullet.model_copy(deep=True)]
    scoped.base = Resume(entries=[selected])
    scoped.questions = []
    instruction = {
        'concise': ' Make the selected bullet concise, removing redundancy while preserving factual detail.',
        'impact': ' Emphasize verified outcomes. Use [數字] directly for missing measurements of the existing activity; never invent an outcome or an actual metric.',
        'job': ' Prioritize wording relevant to this job without introducing any new qualifications.',
    }[payload.style]
    paid = await credits.tier(request, SUPABASE_URL, SUPABASE_KEY)
    with connect() as db:
        lock_owner(db, uid)
        consume_ai(db, uid)
        reservation = credits.reserve(db, uid, 'rewrite', paid)
    completed = False
    try:
        result = await tailor(scoped, instruction, preserve_order=True, entry_context=[entry])
        bullet = result.resume.entries[0].bullets[0]
        completed = True
        return bullet
    except ValidationError:
        raise HTTPException(422, 'AI 回傳格式不完整，請重試；原文已保留。') from None
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    except (httpx.HTTPError, KeyError, IndexError, TypeError):
        raise HTTPException(503, 'AI 暫時無法完成，請重試；原文已保留。') from None

    finally:
        if not completed:
            credits.refund(reservation)

@app.post('/api/resume/fit-check')
async def fit_check(payload: FitRequest, request: Request):
    uid = await owner(request)
    if not payload.consent:
        raise HTTPException(403, '請先同意將履歷與職缺傳送給 AI。')
    if not ai_key():
        raise HTTPException(503, '尚未設定 AI 金鑰。')
    if len(payload.job.description.strip()) < 40:
        raise HTTPException(422, '請先設定有完整說明的目標職缺。')
    target = None
    did = payload.document_id
    if payload.save_result:
        try:
            operation = str(uuid.UUID(payload.operation_id))
        except ValueError:
            raise HTTPException(422, '檢查識別碼無效，請重新開啟。') from None
        did = did or operation
        if payload.document_id and (payload.resume_text or payload.revision is None):
            raise HTTPException(422, '請重新選擇現有履歷。')
        if not payload.document_id and not payload.resume_text.strip():
            raise HTTPException(422, '請先選擇 PDF。')
    paid = await credits.tier(request, SUPABASE_URL, SUPABASE_KEY)
    with connect() as db:
        lock_owner(db, uid)
        if payload.save_result:
            existing = db.execute('SELECT * FROM documents WHERE id=? AND owner=?', (did, uid)).fetchone()
            if existing:
                target = Document.model_validate_json(existing['body'])
                if target.fit_review and target.fit_review.operation_id == operation:
                    return {'id': did, 'revision': existing['revision'], 'document': target, 'updated': existing['updated']}
                if not payload.document_id or existing['revision'] != payload.revision:
                    raise HTTPException(409, '履歷已更新，請重新選擇後檢查。')
                payload.resume = target.resume.model_copy(deep=True)
            elif payload.document_id:
                raise HTTPException(404, '找不到履歷。')
            elif db.execute('SELECT COUNT(*) AS count FROM documents WHERE owner=?', (uid,)).fetchone()['count'] >= DOCUMENT_LIMIT:
                raise HTTPException(429, '履歷數量已達上限，請先刪除不需要的文件。')
            if db.execute('SELECT id FROM resume_credits WHERE id=?', (operation,)).fetchone():
                raise HTTPException(409, '這次檢查仍在處理中，請稍後重試。')
        consume_ai(db, uid)
        reservation = credits.reserve(db, uid, 'full', paid, operation if payload.save_result else None)
    completed = False
    try:
        if payload.prepare_document and not payload.save_result:
            report, parsed = await check_fit(payload, include_resume=True)
            title = payload.source_name.removesuffix('.pdf').removesuffix('.PDF') or '匯入的履歷'
            draft = Document(title=title[:300], single_content=True, base=parsed.model_copy(deep=True), resume=parsed.model_copy(deep=True), job=payload.job, fit_review=report)
            completed = True
            return {'document': draft}
        if not payload.save_result:
            result = await check_fit(payload)
            completed = True
            return result
        report, parsed = await check_fit(payload, include_resume=True)
        report.operation_id = operation
        with connect() as db:
            lock_owner(db, uid)
            if target:
                row = document(db, did, uid)
                if row['revision'] != payload.revision:
                    raise HTTPException(409, '檢查期間履歷已更新，請重新選擇後檢查；額度已退回。')
                target.fit_review = report
                revision = payload.revision + 1
                changed = db.execute('UPDATE documents SET revision=?,body=?,updated=CURRENT_TIMESTAMP WHERE id=? AND owner=? RETURNING updated',
                    (revision, target.model_dump_json(), did, uid)).fetchone()
            else:
                if db.execute('SELECT COUNT(*) AS count FROM documents WHERE owner=?', (uid,)).fetchone()['count'] >= DOCUMENT_LIMIT:
                    raise HTTPException(429, '履歷數量已達上限；額度已退回。')
                title = payload.source_name.removesuffix('.pdf').removesuffix('.PDF') or '匯入的履歷'
                target = Document(title=title[:300], single_content=True, base=parsed.model_copy(deep=True), resume=parsed.model_copy(deep=True), job=payload.job, fit_review=report)
                revision = 1
                changed = db.execute('INSERT INTO documents(id,owner,revision,body) VALUES(?,?,1,?) RETURNING updated',
                    (did, uid, target.model_dump_json())).fetchone()
        completed = True
        return {'id': did, 'revision': revision, 'document': target, 'updated': changed['updated']}
    except ValidationError:
        raise HTTPException(422, '履歷解析或適配度結果格式不完整，請重試。') from None
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    except (httpx.HTTPError, KeyError, IndexError, TypeError):
        raise HTTPException(503, '適配度檢查暫時無法完成，請重試。') from None
    finally:
        if not completed:
            credits.refund(reservation)

@app.get('/api/resume/credits')
async def get_credits(request: Request):
    uid = await owner(request)
    paid = await credits.tier(request, SUPABASE_URL, SUPABASE_KEY)
    def work():
        with connect(autocommit=True) as db:
            return credits.balance(db, uid, paid)
    return await run_in_threadpool(work)

@app.post('/api/resume/preview')
async def live_preview(payload: Document, request: Request):
    """Ephemeral rendering only: no saved revision, AI call, or document mutation."""
    await owner(request)
    if MODE == 'production':
        raise HTTPException(404, '請使用匯出 PDF。')
    from engine import interactive_preview
    try:
        return await asyncio.get_running_loop().run_in_executor(POOL, interactive_preview, payload)
    except Exception as exc:
        raise HTTPException(422, '履歷預覽暫時無法更新，請確認欄位內容後重試。') from exc

if MODE == 'production':
    app.add_middleware(CORSMiddleware, allow_origins=ORIGINS,
                       allow_methods=['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
                       allow_headers=['Authorization', 'Content-Type', 'X-AI-Consent'])

# Register batch routes after the shared auth, quota and task helpers exist.
import batch
import sys
batch.install(sys.modules[__name__])

import job_sets
job_sets.install(sys.modules[__name__])
