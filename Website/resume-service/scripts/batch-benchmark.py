"""End-to-end batch throughput benchmark with simulated AI latency (no provider calls).

Creates a 20-job batch in a throwaway SQLite store, runs the real worker pools and
real Chromium PDF rendering, and reports when every resume and every PDF is ready.
AI calls sleep for the per-phase latency measured in production on 2026-11-21, scaled
by --scale, so the scheduling, queueing and rendering paths are what is measured.

    uv run --no-sync python scripts/batch-benchmark.py            # before vs after
    uv run --no-sync python scripts/batch-benchmark.py --scale 1  # real-time latencies
"""
import argparse
import asyncio
import os
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path

os.environ['RESUME_DATA_DIR'] = tempfile.mkdtemp(prefix='resume-bench-')
os.environ['RESUME_MODE'] = 'local'
os.environ['RESUME_RUN_WORKER'] = '0'
os.environ['RESUME_OPENAI_API_KEY'] = 'benchmark-only'
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient  # noqa: E402
import app as service  # noqa: E402
import engine  # noqa: E402
import worker  # noqa: E402
from models import Bullet, Document, Entry, Resume  # noqa: E402

# Seconds per call in production (ai_call_usage timeline, 2026-11-21). The score call
# took ~14 s at the default reasoning effort; low effort with a shorter answer measured
# 53% faster in the live comparison.
QUEUE_RENDER = worker._queue_render
LATENCY = {'rewrite': 9.5, 'audit': 1.5, 'score': 14.0, 'profile': 4.8, 'check': 2.0}
FAST_SCORE = 0.47


def sample():
    entries = [Entry(id=f'e{i}', section='Experience', title=f'Engineer {i}', organization=f'Company {i}', date='2022 – 2024',
                     bullets=[Bullet(id=f'b{i}{j}', text=f'Built service {i}.{j} in Python.', source=f'Built service {i}.{j} in Python.') for j in range(4)])
               for i in range(4)]
    resume = Resume(name='Bench Mark', email='bench@example.com', summary='Backend engineer building Python services.',
                    skills='Python, SQL, Docker, AWS', entries=entries)
    return Document(base=resume.model_copy(deep=True), resume=resume,
                    job={'title': 'Engineer', 'description': 'Build Python services with SQL and Docker. Write tests and collaborate.'})


def simulated(scale, fast_score):
    async def ask(prompt, payload):
        if prompt.startswith('Tailor the resume'):
            await asyncio.sleep(LATENCY['rewrite'] * scale)
            first = payload['resume']['entries'][0]['bullets'][0]
            return {'bullets': [{'id': first['id'], 'text': first['text'] + ' Shipped with tests.', 'reason': '更具體', 'requirement': ''}],
                    'order': [e['id'] for e in payload['resume']['entries']], 'notes': []}
        if prompt.startswith('Audit every proposed'):
            await asyncio.sleep(LATENCY['audit'] * scale)
            return {'unsupported_ids': []}
        if prompt.startswith('Evaluate the ORIGINAL'):
            await asyncio.sleep(LATENCY['score'] * scale * (FAST_SCORE if fast_score else 1))
            part = {'score': 20, 'reason': '具體'}
            return {'relevance': part, 'evidence': part, 'clarity': part, 'completeness': part, 'improvements': ['補充成果']}
        if prompt.startswith('Choose and rank'):
            await asyncio.sleep(LATENCY['profile'] * scale)
            return {'skill_indices': list(range(len(payload['skill_groups']))), 'summary': payload['resume']['summary']}
        if prompt.startswith('Check the proposed summary'):
            await asyncio.sleep(LATENCY['check'] * scale)
            return {'supported': True}
        raise AssertionError('unexpected prompt: ' + prompt[:40])
    return ask


