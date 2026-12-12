"""Saved-list query (U2) on a TEMP copy of job_preference: primary-key order vs preference_user_state_idx.

    ./scripts/compose.sh exec -T app python - < report/tools/measure_preference_index.py
"""
import json, os, statistics
import psycopg
from psycopg.rows import dict_row

QUERY = """SELECT p.job_id,j.title,j.status FROM bench_pref p JOIN job j USING(job_id)
WHERE p.user_id=%(uid)s AND p.state='saved' ORDER BY p.updated_at DESC,p.job_id"""


def measure(c, uid):
    c.execute(QUERY, {'uid': uid})
    rows = c.execute(QUERY, {'uid': uid}).fetchall()
    plans = [c.execute('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ' + QUERY, {'uid': uid}).fetchone()['QUERY PLAN'][0]
             for _ in range(5)]
    times = [round(p['Execution Time'], 3) for p in plans]
    return rows, {'runs_ms': times, 'median_ms': statistics.median(times), 'plan': plans[-1]['Plan']}


with psycopg.connect(os.environ['DATABASE_URL'], row_factory=dict_row, options='-c search_path=buganle,public') as c:
    c.execute('CREATE TEMP TABLE bench_pref AS SELECT * FROM job_preference')
    c.execute('ALTER TABLE bench_pref ADD PRIMARY KEY (user_id,job_id)')
    c.execute('ANALYZE bench_pref')
    # A typical heavy user: the 90th percentile of saved jobs.
    uid = c.execute("""SELECT user_id FROM (SELECT user_id,count(*) n FROM job_preference WHERE state='saved' GROUP BY 1) x
                       ORDER BY n LIMIT 1 OFFSET (SELECT (count(DISTINCT user_id)*0.9)::int FROM job_preference WHERE state='saved')""").fetchone()['user_id']
    before_rows, before = measure(c, uid)
    c.execute('CREATE INDEX bench_pref_user_state_idx ON bench_pref(user_id,state,updated_at DESC)')
    c.execute('ANALYZE bench_pref')
    after_rows, after = measure(c, uid)

    def nodes(plan):
        yield plan['Node Type'] + (' on ' + plan['Index Name'] if 'Index Name' in plan else '')
        for child in plan.get('Plans', []):
            yield from nodes(child)

    print(json.dumps({'rows_in_table': c.execute('SELECT count(*) n FROM bench_pref').fetchone()['n'],
                      'result_rows': len(after_rows), 'same_results': before_rows == after_rows,
                      'primary_key_only': {k: v for k, v in before.items() if k != 'plan'}, 'before_nodes': list(nodes(before['plan'])),
                      'with_index': {k: v for k, v in after.items() if k != 'plan'}, 'after_nodes': list(nodes(after['plan'])),
                      'index_sql': 'CREATE INDEX preference_user_state_idx ON job_preference(user_id,state,updated_at DESC);'},
                     indent=1, default=str))
