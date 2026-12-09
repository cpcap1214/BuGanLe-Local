# Favorites batch resume release — 2026-11-03 (Asia/Taipei)

The complete website/resume-service changes were deployed from the current working tree. The user-facing entry is **我的收藏 → 批次客製履歷 → 開始製作**. It uses saved jobs, a saved resume or PDF import, a maximum of 20 selected jobs, background generation, individual PDF downloads and ZIP export. Set names and membership controls are not shown on job cards or navigation. Recommendations retain their original list and time filters.

## Production releases

- Website: https://www.buganle.com/app#view=saved
- Vercel: `dpl_5vFMJwRp2FAopFLdKhYSQ1mECKTL`, READY, promoted to the existing production domains after the API was healthy.
- Immutable deployment: https://buganle-website-8jw958bkt-cpcap1214s-projects.vercel.app
- Resume API: https://resume-api-production-c24f.up.railway.app
- Railway deployment: `0569b131-7040-4749-ba88-95dd2057a302`, SUCCESS; readiness returned 200.
- Existing Railway project/service/environment were reused. No staged provider changes were committed.
- Supabase migration: `20261102163433_resume_job_sets.sql` (`resume_job_sets`). The local filename was aligned with the applied migration history version.
- The new private table has RLS, one backend policy, no `anon`/`authenticated` read grants, and confirmed `resume_backend` read/write access. Existing user documents were retained.

The API upload was an explicit 31-file snapshot of runtime Python sources, Docker/dependency files, renderer assets, fonts and the public database CA. It excluded environment files, local databases, runtime state and unrelated Mobile edits. Manifest SHA-256: `f6eefd0a985ec5664f7adc30bf243a0a1c136a259f321b004a2c847d478c7594`. Current runtime sources matched this snapshot after deployment.

The website was built with Node 24 via `vercel build --prod`, including Docusaurus. The non-secret settings `RESUME_ENABLED=1` and the existing public API URL were explicitly restored after `vercel pull`, guarding against sensitive-value placeholders. Output preparation verified enabled resume navigation and the absence of the disabled workspace. A prebuilt production deployment was created with `--skip-domain`, then promoted after API readiness.

## Verification

- Frontend: 38 resume tests, 4 analytics tests, 9 recommendation/location tests; lint and TypeScript passed.
- Backend: 101 passed, 11 production-only tests skipped locally. The isolated PostgreSQL verifier separately passed all 11 integration tests, including the migration and restricted backend role. The verifier was rerun after synchronizing the migration filename.
- Production HTTP: homepage, app, resume, login, docs, 2027 internship/new-grad directories and Android guide returned 200. Enabled resume navigation was confirmed.
- API: production PostgreSQL, AI enabled, configured model `gpt-6-luna`, renderer `html-rendercv-v2.8-layout-6`. Unauthenticated documents, batches and source preferences returned 401. PATCH CORS preflights accepted both canonical origins and rejected an unrelated origin.
- Browser: an existing authenticated production session loaded saved jobs, opened the batch dialog, and read the existing resume library and credit balance. Recommendations loaded normally and had no Set controls. The browser was left on the production favorites page.
- No real resume was submitted to AI and no AI generation credits were consumed for release verification. Full batch generation, refunds, retry behavior, durable persistence, ZIP output and fact guards were covered by the automated/local checks; a 20-resume paid production run was not performed.

## Operational notes

The Git worktree remains uncommitted; deployment was direct from the verified working tree, as in the previous release. No Git push/merge was needed. Existing unrelated Mobile changes and local QA artifacts were preserved. Git automatic deployments remain in their prior configuration.

Previous rollback targets: Vercel `dpl_GqrHqkosDaUKpw9pZiKYaYTrbwmz`; Railway `4cfca377-155b-48e6-ac1c-ff0f85b1e572`. The additive private table can remain if rolling back application code.

Supabase's advisory scan reported no finding for `resume.job_sets`. Existing project-wide notices about other tables, RPC SECURITY DEFINER functions and password protection were outside this release and were not changed. References: [RPC function review](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable), [password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

## Fully English output follow-up

