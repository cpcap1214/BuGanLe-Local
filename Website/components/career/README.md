# Shared career web app

Entry `/app`. The approved no-subtitle layout now uses the same production Supabase project, Auth identity, jobs, career_profiles and Edge Functions as Flutter. There is no separate web job/profile/preference database.

- Anonymous: active official jobs, search, work-mode/job-type filters, paginated lists, company directory, details and outbound source links.
- Authenticated: recommendations with 7-day/all-time selection from `jobs-feed`, saved/hidden lists and `job-feedback`, `company-follows` (server verifies Pro), profile editing with optimistic concurrency.
- Profiles update only the edited columns; existing advanced `job_search` answers are preserved. A quick profile uses exactly the mobile completion contract. Both apps refresh on foreground; web also refreshes on focus.
- Private state is cleared on account changes. Public queries cannot read profiles, preferences or paid skill analysis. There are no client-side recommendation scores or simulated matches.

## Shared API

`Crawler/supabase/migrations/20261023092814_shared_public_job_discovery.sql` adds SECURITY INVOKER `browse_jobs` and `browse_companies`; both enforce existing active-job RLS. Old personalized RPCs remain for released mobile versions. New mobile general discovery and web public discovery share `browse_jobs`.

Auth uses the existing publishable key (public by design), PKCE and Google/Apple OAuth. Guest login entries navigate to the full-page `/login/` provider picker (no dialog). Exact redirect URLs registered include `https://www.buganle.com/app`, `https://buganle.com/app`, and local preview callbacks. Apple uses Services ID `com.buganle.web` first, preserving native `com.cpcap.buganle`. See `docs/auth/social-login.md` for deployment validation and secret renewal. Use the same sign-in provider as the App to retain the same account.

Company logos come from the shared public storage bucket with an icon fallback. The office photo is an AI illustration, labeled in the UI. Historic preview jobs and browser-only favorites/preferences are no longer used. Pro purchases take place in the App; web shares the same entitlements. The upgrade page provides download links and QR codes. Free recommendations are capped at five server-side. Skill analysis shows real matched/total counts, with full skill lists restricted to Pro; locked web rows contain decorative placeholders only. Recommendation scores use the same clamped, rounded 0–100 display as Mobile.

## Verification

Node 24, from Website:

- `npx tsc --noEmit`
- `npx oxlint components/career app/app lib/career`
- `npx vinext build`
- `node tests/shared-backend.mjs`: explicitly creates two temporary QA accounts, verifies real API/RLS/user isolation/save/hide/recommendations, then deletes those accounts in `finally`. Requires the developer's existing Supabase CLI credential in macOS Keychain; no credentials are logged or stored.

Flutter: guest browsing, public service, session refresh, recent-job repository and recommendation startup regression tests. Web screenshots and detailed evidence are in `design-qa/career-web/`.

### Mobile preference parity

The web preference editor uses the same profile columns, option values, limits,
conditional question cleanup, skill categories and role recommendations as Mobile.
`lib/career/mobile-preferences.json` is generated from the Mobile Dart models; do
not maintain a second hand-written option catalog.

From the repository root (with Dart on PATH):

```sh
dart --packages=Mobile/.dart_tool/package_config.json Website/scripts/export-mobile-preferences.dart
dart --packages=Mobile/.dart_tool/package_config.json Website/scripts/export-mobile-preferences.dart --check
node Website/scripts/check-career-preferences.mjs
```

Saving still checks `updated_at`, so an App edit made while the web dialog is open
cannot be silently overwritten. Clearing optional fields downgrades legacy full
completion to quick completion, matching Mobile's `CareerProfile.copyWith`.
Browser QA changes are discarded; never overwrite a real profile for testing.

## Production deployment

Build from a full repository checkout: `lib/career/profile-tools.ts` imports the
shared Supabase contract outside `Website/`. Uploading only the Website source
folder omits that dependency. From Website, use:

```sh
vercel pull --yes --environment=production
vercel build --prod
node scripts/prepare-vercel-output.mjs
vercel deploy --prebuilt --prod --yes
```

The preparation step preserves the homepage root mapping in the Vite adapter's
clean-URL output. Verify `/`, `/app`, and QR assets after deployment.

## PostHog web analytics

The `/app`, `/login`, and `/resume` routes use the same PostHog project as Mobile
(project `592816`). Filter `app = buganle_web`, `platform = web`, and
`environment = production` for web-only analysis. Supabase user IDs join web and
Mobile identities; logout and account switches reset the browser identity.

Set these public build variables in `.env.local` and the hosting provider:

- `VITE_POSTHOG_PROJECT_TOKEN`: the project's public ingestion token.
- `VITE_POSTHOG_HOST`: the project's ingestion host.
- `VITE_POSTHOG_QA=1`: optional, local/preview QA only; labels all events `qa` and
  permits automation browsers. Leave unset for production. Otherwise analytics
  runs only on `buganle.com` and `www.buganle.com`.

Events: `app_opened`, `$pageview`, `$screen`, `sign_in_started`,
`sign_in_completed`, `sign_in_failed`, `signed_out`, `job_viewed`, `job_saved`,
`job_unsaved`, `job_hidden`, `job_unhidden`, `job_source_opened`,
`company_followed`, `company_unfollowed`, and `preferences_saved`.
Mutations are captured only after the API succeeds for the current account.
An existing session does not count as a fresh login; completion requires a recent
login attempt marker in the same browser tab. Hash-based app panels use `$screen`.

Automatic interaction capture, replay, heatmaps, exceptions, surveys and feature
flags are disabled. A final allowlist strips private content, person attributes,
referrers, and URL query/fragment data, including OAuth credentials. No resume,
email, search text, or preference values are captured. SDK failures never block
product actions. Existing GA4/Vercel analytics are independent of this integration.

Validation: `node --test scripts/analytics.test.mjs`, `npx tsc --noEmit`, and
`npx vinext build`. SDK configuration follows the
[PostHog React guide](https://posthog.com/docs/libraries/react) and
[JavaScript configuration](https://posthog.com/docs/libraries/js/config).

2026-10-31 verification: browser QA confirmed page/panel navigation and one
`job_viewed` per detail opening; PostHog received `app = buganle_web`,
`environment = qa` events. Inspected outgoing payloads omitted query/fragment
canaries. Identity isolation and SDK failure behavior passed unit tests. Real
OAuth login and authenticated mutations were not exercised in this QA run.
