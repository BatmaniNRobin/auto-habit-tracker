# Task split

- T1 event store and rule engine
- T2 ingestion API and n8n/Shortcut docs
- T3 adapters against mocks
- T4 voice router and evaluation
- T5 dashboards
- T6 Wrapped (wave2/t6-wrapped-recap: deterministic snapshot core and GET endpoint implemented; story UI, PNG export, static archive, immutable persistence, and optional captions remain)
- T7 `/board`

Run tasks in parallel only when they touch different modules. Keep every PR small and update `DECISIONS.md`, `HANDOFF.md`, and this file when scope changes.
