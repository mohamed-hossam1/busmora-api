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

Requirements: Node.js 24 or newer, npm, Docker and Docker Compose.

```bash
npm ci
npm run pg:init
npm run start:dev
```

`npm run pg:init` creates `.env` only when needed, fills missing local settings
without replacing existing values, starts the development and test PostgreSQL
containers, checks `DATABASE_URL` with `SELECT 1`, applies Drizzle migrations
and runs integration tests against the separate test database. It refuses non-local database URLs.

In another terminal, start the API workflow app:

```bash
cd ../busmora-api
npm run build
npm run start:workflows
```

Set `BUSMORA_AI_DBOS__SYSTEM_DATABASE_URL` to the API's application database
(`postgresql://busmora:busmora_dev_password@127.0.0.1:5434/busmora_dev` locally).
All DBOS roles use its `dbos` schema. The Python domain-read DSN remains separate
and read-only. In production provision separate least-privilege DBOS role credentials
on the same database. Initialize DBOS migrations before starting other roles.

The development database binds to `127.0.0.1:5434`; its Compose credentials are
local-only. The separate test database binds to `127.0.0.1:5435`. `.env` is
ignored by Git. Never put real credentials in tracked files.

The API HTTP health routes are version-neutral, so their paths do not include `/v1`.
Liveness only reports that the HTTP process responds. Readiness runs `SELECT 1`
and returns `503` without exposing connection details when PostgreSQL is down.
The `api-workflows` process validates its configuration, checks PostgreSQL and
the application database, then launches its DBOS application and registers its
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

## KAN-13 local walking skeleton

The stub routes run in development/test only and have no end-user authentication.
They are not registered with `NODE_ENV=production`. Workspace IDs are demo inputs,
not proof of membership. The synchronous internal call authenticates with a
60-second Ed25519/RSA service JWT; inject `SERVICE_JWT_PRIVATE_KEY` and the matching
`BUSMORA_AI_SERVICE_JWT__PUBLIC_KEY` into the two HTTP roles. No private key is tracked.

`POST /v1/stub/runs` accepts `workspace_id`, `trace_id` and optional
`test_mode` (`succeed`, `fail`, `sleep_then_succeed`) / `sleep_seconds`.
It returns `202` with `run_id` and `stream_url` as soon as the command and run
commit atomically with the DBOS workflow enqueue. The request uses the same
checked-out PostgreSQL client for Drizzle and `enqueuePortableInTransaction`.
Workers execute after commit. No outbox or dispatch cron is required. A failed
enqueue rolls back the run. Workflow identities and terminal writes remain idempotent.

`GET /v1/streams/stub/:runId?workspace_id=:workspaceId` emits SSE with stable
`<run_id>.<sequence>` IDs. Reconnect with `Last-Event-ID`. A trimmed cursor emits
`reset` with the companion state snapshot. Redis history/snapshot reads are atomic.
The gateway polls the bounded stub stream every 100 ms; this is a deliberately
small proof, not a claim about release-scale fan-out performance.

`POST /v1/stub/sync-ping` accepts `workspace_id`, `user_id`, `trace_id` and calls
the versioned internal OpenAPI endpoint with the asymmetric service token.

Use Node 24 and install with `npm ci --legacy-peer-deps` (`openapi-typescript` 7
declares a TypeScript 5 peer; its output is typechecked with this repo's TS6).
Published contracts live in `contracts/busmora-ai/`, pinned by version and SHA-256
in `contracts/pin.json`. Run `npm run contracts:sync` from the sibling AI checkout
(or pass an extracted contract release directory as its last argument), then
`npm run contracts:check`. The check compares both generated artifacts and the
sibling source when present; cross-language CI checks out that source explicitly.
Ajv compiles the generated schema bundle at startup, avoiding hand-written copies
of the Python types/validators.

```bash
# Use the root ./busmora dev for the shared Redis on 6379, or start only one
# Redis service across the API/AI dev Compose files; both target the same port.
docker compose -f docker-compose.test.yml up -d --wait
cp .env.test.example .env.test # only when no local test configuration exists
npm run contracts:check
npm run test:contracts
TEST_DATABASE_URL=postgresql://busmora_test:busmora_test_password@127.0.0.1:5435/busmora_test TEST_REDIS_URL=redis://127.0.0.1:6380/15 npm run test:integration
npm run build
# Requires ../busmora-ai/.venv and its Compose dependencies, including Qdrant/S3.
TEST_DATABASE_URL=postgresql://busmora_test:busmora_test_password@127.0.0.1:5435/busmora_test TEST_REDIS_URL=redis://127.0.0.1:6380/15 npm run test:stub-live
```

The live harness starts its own test processes, kills/restarts only those processes,
tests crashes before and after commit, prints measured latency evidence, and cleans
its domain rows, Redis keys, and processes. It never uses the development domain
database. On a fresh DBOS system database, initialize the SDK migrations through
`api-workflows` before starting Python workers concurrently; the harness enforces
this order because racing first-time SDK migrations deadlocked during verification.

`stub-cross-language.yml` runs the live suite on pull requests and manual dispatch.
It needs a matching AI branch (defaults to the PR branch; override with
`BUSMORA_AI_REF` / the dispatch input), plus `BUSMORA_REPO_READ_TOKEN` if the AI
repository cannot be read by the default GitHub token. Neither branch nor remote
CI is published by this uncommitted handoff. Cloud staging evidence remains pending.

## Ownership

`src/platform/` owns HTTP, configuration, errors, observability and database
infrastructure. Domain modules own their schemas and migrations; API workflows
must persist results through the owning module. Do not add domain persistence to
Python roles. See the canonical module and schema ownership map in
`busmora-docs/core/BACKEND-TECHNICAL-DESIGN.md`.
