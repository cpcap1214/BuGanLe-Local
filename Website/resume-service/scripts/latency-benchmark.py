"""API latency benchmark against PostgreSQL with injected network round-trip time.

Production runs the API in Railway Singapore and the database in Supabase Tokyo, so
every round trip costs ~80 ms. This boots an isolated loopback PostgreSQL with the
real migrations, puts a TCP proxy that delays each direction by --rtt/2 in front of
it, and times what a user waits for in production mode:

- the batch page load (health, documents, credits, batches and job-sets requested
  together, with an account holding 36 resumes, 34 of them batch outputs)
- creating a 4-job batch
- the AI dispatcher leasing 12 queued tasks

    PG_BINDIR=/opt/homebrew/opt/postgresql@18/bin uv run --no-sync python scripts/latency-benchmark.py
"""
import argparse
import asyncio
import os
import pwd
import socket
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import psycopg

service_dir = Path(__file__).resolve().parents[1]
repo = service_dir.parents[1]
bindir = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@18/bin'))
MIGRATIONS = ['20261030180558_resume_workspace.sql', '20261030180605_resume_backend_role.sql', '20261101160000_resume_credits.sql',
              '20261102020000_resume_ai_call_usage.sql', '20261102163433_resume_job_sets.sql']


def free_port():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


def start_proxy(target_port, delay):
    """Forward loopback TCP to PostgreSQL, delivering every chunk `delay` seconds after
    it arrives. Chunks in flight overlap, so this adds latency without capping
    throughput (it does not model TCP slow start, so large transfers look cheaper
    than over a real link)."""
    port = free_port()
    ready = threading.Event()

    async def pipe(reader, writer):
        loop = asyncio.get_running_loop()
        queue = asyncio.Queue()

        async def deliver():
            while (item := await queue.get()) is not None:
                due, data = item
                await asyncio.sleep(max(0.0, due - loop.time()))
                writer.write(data)
                await writer.drain()
            writer.close()
        sender = asyncio.create_task(deliver())
        try:
            while data := await reader.read(65536):
                queue.put_nowait((loop.time() + delay, data))
        except (ConnectionError, asyncio.CancelledError):
            pass
        finally:
            queue.put_nowait(None)
            await sender

    async def handle(client_reader, client_writer):
        server_reader, server_writer = await asyncio.open_connection('127.0.0.1', target_port)
        await asyncio.gather(pipe(client_reader, server_writer), pipe(server_reader, client_writer))

    async def main():
        server = await asyncio.start_server(handle, '127.0.0.1', port)
        ready.set()
        async with server:
            await server.serve_forever()

    threading.Thread(target=lambda: asyncio.run(main()), daemon=True).start()
    ready.wait()
    return port


def boot(root):
    port = free_port()
    subprocess.run([str(bindir / 'initdb'), '-D', str(root / 'data'), '-A', 'trust', '--no-locale', '-E', 'UTF8'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(bindir / 'pg_ctl'), '-D', str(root / 'data'), '-l', str(root / 'pg.log'), '-o', f'-h 127.0.0.1 -p {port} -k {root}', '-w', 'start'],
                   check=True, stdout=subprocess.DEVNULL)
    admin = f'postgresql://{pwd.getpwuid(os.getuid()).pw_name}@127.0.0.1:{port}/postgres'
    with psycopg.connect(admin, autocommit=True) as db:
        db.execute('CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;')
        for name in MIGRATIONS:
            db.execute((repo / 'Crawler/supabase/migrations' / name).read_text())
        db.execute('ALTER ROLE resume_backend LOGIN')
    return port, admin


