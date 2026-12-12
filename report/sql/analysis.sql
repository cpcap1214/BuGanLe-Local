-- 資料分析師直接對 PostgreSQL 執行的分析（報告第 3.3 節 A1–A3，以及 A5 的 PostgreSQL 部分）。
-- report/tools/run_analyses.py 依 "-- name:" 切開後逐段執行；MongoDB 的部分寫在該程式中。
SET search_path TO buganle,public;

-- name: A1 各目標職務最欠缺的技能
WITH role_jobs AS (
 SELECT jr.occupation_id,count(*) AS n FROM job_role jr JOIN job j USING(job_id)
 WHERE j.status='active' GROUP BY 1),
demand AS (
 SELECT jr.occupation_id,js.skill_id,count(*) AS jobs
 FROM job_role jr JOIN job j USING(job_id) JOIN job_skill js USING(job_id)
 WHERE j.status='active' GROUP BY 1,2),
role_users AS (SELECT occupation_id,count(*) AS n FROM user_target_role GROUP BY 1),
supply AS (
 SELECT tr.occupation_id,us.skill_id,count(*) AS users
 FROM user_target_role tr JOIN user_skill us USING(user_id) GROUP BY 1,2),
gap AS (
 SELECT d.occupation_id,d.skill_id,100.0*d.jobs/rj.n AS demand_pct,
  100.0*coalesce(s.users,0)/ru.n AS supply_pct,
  row_number() OVER (PARTITION BY d.occupation_id
   ORDER BY 100.0*d.jobs/rj.n-100.0*coalesce(s.users,0)/ru.n DESC) AS rk
 FROM demand d JOIN role_jobs rj USING(occupation_id)
 JOIN role_users ru USING(occupation_id)
 LEFT JOIN supply s USING(occupation_id,skill_id)
 WHERE rj.n>=100 AND d.jobs>=0.1*rj.n)
SELECT o.occupation_name,k.skill_name,round(demand_pct,1) AS demand_pct,
 round(supply_pct,1) AS supply_pct
FROM gap g JOIN occupation o USING(occupation_id) JOIN skill k USING(skill_id)
WHERE rk=1 ORDER BY demand_pct-supply_pct DESC;

-- name: A2 各目標職務特別突出的隱藏原因
WITH h AS (
 SELECT tr.occupation_id,p.reason_code,count(*) AS n
 FROM job_preference p JOIN user_target_role tr USING(user_id)
 WHERE p.state='hidden' GROUP BY 1,2),
shares AS (
 SELECT occupation_id,reason_code,n,
  1.0*n/sum(n) OVER (PARTITION BY occupation_id) AS role_share,
  1.0*sum(n) OVER (PARTITION BY reason_code)/sum(n) OVER () AS overall_share
 FROM h),
ranked AS (
 SELECT *,rank() OVER (PARTITION BY occupation_id ORDER BY role_share/overall_share DESC) AS rk
 FROM shares)
SELECT o.occupation_name,reason_code,n,round(100*role_share,1) AS role_pct,
 round(100*overall_share,1) AS overall_pct,round(role_share/overall_share,2) AS lift
FROM ranked JOIN occupation o USING(occupation_id)
WHERE rk=1 ORDER BY lift DESC;

-- name: A3 推薦公式驗證（先彙總再 JOIN）
WITH required AS (SELECT job_id,count(*) AS n FROM job_skill GROUP BY job_id),
matched AS (
 SELECT p.user_id,p.job_id,count(*) AS n
 FROM job_preference p JOIN job_skill js USING(job_id)
 JOIN user_skill us ON us.user_id=p.user_id AND us.skill_id=js.skill_id
 GROUP BY 1,2),
role_hit AS (
 SELECT DISTINCT p.user_id,p.job_id
 FROM job_preference p JOIN job_role jr USING(job_id)
 JOIN user_target_role tr ON tr.user_id=p.user_id AND tr.occupation_id=jr.occupation_id),
f AS (
 SELECT p.state,(r.user_id IS NOT NULL) AS role_match,
  coalesce(m.n::numeric/nullif(q.n,0),0) AS overlap
 FROM job_preference p LEFT JOIN required q USING(job_id)
 LEFT JOIN matched m USING(user_id,job_id)
 LEFT JOIN role_hit r USING(user_id,job_id))
SELECT role_match,width_bucket(overlap,0,1.0001,4) AS overlap_bucket,count(*) AS n,
 round(100.0*count(*) FILTER(WHERE state='saved')/count(*),1) AS save_rate
FROM f GROUP BY 1,2 ORDER BY 1,2;

-- name: A3 推薦公式驗證（相關子查詢，效能比較用）
WITH f AS (
 SELECT p.state,
  EXISTS(SELECT 1 FROM job_role jr JOIN user_target_role tr USING(occupation_id)
   WHERE jr.job_id=p.job_id AND tr.user_id=p.user_id) AS role_match,
  coalesce((SELECT count(*) FROM job_skill js JOIN user_skill us USING(skill_id)
   WHERE js.job_id=p.job_id AND us.user_id=p.user_id)::numeric
   /nullif((SELECT count(*) FROM job_skill js WHERE js.job_id=p.job_id),0),0) AS overlap
 FROM job_preference p)
SELECT role_match,width_bucket(overlap,0,1.0001,4) AS overlap_bucket,count(*) AS n,
 round(100.0*count(*) FILTER(WHERE state='saved')/count(*),1) AS save_rate
FROM f GROUP BY 1,2 ORDER BY 1,2;

-- name: A5 關鍵字目前的職缺供給（對 MongoDB 熱門關鍵字逐一執行，%(kw)s 為關鍵字）
SELECT count(*) AS jobs,count(DISTINCT j.company_id) AS companies
FROM job j JOIN company c USING(company_id)
WHERE j.status='active' AND (j.title ILIKE %(kw)s OR c.company_name ILIKE %(kw)s);
