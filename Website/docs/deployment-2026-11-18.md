# Web app loading and motion release — 2026-11-18 (Asia/Taipei)

- Website deployment: `dpl_8nEH6CQ9WmFkM6WpMi14eqFF9sRW`, READY and promoted to https://www.buganle.com, created 16:27.
- Immutable URL: https://buganle-website-5xisxwxg5-cpcap1214s-projects.vercel.app.
- Source: branch `claude/smoother-app-loading` at `71e9eb0`, on top of `main` `31d1f08`. Replaces production deployment `dpl_CgCwPR2V5SRCAc15zR9mewt2bg5g` (12:01 the same day).
- Change: `/app` renders the signed-in layout from the persisted Supabase session before INITIAL_SESSION, requests recommendations in parallel with the profile and shows the list skeleton instead of 正在同步帳號資料. Delayed skeleton fade-in, no entrance replay in the detail rail, 返回列表 restores the list scroll and the rail keeps the selected job in view.
- Website-only prebuilt deployment with Node 24. `vercel pull` again returned masked `RESUME_ENABLED` / `RESUME_API_URL`; the build used `RESUME_ENABLED=1` and `RESUME_API_URL=https://resume-api-production-c24f.up.railway.app`. No Railway resume service or database change.
- Validation: TypeScript, lint, recommendation tests and the production build passed. After promotion `/`, `/app`, `/resume`, `/login`, `/internships/2027`, `/new-grad/2027` and `/docs/` returned 200. Live `/app` in headless Chromium: no page errors, an invalid stored session falls back to 所有職缺, 返回列表 kept scrollY 900, opening a job left the window at the top and scrolled only the rail.
- Not verified live: a real signed-in session (no test account in the headless browser).
- Rollback: `vercel promote buganle-website-3bqkzg7bq-cpcap1214s-projects.vercel.app`.

## Resume page speed follow-up — 17:14–17:17

- Cause: every authenticated resume API request opened a new TLS connection to the Supabase session pooler and made its own Supabase Auth call, on a single uvicorn worker whose synchronous database calls serialized the 4 parallel page requests. `/batches` also ran one task query per document, and the batch page waited for all four requests before rendering anything.
- API: Railway `4a92b156-50d9-40f9-b8b8-5c7a94099aa5`, SUCCESS, from commit `4b4413a`. psycopg-pool (max 6, `RESUME_DB_POOL_SIZE`), 60 s verified-token cache bounded by the JWT `exp` (`RESUME_AUTH_CACHE_SECONDS`), single-query `/batches`, gzip for JSON over 2 KB. Upload: 75 files from `git archive HEAD` (service sources without tests/conftest, lockfile, Dockerfile, CA, resume layout assets, resume and career fonts minus the subsetting TTF); no environment or runtime data. Previous deployment `b0217a0e-b1a9-4a3b-bb09-e8d066562167` is the rollback target (`railway redeploy` of that ID).
- Website: `dpl_3Qu8smm4VVyhfwcLwSmgDJgnuvP5`, READY and promoted, https://buganle-website-dq1py0ur3-cpcap1214s-projects.vercel.app. The batch page now loads library, batches, credits and AI status independently and polls batches only; `/resume` requests the library alongside health. Rollback: `vercel promote buganle-website-5xisxwxg5-cpcap1214s-projects.vercel.app`.
- Validation: 147 backend tests (new `test_auth_cache.py`) and the 12 isolated PostgreSQL tests passed; 43 resume frontend tests, TypeScript, lint and the production build passed. Live: API health 200 with PostgreSQL and AI, container started and connected through the pool, unauthenticated `/documents` and `/batches` 401, foreign origin 403, website origin preflight 200; `/`, `/app`, `/resume`, `/login`, `/docs/` 200 and the served CSS matches the build.
- Not verified live: signed-in timings before and after (no test account in this session).

## Onboarding and credit upsell — 18:29

- Website: `dpl_BVFNzCfhCQubZTRaJAqr7Xc6ooAx`, READY and promoted, https://buganle-website-b684exdr5-cpcap1214s-projects.vercel.app. Commits `1025e11` (three-step onboarding for accounts without roles, cities or job types; 先逛逛職缺 skip per browser session; 讓推薦更準 panel) and `7a75d59` (plan offers where AI resume credits run out: editor AI panel, bullet suggestions, fit checks, batch page; `upsell_viewed` / `upsell_clicked`). No API or database change.
- Validation: TypeScript, lint, 43 resume tests and the production build passed. Live `/app` with a simulated new account (Supabase account requests stubbed in the browser, analytics blocked, nothing written to production) at 1280 and 390 px: all three steps, the saved profile shape (roles, cities, `job_types`, quick completion), landing on 為你推薦 with the toast and the 讓推薦更準 panel, skip, no reappearance after reload, and 開始設定 reopening it; no page errors. The batch upsell (free with 0 credits; Pro with fewer credits than the batch) was checked locally with stubbed API responses. The editor's upsell was not rendered in a browser.
- Not verified live: a real Google/Apple sign-up.
- Rollback: `vercel promote buganle-website-dq1py0ur3-cpcap1214s-projects.vercel.app`.

