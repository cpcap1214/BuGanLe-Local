# Homepage redesign release — 2026-11-17 (Asia/Taipei)

- Website deployment: `dpl_HJH2eGzpU2tjLgKJJtDwRYVdZsW2`, READY and promoted to https://www.buganle.com, created 15:36.
- Immutable URL: https://buganle-website-cqsyno55p-cpcap1214s-projects.vercel.app.
- Source: branch `claude/design-preview-3-themes` at `49898e1`, on top of `origin/main` `3f5c46d` (no newer commits on main at deploy time). Replaces the previous production deployment `dpl_Bj7MUBTP4P4hMHoUZr3jAHGxNSKx` (2026-11-15).
- Change: the web-app-first homepage (previously previewed at the noindex `/design-preview/`) now renders at `/` from `app/_home/`. The preview route was removed and now returns 404. Title, description, canonical, robots (`index, follow`) and JSON-LD are unchanged because they come from `app/layout.tsx`.
- Website-only prebuilt deployment with Node 24: `vercel build --prod`, then `node scripts/prepare-vercel-output.mjs`, then `vercel deploy --prebuilt --prod`. Settings retained: `RESUME_ENABLED=1`, `RESUME_API_URL=https://resume-api-production-c24f.up.railway.app`. No Railway resume service or database change.
- Before deploying, `/app`, `/resume`, `/agent`, `/internships/2027`, `/new-grad/2027`, `/login` and `/android-testing` were compared with the previous production build: identical module sets, so only `/` changed.
- Validation: TypeScript, lint and the full production build passed. After promotion all pages above plus `/`, `/docs/`, `/showcase/web-jobs.webp` and the #24 font subset returned 200. Live homepage at 1440 and 390 px: no horizontal overflow, all 26 reveal elements shown after scrolling, no console errors, live totals 97 companies / 5,059 jobs.
- Rollback: `vercel promote buganle-website-5gt5ykz1s-cpcap1214s-projects.vercel.app` restores the 2026-11-15 production with the previous homepage.
