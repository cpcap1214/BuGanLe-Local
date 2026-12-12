WITH picked AS MATERIALIZED (SELECT id FROM public.jobs WHERE status='active' ORDER BY id LIMIT 225),
slim AS MATERIALIZED (SELECT * FROM public.recommendation_scoring_jobs(ARRAY(SELECT id FROM picked)))
SELECT count(*) AS rows,
 round(avg(octet_length(j.payload::text)),1) AS full_avg_bytes,
 round(avg(octet_length(s.payload::text)),1) AS slim_avg_bytes,
 round(100*(1-avg(octet_length(s.payload::text))/avg(octet_length(j.payload::text))),2) AS reduction_pct
FROM picked p JOIN public.jobs j ON j.id=p.id JOIN slim s ON s.id=p.id;
