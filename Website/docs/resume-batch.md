# Batch job-specific resumes

The web app has three top-level tabs, shared by `/app` and `/resume` (`components/career/app-tabs.tsx`): **職缺**, **批量生成履歷** (`/app#view=batch`) and **履歷** (`/resume`). Builds without `RESUME_ENABLED=1` show only 職缺. Companies, saved jobs, 2027 實習 and 2027 New Grad live in the jobs sidebar (and the scrolling row on phones). The two 2027 lists are in-app job lists built from the curated directories' crawled job ids (`api.jobsByIds`), so jobs can be saved and hidden like any other; entries without a crawled job stay on the public `/internships/2027/` page only. Plans and upgrades live in the account menu.

**批量生成履歷** is a full page (`components/career/batch-resumes.tsx`), not a dialog: (1) pick the source resume from the library as cards, or upload a PDF; generated batch outputs are left out of the source list; (2) pick up to 20 jobs from saved jobs, or search every job (`browse_jobs`) and add results to this batch without saving them; jobs whose description is under 40 characters are marked and cannot be selected, and jobs with existing output are marked; (3) a sticky bar shows the credit cost, the remaining balance and why generation is blocked, if it is. Output history with per-batch progress, per-item edit/download/retry and ZIP download follows on the same page. The default selection includes the first 20 jobs without output records; the user can explicitly select previously generated jobs again. The saved-jobs page no longer carries a batch entry.

The page sends only the chosen job snapshots to the existing batch endpoint, without a `job_set_key`. History includes older batches to preserve access to previous outputs. Resume source preferences still use the private account-scoped source storage introduced by migration `20261102163433_resume_job_sets.sql`; its earlier collection names are internal and are not displayed. Local SQLite initializes the equivalent table automatically. The table remains protected with owner/key identity, account-deletion cascade, RLS and backend-only grants. Source changes require the current revision to prevent stale replacements. Before deploying, apply the migration; local validation never changes the hosted database.

Each job uses one existing `full` AI credit. PDF recognition also uses the existing daily AI request allowance. The default daily request cap is now 40, allowing a PDF import and a 20-job batch; explicit deployment overrides still apply. Subscription balances, document capacity, consent, original revision, description length, duplicate jobs and queue capacity are checked server-side. Creation and all credit reservations share one owner-locked transaction. Reusing the request UUID returns the existing batch without duplicate charges.

