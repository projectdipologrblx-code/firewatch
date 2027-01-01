# Changelog
## 0.4.1
- Browser launch 429s now start a cooldown (exponential backoff with jitter; daily quota waits for 00:00 UTC). Before, they were retried every minute.
- Single-run lock, 50 s scrape deadline, leftover session recovery, images/media/fonts blocked.
- Dashboard explains paused collection, with next retry and expandable technical details.
- Bounded run log in `system_state`; Workers Logs enabled. No schema change.
## 0.4.0
- New logo, favicon (SVG and ICO), touch and install icons, web app manifest.
- Redesign with animated monitoring background (reduced motion supported).
- Website status (ONLINE / DEGRADED / OFFLINE) separated from TXTFIRE collection status; one compact collection notice.
- Display formatting for locations and statuses (`src/format.js`); stored text unchanged.
- Parent alert grouping, collapsible sections, Show more / Show less, history timelines.
- New tables `alerts` and `alert_items` (additive). Run `npm run db:apply` before deploying.
- Alerts page lists every active record; History opens on closed and unverified records.
- Search ignores commas and periods and matches word by word.
## 0.3.0
- Visual redesign with Tailwind CSS v4; distinct layout per page.
- Search and status filters (`q`, `status` API parameters).
- ONLINE / UPDATING / OFFLINE indicator based on collection freshness.
## 0.2.0
- Five direct-URL pages plus incident detail; bottom nav on phones, sidebar from 768px.
- Parser rewritten for `time | type | Fire Alert!->location : status` rows, including bundled entries; TXTFIRE-hosted iframe fallback.
- Incident linking: identical wording, still open, within 6 h of source time.
- Removed public `/api/refresh` and `/api/dashboard`; added paginated read-only APIs, 429/503 backoff, `public/_headers`.
- Two additive indexes. No table changes or data deletion.
- Configuration moved from `wrangler.toml` to `wrangler.jsonc`.
