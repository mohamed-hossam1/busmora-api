# busmora-api

NestJS backend API. The API deployable has two process roles:

| Role | Purpose | Health |
|---|---|---|
| `api-http` | Public HTTP API and workflow client | `GET /health/live`, `GET /health/ready` |
| `api-workflows` | DBOS TypeScript worker app for platform workflows | Startup validates configuration, PostgreSQL, and the DBOS system database; liveness is process state |

PostgreSQL schema and business modules are owned by this repository. The Python
workers and AI services live in `busmora-ai`, as specified by the current
BusMora execution contract.

## Local setup

For a simultaneous API, AI and web run, follow the
[T05 local development guide](../busmora-docs/Vault/02%20-%20Tasks/P1/E01/T05-Published%20API%20contract%20with%20typed%20frontend%20access/Local%20Development.md).

Requirements: Node.js 24 or newer, npm, Docker and Docker Compose.

```bash
npm ci
npm run pg:init
npm run start:dev
```

`npm run pg:init` creates `.env` only when needed, fills missing local settings
without replacing existing values, starts the development and test PostgreSQL
containers, ensures the dedicated `busmora_dbos` database exists on the
development container, checks both `DATABASE_URL` and
`DBOS_SYSTEM_DATABASE_URL` with `SELECT 1`, applies any Drizzle migrations
present, and runs the database integration suite against the separate test
database. It refuses non-local database URLs.

In another terminal, start the API workflow app:

```bash
cd ../busmora-api
npm run build
npm run start:workflows
```

When running `busmora-ai` alongside `busmora-api`, point
`BUSMORA_AI_DBOS__SYSTEM_DATABASE_URL` in `busmora-ai/.env` to the same
dedicated DBOS database (`postgresql://busmora:busmora_dev_password@127.0.0.1:5434/busmora_dbos`)
so both deployables share one local DBOS system database on the single
development PostgreSQL container.

The development database binds to `127.0.0.1:5434`; its Compose credentials are
local-only. The separate test database binds to `127.0.0.1:5435`. `.env` is
ignored by Git. Never put real credentials in tracked files.

The API HTTP health routes are version-neutral, so their paths do not include `/v1`.
Liveness only reports that the HTTP process responds. Readiness runs `SELECT 1`
and returns `503` without exposing connection details when PostgreSQL is down.
The `api-workflows` process validates its configuration, checks PostgreSQL and
the DBOS system database, then launches its DBOS application and registers its
queue. It has no separate HTTP server.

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

## Public HTTP contract

`contracts/api/openapi.json` is generated from Nest Swagger metadata. Run
`npm run contract:generate` after changing a public route or response, then
review and commit the generated file with the API change. Its API commit SHA
identifies the version that a web consumer copies and pins. `npm run
contract:check` verifies the snapshot and uses `oasdiff` v1.43.0 to reject
published response-field removals; set `OASDIFF_BIN` to the executable path or
put `oasdiff` on `PATH` locally. CI downloads the pinned Linux release and
checks its checksum. On a PR, CI compares the candidate with the target
branch's published snapshot when one exists and uploads the JSON as a review
artifact.

## Ownership

`src/platform/` owns HTTP, configuration, errors, observability and database
infrastructure. Domain modules own their schemas and migrations; API workflows
must persist results through the owning module. Do not add domain persistence to
Python roles. See the canonical module and schema ownership map in
`busmora-docs/core/BACKEND-TECHNICAL-DESIGN.md`.
