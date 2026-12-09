# Full website deployment — 2026-11-02

The user requested production deployment of all implemented web functionality.
The existing homepage was retained; the rejected homepage PRs #16–18 were not used.

## Hosting

- Website: https://www.buganle.com, existing Vercel project `buganle-website`.
- Final Vercel deployment: `dpl_EwwqLXMGZuPewLhB5amob5brJ3rB`, READY and
  aliased to the canonical domain.
- Resume API: https://resume-api-production-c24f.up.railway.app.
- Railway project `9e03331e-7888-4ec4-bc1b-c7f96dca7279`, production environment,
  service `resume-api` (`e5977ba6-4e8c-40fe-bd71-3b29d38240af`).
- API deployment `4cfca377-155b-48e6-ac1c-ff0f85b1e572` succeeded.
- Built from current `main` (`f461f4a`) plus the working website quota-copy and
  deployment fixes. This deployment does not commit or include unrelated Mobile edits.
- Vercel production variables persist `RESUME_ENABLED=1` and the public API origin.
  Git auto-deployment remains disabled.
- Railway variables contain the dedicated backend database connection, Supabase
  publishable configuration, server-only AI key, model, exact website origins,
  worker enablement and port. Secrets were supplied through stdin, never included
  in the upload or browser build. The upload contained only service sources,
  lockfile, renderer assets, fonts and a public database CA.
- The database uses `resume_backend`, verified TLS and its bundled public CA.
  The `resume_ai_call_usage` migration was applied before deployment; its table
  and the existing credits table have RLS and deny browser-role access.
- Railway service configuration specifies one Singapore replica, no sleep,
  `/api/resume/health` readiness and three failure retries. Railway Config as Code
  is deprecated, so these settings are managed through the service settings.

## Verification

- Resume frontend tests: 34 passed; analytics: 4; recommendation/location: 9;
  internship/new-grad synchronization: 17. TypeScript passed.
- Backend: 89 passed, 10 skipped in the local run; the separate PostgreSQL
  integration verifier ran and passed those 10 production tests.
- Static build: 97 prerendered routes plus the Docusaurus documentation.
- Production HTTP checks: homepage, `/app/`, `/resume`, `/login/`, `/docs/`,
  both 2027 directories, Android guide and legal pages returned 200.
- Public health reports production PostgreSQL, AI enabled and GPT-6 Luna.
  A minimal real provider request with the configured model/key returned 200.
- Requests without a session and with an invalid bearer token return 401.
  Both canonical website origins pass CORS; an unrelated origin is rejected.
- Existing browser login loaded recommendations and the account's cloud library.
  The Pro account displayed its 30/100 monthly credits plus unused lifetime trial credits.
  The hosted render task succeeded on its first attempt, and both PDF and PNG
  artifacts returned 200 through the authenticated browser.
- Live verification exposed a legacy-document autosave loop: the backend supplies
  `layout: null`, while old drafts may omit it. The frontend comparison now treats
  these as equivalent, retains real layout changes, and includes the server's
  null default in the regression test.
- PDF freshness now uses the same structured comparison, so serializer field order
  and omitted/default-null layout values cannot disable an otherwise current download.
  Final production verification showed `已同步雲端`, enabled `下載 PDF`, and a
  successful browser download of the existing demonstration resume.

## Limits

- Real Google/Apple login was not repeated; verification reused the existing session.
- No real user resume was submitted to AI during deployment validation.
- Existing mobile purchase/account-entitlement behavior is preserved. Resume
  tools remain web-only. This deployment does not introduce web checkout.
- The separate pre-existing crawler deployment is CRASHED. Its schedule and
  source were not changed by this website/API deployment; job browsing still
  reads existing production data.

## Future deployments

Build the full repository's `Website` directory with Node 24, run `vercel build
--prod`, then `node scripts/prepare-vercel-output.mjs`, and deploy prebuilt output.
For the API, upload only the relevant service, renderer and font sources with the
repository-root directory structure, targeting the exact existing Railway service.
Use service settings for its Dockerfile path and readiness configuration. Never
upload `.env.*`, `.runtime`, local databases, caches or user documents.

## Resume header spacing follow-up

- Deployed the studio heading-reset specificity fix to the existing Vercel
  production project after the user's deployment request.
- Initial deployment `dpl_H4bFVL2qGf52uBsKKVSdHLRHqLwS` was READY but was
  subsequently found to have disabled the resume feature (see correction below).
  The Resume API did not need redeployment.
- Validation: five theme PDF checks and the editor spacing regression passed
  (including both stylesheet orders); 34 resume frontend tests, lint and
  TypeScript passed. The full production build completed successfully.
- Production `/`, `/resume` and `/app/` returned 200. The resume page's served
  stylesheet contains the corrected reset and matches the built file exactly.
  These checks missed that `/resume` was showing its disabled placeholder.

## Resume availability correction

- `vercel pull` returned literal `[SENSITIVE]` placeholders for both resume
  configuration values. These are not valid build settings: the previous build
  interpreted the feature flag as off and hid the career navigation entry.
- Restored the actual non-secret values in the local production build settings:
  `RESUME_ENABLED=1` and the public Resume API origin. Rebuilt and deployed as
  `dpl_GqrHqkosDaUKpw9pZiKYaYTrbwmz`, READY at https://www.buganle.com.
- Vite now rejects invalid feature-flag values. The production output preparation
  step also rejects builds with no resume navigation or a disabled workspace.
- Lint and TypeScript passed. Production HTML was checked for the enabled
  navigation and absence of the disabled workspace message.
