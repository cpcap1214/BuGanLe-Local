import os,json,statistics
import psycopg
from psycopg.rows import dict_row
with psycopg.connect(os.environ['DATABASE_URL'],row_factory=dict_row,options='-c search_path=buganle,public') as c:
 skills=[r['skill_id'] for r in c.execute("SELECT skill_id FROM skill WHERE skill_name IN ('Python','SQL') ORDER BY skill_id")]
 role=c.execute("SELECT occupation_id FROM occupation WHERE occupation_name ILIKE '%software%' OR occupation_name LIKE '%軟體%' ORDER BY occupation_id LIMIT 1").fetchone()['occupation_id']
 baseline="""WITH features AS (
 SELECT j.job_id,
 (SELECT count(*) FROM job_skill js WHERE js.job_id=j.job_id) AS required,
 (SELECT count(*) FROM job_skill js WHERE js.job_id=j.job_id AND js.skill_id=ANY(%s)) AS matched,
 EXISTS(SELECT 1 FROM job_role jr WHERE jr.job_id=j.job_id AND jr.occupation_id=%s) AS role_match
 FROM job j WHERE j.status='active'
 ) SELECT *,round(coalesce(matched::numeric/nullif(required,0),0)*60+CASE WHEN role_match THEN 30 ELSE 0 END,1) AS score
 FROM features ORDER BY score DESC,job_id LIMIT 20"""
 rewritten="""WITH skills AS (
 SELECT job_id,count(*) AS required,count(*) FILTER(WHERE skill_id=ANY(%s)) AS matched
 FROM job_skill GROUP BY job_id
 ),roles AS (SELECT DISTINCT job_id FROM job_role WHERE occupation_id=%s),
 features AS (SELECT j.job_id,coalesce(s.required,0) AS required,coalesce(s.matched,0) AS matched,(r.job_id IS NOT NULL) AS role_match
 FROM job j LEFT JOIN skills s USING(job_id) LEFT JOIN roles r USING(job_id) WHERE j.status='active')
 SELECT *,round(coalesce(matched::numeric/nullif(required,0),0)*60+CASE WHEN role_match THEN 30 ELSE 0 END,1) AS score
 FROM features ORDER BY score DESC,job_id LIMIT 20"""
 results=[];plans=[]
 for q in [baseline,rewritten]:
  results.append(c.execute(q,(skills,role)).fetchall());runs=[]
  for i in range(5):runs.append(c.execute('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+q,(skills,role)).fetchone()['QUERY PLAN'][0])
  plans.append(runs)
 out={'skill_ids':skills,'occupation_id':role,'same_results':results[0]==results[1],'result_rows':len(results[0]),'queries':[baseline,rewritten],'times':[[p['Execution Time'] for p in runs] for runs in plans],'medians':[statistics.median(p['Execution Time'] for p in runs) for runs in plans],'plans':[runs[-1] for runs in plans]}
 print(json.dumps(out,ensure_ascii=False,default=str))
