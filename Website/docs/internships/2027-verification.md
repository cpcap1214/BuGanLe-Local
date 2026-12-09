# Taiwan 2027 internships — verification 2026-10-24

Scope: publicly announced Taiwan-based 2027 internships. 14 companies / 45 role or program entries. This is a curated verified subset, not a claim of exhaustive Taiwan coverage. Evergreen programs without official 2027 evidence and graduate full-time roles are excluded.

Source of truth: `lib/internships/2027.json`. Each entry retains its official role/program URLs, checked date, evidence, application method, and optional existing public job ID. The 30 existing jobs were read through public browse_jobs, then checked against live official HTML or official ATS APIs (HTTP 200, matching title, year 2027). No database writes were made.

Additional official sources:
- HSBC official SuccessFactors page: Taipei business analyst internship, July 5 2027, 8 weeks, October 31 deadline.
- EY official peak-season internship page: four departments, January 18–May 31 2027, November 8 deadline.
- EVA official industry-cooperation page: six departments, 2027 start; school submission required. Separate administrative and IT periods retained.
- Greenvines official winter internship page: 2027 heading, January 5 start, November 2 deadline; two named roles. Verified through search's official-page extraction; direct curl receives 403.
- Cathay official iMatch role pages I00026774 and I00026680: 2027 titles and requirements. Verified through indexed official-page extraction; live HTML is a JS shell. CAP digital deadline October 25. Development limited to partner-school departments. Program overview links are informational, not direct applications.

P&G December 18, Citi November 27, Deloitte November 8, and NXP November 1 deadlines are explicit in official job content. Null deadline means not normalized in this dataset; UI directs visitors to the official page rather than claiming the employer omitted it.

Google, NVIDIA, Micron, ASM International, NXP, Goldman Sachs, Citi, Deloitte and P&G use existing public jobs. RDSS roles remain explicitly identified; they are not presented as unrestricted summer internships.

Other investigated candidates (not included without sufficient current official verification): UBS (live detail validity uncertain), BlackRock (Taipei application availability unclear), Bank of America (September deadline already passed), Digiwin/Titansoft (official evergreen page did not confirm cycle), CTBC/First Bank/E.SUN/Fubon/Chailease/PSMC/HIWIN/Wiwynn (school notices found, company-cycle confirmation incomplete). TSMC graduate/RDSS recruitment is not automatically treated as an internship.

Maintenance: update the JSON only after checking official evidence, preserve dates and school-only restrictions, and rebuild/redeploy. The list is curated, not automatically synced by the crawler. All entries have stable internal detail URLs; existing jobs offer an additional /app/#view=jobs&job=... link and every detail retains its official source as a fallback if the database job is later removed. Expired known deadlines are labeled client-side using Asia/Taipei date.

Validation: lint and TypeScript checks passed; production static build passed. All 45 unique 2027 entries have HTTPS official sources and generated detail pages. Production HTTP checks passed for homepage, list and all 45 detail routes (47/47). Browser checks covered homepage entry, company search, empty result, category selection, official-source hrefs and detail navigation. Deployment: dpl_CK1ZbRKDQp16nJJ6cDXMszZNHbkx (READY).

## 2026-10-24 design revision

User requested alignment with the existing website and Mobbin references. Reviewed Peerlist (https://mobbin.com/screens/fe2b9f4f-78c9-4e1f-9139-6319d3ae5eec) and Dribbble (https://mobbin.com/screens/c313f1a3-a726-4db5-96e9-9877da3a46cd): clear role/company hierarchy, lightweight metadata and compact filters. Uses existing Career Sans and website palette/header; repeated verification dates and explanatory text removed from each row.

Per user clarification, 30 database-backed listings now link directly to /app/#view=jobs&job=..., while the 15 program-only entries retain their existing intermediary pages. No changes to App data handling or database. Verified all 45 generated CTA destinations against the source entries (30 exact job IDs / 15 detail routes), plus search and category interaction. Lint, TypeScript and production build passed.

## Company grouping and logos

Grouped filtered results by exact company name; each of 45 rows displays its real company logo beside its name. Each group has an accessible heading and filtered count. Fourteen locally hosted logos and their source URLs are documented in logo-sources.md. The directory and career app now share --job-ground (#f7f8f7); the directory has the same white header/content surfaces and cool-gray palette as the career UI. Existing 30 App links / 15 intermediary links are retained. A single horizontal company-list design reference was generated with the user-invoked imagegen-frontend-web skill.

### Company-header simplification

Per follow-up, each company logo and name now appear once in the group header. The 45 role rows retain title, location, restrictions, deadline and original application destination. Company header links to the first displayed program source; specific role sources remain available via job/detail pages. Removed the redundant company column so role titles use the available width.
