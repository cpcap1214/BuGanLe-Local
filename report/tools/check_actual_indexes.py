import os,json
import psycopg
from psycopg.rows import dict_row

def names(p):
 out=[p['Index Name']] if 'Index Name' in p else []
 for child in p.get('Plans',[]):out+=names(child)
 return out
with psycopg.connect(os.environ['DATABASE_URL'],row_factory=dict_row,options='-c search_path=buganle,public') as c:
 skill=c.execute("SELECT skill_id FROM skill WHERE skill_name='Python' LIMIT 1").fetchone()['skill_id']
 queries={
 'all_jobs':("SELECT j.job_id,c.company_name,j.title FROM job j JOIN company c USING(company_id) WHERE j.status='active' ORDER BY j.first_seen_at DESC,j.job_id LIMIT 30",()),
 'company_jobs':("SELECT j.job_id,c.company_name,j.title FROM job j JOIN company c USING(company_id) WHERE j.status='active' AND j.company_id=%s ORDER BY j.first_seen_at DESC,j.job_id LIMIT 20",('micron',)),
 'skill_lookup':("SELECT job_id FROM job_skill WHERE skill_id=%s ORDER BY job_id",(skill,))}
 out={'measured_at':c.execute('SELECT now() ts').fetchone()['ts'].isoformat(),'job_rows':c.execute('SELECT count(*) n FROM job').fetchone()['n'],'indexes':c.execute("SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='buganle' ORDER BY indexname").fetchall(),'queries':{}}
 for name,(query,params) in queries.items():
  plan=c.execute('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+query,params).fetchone()['QUERY PLAN'][0]
  out['queries'][name]={'sql':query,'used_indexes':names(plan['Plan']),'plan':plan}
 print(json.dumps(out,ensure_ascii=False,default=str))
