# OpsPulse — Service Operations Dashboard

An operations lead gets ten minutes a day to decide which services need investigation. OpsPulse turns thirty days of per-service usage records into three KPIs, a ranked investigation list, trend charts and a service-level table, with every data-quality caveat visible on screen.

The dataset is a single local JSON file. There is no database, authentication, container runtime or external API.

## Problem statement

Eight services report daily requests, errors, p95 latency and cost. The raw file is not clean: it contains an exact duplicate, a negative cost, two missing latency values, one out-of-order row and a service name variant that cannot be attributed safely. A dashboard that silently averages or merges this data would mislead the person using it.

OpsPulse therefore separates **cleaning** from **analysis**:

1. validate and quarantine bad records (never silently fix them),
2. compute metrics from the surviving records only,
3. show exactly what was excluded and why.

## Architecture

```
data/service-usage.json        read-only source of truth
        │
server/data.ts                 validate → dedupe → resolve identity → quarantine
        │
server/analytics.ts            pure functions: KPIs, series, 7-day compare, detection
        │
server/index.ts                Express API + static production build
        │  /api/dashboard?service=&from=&to=
src/                           React presentation layer (fetch, render, filter)
```

**Decisions and trade-offs**

- **All metric math is server-side and pure.** One implementation is unit-tested without React, and the client cannot drift from the API. The cost is a refetch on every filter change, which is negligible at this data size.
- **One dashboard endpoint** returns KPIs, priority list, series, table rows and quality in a single payload. Separate endpoints would need four loading states and could disagree about the active filter. `/api/services` and `/api/health` stay separate because the filter needs options before the first query.
- **The API is the single source of truth for ambiguity.** Unresolved records are returned separately and never folded into service rows.
- **Dev:** Vite on `5173` proxies `/api` to Express on `8787`; `concurrently` runs both. **Prod:** Express serves the built `dist/` directory, so one process serves the whole app.
- **Vercel:** the `api/` handlers expose the same health, service and dashboard endpoints; the source dataset is included with each function.

## Installation and startup

Requires Node.js 20+.

```bash
npm ci
npm run dev
```

Open <http://localhost:5173>. The API is available at <http://localhost:8787>.

Production build and start:

```bash
npm run build
npm start          # serves dist/ and the API on http://localhost:8787
```

## Available commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start API and frontend together (one command) |
| `npm run dev:api` | API only, with watch mode |
| `npm run dev:web` | Vite dev server only |
| `npm test` | Run the Vitest suite once |
| `npm run test:watch` | Watch mode |
| `npm run typecheck` | `tsc --noEmit` across server and client |
| `npm run build` | Typecheck + production build |
| `npm start` | Build, then serve app and API from one process |

## API endpoints

| Endpoint | Description |
| --- | --- |
| `GET /api/health` | Dataset summary: source records, usable records, unresolved count, service count, min/max dates |
| `GET /api/services` | Canonical services and any name variants seen for them |
| `GET /api/dashboard` | Full dashboard payload. Query params: `service` (`all` or a service id), `from`, `to` (`YYYY-MM-DD`, inclusive) |

`/api/dashboard` returns:

- `reportingPeriod` — selected range, calendar days, observed days
- `kpis` — total requests, total errors, weighted error rate, valid cost, excluded negative cost
- `kpiDeltas` — last 7 days vs the previous 7 days ending at `to`
- `priority.flagged` — services that crossed a deterioration threshold, with reasons and both window stats
- `priority.insufficient` — services that could not be assessed, with the reason
- `series` — daily error rate and latency, with `null` for missing days
- `services` — per-service totals and 7-day change
- `quality` — cleaning counters and per-service date gaps
- `unresolved` — the held-back records themselves

Errors: `400` for an unknown service, repeated query parameters, malformed/out-of-range dates or `from > to`; `404` for unknown API routes. If the dataset cannot be read or parsed, the server logs the error and exits at startup.

## Metric definitions

**Total requests** — sum of valid `requests` over resolved records in the selected range.

**Weighted error rate** — `total errors / total requests × 100`. Daily percentages are never averaged. A range with zero requests returns `null`, rendered as `—`, not `0%`.

**Valid recorded cost** — sum of non-negative, non-null `cost_usd`. Negative values are excluded and reported separately.

**Latency** — the dataset contains one p95 value per service per day. A period figure is therefore the **mean of daily p95 values**, labelled "Avg daily p95" and "indicative". It is not presented as a true aggregated p95: combining daily percentiles requires the underlying request samples. Coverage (`latencyDays / observedDays`) is shown when values are missing.

**Seven-day comparison** — window B is `[end−6, end]`, window A is `[end−13, end−7]`, where `end` is the selected reporting end date. Each window needs at least `minObservedDays` (5) observations, or every day when the window is shorter than that. Otherwise the comparison is reported as insufficient; no values are fabricated.

**Deterioration detection** — a service is flagged when any of these fire:

