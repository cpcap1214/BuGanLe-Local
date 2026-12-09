"""Boot an isolated loopback PostgreSQL, test the actual migration, then remove it."""
import os
import pwd
import shutil
import socket
import subprocess
import tempfile
from pathlib import Path
import psycopg

service = Path(__file__).resolve().parents[1]
repo = service.parents[1]
bindir = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@18/bin'))
if not (bindir / 'initdb').exists():
    raise SystemExit('Set PG_BINDIR to a PostgreSQL bin directory (initdb and pg_ctl required).')
with tempfile.TemporaryDirectory(prefix='resume-pg-') as directory:
    root = Path(directory)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0)); port = sock.getsockname()[1]
    subprocess.run([str(bindir/'initdb'),'-D',str(root/'data'),'-A','trust','--no-locale','-E','UTF8'],check=True,stdout=subprocess.DEVNULL)
    subprocess.run([str(bindir/'pg_ctl'),'-D',str(root/'data'),'-l',str(root/'postgres.log'),'-o',f'-h 127.0.0.1 -p {port} -k {root}','-w','start'],check=True,stdout=subprocess.DEVNULL)
    try:
        url = f'postgresql://{pwd.getpwuid(os.getuid()).pw_name}@127.0.0.1:{port}/postgres'
        with psycopg.connect(url,autocommit=True) as db:
            db.execute('CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;')
            db.execute((repo/'Crawler/supabase/migrations/20261030180558_resume_workspace.sql').read_text())
            db.execute((repo/'Crawler/supabase/migrations/20261030180605_resume_backend_role.sql').read_text())
            db.execute((repo/'Crawler/supabase/migrations/20261101160000_resume_credits.sql').read_text())
            db.execute((repo/'Crawler/supabase/migrations/20261102020000_resume_ai_call_usage.sql').read_text())
            db.execute((repo/'Crawler/supabase/migrations/20261102163433_resume_job_sets.sql').read_text())
            db.execute('ALTER ROLE resume_backend LOGIN')
        app_url = f'postgresql://resume_backend@127.0.0.1:{port}/postgres'
        env = {**os.environ,'RESUME_MODE':'production','RESUME_DATABASE_URL':app_url,'RESUME_TEST_ADMIN_DATABASE_URL':url,'RESUME_ALLOWED_ORIGINS':'https://www.buganle.com','RESUME_DATA_DIR':str(root/'runtime'),'RESUME_RUN_WORKER':'0'}
        import sys
        result = subprocess.run([sys.executable,'-m','pytest','-q','test_production.py','test_job_sets_production.py','test_batch_production.py'],cwd=service,env=env)
        code = result.returncode
    finally:
        subprocess.run([str(bindir/'pg_ctl'),'-D',str(root/'data'),'-m','immediate','-w','stop'],check=True,stdout=subprocess.DEVNULL)
raise SystemExit(code)
