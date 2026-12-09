"""Owner-locked, durable job sets, separate from resume document quotas."""
from fastapi import Request, HTTPException
from starlette.concurrency import run_in_threadpool
from models import JobSetKey, JobSetData, JobSetUpdate
from store import connect, lock_owner

SET_NAMES = {'2027-internships': '2027 實習', '2027-new-grad': '2027 New Grad'}


def get_set(db, uid, key):
    row = db.execute('SELECT * FROM job_sets WHERE owner=? AND key=?', (uid, key)).fetchone()
    if not row:
        raise HTTPException(404, '找不到求職 Set，請重新載入。')
    return row, JobSetData.model_validate_json(row['body'])


def serialize(row):
    return {'key': row['key'], 'name': SET_NAMES[row['key']], 'revision': row['revision'], 'data': JobSetData.model_validate_json(row['body'])}


def install(service):
    @service.app.get('/api/resume/job-sets')
    async def listing(request: Request):
        uid = await service.owner(request)
        def work():
            # Every page load asks for these. Existing accounts get one read; only a
            # missing row takes the locked insert path.
            with connect(autocommit=True) as db:
                rows = {r['key']: r for r in db.execute('SELECT * FROM job_sets WHERE owner=?', (uid,))}
            if all(key in rows for key in SET_NAMES):
                return [serialize(rows[key]) for key in SET_NAMES]
            with connect() as db:
                lock_owner(db, uid)
                for key in SET_NAMES:
                    db.execute('INSERT INTO job_sets(owner,key,revision,body) VALUES(?,?,1,?) ON CONFLICT(owner,key) DO NOTHING', (uid, key, JobSetData().model_dump_json()))
                return [serialize(get_set(db, uid, key)[0]) for key in SET_NAMES]
        return await run_in_threadpool(work)

    @service.app.patch('/api/resume/job-sets/{key}')
    async def update(key: JobSetKey, payload: JobSetUpdate, request: Request):
        uid = await service.owner(request)
        def work():
            with connect() as db:
                lock_owner(db, uid)
                row, data = get_set(db, uid, key)
                if payload.action == 'add':
                    if not any(job.id == payload.job.id for job in data.jobs):
                        if len(data.jobs) >= 500:
                            raise HTTPException(422, '每個 Set 最多保存 500 個職缺。')
                        data.jobs.append(payload.job)
                elif payload.action == 'remove':
                    data.jobs = [job for job in data.jobs if job.id != payload.job_id]
                else:
                    if payload.revision != row['revision']:
                        raise HTTPException(409, '履歷來源已在其他裝置更新，請重新載入後再選擇。')
                    if payload.document_id:
                        service.document(db, payload.document_id, uid)
                    data.document_id, data.uploaded = payload.document_id, payload.uploaded
                body = data.model_dump_json()
                if len(body.encode()) > 2_000_000:
                    raise HTTPException(422, 'Set 內容過多，請減少職缺或履歷內容。')
                if body != row['body']:
                    db.execute('UPDATE job_sets SET body=?,revision=revision+1,updated=CURRENT_TIMESTAMP WHERE owner=? AND key=?', (body, uid, key))
                return serialize(get_set(db, uid, key)[0])
        return await run_in_threadpool(work)
