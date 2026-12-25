# Decisions

- 2026-12-24: Initial orchestrator scaffold uses Node.js 22, Hono, strict TypeScript, Vitest, Docker, and GitHub Actions as required by the build guide.
- 2026-12-24 (T1): SQLite is the tested reference store for this task because it is embedded and keeps tests network-free. The schema and semantics mirror the shared Postgres contract, but the Postgres default adapter remains a required follow-up before production ingestion. This deviation is intentional to keep T1 small.
- 2026-12-24 (T1): `node:sqlite` requires Node 22.13+ for unflagged use, so the engine range is `>=22.13 <23`.
- 2026-12-24 (T1): Completed reading sessions are attributed entirely to the stop event's logical day in v1. Splitting sessions across days can be revisited when dashboard requirements are implemented.
- 2026-12-24 (T1): A repeated reading start does not reset the first active start; a stop with no start logs nothing (the T2 API can ask the user for minutes); starts open longer than three hours are discarded.
- 2026-12-24 (T1): Grace days bridge misses for streak continuity, but only days with `met=true` increment the streak count. Weekly consistency is calculated over the evaluated days in each week, not over unevaluated future days.
- 2026-12-24 (T1): Explicit caller-supplied dedupe keys are authoritative. Canonical generated keys are a convenience implementing habit/window/day and reading-action/10-minute-bucket semantics.
