# Bulk PDF download release — 2026-11-04 (Asia/Taipei)

- Website deployment: `dpl_8AD3oXJeogt7AoRQk8C2GjppDU23`, READY and promoted to https://www.buganle.com.
- Immutable URL: https://buganle-website-dhkng699r-cpcap1214s-projects.vercel.app.
- Bulk exports now prepare at most two PDFs concurrently, report completed counts and show a separate packing stage. Failures drain in-flight requests before retry is unlocked. Existing render cache and quota checks remain in use.
- Website-only prebuilt deployment from the working tree. No backend runtime, database, Git push or unrelated local AI translation edits were deployed.
- Production settings retained: `RESUME_ENABLED=1`, `RESUME_API_URL=https://resume-api-production-c24f.up.railway.app`. Built with Node 24 using `vercel build --prod`, then prepared root routing and promoted the ready deployment.
- Validation: 42 resume tests, lint, TypeScript and full website/docs production build passed. Canonical homepage, app, resume and docs returned successfully, enabled resume navigation was present, and the canonical batch client matched the local verified build byte-for-byte.
- Client asset: `/_next/static/chunks/career-app-CCQwpNva.js`, SHA256 `7da7dc1bde00f177ca7f31f0f5cb50ebf50791ca664694851870ec55fbf49b83`.
- Resume API health returned production PostgreSQL, AI enabled, configured model and existing renderer version. No user documents were exported or AI credits consumed during deployment verification. Live authenticated bulk-download timing remains unmeasured.
