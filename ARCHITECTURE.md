# Architecture

## Current state

The repository is intentionally scaffolded as a small Hono service with `/healthz`, strict TypeScript, Vitest, Docker packaging, and CI. Project modules will be added in small pull requests according to `TASKS.md`.

## Direction

- API: Hono on Node.js 22.
- Data and scheduling: project-specific modules added behind small, testable boundaries.
- UI: mobile-first Vite React PWA where required by the spec.
- External systems: represented by environment-driven clients and local mocks under `mocks/`; tests must not use the network.
- Configuration: environment variables only; see `.env.example`.
