# Web social login — 2026-10-24

The full-page `/login/` uses the shared Supabase PKCE client and `/app` callback. Guest account actions navigate here; signed-in account controls stay unchanged. Plain full-page anchors avoid a Vinext static-export Link prefetch/hydration error observed during testing.

## Production configuration and validation

- Google web client: `461383812458-uk44so10fc2ps0dm2dq5u4tc7tccnqpp.apps.googleusercontent.com` in `buganle-mobile-auth`.
- Google Audience changed from Testing to In production after explicit user approval.
- Google branding: 不幹了; homepage https://www.buganle.com, privacy https://www.buganle.com/privacy, terms https://www.buganle.com/terms; authorized branding domain buganle.com added, existing Supabase domain retained.
- Google branding verification PASSED and branding was published. The actual Google account chooser was verified to display 不幹了 and the correct policy links. No sensitive/restricted scopes requested.
- Apple Services ID `com.buganle.web` (Apple resource AD5JVBWR92), associated with primary app `com.cpcap.buganle`, team M3H9GAU3WJ. Domain `sbqsuwtakuotkaeklxht.supabase.co`; callback `https://sbqsuwtakuotkaeklxht.supabase.co/auth/v1/callback`.
- Supabase Apple client IDs: `com.buganle.web,com.cpcap.buganle`. Existing native audience retained. Reused existing Sign in with Apple signing key 6B8H5H2T87; no private key committed.
- Apple authorize previously returned `missing OAuth secret`. After configuration, the production login button reaches Apple's official BuGanLe Web sign-in page. User completed login; auth.users records successful Apple-account login at 2026-10-24 11:05:42 UTC. Native iOS login was not re-tested in this change.
- Google OAuth button verified in local static preview to return to `/app?code=...`; production official Google account chooser verified after brand publication. Production account view renders signed-in controls.
- Project lint, TypeScript and production build passed. Explicit lint of the pre-existing career component still reports unrelated existing accessibility status-tag and anchor warnings.

## Secret renewal

Apple OAuth client secret expires **2027-04-22 11:03:53 UTC**. Renew before expiry using the existing secure signing key, issuer M3H9GAU3WJ, audience https://appleid.apple.com and subject com.buganle.web. Sign ES256 with key ID 6B8H5H2T87; maximum lifetime six months. Patch only `external_apple_secret` through Supabase Management API. Never commit private keys or tokens. No scheduled renewal automation has been created.

## Domain distinction

Brand verification fixes the displayed app name. The technical callback hostname remains the Supabase project hostname. Custom-domain lookup returns `entitlement_required`; no paid add-on purchased or DNS changed. A future auth.buganle.com migration requires entitlement, DNS/TLS setup and both OAuth callback allowlists before changing client URLs.

Docs: https://supabase.com/docs/guides/auth/social-sign-in/auth-apple and https://supabase.com/docs/guides/auth/social-sign-in/auth-google.
