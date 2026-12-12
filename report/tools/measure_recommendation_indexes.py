import os,json,statistics
import psycopg
from psycopg.rows import dict_row
with psycopg.connect(os.environ['DATABASE_URL'],row_factory=dict_row,options='-c search_path=buganle,public') as c:
 skills=[x['skill_id'] for x in c.execute("SELECT skill_id FROM skill WHERE skill_name IN ('Python','SQL') ORDER BY skill_id")]
 role=c.execute("SELECT occupation_id FROM occupation WHERE occupation_name ILIKE '%software%' OR occupation_name LIKE '%軟體%' ORDER BY occupation_id LIMIT 1").fetchone()['occupation_id']
 for table in ['job','job_skill','job_role']:
  c.execute(f'CREATE TEMP TABLE bench_{table} AS SELECT * FROM buganle.{table}')
  c.execute(f'ANALYZE bench_{table}')
 sql="""WITH features AS MATERIALIZED (
 SELECT j.job_id,
 (SELECT count(*) FROM bench_job_skill s WHERE s.job_id=j.job_id) AS required,
 (SELECT count(*) FROM bench_job_skill s WHERE s.job_id=j.job_id AND s.skill_id=ANY(%s)) AS matched,
 EXISTS(SELECT 1 FROM bench_job_role r WHERE r.job_id=j.job_id AND r.occupation_id=%s) AS role_match
 FROM bench_job j WHERE j.status='active'
 ) SELECT *,round(coalesce(matched::numeric/nullif(required,0),0)*60+CASE WHEN role_match THEN 30 ELSE 0 END,1) AS score
 FROM features WHERE matched>0 OR role_match ORDER BY score DESC,job_id"""
 indexes=["CREATE UNIQUE INDEX bench_job_skill_pk ON bench_job_skill(job_id,skill_id)","CREATE UNIQUE INDEX bench_job_role_pk ON bench_job_role(job_id,occupation_id)","CREATE INDEX bench_job_role_reverse_idx ON bench_job_role(occupation_id,job_id)"]
 results=[];runs=[]
 for phase in range(2):
  if phase:
   for ddl in indexes:c.execute(ddl)
   for table in ['job_skill','job_role']:c.execute(f'ANALYZE bench_{table}')
  results.append(c.execute(sql,(skills,role)).fetchall())
  plans=[c.execute('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+sql,(skills,role)).fetchone()['QUERY PLAN'][0] for _ in range(5)]
  runs.append(plans)
 def names(p):return ([p['Index Name']] if 'Index Name' in p else [])+sum([names(x) for x in p.get('Plans',[])],[])
 out={'measured_at':str(c.execute('SELECT now() ts').fetchone()['ts']),'job_rows':c.execute('SELECT count(*) n FROM bench_job').fetchone()['n'],'skill_rows':c.execute('SELECT count(*) n FROM bench_job_skill').fetchone()['n'],'role_rows':c.execute('SELECT count(*) n FROM bench_job_role').fetchone()['n'],'skill_ids':skills,'occupation_id':role,'sql':sql,'indexes':indexes,'same_results':results[0]==results[1],'result_rows':len(results[0]),'times':[[p['Execution Time'] for p in ps] for ps in runs],'medians':[statistics.median(p['Execution Time'] for p in ps) for ps in runs],'used_indexes':sorted(set(names(runs[1][-1]['Plan']))),'plans':[ps[-1] for ps in runs]}
 assert out['same_results']
 print(json.dumps(out,ensure_ascii=False,default=str,indent=2))