- User required all generated batch resumes to be English. Added `english.py` after tailoring, fallbacks and Education restoration, plus an independent publication guard in the worker. Every printed field must be English/Latin-script; translation coverage, numeric facts, structure and factual equivalence are checked before success. An invalid response gets one correction attempt, then the task fails with the existing full-credit refund. Original/review evidence remains unchanged. Existing output documents are not silently rewritten; regeneration applies the new pipeline.
- A Chinese synthetic resume was processed through real AI tailoring, translation/audit and PDF rendering. Its name, skills, locations, phone-extension label, education, titles, organizations, dates and bullets were all English. The extracted one-page PDF contained no non-Latin writing and the rendered page was inspected. Artifact: `/tmp/buganle-full-english-smoke.pdf` (synthetic data, not a user resume). The smoke ledger was isolated from preview storage.
- `conftest.py` now chooses isolated temporary test storage before application imports, preventing local tests from queueing work in the preview database.
- Validation: 115 backend tests passed with 11 production-only skips; those 11 PostgreSQL integration tests passed separately. Frontend resume tests (38), lint, TypeScript and the full production/docs build passed.
- API: Railway `8ba1e3ca-8a40-4010-a7b9-6fd2777b3718`, SUCCESS and readiness passed. The explicit 32-file runtime upload includes `english.py` and excludes tests/conftest/private runtime data. Manifest SHA-256 `c67ef2221e7fe1942452bf3a364d3e17b334b984be3d62aeb0630d9a0bfa8f0f`.
- Website: Vercel `dpl_7L9itjkxQMFhydBzw5krHEpVWeMn`, READY and promoted after API health. URL: https://buganle-website-pvvdc839m-cpcap1214s-projects.vercel.app. The canonical production app returned 200; its served client asset exactly matched the verified build containing **產生 N 份英文履歷**. API health confirmed production PostgreSQL and AI availability. No new schema migration was needed.
- Local preview was restarted with the same code. Existing user-generated documents and source preferences were retained. Browser automation was temporarily unavailable during this follow-up, so final deployment confirmation used provider status, canonical HTTP/client-asset verification and the real synthetic PDF check rather than claiming an additional live UI test.

## Shared English policy for all CV modifications

- Extended the language policy to full rewrites, single-bullet rewrites, batch tailoring, PDF imports and new CVs created from fit checks. Chinese content is translated before tailoring; already-English content requires no translation call. Single-bullet rewrites translate only selected bullet text. Original source evidence is retained, and full generated documents pass the publication language guard.
- Validation: 122 backend tests passed with 11 production-only skips; all 11 isolated PostgreSQL integration tests passed separately. Frontend resume tests (38), lint, TypeScript and the production/docs build passed. A real-provider synthetic smoke covered a Chinese full CV, a Chinese single bullet and an English single bullet; output and original evidence checks passed. Its isolated ledger recorded translation calls for only the two Chinese operations. No real user CV was submitted for this verification.
- API: Railway `1cf16479-c3b7-4ac2-a21e-c36e6fe95429`, SUCCESS. The 32-file runtime manifest SHA-256 is `fac098adfef70e7b3c28fe69824c6a84082b8d14c53db51ae7dc483caca54b55`; current sources match every uploaded file. Production health returned 200 with PostgreSQL and AI enabled.
- Website: Vercel `dpl_J94DBijtZNr3qNxC6jzQXFj8pFY4`, READY and promoted after API success. Immutable URL: https://buganle-website-909eceayr-cpcap1214s-projects.vercel.app. Canonical `/app` and `/resume` returned 200, and the served resume client asset exactly matched the verified build with `[NUMBER]` support. The restarted local preview returned 200. Browser automation remained unavailable, so no additional live browser interaction is claimed.
- No new schema migration, Git commit or push. Previous follow-up deployment IDs remain the rollback targets.

## Favorites categories follow-up

- Added All favorites, 2027 internships and 2027 New Grad category controls inside My favorites. Existing saved job cards can independently join either or both categories; the batch dialog receives only the active category's saved jobs. Categories use the existing owner-scoped durable job-set API. No new schema or API deployment was required.
- Lint, TypeScript, the production/docs build and all four job-set persistence/account-isolation tests passed.
- Website deployment `dpl_7eupYgCpqTtysuseme3k9KcMGCYH` was promoted to production. Immutable URL: https://buganle-website-cjc0pivg9-cpcap1214s-projects.vercel.app. Existing favorites were retained; no jobs were automatically added or assigned.

## Remove favorites categories

- At the user's request, removed both favorites category selectors, per-job membership controls and category-specific batch filtering. Favorites and the existing batch resume feature remain available. Existing private source preferences were retained; no user data was deleted.
- Lint, TypeScript, production/docs build and diff checks passed. Website deployment `dpl_6iP9ir8Mo36xVJ8F4teoJC8xkUzn` replaces the category UI release. No API or database change.

## PDF drag-and-drop upload

- Added a shared PDF drop zone to the resume import dialog (including batch source upload), the editor import panel and account CV import. Existing file pickers and consent steps remain. The drop handler rejects multiple files, non-PDF names, empty files and files over 10 MB; disabled/busy panels ignore drops.
- Lint, TypeScript and the production/docs build passed. Isolated handler checks covered valid files, invalid types, empty/oversized files, multiple files and disabled state. The local import dialog visibly displayed the drop zone. No user CV was submitted to AI during validation.
- Website deployment: `dpl_CFRnGKhhMRgq53w2cPKqbyW6YaFH`, immutable URL https://buganle-website-2qh4naoia-cpcap1214s-projects.vercel.app. No API/database change.

