# Initial-load performance investigation

Baseline: `b57d12e70de6f4fac14fb05edc524d36ac59fd01` (main at investigation time).
Scope: `Website/` only. No production APIs/data accessed, deployment performed,
or changes merged. PR #21's pagination and resume-service files are untouched.

## Bottlenecks and fixes

1. `app/globals.css` registered the full 11,941,968-byte Noto Sans TC TTF as
   the default font. Browser text on every route could therefore download the
   complete resume font. Replace that declaration with generated WOFF2 subsets:
   one 280,232-byte subset covering existing UI characters and Latin-1, plus
   bounded subsets for every remaining supported codepoint. Disjoint CSS
   `unicode-range` declarations load extra subsets only when rendered content
   needs them. Keep the existing `font-display: swap`, variable weights, and
   original PDF font. Do not preload unused subsets.
2. The root layout imported `WebAppAnalytics`, whose static dependencies include
   PostHog and the career API/Supabase client, although its effect returns early
   on public routes. Move that same component to layouts for `/app`, `/login`,
   and `/resume`. This preserves its synchronous subscription/event handling on
   those routes and removes the root's public-page dependency path to those
   modules. Reduced public-page JavaScript is an **inference until a production
   build and browser trace verify the generated chunks**.

`vercel.json` disables Git deployment for `perf/website-initial-load` so pushing
the review branch does not request a Vercel preview deployment.

## Measured results

These are **font-only local browser specimens**, not measurements of the built
website. Chromium 154.0.8037.57, desktop 1365×900, no throttling, cold browser
cache, no scrolling, external requests blocked, three samples per specimen.
Each sample produced the same font byte/request counts.

The specimen renders `別再一間一間找工作了。` and
`直接瀏覽職缺 2027 實習總表 不幹了` in Career Sans; the rare-character specimen
also renders `龘`. Before uses the original `@font-face`; after uses the
generated `app/career-font.css`. Sizes are decoded resource body bytes reported
by Chromium's Resource Timing API, excluding HTTP headers.

| Measurement | Before | After |
| --- | ---: | ---: |
| UI specimen font body bytes | 11,941,968 | 280,232 (−97.65%) |
| UI specimen font requests | 1 | 1 |
| UI + rare glyph font body bytes | 11,941,968 | 399,348 (−96.66%) |
| UI + rare glyph font requests | 1 | 2 |
| Supported codepoints | 20,745 | 20,745 |
| Supported variation sequences | 18 | 18 |

The 40 generated subsets occupy 6,583,388 bytes combined. They are not all
downloaded by either specimen. The original TTF remains in `public/` for resume
PDF use, so these results do **not** represent a reduction in total build-folder
size. Dynamic text can request additional subsets; full-site request counts
cannot be inferred from the specimen.

## Verification and current blocker

Passed:

- `python scripts/check-career-font.py` with fonttools 4.57.0: disjoint CSS
  ranges cover all original codepoints and variation sequences; all advance
  widths, side bearings, and variable weight axes match the original.
- `npm run test:analytics`: 4 tests.
- `npm run test:recommendations`: 9 tests.
- `node --check scripts/measure-initial-load.mjs` and `git diff --check`.
- Chromium font specimens above, three cold-cache samples each, before/after.

**Not complete:** locked dependency installation is blocked by this instance's
enforced network allowlist. `registry.npmjs.org` returns HTTP 403; the environment
status still reports restricted networking at spec revision 1. `npm ci` could
not complete. Attempts to run `./node_modules/.bin/tsc --noEmit`, `npm run lint`,
and `npm run build` cannot start because `tsc`, `oxlint`, and `vinext` are not
installed. These checks have **not passed**.

Production first-load JS bytes, build route/chunk sizes, full-page request
counts, and website LCP/FCP are **unmeasured**, not estimated. Font-specimen
paint timings are not website paint timings and are deliberately not used as
evidence of an LCP improvement. This draft must remain unmerged pending the
required checks and the full before/after measurements.

## Finish the measurements when dependencies are available

Keep the baseline in a separate worktree and run `npm ci` and `npm run build`
in both baseline and changed `Website/` directories. This project uses
Vinext/Vite, so compare generated client chunk sizes rather than inventing
Next.js First Load JS values. Run `npx tsc --noEmit`, `npm run lint`, and
`npm run build` in the changed directory.

Start each production build locally using `npm run start -- --host 127.0.0.1
--port 4173`, then run from the changed checkout:

```sh
node scripts/measure-initial-load.mjs http://127.0.0.1:4173 work/before.json
# After switching the local preview server to the changed build:
node scripts/measure-initial-load.mjs http://127.0.0.1:4173 work/after.json
```

The script measures `/`, `/internships/2027/`, `/app/`, `/login/`, and `/resume/`
three times with cold caches. It blocks all external requests, including
production data and analytics, and records font/JS bytes, request counts, paint
timings, LCP, browser errors, and blocked URLs. A list of optional route paths
may follow the output filename. Keep the same build flags and conditions for
both builds. Since API requests are blocked, app data timings cannot establish
production data-loading performance.