def measure(rtt):
    with tempfile.TemporaryDirectory(prefix='resume-latency-') as directory:
        root = Path(directory)
        port, admin = boot(root)
        try:
            proxy = start_proxy(port, rtt / 2000)
            os.environ.update(RESUME_MODE='production', RESUME_DATABASE_URL=f'postgresql://resume_backend@127.0.0.1:{proxy}/postgres',
                              RESUME_ALLOWED_ORIGINS='https://www.buganle.com', RESUME_DATA_DIR=str(root / 'runtime'),
                              RESUME_RUN_WORKER='0', RESUME_OPENAI_API_KEY='benchmark-only')
            sys.path.insert(0, str(service_dir))
            return run(admin)
        finally:
            subprocess.run([str(bindir / 'pg_ctl'), '-D', str(root / 'data'), '-m', 'immediate', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)


def run(admin):
    import httpx
    from fastapi.testclient import TestClient
    import app as service
    import credits
    import worker
    from models import Bullet, Document, Entry, Resume

    uid = str(uuid.uuid4())
    with psycopg.connect(admin, autocommit=True) as db:
        db.execute('INSERT INTO auth.users(id) VALUES(%s)', (uid,))
    real = httpx.AsyncClient

    def auth(request):
        if request.url.path.endswith('/auth/v1/user'):
            return httpx.Response(200, json={'id': uid})
        return httpx.Response(200, json={'is_pro': True, 'is_ultra': False})
    # Supabase Auth and the subscription function: one ~RTT network call each.
    service.httpx.AsyncClient = lambda **kw: real(transport=httpx.MockTransport(auth), **kw)
    credits.httpx.AsyncClient = service.httpx.AsyncClient
    c = TestClient(service.app, headers={'Authorization': 'Bearer ' + uid, 'Origin': 'https://www.buganle.com'})

    entries = [Entry(id=f'e{i}', section='Experience', title=f'Engineer {i}', organization='Company', date='2022 – 2024',
                     bullets=[Bullet(id=f'b{i}{j}', text='Built and operated distributed Python services with tests and CI. ' * 2,
                                     source='原始條列內容，描述系統與成果。' * 3) for j in range(5)]) for i in range(5)]
    resume = Resume(name='A', email='a@example.com', summary='Engineer ' * 40, skills='Python, SQL', entries=entries)
    doc = Document(base=resume, resume=resume, review_resume=resume, review_original=resume,
                   job={'title': 'Engineer', 'description': 'Build Python services and write tests. ' * 60})
    sources = [c.post('/api/resume/documents', json=doc.model_dump()).json() for _ in range(2)]
    outputs = doc.model_copy(deep=True)
    outputs.batch_id, outputs.batch_status = str(uuid.uuid4()), 'succeeded'
    with psycopg.connect(admin, autocommit=True) as db:
        for _ in range(34):
            db.execute('INSERT INTO resume.documents(id,owner,revision,body) VALUES(%s,%s,1,%s)', (str(uuid.uuid4()), uid, outputs.model_dump_json()))

    # What the batch page requests (older APIs ignore sources=1 and return every resume).
    page = ['/api/resume/health', '/api/resume/documents?sources=1', '/api/resume/credits', '/api/resume/batches', '/api/resume/job-sets']
    results = {}

    def timed(path):
        started = time.monotonic()
        response = c.get(path)
        assert response.status_code == 200, (path, response.status_code, response.text[:200])
        return path, time.monotonic() - started

    for path in page:
        timed(path)  # warm the connection pool and token cache
    samples = []
    for _ in range(3):
        started = time.monotonic()
        with ThreadPoolExecutor(len(page)) as pool:
            done = dict(pool.map(timed, page))
        samples.append((time.monotonic() - started, done))
    wall, done = sorted(samples, key=lambda s: s[0])[1]
    results['page_load'] = wall
    results['job_sets'] = done['/api/resume/job-sets']
    results['documents'] = done['/api/resume/documents?sources=1']

    body = {'request_id': str(uuid.uuid4()), 'document_id': sources[0]['id'], 'revision': 1, 'consent': True,
            'jobs': [{**doc.job.model_dump(), 'id': str(i), 'title': f'Engineer {i}', 'company': f'Co {i}'} for i in range(4)]}
    started = time.monotonic()
    response = c.post('/api/resume/batches', json=body)
    results['create_batch'] = time.monotonic() - started
    assert response.status_code == 200, response.text[:300]

    with psycopg.connect(admin, autocommit=True) as db:
        db.execute("DELETE FROM resume.tasks")
        snapshot = doc.model_dump_json()
        for _ in range(12):
            did = str(uuid.uuid4())
            db.execute('INSERT INTO resume.documents(id,owner,revision,body) VALUES(%s,%s,1,%s)', (did, uid, snapshot))
            db.execute("INSERT INTO resume.tasks(id,owner,document_id,revision,kind,status,cache_key,snapshot) VALUES(%s,%s,%s,1,'tailor','queued','x',%s)",
                       (str(uuid.uuid4()), uid, did, snapshot))
    started = time.monotonic()
    claimed = 0
    if hasattr(worker, 'claim_many'):
        while claimed < 12:
            claimed += len(worker.claim_many(worker.AI_KINDS, 12, 12 - claimed))
    else:
        while claimed < 12 and worker.claim(worker.AI_KINDS, 12):
            claimed += 1
    results['claim_12'] = time.monotonic() - started
    return results


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--rtt', type=float, default=80, help='round-trip time in milliseconds (Singapore↔Tokyo ≈ 80)')
    args = parser.parse_args()
    if not (bindir / 'initdb').exists():
        raise SystemExit('Set PG_BINDIR to a PostgreSQL bin directory.')
    results = measure(args.rtt)
    print(f'RTT {args.rtt:g} ms')
    for key, label in (('page_load', 'batch page load (5 requests together)'), ('job_sets', '  of which job-sets'), ('documents', '  of which documents'),
                       ('create_batch', 'create a 4-job batch'), ('claim_12', 'lease 12 queued AI tasks')):
        print(f'{label:40s} {results[key] * 1000:7.0f} ms')


if __name__ == '__main__':
    main()
