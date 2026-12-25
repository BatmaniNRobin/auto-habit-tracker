# auto-habit-tracker (habit-hub)

Self-hosted Habit Hub and Voice Router. The original prototype goal was automation-aware habit tracking from geolocation, days of the week, Apple Watch/Nike fitness activity, calories, app usage, and iPhone shortcut triggers for supplements, reading, calling loved ones, flossing, and sleep. Early notes also mentioned LLM, Next.js, and TypeScript; the current build-guide implementation direction is a TypeScript Hono service plus a Vite React PWA.

## Quick start

```bash
cp .env.example .env
npm ci
npm run dev
```

Open `http://localhost:3000/healthz`.

## Verify

```bash
npm run lint
npm run typecheck
npm test
npm run build
docker compose config
```

## Deploy

Build the container with `docker compose build` and run it behind the owner’s Tailscale-only reverse proxy. Do not expose a public port.
