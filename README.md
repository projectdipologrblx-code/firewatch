# Fire Watch PH 0.2.0
Monitoring view of TXTFIRE (https://txtfire.net/alerts-2/). It never verifies, edits or closes incidents.

## Routes
`/`, `/alerts`, `/verification`, `/history`, `/settings`, `/incident/:id`. API: `/api/summary`, `/api/incidents?view=latest|alerts|pending|history&page=N`, `/api/incident?id=`.

## Data flow
Cron (every minute) → fetch (ETag/Last-Modified) → `src/parser.js` → D1. The browser reads D1 only, refreshing every 15 s. Data is "stale" after 5 poll intervals without success.

## Status and identity
Fire Out = closed; For Verification = pending; Negative/False Alarm and unrecognised wording = unverified; alarms, under control and fire types = active. Source wording is kept. Updates link only when location wording is identical, the incident is open and source times are within 6 h.

## Mobile
Single column cards, bottom nav with safe-area padding, sidebar from 768px.

## Deploy
1. `npm install`
2. `npm run db:create`, then put the ID in `wrangler.jsonc` (keep your existing ID if you already have one)
3. `npm run db:apply` (safe to repeat)
4. `npm run deploy`
5. Check `/api/summary` and Worker logs, and compare records with TXTFIRE.

Security headers are in `public/_headers`. Local tests: `node --test test/*.mjs` (Node 22+).

## Unverified / limitations
- The live raw HTML was not inspected; the parser is based on a search snapshot of the page's text. `/alerts-2/` returned no readable text to a non-JavaScript fetch. If rows are loaded by script rather than HTML or a TXTFIRE iframe, polling will report an error until `SOURCE_URL` or the parser is changed.
- Confirm TXTFIRE permits one-minute automated polling.
