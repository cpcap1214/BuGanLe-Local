# 2027 directory and App sync

Verified 2026-10-24 (Asia/Taipei): 76 entries across 17 companies; 62 linked App jobs, 14 curated official programmes. Added 31 entries to the prior 45: 26 NVIDIA RDSS, 2 PSMC, 1 DBS and 2 BCG. There are 28 RDSS entries in total including 2 already present.

Follow-up on 2026-10-24: added all 11 Deloitte Seeds roles linked from the official [2027 programme page](https://careers.apac.deloitte.com/Taiwan/content/2027-Deloitte-Seeds-Intern-Program/?locale=zh_TW), bringing the directory to 87 entries (73 App jobs and 14 curated programmes). Official job IDs: 1209, 1216–1225. The programme explicitly runs January–June 2027, with application deadline November 8, 2026 at 23:59 Taiwan time. Each role carries a content-bound reviewed hash, so the existing sync retains the verified cohort without assuming all future Seeds programmes are 2027. Company headings now show English above Chinese; both names are searchable.

Second audit on 2026-10-24: reviewed the 71 remaining active App internships and added UMC `164`, whose official qualification field specifies February–June 2027. The directory now contains 88 entries across 18 companies (74 App jobs, 14 curated programmes). Year detection now includes minimum/preferred qualifications and responsibilities, and accepts Chinese placement dates without a colon. Graduation years and prior-year intake exclusions remain unchanged. See [the per-job audit](./cohort-audit-2026-10-24.md) for all 71 dispositions and evidence limits.

## Source and refresh

The server-rendered JSON is a reviewed initial/offline snapshot. The client queries the same public `browse_jobs` RPC as the App/web discovery, restricted to active `internship` rows, with complete 500-row pagination. It refreshes on mount, foreground/focus, and every five minutes while visible. A failed/incomplete fetch preserves the last good list and displays a failure status. Successful refresh replaces linked entries, removing inactive, absent, or reclassified jobs. New companies use their App logo with a readable fallback.

`sync.ts` evaluates title and description for explicit 2027 cohort/placement evidence. Graduation year, application deadline, and a 2026 intake ending in 2027 are not enough. The policy is intentionally conservative; ambiguous annual roles require review. All new App-backed items link directly to the App job. Existing curated entries can match a newly ingested job's official URL; job-ID matching takes priority.

Official programmes without App jobs remain manually reviewed. Their external closure status is not automatically inferred. HTML/no-JavaScript and unavailable-API views show the snapshot, not live data. Runtime additions do not need newly generated detail routes because they link to the App.

External confirmations are bound to SHA-256 of the source title+description; a changed official document invalidates that confirmation and requires review. No auth/session, private profile data, service-role key, or new public database access was added.

## BCG audit

Fresh BCG Taiwan search (`location=Taipei, Greater China`) returned 9 roles, including 3 internships. Verified canonical IDs/official apply IDs:

- `59256`: PTA, January–August 2027, Taiwan-enrolled full-time students graduating 2028 or later, minimum 18–20 hours/week; included using official description.
- `58130`: Visiting Forward Deployed AI Scientist (BCG X). Official apply ID `790315963831` matches the employer campus notice at https://openhouse.osa.nycu.edu.tw/news/4256/ which explicitly states summer 2027 in Taipei, 2028 graduates. Official job requires relevant Master's/PhD enrolment. Included with content-bound external evidence. Notice says December 2026 deadline but gives no exact day; none invented.
- `59400`: Advanced Degree, US Campus, Greater China; active and includes Taipei. Official description says Class of 2028 and North American advanced-degree candidates, without a placement year. https://careers.bcg.com/global/en/students/advanced-degree/00 confirms the recruitment and November 10 deadline but does not explicitly name 2027 internship dates. Not included solely by inferring from graduation year. Pending explicit year evidence.

## Data corrections

- HSBC `hsbc:1371304657`: previously curated, now directly linked to the App.
- P&G `pg:TWC003277`: changed from `other` to `internship` through the shared database ingest rule. Explicit internship title plus Part Time schedule is internship; permanent/conflicting role types and coordinator/recruiter titles retain the existing safeguards. Migration `20261024111833_internship_part_time_schedule.sql` applied in production, with original grants/search path retained. The crawler automatically uses the updated database trigger on future syncs; no Railway binary change needed.

## Validation

- Node tests: explicit years, graduation false positives, stale/inactive removal, duplicate and official-URL merge, content-hash invalidation, RDSS qualifiers, unsafe URLs, complete pagination and partial fetch failure.
- Existing SQL classification/ingest tests plus part-time internship and non-intern/coordinator regressions executed inside a rolled-back transaction in production.
- P&G verified resolved/title_rule after update. Security advisors reported existing unrelated findings only; no new policies or SECURITY DEFINER functions were introduced.
