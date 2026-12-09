-- U1 Search real jobs. Bind every parameter in psycopg, never interpolate user values.
SELECT j.job_id,c.company_name,j.title FROM job j JOIN company c USING(company_id)
WHERE j.status='active' AND (j.title ILIKE :keyword OR c.company_name ILIKE :keyword)
ORDER BY j.first_seen_at DESC,j.job_id LIMIT 24;

-- U2 Saved jobs, including inactive jobs.
SELECT j.job_id,j.title,j.status FROM job_preference p JOIN job j USING(job_id)
WHERE p.user_id=:uid AND p.state='saved' ORDER BY p.updated_at DESC;

-- U3 Save/hide in one atomic state; the API also inserts event_outbox in this transaction.
INSERT INTO job_preference(user_id,job_id,state,reason_code) VALUES(:uid,:job,:state,:reason)
ON CONFLICT(user_id,job_id) DO UPDATE SET state=EXCLUDED.state,
 reason_code=EXCLUDED.reason_code,updated_at=clock_timestamp();

-- U4 Followed companies, active jobs only, respecting hidden state.
SELECT j.job_id,j.title FROM company_follow f JOIN job j USING(company_id)
WHERE f.user_id=:uid AND j.status='active'
AND NOT EXISTS(SELECT 1 FROM job_preference p WHERE p.user_id=f.user_id
 AND p.job_id=j.job_id AND p.state='hidden');

-- U5 Skills and target roles. Compute matches before combining independent relations.
SELECT j.job_id,j.title,
 (SELECT count(*) FROM job_skill js JOIN user_skill us USING(skill_id)
  WHERE js.job_id=j.job_id AND us.user_id=:uid) AS matched,
 EXISTS(SELECT 1 FROM job_role jr JOIN user_target_role ur USING(occupation_id)
  WHERE jr.job_id=j.job_id AND ur.user_id=:uid) AS role_match
FROM job j WHERE j.status='active';

-- A1 Company supply, including companies with no active jobs.
SELECT c.company_name,count(j.job_id) FILTER(WHERE j.status='active') AS active_jobs
FROM company c LEFT JOIN job j USING(company_id)
GROUP BY c.company_id ORDER BY active_jobs DESC;

-- A2 Hidden reasons, with distinct user counts.
SELECT reason_code,count(*) AS count,count(DISTINCT user_id) AS users
FROM job_preference WHERE state='hidden' GROUP BY reason_code ORDER BY count DESC;

-- A3 Skill demand across real active jobs.
SELECT s.skill_name,count(DISTINCT j.job_id) AS jobs FROM skill s
JOIN job_skill js USING(skill_id) JOIN job j USING(job_id)
WHERE j.status='active' GROUP BY s.skill_id ORDER BY jobs DESC LIMIT 10;

-- A4 Closed jobs still saved by users.
SELECT c.company_name,count(DISTINCT j.job_id) AS jobs,count(p.user_id) AS saves
FROM company c JOIN job j USING(company_id)
JOIN job_preference p ON p.job_id=j.job_id AND p.state='saved'
WHERE j.status='inactive' GROUP BY c.company_id ORDER BY saves DESC;

-- A5 MongoDB: event counts and identified people. Executed using PyMongo aggregate.
-- db.events.aggregate([
--  {$group:{_id:'$event',count:{$sum:1},people:{$addToSet:'$person_id'}}},
--  {$sort:{count:-1}}
-- ]);

-- Conditional write: two clients holding the same revision cannot overwrite one another.
UPDATE career_profile SET current_title=:title,revision=revision+1,updated_at=clock_timestamp()
WHERE user_id=:uid AND revision=:expected_revision RETURNING revision;

-- Outbox consumer: at-least-once delivery with an idempotent MongoDB event_id upsert.
SELECT * FROM event_outbox WHERE delivered_at IS NULL
ORDER BY created_at LIMIT 50 FOR UPDATE SKIP LOCKED;

-- Experiment uses a disposable TEMP table inside its transaction, and real job rows.
CREATE TEMP TABLE bench_jobs ON COMMIT DROP AS
 SELECT job_id,company_id,status,first_seen_at,title FROM job;
ANALYZE bench_jobs;
EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON)
 SELECT job_id,title FROM bench_jobs WHERE company_id=:company AND status='active'
 ORDER BY first_seen_at DESC,job_id LIMIT 20;
CREATE INDEX bench_company_seen ON bench_jobs(company_id,first_seen_at DESC,job_id)
 WHERE status='active';
-- Run the identical EXPLAIN again and compare results and five measured execution times.
