# Resume workspace

The same editor supports loopback previews and an authenticated, shared service. **The website and authenticated API were deployed on 2026-11-02.** The API is `https://resume-api-production-c24f.up.railway.app`; Vercel production has `RESUME_ENABLED=1` and `RESUME_API_URL` set to that origin. Builds without these settings still hide public navigation. Vercel Git auto-deployment remains disabled. See `../docs/deployment-2026-11-02.md` for deployment and verification details.

## Local preview

Use Node 24, Python 3.12+ and uv. From `Website`:

```sh
npm run dev:resume
```

Open `http://127.0.0.1:3100/resume`. The launcher reads `resume-service/.env.local`, starts the Python service on 127.0.0.1:8766, and starts the frontend on 127.0.0.1:3100. Both ports are fixed; an occupied port causes startup to stop instead of silently selecting a different URL. Run `uv run --project resume-service playwright install chromium` on a new machine.

Copy `config.example` to `.env.local` and set `RESUME_OPENAI_API_KEY` to enable AI. The file is ignored by Git and never copied into the Docker image. Restart the launcher after changing it. Legacy `OPENAI_CV_API_KEY` and `OPENAI_API_KEY` remain fallbacks. Frontend variables must never contain secrets. Missing credentials leave editing and real PDF exports available; demo suggestions are explicitly fictional and never call a provider.

Local requests require a private proxy token and a browser session cookie. A signed-in Supabase user gets a separate owner namespace. Local drafts remain in the ignored `.runtime/resumes.sqlite`. Existing local drafts and old PDFs are retained. Local guest drafts are not uploaded or migrated into an account automatically.

## Local website with production cloud storage

```sh
npm run dev:resume:cloud
```

This starts the same loopback-only website/API on ports 3100/8766, using the production database and real Supabase login. It loads the common AI settings from `.env.local` and the server-only database settings from `.env.cloud.local`. The cloud file is ignored by Git and restricted to its owner (`0600`). `npm run dev:resume` still uses SQLite and refuses cloud database settings; switching modes never silently moves data.

