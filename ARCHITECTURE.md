# Architecture

## Current state

The service scaffold remains a small Hono application with `/healthz`, strict TypeScript, Vitest, Docker packaging, and CI. Wave 1 T1 adds the domain foundation behind testable module boundaries:

- `src/time.ts`: timezone-aware local dates, logical-day 04:00 rollover, date ranges, and brushing windows.
- `src/events.ts`: shared event types, normalization, server-side day/window assignment, and canonical dedupe keys.
- `src/store.ts`: SQLite implementation of the shared event schema plus idempotent `habit_days` upserts.
- `src/reading.ts`: pure reading start/stop pairing and edge-case reporting.
- `src/rules.ts`: YAML rule loading, a safe expression evaluator, logical-day evaluation, and derived reading-minute events.
- `src/stats.ts`: streaks with grace-day bridging and weekly consistency summaries.
- `src/recap.ts`: pure annual Wrapped snapshot generation and stable card ordering.

The ingestion API is deliberately not implemented in T1. T2 will authenticate and validate `POST /events`, call `SQLiteEventStore.insertEvent`, evaluate affected days, and document n8n/Siri forwarding. Wave 2 T6 has added `GET /recap/:year`; it reads the event log but does not yet persist immutable recap rows or render the story UI.

## Data model

The SQLite schema mirrors the shared event contract. SQLite stores timestamps as ISO UTC text and JSON payloads as JSON text; field names and semantics match the Postgres contract (`events` and unique `dedupe_key`). `habit_days` uses `(habit_id, day)` as its primary key so nightly replay and write-time evaluation update rather than duplicate rows.

## Direction

- API: Hono on Node.js 22.
- Data and scheduling: project-specific modules added behind small, testable boundaries.
- UI: mobile-first Vite React PWA where required by the spec.
- External systems: represented by environment-driven clients and local mocks under `mocks/`; tests must not use the network.
- Configuration: environment variables only; see `.env.example`.
