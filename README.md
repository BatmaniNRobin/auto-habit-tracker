# auto-habit-tracker (habit-hub)


> [!WARNING]
> **Deprecated.** This project has been consolidated into **[household-hub](https://github.com/BatmaniNRobin/household-hub)**, a single modular monolith combining habits, consumables, warranties, print ledger, and pet health tracking. This repository is archived and no longer maintained; all new issues and feature requests belong in household-hub. Legacy databases can be migrated with household-hub's `npm run import:legacy` importer.

Self-hosted Habit Hub and Voice Router. This repository currently contains the Wave 1 foundation: an idempotent event store, logical-day time handling, reading-session pairing, declarative YAML habit rules, and streak/weekly-consistency calculations. Later tasks add the ingestion API, adapters, voice router, dashboards, the Wrapped story UI, and wall board. Wave 2 has started the deterministic Wrapped recap snapshot core.

## Quick start

Requires Node.js 26.x. The SQLite event store uses the built-in `node:sqlite` module.

```bash
cp .env.example .env
npm ci
npm run dev
```

Open `http://localhost:3000/healthz`. The HTTP ingestion endpoints are intentionally part of T2; T1 exposes the event store and evaluator as TypeScript modules.

## Event store and rules

Events are stored in SQLite with the shared schema fields (`id`, `source`, `type`, `ts`, `day`, `win`, `payload`, `dedupe_key`). `ts` is an ISO UTC instant, while `day` and brushing `win` are computed server-side in `America/New_York` by default. The logical day rolls over at 04:00 local time; brushing morning is 04:00-13:59 and all other times are evening.

Reinserting an event with the same `dedupe_key` returns the existing row instead of double counting it. If no key is supplied, canonical keys implement the shared semantics: non-reading events are unique by type/window/logical day, and reading starts/stops are unique by action and 10-minute bucket.

Minimal use:

```ts
import { readFileSync } from 'node:fs';
import { loadRulesYaml } from './src/rules.js';
import { SQLiteEventStore } from './src/store.js';

const store = new SQLiteEventStore(':memory:', 'America/New_York');
store.insertEvent({ source: 'siri', type: 'brush', ts: new Date(), dedupeKey: 'example-1' });
const rules = loadRulesYaml(readFileSync('config/habits.yml', 'utf8'));
const days = store.evaluateAndStore(rules, '2025-01-15', '2025-01-15', {
  variables: { reading_minutes: 30 },
});
```

`config/habits.yml` is the reference rule set from the shared schema. The expression evaluator supports `exists`, `count`, `sum`, `and`/`or`/`not`, comparisons, arithmetic, event filters such as `type=brush`, and parameters such as `$reading_minutes`. Evaluation upserts one row per habit and logical day into `habit_days`, so repeated evaluation is idempotent.

Reading `reading_start` and `reading_stop` actions are paired without mutating the raw event log. A repeated start does not reset the active start; a stop without a start contributes no minutes; a start open longer than three hours is discarded. Completed session minutes are counted on the stop event's logical day in v1. `src/stats.ts` provides current/longest streaks with optional grace-day bridging and weekly consistency output.

## Wrapped recap core

`GET /recap/:year` returns the versioned annual snapshot shape (`year`, `logic_version`, `generated_at`, `cards`). The pure `recap(events, year, options)` function in `src/recap.ts` derives cards for consistency, longest streak, best month, toughest week, comeback, reading hours/peak hour, books finished, cross-source totals, and a deterministic playful archetype. For a fixed `generatedAt`, output is deterministic and deeply frozen; callers persisting a past year should store the exact snapshot rather than recomputing it.

The story-mode UI, PNG export, static archive, and optional LLM captions remain follow-up work. No raw event streams are sent to an LLM in this implementation.

## Verify

Tests use only in-memory SQLite and synthetic timestamps; they do not use the network.

```bash
npm run lint
npm run typecheck
npm test
npm run build
docker compose config
```

## Deploy

Build the container with `docker compose build` and run it behind the owner’s Tailscale-only reverse proxy. Do not expose a public port. Production ingestion, credentials, and database deployment are handled by later tasks.
