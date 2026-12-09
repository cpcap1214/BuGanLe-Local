# 2027 Taiwan New Grad directory

Snapshot and validation: 2026-10-27 (Asia/Taipei).
Route: `/new-grad/2027/`. Initial snapshot: 13 companies / 54 App-backed roles.

## Data and scope

`lib/new-grad/2027.json` contains public job data from the existing BuGanLe database, with official source URLs, the crawler's last-seen date, evidence and content hashes. This is a subset of Taiwan opportunities, not an exhaustive list or a claim that every employer is still accepting applications.

Inclusion requires an explicit 2027 graduate/campus intake, or an explicit 2027 graduation/start requirement in a graduate/campus role. The official text, not the database's broad experience level, determines graduate eligibility: several graduate programmes currently have an `unknown` job type or an `intern_apprentice` experience level. Active `regular` and `unknown` jobs may qualify; internship titles/types, part-time/contract employment and overseas-only locations are excluded. RDSS roles retain visible military-service eligibility restrictions.

Only title signals covered by the public candidate queries can auto-join: 2027, grad, campus, 新鮮人, 應屆, 校園 and 預聘. Unlabelled entry-level roles without explicit 2027 evidence are outside this directory's scope. Graduation and start dates are inspected in descriptions, minimum/preferred qualifications and responsibilities. Requisition IDs, application deadlines, mentoring graduates and unrelated project dates do not establish an intake.

Citi's 2026-11-27 deadline is explicitly present in its official job payload. Other dates have not been normalized: in particular, IBM's month/day titles are retained without guessing a deadline year. Micron's 2026 autumn recruitment explicitly accepts 2026–2027 graduates and therefore qualifies. The 2026 Applied Materials intake, the 2026 KLA intake and general roles mentioning 2027 incidentally are excluded. Three Texas Instruments roles without an explicit graduate evidence phrase are also excluded from automatic matching.

| Company | Initial entries |
| --- | ---: |
| Applied Materials | 2 |
| Citi | 1 |
| DBS Bank | 1 |
| Dell | 5 |
| HSBC 滙豐 | 2 |
| IBM | 5 |
| MediaTek 聯發科 | 16 |
| Micron | 1 |
| NVIDIA | 2 |
| P&G | 5 |
| Texas Instruments | 5 |
| Uber | 1 |
| UMC 聯電 | 8 |

## Synchronization

Uses the existing public `browse_jobs` RPC; no database writes or migrations. Seven title queries run in batches of three, with pagination and ID deduplication. The observed live fetch returned 147 candidates in approximately 3.6 seconds, yielding the same 54 entries as the initial snapshot. Refreshes run on first load, focus/visibility return and every five minutes while visible.

A failed or incomplete request retains the previous list and displays the fallback state. After a complete successful refresh, removed/inactive/reclassified jobs disappear. Reviewed fields such as deadlines are retained only while the content hash matches; changes to title, description, qualifications, responsibilities, employment type or location invalidate them.

## Source-access limits

A representative direct official URL for each company was checked. Ten returned HTTP 200 with 2027 present in the HTML (some ATS pages are shells, so this is an accessibility check, not a complete independent content audit). IBM returned HTTP 202; MediaTek could not be fetched by the local client; UMC returned HTTP 403. Those listings are based on the existing crawler's public data. UMC's included records were last seen on 2026-10-22; the other inspected records were last seen on 2026-10-26. These checks do not establish current official vacancy counts.

## Validation

- Lint, TypeScript and the production static build passed.
- 17 sync tests passed across internships and new grads.
- Browser checks: 54 rows / 13 groups, all exact App job destinations, Chinese company search, category selection, empty state/reset, mobile layout and directory switching, canonical URL, homepage entrances and failed-sync fallback.
- Desktop/mobile screenshots are in `design-qa/new-grad-2027/`.
- Production deployment completed on 2026-10-27: `dpl_Bmra29moxncABxtAnEEvBJpSrgkA` (READY), aliased to `https://www.buganle.com`.
- Per user request, removed the introductory sentences beneath both directory headings. Live browser checks confirmed their absence, successful App sync (54 new-grad roles / 89 internships at verification time) and no page errors. Homepage, both directories, `/app/` and sitemap returned HTTP 200.
- Deployment uses the complete local repository with `vercel build --prod`, the existing `prepare-vercel-output.mjs` root-route adjustment and `vercel deploy --prebuilt --prod`. A source-only cloud build from `Website/` cannot resolve the pre-existing shared imports under `../supabase/`.