def run(label, jobs, scale, ai_concurrency, per_owner, render_concurrency, fast_score, idle_poll):
    engine.ask = simulated(scale, fast_score)
    # Before had no worker-prepared PDFs; reproduce that for a fair comparison.
    worker._queue_render = (lambda *args: False) if label == 'before' else QUEUE_RENDER
    worker.AI_CONCURRENCY, worker.AI_PER_OWNER = ai_concurrency, per_owner
    worker.RENDER_CONCURRENCY, worker.IDLE_POLL_SECONDS = render_concurrency, idle_poll
    c = TestClient(service.app, headers={'x-resume-preview-key': service.SECRET})
    c.get('/api/resume/health')
    uid = 'local:' + service.hashlib.sha256(c.cookies['resume_preview'].encode()).hexdigest()
    with service.connect() as db:
        db.execute("INSERT INTO local_credit_grants(owner,kind,amount) VALUES(?,'full',100)", (uid,))
        db.execute("INSERT INTO local_credit_grants(owner,kind,amount) VALUES(?,'daily_limit',100)", (uid,))
        db.execute("DELETE FROM tasks WHERE status IN ('queued','running')")
    doc = sample()
    bid = str(uuid.uuid4())
    stop = threading.Event()
    threading.Thread(target=worker.run, args=(stop,), daemon=True).start()
    time.sleep(0.2)
    started = time.monotonic()
    body = {'request_id': bid, 'uploaded': doc.model_dump(), 'consent': True,
            'jobs': [{**doc.job.model_dump(), 'id': str(i), 'title': f'Engineer {i}', 'company': f'Co {i}'} for i in range(jobs)]}
    assert c.post('/api/resume/batches', json=body).status_code == 200
    created = time.monotonic() - started
    ai_done = pdf_done = None
    while time.monotonic() - started < 3600:
        items = c.get('/api/resume/batches').json()[0]['items']
        if ai_done is None and all(i['status'] == 'succeeded' for i in items):
            ai_done = time.monotonic() - started
        if ai_done is not None:
            exported = c.post(f'/api/resume/batches/{bid}/export').json()
            if all(i['ready'] for i in exported):
                pdf_done = time.monotonic() - started
                break
            if label == 'before':
                # Before: PDFs started only when the user pressed download (two at a time).
                break
        time.sleep(0.05)
    if label == 'before':
        render_start = time.monotonic()
        items = c.post(f'/api/resume/batches/{bid}/export').json()
        pending = list(items)
        lock = threading.Lock()

        def download():
            while True:
                with lock:
                    if not pending:
                        return
                    item = pending.pop()
                tid = c.post(f"/api/resume/documents/{item['id']}/tasks", json={'kind': 'render', 'revision': item['revision']}).json()['id']
                while c.get(f'/api/resume/tasks/{tid}').json()['status'] not in ('succeeded', 'failed'):
                    time.sleep(1.5)  # The page polls every 1.5 s.
        threads = [threading.Thread(target=download) for _ in range(2)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        pdf_done = ai_done + (time.monotonic() - render_start)
    stop.set()
    time.sleep(0.3)
    print(f'{label:7s} jobs={jobs} create={created:.2f}s  all resumes={ai_done:.1f}s  all PDFs={pdf_done:.1f}s')
    return ai_done, pdf_done


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--jobs', type=int, default=20)
    parser.add_argument('--scale', type=float, default=0.1, help='fraction of production AI latency to sleep')
    args = parser.parse_args()
    print(f'AI latency scaled by {args.scale}; multiply AI-bound times by {1 / args.scale:g} for production seconds.')
    defaults = worker.AI_CONCURRENCY, worker.AI_PER_OWNER, worker.RENDER_CONCURRENCY
    # Before: two worker threads, default-effort scoring, renders on demand.
    run('before', args.jobs, args.scale, 2, 2, 2, False, 5 * args.scale)
    run('after', args.jobs, args.scale, *defaults, True, 5 * args.scale)


if __name__ == '__main__':
    main()
