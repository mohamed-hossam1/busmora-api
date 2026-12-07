# busmora-api

NestJS backend API. The API deployable has two process roles:

| Role | Purpose | Health |
|---|---|---|
| `api-http` | Public HTTP API and workflow client | `GET /health/live`, `GET /health/ready` |
| `api-activities` | Temporal TypeScript worker for platform activities | Startup validates configuration, PostgreSQL, and Temporal; liveness is process state |

PostgreSQL schema and business modules are owned by this repository. The Python
workers and AI services live in `busmora-ai`, as specified by the current
BusMora execution contract.

## Local setup

Requirements: Node.js 24 or newer, npm, Docker and Docker Compose.

```bash
npm ci
npm run pg:init
npm run start:dev
```

`npm run pg:init` creates `.env` only when needed, fills missing local settings
without replacing existing values, starts the development and test PostgreSQL
containers, checks the development `DATABASE_URL` with `SELECT 1`, applies any
Drizzle migrations present, and runs the database integration suite against the
separate test database. It refuses non-local database URLs.

In another terminal, after running the AI local setup and starting its Temporal
service:

```bash
cd ../busmora-api
npm run build
npm run start:activities
```

The development database binds to `127.0.0.1:5434`; its Compose credentials are
local-only. The separate test database binds to `127.0.0.1:5435`. `.env` is
ignored by Git. Never put real credentials in tracked files.

The API HTTP health routes are version-neutral, so their paths do not include `/v1`.
Liveness only reports that the HTTP process responds. Readiness runs `SELECT 1`
and returns `503` without exposing connection details when PostgreSQL is down.
The `api-activities` process validates its configuration, runs a PostgreSQL `SELECT 1`,
connects to Temporal, and then polls its task queue. It has no separate HTTP server.

## Checks

```bash
npm run lint
npm run typecheck
npm run pg:init
npm run test -- --runInBand
NODE_ENV=test npm run test:e2e -- --runInBand
npm run build
```

The `CI` workflow runs the same checks on pull requests and pushes to `main`.
Configure its `Lint, types, tests, build` check as a required branch rule in
GitHub repository settings.

## Ownership

`src/platform/` owns HTTP, configuration, errors, observability and database
infrastructure. Domain modules own their schemas and migrations; API activities
must persist results through the owning module. Do not add domain persistence to
Python roles. See the canonical module and schema ownership map in
`busmora-docs/core/BACKEND-TECHNICAL-DESIGN.md`.
