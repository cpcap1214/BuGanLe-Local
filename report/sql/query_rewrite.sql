-- Performance comparison on real local data; bind skill and role parameters.

WITH features AS (
 SELECT j.job_id,
 (SELECT count(*) FROM job_skill js WHERE js.job_id=j.job_id) AS required,
 (SELECT count(*) FROM job_skill js WHERE js.job_id=j.job_id AND js.skill_id=ANY(%s)) AS matched,
 EXISTS(SELECT 1 FROM job_role jr WHERE jr.job_id=j.job_id AND jr.occupation_id=%s) AS role_match
 FROM job j WHERE j.status='active'
 ) SELECT *,round(coalesce(matched::numeric/nullif(required,0),0)*60+CASE WHEN role_match THEN 30 ELSE 0 END,1) AS score
 FROM features ORDER BY score DESC,job_id LIMIT 20;

WITH skills AS (
 SELECT job_id,count(*) AS required,count(*) FILTER(WHERE skill_id=ANY(%s)) AS matched
 FROM job_skill GROUP BY job_id
 ),roles AS (SELECT DISTINCT job_id FROM job_role WHERE occupation_id=%s),
 features AS (SELECT j.job_id,coalesce(s.required,0) AS required,coalesce(s.matched,0) AS matched,(r.job_id IS NOT NULL) AS role_match
 FROM job j LEFT JOIN skills s USING(job_id) LEFT JOIN roles r USING(job_id) WHERE j.status='active')
 SELECT *,round(coalesce(matched::numeric/nullif(required,0),0)*60+CASE WHEN role_match THEN 30 ELSE 0 END,1) AS score
 FROM features ORDER BY score DESC,job_id LIMIT 20;