## Feedback button on the batch page — 21:22

- Website: `dpl_92nq5q8Mm9vNjV4qKBfGbqAgphX2`, READY and promoted, https://buganle-website-563tdmt60-cpcap1214s-projects.vercel.app. The floating 意見回饋 button now sits above the batch page's docked submit bar (and credit offer) instead of covering the generate button.
- Validation: TypeScript and lint passed. Locally, with stubbed account and API responses, the button and dock did not overlap at 1280 and 390 px in three states (enough credits, no credits, too few for the batch). Live `/`, `/app`, `/resume` returned 200 and the served CSS contains the change.
- Rollback: `vercel promote buganle-website-b684exdr5-cpcap1214s-projects.vercel.app`.

## Batch page subtitles removed — 2026-11-19

- Website: `dpl_6HHZtYC3VqH32ad5Has726k5ocF6`, READY and promoted, https://buganle-website-5jlfuf8po-cpcap1214s-projects.vercel.app. Removed the line under 批量生成履歷 and the upload card's description; the title and credit count are vertically centred and the upload card centres its icon and label.
- Validation: TypeScript and lint passed; checked locally at 1280 and 390 px with stubbed data. Live `/`, `/app`, `/resume` returned 200.
- Rollback: `vercel promote buganle-website-563tdmt60-cpcap1214s-projects.vercel.app`.

## AI 履歷 landing page — 2026-11-19 14:15

- Website: `dpl_5nrxBkazgFoaehV66QU6a8J4YMV9`, READY and promoted, https://buganle-website-j5gqni5qe-cpcap1214s-projects.vercel.app. Commit `630f946`: new indexable `/ai-resume/` (title 「AI 履歷產生器｜一次為多個職缺客製專屬履歷｜不幹了」, canonical `https://www.buganle.com/ai-resume/`) in the homepage style, reusing `BatchPanel`, `useReveal` and `d` from `app/_home/home-page.tsx`. Added to `public/sitemap.xml`; the homepage footer's AI 履歷 link now points to `/ai-resume/`. `/resume` stays `noindex, nofollow`.
- Prebuilt with Node 24 (`vercel build --prod`, `prepare-vercel-output.mjs`, `vercel deploy --prebuilt --prod`), `RESUME_ENABLED=1`, `RESUME_API_URL=https://resume-api-production-c24f.up.railway.app`. No API or database change.
- Validation: lint, TypeScript and 43 resume tests passed; `/verify` reported ENV (pytest not on PATH for the branch's backend tests). Checked locally at 1440 and 500 px. Live: `/`, `/ai-resume/`, `/app`, `/resume`, `/agent/`, `/internships/2027/`, `/sitemap.xml` 200; the served HTML carries the title, `index, follow`, canonical, hero and FAQ text; the sitemap lists `/ai-resume/`.
- Rollback: `vercel promote buganle-website-5jlfuf8po-cpcap1214s-projects.vercel.app`.

## Homepage feature tour — 2026-11-19 15:58

- Website: `dpl_EpnA1h3dGs3ECNikJ6T14W2NiXNt`, READY and aliased to www.buganle.com, https://buganle-website-dx5pneu6n-cpcap1214s-projects.vercel.app. Commit `cb5da90`: the homepage introduces every feature as a numbered tour (01 找職缺, 02 推薦, 03 適配度檢查, 04 AI 改履歷, 05 批量客製, 06 AI 代投) followed by a Free/Pro/Ultra plans section from the new shared `lib/career/plans.ts` (also used by the web app's plans page). The single-line rewrite card moved to `components/ai-resume/rewrite-card.tsx`, shared with `/ai-resume/`. The deploy command ran twice from the same prebuilt output; `buganle-website-qlzlukgqo` is the identical first copy.
- Prebuilt with Node 24, `RESUME_ENABLED=1`, `RESUME_API_URL=https://resume-api-production-c24f.up.railway.app`. No API or database change.
- Validation: lint, TypeScript and 43 resume tests passed; `/verify` reported ENV (pytest not on PATH for the branch's backend tests). Checked locally and live at 1440 and 390 px in Chrome: no page errors, no horizontal scroll. Live `/`, `/ai-resume/`, `/app`, `/resume`, `/agent/`, `/internships/2027/`, `/new-grad/2027/`, `/docs/` 200; the served homepage contains the tour and plans sections.
- Rollback: `vercel promote buganle-website-j5gqni5qe-cpcap1214s-projects.vercel.app`.