Batch outputs are separate documents; the original is unchanged. `batch_id`, `batch_status`, `batch_pending` and `batch_error` live in the existing document JSON. The batch queue itself uses the existing schema. Workers process the durable queue with leases; see [Throughput](#throughput) for the pools. Completion saves the audited output and original/proposed review content directly to its document, with a revision check to protect concurrent edits. Failed items refund their full credit and can be retried individually with renewed consent. Exhausted worker leases also mark the document failed. Manual rewriting of a finished batch document continues to use the editor's existing review/save flow. Duplicating a batch result clears batch membership.

Bullet rewriting and assessment reuse the existing engine. The additional profile pass reorders existing comma/semicolon/newline-separated skill groups by validated indices: it cannot introduce new skills. A separate evidence audit validates a rewritten summary; failed validation retains the source summary. Contact destinations and Education facts stay unchanged, with visible Chinese text translated into English. Per-document original/proposed differences are available in the existing review editor.

`GET /api/resume/batches` returns owner-scoped progress. `POST /api/resume/batches` accepts exactly one saved document/revision or uploaded document plus 1–20 jobs. `POST /api/resume/batches/{id}/export` lists successful documents for PDF rendering through the existing render endpoint and quotas. The UI renders each PDF, shows nonblocking actual-page-count notices when a page target is exceeded, then downloads `GET /api/resume/batches/{id}/zip`. Downloads can be retried using cached PDF tasks. ZIP names use a numbered, sanitized company/job title; missing or expired PDFs cause a retryable error. Browser closure stops download preparation; already queued render tasks continue in the background.

Each finished batch item queues its own PDF, so bulk download usually only packs the ZIP. `POST /batches/{id}/export` marks prepared PDFs `ready` (with page count and overflow); the page renders only the rest, at most two at a time to match the render pool and stay below the three-task account limit. Progress counts completed PDFs, followed by a separate packing stage. A failure stops scheduling new PDFs and drains both in-flight operations before unlocking retry. Retrying uses the existing render-task cache and quota checks. `scripts/resume-batch-export.test.mjs` covers a 20-document queue, out-of-order completion, failure draining and page closure.

Validation: `npm run lint`, `npx tsc --noEmit`, `npm run test:resume`, `npx vinext build` (Node 24), and `python -m pytest test_resume.py test_fit_check.py test_credits.py test_batch.py test_job_sets.py` in `resume-service`. Batch tests cover the 20-job limit, consent, ownership, stale revisions, idempotency, transaction rollback, refunds, retries, concurrent edits, ZIP contents, evidence guards, expired leases, and manual-editor compatibility.

Run `python scripts/verify-postgres.py` for isolated PostgreSQL migrations, restricted backend-role access, RLS/grants, account erasure, Set isolation, and Set-to-batch integration. This never modifies the hosted database.


## English-only batch output

`english.py` translates every remaining non-Latin visible field after bullet/profile tailoring, audit fallbacks and Education restoration. It covers names, locations, phone extension labels, summary, skills, entry titles/organizations/dates/locations, and every bullet, including excluded entries. Original/source/review text and Chinese editing explanations are retained for evidence and are not printed in the resume. Missing fields stay missing. Names use supplied English spellings or translation/transliteration; notes ask the user to verify proper-name spellings.

Translations must return exactly the requested fields, retain numeric facts, pass an independent meaning/completeness audit, satisfy the resume schema and contain no non-Latin writing. One correction attempt is allowed; failures leave the original intact and use the existing task-failure credit refund. The worker independently checks the final resume before saving success. Existing English fields avoid translation calls; English bullet suggestions never get replaced with the original Chinese during fallback. Email account names are never fabricated; international domains/URLs are encoded reversibly, and an unsupported international email local part requires a usable Latin-script address. `[數字]` becomes `[NUMBER]` in visible output.

Existing output documents are not silently rewritten. Regenerate a previous batch to obtain the new full-English output. Rendering and manual editor changes remain under the user's control. The batch action is labeled **產生 N 份英文履歷**.

`test_english.py` covers all visible fields, provenance/contacts, incomplete responses, untranslated content, unsupported facts/numbers, audit response compatibility, automatic correction retries, date punctuation, refund/publication gates and test-storage isolation. `conftest.py` selects temporary local test storage before importing app/engine/store so verification cannot enqueue test tasks in the user's preview database.


## Shared language policy for all AI CV changes

The shared `tailor()` entrypoint now translates Chinese/non-Latin source content before rewriting and validates the returned content again. English content takes the no-translation-call path. Full rewrites cover all visible CV fields; single-bullet rewrites translate only the selected bullet and keep other content/metadata unchanged. Source bullet text is restored to the original input for review after rewriting. Batch tailoring uses the same language policy and ranks translated skill groups without repeated translation requests for already-English content.

PDF CV import and new CVs prepared from a fit-check PDF are English as well. Fit-analysis evidence stays in its original language, and checking an existing resume does not silently rewrite that document. The original imported CV is retained in `base` when the fit-check creates a draft. Visible missing-value markers use `[NUMBER]`; the review UI recognizes this marker and legacy `[數字]`.


## PDF upload and production persistence

The shared `PdfDropZone` supports dragging one nonempty PDF up to 10 MB into resume import (including batch sources), editor import and account CV import. It supplements existing keyboard-accessible file pickers and consent controls. Dropping a file does not bypass consent or validation.

Translation accepts equivalent numeric formatting and unit conversions, while its independent audit checks semantic completeness and factual support. A correction retry receives the previous translation and specific audit issues; a redundant response-key checklist is not a publication requirement.

Production owner locks explicitly cast account UUIDs to text before hashing, including when the ID came from a PostgreSQL worker row. `test_batch_production.py` verifies completed batch persistence, document revision/status and credit accounting under the restricted PostgreSQL role. Task failure logs include only exception type, frame locations and schema paths, without CV text or provider replies.


## Throughput

Measured 2026-11-21. Before this change a 20-job batch ran two items at a time (two worker threads), each item took ~15 s in production with the score call as its slowest branch, and PDFs were rendered only when the user pressed download, launching Chromium for every file: roughly 150 s of AI work plus 35–50 s of PDFs.

- **Pools.** `worker.run` starts one AI dispatcher and its runner threads (`RESUME_AI_CONCURRENCY`, default 12) and separate PDF render threads (`RESUME_RENDER_CONCURRENCY`, default 2). Only the dispatcher polls an idle queue, so database load does not grow with concurrency. Runner threads are daemons; an interrupted task keeps its lease and is retried after it expires, as before.
- **Fairness.** `claim(kinds, owner_cap)` leases tasks of one pool only, prefers the account with the fewest running tasks, and holds an account at `RESUME_AI_PER_OWNER` (default 10) while others have work. PDFs never wait behind AI work. Per-account limits count AI and PDF tasks separately, so PDFs prepared for a finished batch do not block the next batch or an AI request.
- **Wake-up.** The API notifies in-process workers after queueing work, instead of waiting for the five-second poll.
- **Prepared PDFs.** A successful batch item queues its render task under the same cache key as `POST /documents/{id}/tasks` (`engine.task_cache_key`), so a download reuses it.
- **AI calls.** One keep-alive HTTP client per task event loop; usage-ledger writes run off the event loop; a process-wide gate (`RESUME_AI_MAX_CALLS`, default 40) halves on provider 429s and recovers gradually. The account limit observed on 2026-11-21 was 2M tokens and 5,000 requests per minute; a 20-job batch uses roughly 300k tokens. Payloads put the shared resume before the job, and batch calls send a hashed `prompt_cache_key`, so items of one batch can share a cached prompt prefix (previously 0 cached tokens). The rewrite audit is skipped when no rewrite survived the local checks.
- **Scoring.** The score call uses `reasoning_effort=low` (`RESUME_AI_FAST_EFFORT`) and asks for reasons and improvements of at most 40 Chinese characters. In a live comparison (one resume, three jobs, two repeats per arm) median latency fell from 7.4 s to 3.45 s; score totals stayed within the default setting's own run-to-run spread. Audits caught the same planted fabrications at low effort but were barely faster, so audits, skill ranking (less reliable at low effort) and all writing calls keep the model default. Deferring scoring until after an item completes was rejected: the editor switches to review mode when an assessment arrives and the extra revision would force a second PDF.
- **Timing logs.** The `resume.perf` logger writes `task_done` (queue wait, run time, outcome) and `ai_call` (phase, status, seconds, prompt/cached/completion tokens) lines, plus the provider rate limits once per process. No CV text, prompts or replies are logged.

`scripts/batch-benchmark.py` runs a 20-job batch end to end in a throwaway SQLite store with the real worker pools and Chromium, sleeping the production-measured latency for each AI phase (scaled by `--scale`). At `--scale 0.25`: before, all resumes 35.4 s and all PDFs 50.6 s; after, 5.7 s and 10.0 s. That is about 141 s versus about 23 s of AI time at production latency. `test_speed.py` covers the pools, fairness, prepared PDFs, export readiness, bulk reservations, the call gate and request options; `test_batch_production.py` checks fair claiming and prepared PDFs on PostgreSQL.

### Database round trips

The API runs in Railway Singapore and the database in Supabase Tokyo (`ap-northeast-1`); every round trip costs ~80 ms and Railway has no Tokyo region. On 2026-11-21 the deployed worker needed ~0.7 s to lease each task, and every API request ran its synchronous database work on the single event loop, so the batch page's five parallel requests were served one after another. Changes:

- Endpoint database work runs in the threadpool (`run_in_threadpool`), so requests overlap instead of queueing on the event loop.
- The pool tests only connections idle for more than 30 s (`store.CHECK_IDLE_SECONDS`) instead of every checkout. Read-only endpoints use `connect(autocommit=True)`, which skips the BEGIN/COMMIT round trips.
- `GET /job-sets` reads existing rows without the account lock and the `INSERT … ON CONFLICT` writes it used to run on every load.
- `POST /batches` reads the idempotency check and every limit in one query, then pipelines its four inserts (`store.pipeline`): about 7 round trips instead of 15. A confirmed subscription tier is reused for 30 s per token (`RESUME_TIER_CACHE_SECONDS`); failures are never cached.
- `GET /documents?sources=1` leaves out batch outputs. The batch page lists source resumes with it instead of downloading every generated resume (1.45 MB for the largest account).
- `worker.claim_many` leases every free slot in one transaction with a unique token per task. The pools sweep expired leases at most every 30 s; `claim()` still sweeps on every call.

`scripts/latency-benchmark.py` boots an isolated PostgreSQL behind a proxy that adds 80 ms of round-trip latency and times what a user waits for. Deployed version, then this change:

- batch page load: 731 ms, then 286 ms
- job-sets: 728 ms, then 185 ms
- creating a 4-job batch: 1,300 ms, then 617 ms
- leasing 12 tasks: 8,089 ms, then 596 ms

These figures leave out Supabase Auth and the subscription function, which the benchmark mocks without latency. `test_latency.py` and `test_batch_production.py` cover the behaviour.
