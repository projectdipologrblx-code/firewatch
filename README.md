# Fire Watch PH 0.4.0
Monitoring view of TXTFIRE (https://txtfire.net/alerts-2/). It never verifies, edits or closes incidents.

## Routes
`/`, `/alerts`, `/verification`, `/history`, `/settings`, `/incident/:id`. API: `/api/summary`, `/api/incidents?view=latest|alerts|pending|history&status=&q=&page=N`, `/api/incident?id=`.

## Data flow
Cron (every minute) → Cloudflare Browser Run (`@cloudflare/puppeteer`, `BROWSER` binding) renders the public page → visible Time/Type/Alert table, first 25 rows → `src/parser.js` → D1. News rows are dropped. There is no HTTP-fetch fallback.

Requires Browser Run. Each run starts one browser and closes it; nothing is kept alive, because idle time is billed too. A session is reused only if an earlier run recorded it and failed to close it.

**Plan limits.** Workers Free allows 10 browser minutes a day, which one-minute polling cannot fit into (at about 8 s per run that is roughly 75 runs). On Free, raise `POLL_INTERVAL_SECONDS` to about `1200`. On Workers Paid, 60 s is about 96 browser hours a month, 10 included, then $0.09/hour (about $8). Estimates only: check `ms` in the run log and current pricing.

## Failures, cooldown and diagnostics
- One run at a time: an expiring lock in `system_state` (3 minutes).
- HTTP 429: cooldown of 1, 2, 4 … 60 minutes with jitter, never shorter than the wait reported by `limits()` or TXTFIRE's Retry-After. "Time limit exceeded for today" waits until 00:00 UTC.
- Other failures: back off from the third in a row, up to 15 minutes.
- Last 20 runs: `npx wrangler d1 execute fire-watch-ph --remote --command "SELECT value FROM system_state WHERE key='run_log'"`, or Workers Logs.
- Clear a cooldown early (for example after upgrading the plan and redeploying): `npx wrangler d1 execute fire-watch-ph --remote --command "UPDATE system_state SET value='' WHERE key='retry_after'"`
- Incidents, observations and alert history are never purged.

## Website and collection status
The header shows Fire Watch PH itself: ONLINE; DEGRADED (responding, but D1 fails or the scheduled collector has not run for 10 minutes); OFFLINE (no usable response). TXTFIRE results are shown separately and never change it.

## Display and grouping
`src/format.js` adds capitalization and commas at read time; D1 keeps the source wording. Each source row and the incidents it listed are kept in `alerts` / `alert_items`. Records collected before 0.4.0 show ungrouped unless their row is still among the latest 25.

## Status and identity
Fire Out = closed; For Verification = pending; Negative/False Alarm and unrecognised wording = unverified; alarms, under control and fire types = active. Source wording is kept. Updates link only when location wording is identical, the incident is open and source times are within 6 h.

## Mobile
Single column cards, bottom nav with safe-area padding, sidebar from 768px.

## Styling
Tailwind CSS v4. Source: `src/styles.css`; output: `public/app.css` (generated, not committed). `wrangler dev` and `wrangler deploy` run `npm run build:css` automatically. The old `public/styles.css` is unused and can be deleted.

## Deploy
1. `npm install`
   - Upgrading from 0.3.0: run `npm run db:apply` before `npm run deploy`
2. `npm run db:create`, then put the ID in `wrangler.jsonc` (keep your existing ID if you already have one)
3. `npm run db:apply` (safe to repeat)
4. `npm run deploy`
5. Check `/api/summary` and Worker logs, and compare records with TXTFIRE.

Security headers are in `public/_headers`. Local tests: `node --test test/*.mjs` (Node 22+).

## Limitations
- The browser scraper has not been run against the live site.
- Long source rows are cut off; an unreadable last fragment is skipped and counted.
- Changed spelling of a location creates a separate record rather than risking a wrong merge. The same wording within 6 h may still join two real incidents.
- Unfamiliar statuses are kept as written and marked "needs review".
- The site may block automated browsers; this is reported, never bypassed. Confirm TXTFIRE permits one-minute polling.
