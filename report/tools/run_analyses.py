"""Run the report's analysis queries (A1–A5) and print the results as JSON.

The SQL lives in report/sql/analysis.sql and is passed in through ANALYSIS_SQL:

    ./scripts/compose.sh exec -T -e ANALYSIS_SQL="$(cat report/sql/analysis.sql)" app python - < report/tools/run_analyses.py
"""
import json
import os
import re
import statistics
from datetime import datetime, timedelta, timezone

import psycopg
from psycopg.rows import dict_row
from pymongo import MongoClient

TAIPEI = timezone(timedelta(hours=8))
SEMESTER = datetime(2026, 9, 1, tzinfo=TAIPEI)
LAST_30_DAYS = datetime(2026, 11, 11, tzinfo=TAIPEI)

WEEKLY_FUNNEL = [
    {'$match': {'properties.environment': 'local', 'timestamp': {'$gte': SEMESTER}}},
    {'$group': {
        '_id': {'$isoWeek': {'date': '$timestamp', 'timezone': 'Asia/Taipei'}},
        'start': {'$min': '$timestamp'},
        'users': {'$addToSet': '$person_id'},
        'views': {'$sum': {'$cond': [{'$eq': ['$event', 'job_viewed']}, 1, 0]}},
        'saves': {'$sum': {'$cond': [{'$eq': ['$event', 'job_saved']}, 1, 0]}},
        'opens': {'$sum': {'$cond': [{'$eq': ['$event', 'job_source_opened']}, 1, 0]}}}},
    {'$project': {
        'start': 1, 'views': 1, 'saves': 1, 'opens': 1,
        'active_users': {'$size': {'$setDifference': ['$users', [None]]}},
        'saves_per_100_views': {'$round': [{'$multiply': [{'$divide': ['$saves', '$views']}, 100]}, 1]},
        'opens_per_100_views': {'$round': [{'$multiply': [{'$divide': ['$opens', '$views']}, 100]}, 1]}}},
    {'$sort': {'start': 1}},
]
TOP_KEYWORDS = [
    {'$match': {'event': 'job_search', 'timestamp': {'$gte': LAST_30_DAYS},
                'properties.keyword': {'$nin': [None, '']}}},
    {'$group': {'_id': '$properties.keyword', 'searches': {'$sum': 1}, 'users': {'$addToSet': '$person_id'}}},
    {'$project': {'searches': 1, 'users': {'$size': {'$setDifference': ['$users', [None]]}}}},
    {'$sort': {'searches': -1}},
    {'$limit': 15},
]


def sections(sql):
    parts = re.split(r'^-- name: (.+)$', sql, flags=re.M)
    return {parts[i].strip(): parts[i + 1].strip() for i in range(1, len(parts), 2)}


def median_ms(c, query, runs=5):
    c.execute(query)  # warm-up
    times = [c.execute('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ' + query).fetchone()['QUERY PLAN'][0]['Execution Time']
             for _ in range(runs)]
    return {'runs_ms': [round(t, 3) for t in times], 'median_ms': round(statistics.median(times), 3)}


def main():
    queries = sections(os.environ['ANALYSIS_SQL'])
    out = {}
    with psycopg.connect(os.environ['DATABASE_URL'], row_factory=dict_row,
                         options='-c search_path=buganle,public') as c:
        for name, sql in queries.items():
            if name.startswith('A5'):
                continue
            out[name] = c.execute(sql).fetchall()
        rewrite, correlated = [k for k in queries if k.startswith('A3')]
        out['A3 timing'] = {'rewritten': median_ms(c, queries[rewrite]),
                            'correlated': median_ms(c, queries[correlated]),
                            'same_results': out[rewrite] == out[correlated],
                            'job_preference_rows': c.execute('SELECT count(*) n FROM job_preference').fetchone()['n']}

        events = MongoClient(os.environ.get('MONGO_URL', 'mongodb://localhost:27119')).buganle.events
        out['A4 每週活躍人數與轉換'] = list(events.aggregate(WEEKLY_FUNNEL, allowDiskUse=True))
        supply_sql = queries[[k for k in queries if k.startswith('A5')][0]]
        rows = []
        for kw in events.aggregate(TOP_KEYWORDS, allowDiskUse=True):
            supply = c.execute(supply_sql, {'kw': '%' + kw['_id'] + '%'}).fetchone()
            rows.append({'keyword': kw['_id'], 'searches': kw['searches'], 'users': kw['users'], **supply,
                         'searches_per_job': round(kw['searches'] / max(1, supply['jobs']), 1)})
        out['A5 未被滿足的搜尋需求'] = sorted(rows, key=lambda r: -r['searches_per_job'])
    print(json.dumps(out, ensure_ascii=False, indent=1, default=str))


if __name__ == '__main__':
    main()
