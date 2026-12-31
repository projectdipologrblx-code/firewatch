# Changelog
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