## Translation rejection repair

- Production runtime logs showed two PDF import ValueErrors. Removed two brittle translation gates: literal digit-token equivalence (which rejects faithful unit conversions) and an exact redundant audit key checklist. The independent semantic audit still requires factual completeness, English output and no unsupported claims; rejected translations now receive previous output plus field-specific corrections for automatic repair.
- Added regression coverage for 1萬 -> 10,000, audit replies without a redundant checklist and automatic correction of 30 APIs back to 3. All 123 backend tests passed, with 11 production-only skips. A real-provider synthetic Chinese import produced English, preserved numeric values and retained original bullet evidence. The user's CV was not used for the smoke test. No automatic retry or overwrite of user documents was performed.
- API deployment: `df004f9c-30e3-437c-89e5-b6123642c6c6`. Explicit 32-file runtime upload manifest SHA256: `d332dde26d6dde1fc8adaf055ae76d3ae0204580461a3c5dd4409f7ad4f1700a`. Local preview restarted with the same backend. Website and database were unchanged.

## Production batch completion storage fix

- Read-only diagnosis found six failed batch-tailor tasks created at 2026-11-02 18:17:53 UTC (2026-11-03 02:17:53 Asia/Taipei), each showing the generic processing error. All six had their reserved resume credits released. AI usage confirmed completed rewrite/profile calls after successful import/translation.
- Reproduced the generic failure in isolated PostgreSQL with the production backend role. The worker receives `owner` as `uuid.UUID`; `lock_owner` passed it directly to `hashtextextended`, producing `UndefinedFunction` before completion persistence. SQLite tests used string owners and missed this production-only type mismatch. Explicitly cast the advisory-lock input to text.
- Added a permanent PostgreSQL worker regression test that checks task success, durable batch status, document revision increment and retained successful usage credit. The isolated PostgreSQL suite passed all 12 tests; local batch/job-set tests passed all 11. Added task exception class/frame/schema-location logging without CV text or provider replies.
- API deployment `1b660019-f78a-4b3d-8a9a-a0683f60e288`; 32-file runtime manifest SHA256 `fbb9bf2c2b68c456ac757728ed12e4d06f241fc7a2d39059d3b7ea6224f403fb`. No schema/website change. Failed user tasks were not automatically rerun and user documents were not overwritten.

## Nonblocking batch PDF page-target notice

- Diagnosed the reported Biz Engineering document (`87c00f85-76cd-4e93-b9c5-4e1a7cdef21e`): revision 2, page target 1, completed render task `bd9f2fa7-602f-4952-b85f-894904ccc868`, actual pages 2, overflow true. The PDF renderer succeeded; the batch client incorrectly treated a target-page warning as a download error.
- Batch single/ZIP exports now allow successful multi-page PDFs and show a collapsible notice listing the actual page counts. Content and the selected page target remain intact; actual task failures still stop with their error. No new AI generation is required for export.
- Lint, TypeScript, production/docs build and diff checks passed. Website deployment `dpl_9QqKpJQmVMWjfoDPnkqGJfAz1w8F`; immutable URL https://buganle-website-a6sp90gkj-cpcap1214s-projects.vercel.app. No API or database change.

## Committed release

- Commit `0b0a3022f30c242d56327cbba4c52bd651abdf14` (`Add batch English CV generation and PDF uploads`) pushed to `origin/main`; remote main SHA matched exactly.
- The 45-file commit includes website/API runtime, regression tests, public CA, feature documentation and the already-applied migration. Unrelated Mobile edits, incidental lockfile churn, local screenshots and private deployment notes remain outside the commit.
- Final validation: 123 backend tests passed / 12 production-only skips, 12 isolated PostgreSQL tests passed, 38 resume + 4 analytics + 9 recommendation/location frontend tests passed, lint and TypeScript passed. The sanitized five-template typography test was rerun separately (1 passed). Production/docs build and credential/diff checks passed; example configuration contains placeholders only.
- Railway runtime upload was generated directly with `git show HEAD:<path>` for 32 explicit files, excluding environment/runtime data and tests. Deployment `f8eb1538-64d5-45de-8861-8e05d90ba82b` references commit `0b0a302` in its release message.
- Vercel prebuilt release `dpl_6GQC7pqSyd12WbQUAURcjdDdzUTA`: https://buganle-website-bnvzoopfv-cpcap1214s-projects.vercel.app. Existing production feature flag/API origin retained; canonical promotion follows API health.
- Supabase migration history confirmed `20261102163433` / `resume_job_sets`; no duplicate migration or user-data change was performed for this release.
- Release completion: Railway SUCCESS; Vercel promoted to canonical domains. Production homepage/app/resume returned 200, API health returned 200, unauthenticated document/batch access returned 401. Canonical static client assets matched the build containing PDF drag-and-drop and nonblocking page-target download notices. All 32 uploaded API files matched the committed runtime source.