The configured connection uses the Supavisor session pooler, the dedicated `resume_backend` role and `sslmode=verify-full`. Its trusted CA comes from the [official Supabase dashboard source](https://github.com/supabase/supabase/blob/master/apps/studio/hooks/custom-content/custom-content.json), and is saved under `.runtime/cloud/`. The backend role has no superuser, role administration, database creation or RLS-bypass privileges. It has explicit policies/grants for the five private resume tables, and cannot read `auth.users`. It is not a browser role.

The cloud preview requires a private loopback proxy key in addition to the user's bearer token. Only the checked Vite proxy can forward the two development origins (`localhost:3100` and `127.0.0.1:3100`). Anonymous access remains rejected. This does not open the API to the network or change the production HTTPS origin policy.

The signed-in account's nine existing saved SQLite documents and 61 retained revisions were copied to its cloud namespace, preserving IDs and keeping the SQLite original. Every imported document and history body was compared with its local original. `migrate_local.py` supports a read-only dry run, imports only an explicitly verified account, and never overwrites a cloud document. It intentionally does not copy guest documents, old tasks or cached PDFs. The production browser login/sync verification is recorded in `../design-qa/cloud-live/README.md`.

## Later website/API deployment

1. `Crawler/supabase/migrations/20261030180558_resume_workspace.sql` and `20261030180605_resume_backend_role.sql` are already applied to BuGanLe. The local filenames match the recorded remote versions. The service does not run DDL in production. Back up the database as part of normal operations.
2. Configure server variables from `config.example`: `RESUME_MODE=production`, `RESUME_DATABASE_URL` (the dedicated backend role / verified TLS connection), `RESUME_ALLOWED_ORIGINS` (exact HTTPS origins), Supabase URL/publishable key and a server-only AI key. Use the Supabase session pooler or a direct PostgreSQL connection; this service uses transactions and advisory locks. Put the CA on the hosting service and update `sslrootcert` for that filesystem. Do not enable `RESUME_LOCAL_PROXY` on the public host. Never place the connection string in website variables.
3. Build the container from the **repository root**: `docker build -f Website/resume-service/Dockerfile -t buganle-resume .`. It includes pinned Python dependencies, Chromium and the same fonts/layout files as the website. Run behind HTTPS. One API process runs the worker pools by default: up to 12 AI tasks at once (`RESUME_AI_CONCURRENCY`, at most 10 per account while others wait, `RESUME_AI_PER_OWNER`) and two PDF render threads (`RESUME_RENDER_CONCURRENCY`). See `../docs/resume-batch.md#throughput`. For separate workers, set `RESUME_RUN_WORKER=0` on API instances and run `uv run --no-sync python worker.py` against the same database on worker instances.
4. Build the static website with `RESUME_ENABLED=1` and `RESUME_API_URL=https://<service-origin>`. Those are public configuration values; the API is under `/api/resume` on that origin. An enabled production build rejects a missing/non-HTTPS service URL, embedded credentials, query parameters or fragments. Build without those settings to keep entry points hidden. Login reuses the existing `/login` provider page and `/app` OAuth callback, then returns to the requested resume route. A missing/invalid session never gets a production guest cookie.
5. Verify the actual hosted OAuth callback, CORS origins, AI billing/model permission and container readiness before public exposure. Production storage and real Google OAuth were tested through the local website; the deployed API container and live AI credentials remain untested.

The Dockerfile is supplied for later deployment. No Docker engine was available in this session, so the image itself was not built here.

## Data, privacy and concurrency

- The latest document contents, job snapshots, queued task snapshots and PDF/PNG bytes are durable in the private `resume` PostgreSQL schema. PDFs are stored in the same database to make account/document deletion atomic; no public object URLs or separate cleanup service are needed.
- Every API read/write validates the Supabase bearer token with `/auth/v1/user`, then scopes the query to that identity. The private schema has RLS enabled, policies restricted to `resume_backend`, and no schema/table grants to `anon`/`authenticated`. The API never trusts a client-supplied owner ID.
- Foreign keys to `auth.users` cascade through drafts, history, queue, artifacts and usage when the existing account-deletion flow deletes a user. Document deletion removes all its artifacts and snapshots; a worker finishing after deletion cannot recreate them.
- Edits autosave after 1.6 seconds. `/resume` opens the account's searchable library, ordered by most recent update; only an explicit document ID opens its editor. The editor's “我的履歷” link saves pending edits before returning to the library. A job-specific entry still creates and opens the requested tailored document. While the workspace is visible, focus/reconnect and a 30-second poll check a lightweight revision index, then fetch only changed documents. Clean drafts receive remote updates automatically.
- Each library row offers rename, duplicate and delete without entering the editor. Rename reads the latest document and saves only the title change with an expected revision; duplication preserves the complete saved content and settings under a new ID. Deletion requires confirmation and rejects a document updated since the dialog opened. All three operations use the same account-scoped API as the editor.
- Saves use expected revisions. Concurrent saves return 409 instead of overwriting another device. The conflict panel keeps the local draft and offers a new copy or an explicitly confirmed switch to the latest saved version. Remote deletion offers the same copy/discard choice. Editor whitespace and array ordering are preserved verbatim. Content comparison ignores object-key order and optional review defaults, so an unchanged API roundtrip does not requeue autosave. Unchanged PUTs keep the revision counter and update time unchanged; the counter is only for concurrency control.
- Unsynced edits are backed up in this browser's local storage, separated by account, local/cloud mode, document and editor. They survive reloads and browser restarts; successful saves remove matching backups. Old revisions remain marked as conflicts after recovery. A backup of a remotely deleted document can be recovered from its original resume URL. These backups stay on this device until saved/discarded; clearing browser data removes them. This is recovery for an already loaded editor, not an offline-first application that can start without the service.
- Network/server failures pause saves and retry after reconnection or a successful revision check. A lost successful save response is acknowledged by matching the server content. The client refreshes an expired token once; account changes invalidate in-flight responses and cannot submit the previous account's draft with another account's token. Expired login and browser storage failures have explicit status messages.
- Queue claims use row locks / `SKIP LOCKED`, a ten-minute lease and a unique lease token. A live worker renews its lease every minute, so a slow AI chain is never reclaimed and paid for twice; an AI task is stopped after 20 minutes (`RESUME_TASK_DEADLINE_SECONDS`), failed and refunded. Work queued by the API wakes the same process's workers immediately; separate worker processes and idle pools poll every five seconds. A crashed task is retried up to three attempts; a late worker cannot publish over its replacement. Successful AI results remain proposals, never automatic edits to a newer document.
- Each AI call makes up to three attempts on rate limits (except exhausted quota), 500/502/503/504 and connection failures, with jittered backoff capped at 10 s (`Retry-After` honoured within that cap). A read timeout is not retried because it already used the 100 s per-call budget. Every attempt is recorded in the usage ledger.
- A maintenance pass runs hourly while a worker is running. PDFs and terminal task snapshots expire after seven days; users can regenerate expired PDFs. AI usage history is retained for the rolling 24-hour limit. Drafts remain until deleted. Saving and SQLite import no longer create historical document snapshots; the history endpoint and restore UI have been removed. At the user's request on 2026-10-31, all 64 cloud history rows and 496 local SQLite history rows were deleted. The 3 cloud documents and 9 local documents, including their content, owners, concurrency counters and timestamps, were verified unchanged. The empty legacy `revisions` tables remain for schema compatibility. See `../design-qa/latest-only-save/README.md` for cleanup evidence. No website or API deployment was performed.
- Defaults: 50 documents per account, 20 AI operations per rolling 24 hours, 100 queued PDF exports per day, three active jobs per account, 500 active jobs globally. Every account additionally receives lifetime credits of 1 full tailoring and 5 bullet rewrites. Pro adds 30 full tailoring and 100 rewrites; Ultra (`不幹了_ultra`) adds 100 full tailoring and 500 rewrites per Asia/Taipei calendar month. Tier changes retain current-month usage. Free credits are used first. The authenticated subscription-status function verifies access server-side; outages fail closed. Reservations use the account database lock, deduplicated tasks consume once, and failed work refunds its reservation. The durable `resume_credits` ledger survives document deletion and daily cleanup. PDF import and gap analysis retain the independent daily abuse limit. Apply migration `20261101160000_resume_credits.sql` before starting this version. These quotas are server-enforced; repeated identical queued task submissions reuse one job without extra AI quota.
- Production uses browser HTML for immediate editing previews and queues PDF generation only on export. The CPU-heavy synchronous preview endpoint is local-only.
- PDF input is capped at 10 MB/20 pages/60,000 extracted characters. A streaming request limit also rejects oversized bodies without Content-Length. Password-protected, scanned and invalid PDFs get actionable errors. Parsed content is reviewed before replacing the base resume. Original uploads are not retained.
- AI requests require consent, use `store: false`, retain original bullet text, reject new numeric claims and run a semantic audit. This reduces fabrication but cannot prove every claim; users still approve individual changes. No live AI test was performed because the user chose to configure the key later.

## Editor and PDF behavior

The selected base/tailored version drives both preview and download. Existing base resumes can be reused for another job; documents can be renamed and duplicated. Imports never directly overwrite the tailored version. Accept/keep actions affect only the selected proposed change and preserve unrelated edits and original ordering.

`public/resume-layout.js` and `.css` render both browser and Chromium PDFs. Both templates follow RenderCV v2.8 entry ordering, fonts, section rules and typography, with A4 as the page override. Education uses the requested school/date first row and degree/location second row; dates remain on one line in a content-sized right column. Classic retains plain contact labels and full-width highlights, matching supported RenderCV customization options. The browser and PDF still share the HTML/CSS renderer; PDF export does not invoke the RenderCV CLI. Both templates retain all pages and report overflow. See `../design-qa/rendercv-format/` for the official RenderCV reference PDF and comparison fixture. Fonts are bundled; Noto Sans TC adds Chinese coverage under the included OFL license. Network requests are blocked during rendering. Text uses DOM textContent rather than HTML interpolation. Long CJK paragraphs and unbroken identifiers paginate without losing their tail.

## Verification

From `Website` (Node 24):

```sh
npm run test:resume
npx tsc --noEmit
npx oxlint components/resume lib/resume components/career/career-app.tsx app/login/login.tsx vite.config.ts
npx vinext build
```

From `Website/resume-service`:

```sh
uv run --locked pytest -q test_resume.py
uv run --locked python scripts/verify-postgres.py
```

The PostgreSQL verifier creates a temporary loopback cluster, applies both actual migrations and connects the API with the limited backend role. It checks production auth/CORS, independent sessions editing the same account, concurrent writes and conflict copies, latest-only saves without historical snapshots, unchanged-save deduplication, deletion visibility, deduplication, cross-account access, leases, persisted PDF text, browser-role denial, backend privileges, trusted local proxy, account-scoped SQLite import and account erasure, then stops/removes the cluster. Set `PG_BINDIR` if PostgreSQL binaries are elsewhere. Provider/auth responses in automated tests are controlled fixtures; no real accounts are created. Frontend tests cover draft recovery, account separation, concurrent backups, token refresh and account changes during requests. All resume fixtures are fictional.

### AI token and cost ledger

Every API response is recorded in the private `ai_call_usage` table before
parsing generated content. A full rewrite groups rewrite, audit and score calls
under one operation ID; a single bullet rewrite groups rewrite and audit.
Records include provider response/model IDs, input/cached/output/total tokens,
HTTP status, USD cost and the pricing snapshot used. Prompts and resume content
are not stored in this ledger. Network failures or missing usage/pricing have
unknown (NULL) cost, not zero. Cached tokens are a subset of input tokens.

Costs use actual provider token usage and published standard rates, not an
invoice: taxes, negotiated discounts and account adjustments are not included.
New models require an explicitly verified rate in `ai_meter.py`.
Local SQLite creates the table on startup. Before deploying this version to
PostgreSQL, apply `20261102020000_resume_ai_call_usage.sql`.

Full and single-bullet rewrites use GPT-6 Luna by default, including their audit and scoring calls. Set RESUME_AI_MODEL to override the service model.

### AI processing latency

Full rewrites run original-resume scoring alongside the rewrite/semantic-audit
branch. Batch summary/skill selection and summary auditing run alongside both.
Each generated branch still completes its independent factual checks before
the combined result is published. A failed branch cancels and drains its sibling
calls before the existing failure/refund handling runs.

Batch items reuse an audited source translation across the service's AI worker
threads, including when several start at once. Reuse is isolated by account, batch,
model and the complete source content, and returns independent copies. The
in-process cache keeps up to 64 completed/in-flight entries and reuses completed entries for one hour. Failures are not
cached. A restart or separate process/replica may translate the source again.
PDF parsing already happens once before job-specific batch tasks are created.

Fit-check uploads now return the parsed resume in its original language with
the report, without waiting for English translation. Translation and its audit
run when an English rewrite is requested. The standalone PDF import continues
to prepare an English resume as before.
