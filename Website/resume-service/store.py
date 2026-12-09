"""Shared PostgreSQL persistence in production; SQLite for loopback development."""
import os
import sqlite3
import threading
import time
from contextlib import contextmanager, nullcontext
from pathlib import Path

MODE = os.environ.get('RESUME_MODE', 'local')
DATABASE_URL = os.environ.get('RESUME_DATABASE_URL', '')
ROOT = Path(os.environ.get('RESUME_DATA_DIR', Path(__file__).parent / '.runtime')).resolve()
ROOT.mkdir(mode=0o700, parents=True, exist_ok=True)
DB = ROOT / 'resumes.sqlite'

if MODE not in ('local', 'production'):
    raise RuntimeError('RESUME_MODE must be local or production')
if MODE == 'production' and not DATABASE_URL:
    raise RuntimeError('Production requires RESUME_DATABASE_URL; SQLite is local-only')
if MODE == 'local' and DATABASE_URL:
    raise RuntimeError('Shared PostgreSQL storage requires RESUME_MODE=production and account authentication')

class Postgres:
    def __init__(self, db):
        self.db = db
    def execute(self, sql, params=()):
        if sql == 'BEGIN IMMEDIATE':
            return self.db.execute('SELECT 1')
        return self.db.execute(sql.replace('?', '%s'), params)
    def pipeline(self):
        """Send the statements inside without waiting for each reply: one round trip
        for writes whose results are not read. Errors surface when the block exits."""
        return self.db.pipeline()

_pool = None
_pool_lock = threading.Lock()
# The database is a network hop away (Railway Singapore -> Supabase Tokyo, ~80 ms per
# round trip). Testing a connection on every checkout costs one of those; only test
# connections that sat idle long enough for the pooler to have dropped them.
CHECK_IDLE_SECONDS = 30


def _check(conn):
    returned = getattr(conn, '_resume_returned', None)
    if returned is not None and time.monotonic() - returned < CHECK_IDLE_SECONDS:
        return
    from psycopg_pool import ConnectionPool
    ConnectionPool.check_connection(conn)


def _returned(conn):
    conn._resume_returned = time.monotonic()

def _postgres_pool():
    """One process-wide pool. A fresh TLS connection to the Supabase pooler costs
    hundreds of milliseconds, which every request used to pay."""
    global _pool
    with _pool_lock:
        if _pool is None:
            from psycopg.rows import dict_row
            from psycopg_pool import ConnectionPool
            _pool = ConnectionPool(
                DATABASE_URL, min_size=1, max_size=int(os.environ.get('RESUME_DB_POOL_SIZE', '8')),
                max_idle=240, max_lifetime=1800, timeout=15, open=True,
                # Pooler connections can be dropped while idle; test those before reuse.
                check=_check, reset=_returned,
                kwargs={'row_factory': dict_row, 'connect_timeout': 10,
                        'options': '-c search_path=resume,public -c statement_timeout=15000'})
        return _pool

@contextmanager
def connect(autocommit=False):
    """autocommit=True suits reads and single-statement writes: no BEGIN/COMMIT round
    trips. Anything that locks the account or writes several rows keeps a transaction."""
    if DATABASE_URL:
        # Same transaction contract as psycopg.connect(): commit on success,
        # roll back on error, then return the connection to the pool.
        with _postgres_pool().connection() as db:
            if not autocommit:
                yield Postgres(db)
                return
            db.autocommit = True
            try:
                yield Postgres(db)
            finally:
                db.autocommit = False
    else:
        db = sqlite3.connect(DB, timeout=15)
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA foreign_keys=ON')
        try:
            with db:
                yield db
        finally:
            db.close()


def initialize():
    if DATABASE_URL:
        # Schema changes are explicit migrations, never applied by the web process.
        with connect() as db:
            db.execute('SELECT snapshot, lease_token FROM tasks LIMIT 0')
        return
    with connect() as db:
        db.executescript('''
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS job_sets(owner TEXT NOT NULL, key TEXT NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL, updated TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(owner,key));
        CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY, owner TEXT NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL, updated TEXT DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS revisions(id TEXT REFERENCES documents(id) ON DELETE CASCADE, revision INTEGER, body TEXT, PRIMARY KEY(id, revision));
        CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, owner TEXT, document_id TEXT REFERENCES documents(id) ON DELETE CASCADE, revision INTEGER, kind TEXT, status TEXT, result TEXT, error TEXT, cache_key TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS artifacts(task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE, kind TEXT, body BLOB NOT NULL, expires REAL NOT NULL, PRIMARY KEY(task_id,kind));
        CREATE TABLE IF NOT EXISTS resume_credits(id TEXT PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL, period TEXT NOT NULL, created REAL NOT NULL);
        CREATE INDEX IF NOT EXISTS resume_credits_owner ON resume_credits(owner,kind,period);
        CREATE TABLE IF NOT EXISTS local_credit_grants(owner TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount >= 0), PRIMARY KEY(owner,kind));
        CREATE TABLE IF NOT EXISTS ai_call_usage(id TEXT PRIMARY KEY, operation_id TEXT NOT NULL, kind TEXT NOT NULL, phase TEXT NOT NULL, model TEXT NOT NULL, response_id TEXT, http_status INTEGER, prompt_tokens INTEGER, cached_tokens INTEGER, completion_tokens INTEGER, total_tokens INTEGER, cost_usd TEXT, pricing TEXT, created REAL NOT NULL);
        CREATE INDEX IF NOT EXISTS ai_call_usage_operation ON ai_call_usage(operation_id,created);
        CREATE TABLE IF NOT EXISTS ai_usage(id TEXT PRIMARY KEY, owner TEXT NOT NULL, created REAL NOT NULL);
        CREATE INDEX IF NOT EXISTS documents_owner ON documents(owner);
        CREATE INDEX IF NOT EXISTS tasks_queue ON tasks(status,created);
        CREATE INDEX IF NOT EXISTS ai_usage_owner ON ai_usage(owner,created);
        ''')
        columns = {r['name'] for r in db.execute('PRAGMA table_info(tasks)')}
        for name, declaration in [('snapshot', 'TEXT'), ('attempts', 'INTEGER NOT NULL DEFAULT 0'),
                                  ('lease_until', 'REAL NOT NULL DEFAULT 0'), ('lease_token', 'TEXT')]:
            if name not in columns:
                db.execute(f'ALTER TABLE tasks ADD COLUMN {name} {declaration}')
        # Old prototype jobs did not persist snapshots and cannot safely resume.
        db.execute("UPDATE tasks SET status='failed',error='請重新產生，原始草稿已保留。' WHERE snapshot IS NULL AND status IN ('queued','running')")
    DB.chmod(0o600)


def lock_owner(db, uid):
    if DATABASE_URL:
        db.execute('SELECT pg_advisory_xact_lock(hashtextextended(CAST(? AS text),0))', (uid,))
    else:
        db.execute('BEGIN IMMEDIATE')


def pipeline(db):
    """Pipeline on PostgreSQL; SQLite is in-process, so statements already cost nothing."""
    return db.pipeline() if isinstance(db, Postgres) else nullcontext()
