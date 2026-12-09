# Website GA4

- Account: BuGanLe (`406900354`)
- Existing property: buganle-cpcap1214 (`552730242`)
- Web stream: BuGanLe Website (`16195483059`)
- Measurement ID: `G-D7YB8DZWSJ` (public identifier)
- URL: https://www.buganle.com

`components/google-analytics.tsx` runs only on the production domains. Localhost
and Vercel preview deployments do not send events. The shared root layout tracks
page views, including pathname changes, with automatic page views disabled to
avoid duplicates. The separate Docusaurus build is not covered by this layout.

`app_download_click` records `app_platform` (`ios` / `android`) and `placement`
(`internship_callout` / `website`). Android currently links to the installation
guide. This measures a download-link click, not a completed store installation.

Enhanced measurement is disabled for this web stream. No search text, form
values, account identifiers, query strings, or URL fragments are explicitly
sent. Google signals and advertising personalization are disabled. GA4 still
uses its standard web measurement cookies. App hash-tab changes are not counted
as separate page views. Existing iOS and Android streams are unchanged.

Verify production traffic in GA4 Realtime; normal reports may take time to update.
