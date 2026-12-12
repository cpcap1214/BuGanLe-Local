import os,json,statistics
import psycopg
from psycopg.rows import dict_row
with psycopg.connect(os.environ['DATABASE_URL'],row_factory=dict_row,options='-c search_path=buganle,public') as c:
 skill=c.execute("SELECT skill_id FROM skill WHERE skill_name='Python' LIMIT 1").fetchone()['skill_id']
 c.execute('CREATE TEMP TABLE benchmark_skill AS SELECT * FROM buganle.job_skill')
 c.execute('ALTER TABLE benchmark_skill ADD PRIMARY KEY(job_id,skill_id)')
 c.execute('ANALYZE benchmark_skill')
 sql='SELECT job_id FROM benchmark_skill WHERE skill_id=%s ORDER BY job_id'
 runs=[];results=[]
 for phase in range(2):
  if phase:c.execute('CREATE INDEX benchmark_skill_reverse ON benchmark_skill(skill_id,job_id)')
  results.append(c.execute(sql,(skill,)).fetchall())
  runs.append([c.execute('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+sql,(skill,)).fetchone()['QUERY PLAN'][0] for _ in range(5)])
 out={'measured_at':str(c.execute('SELECT now() ts').fetchone()['ts']),'rows':c.execute('SELECT count(*) n FROM benchmark_skill').fetchone()['n'],'primary_key_retained':True,'skill_id':skill,'query':sql,'result_rows':len(results[0]),'same_results':results[0]==results[1],'times':[[x['Execution Time'] for x in run] for run in runs],'medians':[statistics.median(x['Execution Time'] for x in run) for run in runs],'plans':[run[-1] for run in runs]}
 assert out['same_results']
 print(json.dumps(out,ensure_ascii=False,indent=2))