| Signal | Threshold |
| --- | --- |
| Error rate | ≥ +0.25 percentage points **and** ≥ 25% relative increase |
| New errors | previous window had 0 errors, current window has > 0 |
| Latency | mean daily p95 ≥ +15% **and** ≥ +20 ms |
| Cost | cost per observed day ≥ +25% **and** ≥ +$10 |

Cost is normalised per observed day so a missing day does not look like a cost drop. The priority score weights error rate 50%, latency 30% and cost 20%, each normalised against twice its threshold and capped, giving 0–100. Thresholds live in one config object (`DEFAULT_THRESHOLDS`); no service name or metric value is hardcoded.

The default reporting end date is the dataset's latest date (2026-10-30), not today.

## Data-quality decisions

The source file is never modified. Cleaning runs at startup. Numeric fields must be JSON numbers;
numeric strings are invalid. Requests and errors are validated independently, so a valid request
count remains in the denominator when errors are invalid, while a valid error count can still join
the error total when requests are invalid. For KPI totals, a missing error count contributes zero
errors when its request count is valid; the row is still reported as invalid. Error-rate comparison
and clean-week alerts are withheld unless both windows have enough days with valid error counts.
Daily error-rate charts show a gap for days with an invalid error count.

| Issue | Treatment | Contribution to metrics |
| --- | --- | --- |
| Exact duplicate (all fields identical) | Removed, counted | None |
| Missing latency (`p95_ms: null`) | Kept as `null` | Excluded from latency averages; counted |
| Negative cost | Flagged, excluded from cost | Excluded amount reported |
| Invalid numeric field (including numeric strings) | Flagged, field treated as missing independently | Other valid numeric fields in the row still contribute |
| Service name variant | Quarantined as unresolved identity | **None** — held back and listed |
| Conflicting rows (same date + service, different values) | Both quarantined | **None** — no winner is picked |
| Out-of-order rows | Sorted chronologically | None |
| Missing calendar day | Left as a gap | No imputation |

**Why the unresolved record is not merged.** On 2026-10-19 the file contains a row labelled `Payments-API` with 588,035 requests. Case-insensitive matching would fold it into `payments-api`, whose typical daily volume is about 95,000 — a 6× spike. The same date is the only day `web-gateway` is missing, and the row's volume, latency and cost match that service's profile, but the file gives no proof of attribution. Reassigning it would fabricate a fact, and merging it would distort `payments-api`. It is therefore held back, and its 588,035 requests, 737 errors and $147.03 of cost are disclosed in the data-quality panel. This is deliberately conservative: a genuinely benign spelling variant would also be held back.

Totals in the KPI cards are therefore computed from 239 of the 241 source rows. The gap is visible rather than hidden.

## Testing

```bash
npm test
```

The suite covers:

- exact duplicate removal
- missing latency kept as `null` and excluded from averages
- negative cost flagged and excluded
- request and error fields validated independently, preserving the valid side of a row
- invalid error coverage suppresses clean-week alerts and error-rate comparisons
- invalid daily error counts appear as gaps in the error-rate series
- numeric strings rejected for every numeric field
- case-variant service names quarantined rather than merged
- conflicting same-date records quarantined on both sides
- weighted error rate versus a naive average of daily rates
- zero requests returning `null`, not `0%`
- deterioration detection firing and staying quiet on stable data
- insufficient data reported instead of a fabricated trend
- new errors after a clean week
- empty datasets, malformed non-object rows and calendar-gap series points

Type checking: `npm run typecheck`. Production build: `npm run build`.

## AI assistance and independent verification

AI assistance was used during implementation and review. The dataset totals and trend windows were independently recalculated from the original JSON with a temporary Python script; representative API results were compared against those calculations. The clean-install test suite and production build were run before publishing. The source JSON was not modified.

## Known limitations

- Latency is an average of daily p95 values, not a true period percentile. A real p95 needs raw request samples.
- The unresolved `Payments-API` row is excluded, so reported totals understate raw traffic by 588,035 requests. This is disclosed, not hidden.
- A benign service-name variant would be quarantined along with a suspicious one; attribution is never guessed.
- Trend detection needs at least five observed days in each seven-day window. Services with sparser history are reported as insufficient rather than assessed.
- Cost is normalised per observed day to avoid false flags from gaps, which slightly smooths genuine day-to-day cost changes.
- Recharts is served in a separate chart chunk to keep the application and chart code independently cacheable.
- No authentication or multi-user support, by design for this scope.

## One meaningful improvement with more time

**Add a persisted, append-only snapshot layer and anomaly baselines.** Right now every comparison is a fixed 7-day window. Storing daily cleaned snapshots would let the dashboard compare against each service's own trailing baseline (for example, a robust z-score over 30–90 days), separate weekday/weekend seasonality, and show when a degradation started rather than only that it exists. It would also make "insufficient data" rare, because the baseline would survive short reporting ranges.

A close second: export the filtered view as CSV so the lead can paste numbers into an incident ticket.
