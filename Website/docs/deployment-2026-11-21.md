# Batch resume speed-up — 2026-11-21 (Asia/Taipei)

Source: `main` at `e2cbab4` (PR #33). Details and measurements: `docs/resume-batch.md#throughput`.

## Resume API — 21:17

- Railway service `resume-api`, deployment `d391ce75-6f29-4662-a397-bcb88aa64864`, SUCCESS.
- Upload: 74 files from `git archive HEAD` with `railway up <dir> --path-as-root --no-gitignore`:
  - service sources, without tests, `conftest.py` or scripts
  - lockfile, Dockerfile and the database CA
  - resume layout JS/CSS, resume fonts and career WOFF2 subsets
  - no environment files or runtime data
- No environment variable changes. The new defaults apply:
  - `RESUME_AI_CONCURRENCY=12`, `RESUME_AI_PER_OWNER=10`
  - `RESUME_RENDER_CONCURRENCY=2`, `RESUME_AI_MAX_CALLS=40`
  - `RESUME_AI_FAST_EFFORT=low`, `RESUME_DB_POOL_SIZE=8`
- No database migration.
- Live checks:
  - Health 200: PostgreSQL, AI enabled, `gpt-6-luna`.
  - Container started and served health checks.
  - Unauthenticated `/documents` and `/batches` returned 401.
  - A foreign origin returned 403.
  - The website-origin preflight returned 200.
  - Production queue empty (no stuck tasks).
- Rollback: `railway redeploy` of `4a92b156-50d9-40f9-b8b8-5c7a94099aa5` (2026-11-18).

## Website — 21:25

- `dpl_A8Xzau5j9gCcd1gfgaDV6dW6zzdD`, promoted to https://www.buganle.com. Immutable URL: https://buganle-website-7gx5tzs7u-cpcap1214s-projects.vercel.app.
- Prebuilt with Node 24.7:
  - `vercel build --prod` with `RESUME_ENABLED=1` and `RESUME_API_URL=https://resume-api-production-c24f.up.railway.app`
  - `node scripts/prepare-vercel-output.mjs` (its resume-enabled check passed)
  - `vercel deploy --prebuilt --prod`
- Change: 全部下載 renders only the PDFs the server has not prepared yet.
- Live checks:
  - `/`, `/app`, `/resume`, `/login`, `/docs/` and `/ai-resume` returned 200.
  - `/resume` is enabled.
  - The served `career-app` chunk contains the new download logic.
- Rollback: `vercel promote buganle-website-dx5pneu6n-cpcap1214s-projects.vercel.app` (`dpl_EpnA1h3dGs3ECNikJ6T14W2NiXNt`).

## Not verified live

- No real batch ran in production during the deployment: there was no traffic and no test account.
- The first real batch should show these `resume.perf` lines in `railway logs --service resume-api`:
  - `task_done` with a short `waited`
  - `ai_rate_limits`
  - prepared `render` tasks
- Watch Railway memory: each render thread keeps a Chromium while busy and releases it after 2 idle minutes.
- Watch the Supabase pooler for the pool raised to 8.
- Watch `cached=` in `ai_call` lines.

## Resume API round trips — 22:17 (PR #35, `main` at `051c2f5`)

- Cause: the API (Railway Singapore) and database (Supabase Tokyo) are ~80 ms apart per round trip. Endpoints ran synchronous database work on the event loop, so parallel page requests queued. Job-sets, batch creation and task leasing took many round trips. Details: `docs/resume-batch.md#database-round-trips`.
- API: Railway `c5e7dc50-ab18-4133-88c1-faae3deccba5`, SUCCESS.
  - Same 74-file upload procedure as above.
  - No environment or database change. New optional variable: `RESUME_TIER_CACHE_SECONDS` (default 30).
  - Live checks: health 200 (PostgreSQL, AI, `gpt-6-luna`); `/batches` and `/documents?sources=1` returned 401 without a session; a foreign origin returned 403; the preflight returned 200.
  - Rollback: `railway redeploy` of `d391ce75-6f29-4662-a397-bcb88aa64864`.
- Website: `dpl_4KfAQurbJnD5o3dGna1MjWC5yj9k`, promoted. Immutable URL: https://buganle-website-qut4mw68c-cpcap1214s-projects.vercel.app.
  - Same Node 24 prebuilt procedure as above. The resume-enabled check passed.
  - The batch page lists source resumes with `/documents?sources=1`.
  - Live checks: `/`, `/app`, `/resume`, `/login`, `/docs/` and `/ai-resume` returned 200; the served chunk contains the new request.
  - The `package-lock.json` rewrite from the build was reverted.
  - Rollback: `vercel promote buganle-website-7gx5tzs7u-cpcap1214s-projects.vercel.app`.
- Benchmark at 80 ms injected RTT (`scripts/latency-benchmark.py`):
  - batch page load: 731 ms → 286 ms
  - creating a batch: 1,300 ms → 617 ms
  - leasing 12 tasks: 8,089 ms → 596 ms
- Not verified live: signed-in timings (no test account). The next real batch's `task_done` lines should show `waited` under a second for every item.
