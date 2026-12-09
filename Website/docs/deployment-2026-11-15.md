# Design preview release — 2026-11-15 (Asia/Taipei)

- Website deployment: `dpl_Bj7MUBTP4P4hMHoUZr3jAHGxNSKx`, READY and promoted to https://www.buganle.com (also buganle.com and buganle-website.vercel.app), created 15:22.
- Immutable URL: https://buganle-website-5gt5ykz1s-cpcap1214s-projects.vercel.app.
- Source: branch `claude/design-preview-3-themes` at `cd17cf5`, rebased on `origin/main` `3f5c46d` (includes PR #24 and #25, which were already live). The only new route is the noindex `/design-preview/` homepage proposal; no existing page changed.
- Website-only prebuilt deployment. No Railway resume service, database or Git push was involved at deploy time.
- Production settings retained: `RESUME_ENABLED=1`, `RESUME_API_URL=https://resume-api-production-c24f.up.railway.app`. Built with Node 24 using `vercel build --prod`, then `node scripts/prepare-vercel-output.mjs`, then `vercel deploy --prebuilt --prod`.
- Before deploying, the previous production deployment was compared page by page (`/`, `/app`, `/resume`, `/agent`, `/internships/2027`, `/new-grad/2027`, `/login`, `/android-testing`). Module sets matched; the build only split out four shared modules (`sparkles`, `loader-circle`, internship `companies` and `data`) because the new page imports them.
- Validation: TypeScript, lint and the full production build passed. After promotion all of the pages above plus `/docs/`, `/design-preview/` and `/fonts/career/extra-092da0c0b818.woff2` returned 200; `resume-layout.css` still references the WOFF2 subsets; `/app` keeps the resume navigation; `/design-preview/` serves `noindex, nofollow`, is absent from the sitemap, loaded without console errors and showed live totals (97 companies, 5,067 jobs) from `browse_companies`.
- Coordination: the only other active session at the time (worktree `簡報`) confirmed it had no repo changes or deploys.
