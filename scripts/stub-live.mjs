// Local/CI acceptance test: real HTTP, Redis, PostgreSQL and all four runtime roles.
// Requires a built API, sibling busmora-ai/.venv and its local dependency stack.
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';
import { Redis } from 'ioredis';
import { DBOSClient } from '@dbos-inc/dbos-sdk';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { parsePostgresUrl } from '../dist/platform/config/postgres-url.js';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const aiRoot = resolve(root, '../busmora-ai');
const url = process.env.TEST_DATABASE_URL;
const parsed = parsePostgresUrl(url ?? '');
assert.ok(
  parsed.ok && /test/i.test(parsed.database) && !/prod/i.test(parsed.database),
  'Set TEST_DATABASE_URL to an isolated test database',
);
assert.notEqual(
  url,
  process.env.DATABASE_URL,
  'Development database must not be used',
);
const redisUrl = process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6380/15';
assert.match(
  new URL(redisUrl).pathname,
  /^\/(?:[1-9]|1[0-5])$/,
  'Use a nonzero isolated Redis database',
);
const pool = new Pool({ connectionString: url });
const redis = new Redis(redisUrl);
const children = [];
const runs = [];
const workspace = randomUUID();
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const privatePem = privateKey
  .export({ type: 'pkcs8', format: 'pem' })
  .toString();
const apiPort = await freePort();
const aiPort = await freePort();
const base = `http://127.0.0.1:${apiPort}`;
const env = {
  ...process.env,
  NODE_ENV: 'test',
  PORT: String(apiPort),
  FRONTEND_ORIGIN: 'http://localhost:3000',
  TEST_DATABASE_URL: url,
  REDIS_URL: redisUrl,
  AI_HTTP_URL: `http://127.0.0.1:${aiPort}`,
  SERVICE_JWT_PRIVATE_KEY: privatePem,
  BUSMORA_AI_ENVIRONMENT: 'test',
  BUSMORA_AI_DBOS__SYSTEM_DATABASE_URL: url,
  BUSMORA_AI_REDIS__URL: redisUrl,
  BUSMORA_AI_SERVICE_JWT__PUBLIC_KEY: publicPem,
  BUSMORA_AI_SERVER__PORT: String(aiPort),
  BUSMORA_AI_LOG_FORMAT: 'json',
  PYTHONUNBUFFERED: '1',
};
delete env.DATABASE_URL;
// CI uses the Python stack's local-only fixture settings; a developer's .env stays untouched.
Object.assign(
  env,
  Object.fromEntries(
    Object.entries({
      BUSMORA_AI_POSTGRES__DSN:
        'postgresql://busmora_ai:busmora_ai_dev@127.0.0.1:5436/busmora',
      BUSMORA_AI_QDRANT__URL: 'http://127.0.0.1:6333',
      BUSMORA_AI_OBJECT_STORAGE__ENDPOINT_URL: 'http://127.0.0.1:9000',
      BUSMORA_AI_OBJECT_STORAGE__BUCKET: 'busmora-dev',
      BUSMORA_AI_OBJECT_STORAGE__ACCESS_KEY_ID: 'busmora_dev',
      BUSMORA_AI_OBJECT_STORAGE__SECRET_ACCESS_KEY: 'busmora_dev_secret',
    }).filter(([key]) => !env[key]),
  ),
);

function start(command, args, cwd, marker) {
  const process = spawn(command, args, {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const child = { process, log: '', ready: false };
  for (const stream of [process.stdout, process.stderr])
    stream.on('data', (buffer) => {
      child.log = (child.log + buffer.toString()).slice(-10000);
      if (child.log.includes(marker)) child.ready = true;
    });
  children.push(child);
  return child;
}
async function waitFor(check, label, timeout = 90000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(100);
  }
  throw new Error(`Timed out: ${label}`);
}
async function ready(child) {
  await waitFor(() => {
    if (child.process.exitCode !== null || child.process.signalCode !== null)
      throw new Error(`Worker exited: ${child.log}`);
    return child.ready;
  }, 'worker readiness');
}
async function stop(child, signal = 'SIGTERM') {
  if (child.process.exitCode !== null || child.process.signalCode !== null)
    return;
  const exited = new Promise((resolve) => child.process.once('exit', resolve));
  child.process.kill(signal);
  const timer = setTimeout(() => child.process.kill('SIGKILL'), 4000);
  await exited;
  clearTimeout(timer);
}
async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
async function post(path, body) {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  return { status: response.status, body: await response.json() };
}
async function terminal(id, expected = 'completed') {
  await waitFor(
    async () =>
      (await pool.query('select status from stub.stub_runs where id=$1', [id]))
        .rows[0]?.status === expected,
    `terminal ${expected} for ${id}`,
  );
  const result = (
    await pool.query('select * from stub.stub_runs where id=$1', [id])
  ).rows[0];
  assert.equal(result.status, expected);
  return result;
}
async function events(id) {
  const rows = await redis.xrange(`${workspace}:stub:${id}:stream`, '-', '+');
  return rows.map(([, fields]) =>
    JSON.parse(fields[fields.indexOf('event') + 1]),
  );
}
async function readSse(id, cursor, count) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 60000);
  try {
    const response = await fetch(
      `${base}/v1/streams/stub/${id}?workspace_id=${workspace}`,
      {
        headers: cursor ? { 'Last-Event-ID': cursor } : {},
        signal: abort.signal,
      },
    );
    assert.equal(response.status, 200);
    let buffer = '';
    const frames = [];
    for await (const chunk of response.body) {
      buffer += Buffer.from(chunk).toString();
      let index;
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        const data = block
          .split('\n')
          .find((line) => line.startsWith('data: '));
        if (data) {
          const event = JSON.parse(data.slice(6));
          frames.push({ data: event, received_at: Date.now() });
          assert.ok(block.includes(`id: ${event.event_id}`));
          if (frames.length === count) return frames;
        }
      }
    }
    throw new Error('SSE closed before expected events');
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

const evidence = { acknowledgement_ms: [], event_delivery_ms: [], cases: [] };
let dbos;
try {
  await migrate(drizzle(pool), { migrationsFolder: resolve(root, 'drizzle') });
  let apiWorker = start(
    process.execPath,
    ['dist/main.workflows.js'],
    root,
    'ready on DBOS queue platform',
  );
  await ready(apiWorker); // SDK migrations must finish before the other language starts.
  let agent = start(
    resolve(aiRoot, '.venv/bin/python'),
    ['-m', 'busmora_ai.main_agent'],
    aiRoot,
    'worker_ready',
  );
  await ready(agent);
  let orchestrator = start(
    resolve(aiRoot, '.venv/bin/python'),
    ['-m', 'busmora_ai.main_workflows'],
    aiRoot,
    'worker_ready',
  );
  await ready(orchestrator);
  const http = start(
    process.execPath,
    ['dist/main.js'],
    root,
    'Nest application successfully started',
  );
  const aiHttp = start(
    resolve(aiRoot, '.venv/bin/python'),
    ['-m', 'busmora_ai.main_http'],
    aiRoot,
    'Uvicorn running',
  );
  await ready(aiHttp);
  await waitFor(async () => {
    if (http.process.exitCode !== null) throw new Error(http.log);
    try {
      return (
        await fetch(`${base}/health/live`, { signal: AbortSignal.timeout(500) })
      ).ok;
    } catch {
      return false;
    }
  }, 'API liveness');
  dbos = await DBOSClient.create({
    systemDatabaseUrl: url,
    applicationName: 'api-http',
  });
  const identity = {
    workspace_id: workspace,
    user_id: randomUUID(),
    trace_id: 'live-sync',
  };
  assert.equal(
    (await post('/v1/stub/sync-ping', identity)).body.trace_id,
    'live-sync',
  );
  const unauthorized = await fetch(
    `http://127.0.0.1:${aiPort}/internal/stub/ping`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trace_id: 'bad' }),
    },
  );
  assert.equal(unauthorized.status, 401);
  assert.equal(
    (await post('/v1/stub/runs', { workspace_id: 'invalid', trace_id: 'bad' }))
      .status,
    400,
  );
  assert.equal(
    (
      await post('/v1/stub/runs', {
        workspace_id: workspace,
        trace_id: 'bad',
        browser_state: 'SECRET_CANARY',
      })
    ).status,
    400,
  );
  evidence.cases.push(
    'real asymmetric JWT synchronous call and invalid HTTP boundaries',
  );

  // A committed workflow remains queued while workers are offline.
  await stop(apiWorker);
  const acceptedAt = performance.now();
  const accepted = await post('/v1/stub/runs', {
    workspace_id: workspace,
    trace_id: 'offline-worker',
    test_mode: 'succeed',
  });
  const latency = performance.now() - acceptedAt;
  evidence.acknowledgement_ms.push(Number(latency.toFixed(2)));
  assert.equal(accepted.status, 202);
  assert.ok(latency < 2000);
  runs.push(accepted.body.run_id);
  const queued = await dbos.listWorkflows({
    workflowIDs: [`stub-run:${accepted.body.run_id}`],
  });
  assert.equal(queued.length, 1);
  assert.equal(queued[0].status, 'ENQUEUED');
  apiWorker = start(
    process.execPath,
    ['dist/main.workflows.js'],
    root,
    'ready on DBOS queue platform',
  );
  await ready(apiWorker);
  await terminal(accepted.body.run_id);
  evidence.cases.push(
    'Atomic enqueue with workers offline and recovery after restart',
  );

  for (const mode of [
    'succeed',
    'fail',
    'kill-ai-agent',
    'kill-workers-workflows',
  ]) {
    const started = performance.now();
    const result = await post('/v1/stub/runs', {
      workspace_id: workspace,
      trace_id: `live-${mode}`,
      test_mode: mode.startsWith('kill-') ? 'sleep_then_succeed' : mode,
      sleep_seconds: 5,
    });
    const latency = performance.now() - started;
    evidence.acknowledgement_ms.push(Number(latency.toFixed(2)));
    assert.equal(result.status, 202);
    assert.ok(latency < 2000, `ack ${latency}ms`);
    const id = result.body.run_id;
    runs.push(id);
    const liveStream = readSse(id, undefined, mode === 'fail' ? 2 : 3).then(
      (frames) => ({ frames }),
      (error) => ({ error }),
    );
    await waitFor(async () => (await events(id)).length > 0, 'first event');
    if (mode === 'kill-ai-agent') {
      await stop(agent, 'SIGKILL');
      agent = start(
        resolve(aiRoot, '.venv/bin/python'),
        ['-m', 'busmora_ai.main_agent'],
        aiRoot,
        'worker_ready',
      );
      await ready(agent);
    }
    if (mode === 'kill-workers-workflows') {
      await stop(orchestrator, 'SIGKILL');
      orchestrator = start(
        resolve(aiRoot, '.venv/bin/python'),
        ['-m', 'busmora_ai.main_workflows'],
        aiRoot,
        'worker_ready',
      );
      await ready(orchestrator);
    }
    const row = await terminal(id, mode === 'fail' ? 'failed' : 'completed');
    const workflowHistory = JSON.stringify(
      await dbos.listWorkflows({
        workflowIDs: [`stub-run:${id}`, `stub-step:${id}`, `stub-record:${id}`],
        loadInput: true,
        loadOutput: true,
      }),
    );
    for (const forbidden of [
      'BEGIN PRIVATE KEY',
      'SECRET_CANARY',
      'browser_state',
      'authorization',
    ])
      assert.ok(!workflowHistory.includes(forbidden));
    const streamResult = await liveStream;
    if (streamResult.error) throw streamResult.error;
    const live = streamResult.frames;
    for (const frame of live)
      evidence.event_delivery_ms.push(
        frame.received_at - Date.parse(frame.data.occurred_at),
      );
    const history = await events(id);
    assert.deepEqual(
      history.map((event) => event.sequence),
      mode === 'fail' ? [0, 1] : [0, 1, 2],
    );
    assert.equal(
      new Set(history.map((event) => event.event_id)).size,
      history.length,
    );
    assert.ok(!JSON.stringify(history).includes('SECRET_CANARY'));
    if (mode === 'fail') assert.equal(row.error_code, 'stub.injected_failure');
    const replay = await readSse(id, `${id}.0`, history.length - 1);
    assert.deepEqual(
      replay.map((frame) => frame.data.event_id),
      history.slice(1).map((event) => event.event_id),
    );
    await redis.xtrim(`${workspace}:stub:${id}:stream`, 'MAXLEN', 1);
    const reset = await readSse(id, `${id}.0`, 1);
    assert.equal(reset[0].data.event, 'reset');
    assert.equal(reset[0].data.snapshot.status, row.status);
    evidence.cases.push(
      `${mode}: completion, ordered live SSE, reconnect replay, MAXLEN reset`,
    );
  }

  for (const committed of [false, true]) {
    const id = randomUUID();
    runs.push(id);
    const input = {
      run_id: id,
      workspace_id: workspace,
      trace_id: 'crash-transaction',
    };
    const code = `
      import {Pool} from 'pg'; import {drizzle} from 'drizzle-orm/node-postgres';
      import {schema} from './dist/platform/database/database.schema.js';
      import {createWorkflowClient} from './dist/platform/dbos/dbos-client.js';
      import {enqueueStubRun} from './dist/stub/services/core/stub.service.js';
      const pool=new Pool({connectionString:process.env.TEST_DATABASE_URL});
      const sdk=await createWorkflowClient(pool); const pg=await pool.connect();
      await pg.query('BEGIN'); const input=${JSON.stringify(input)};
      await pg.query('INSERT INTO stub.stub_runs(id,workspace_id) VALUES ($1,$2)',[input.run_id,input.workspace_id]);
      await enqueueStubRun(sdk,pg,{version:'v1',...input});
      ${committed ? "await pg.query('COMMIT');" : ''}
      process.kill(process.pid,'SIGKILL');`;
    const child = start(
      process.execPath,
      ['--input-type=module', '-e', code],
      root,
      'never',
    );
    await new Promise((resolve) => child.process.once('exit', resolve));
    assert.equal(child.process.signalCode, 'SIGKILL');
    const rows = await pool.query('SELECT id FROM stub.stub_runs WHERE id=$1', [
      id,
    ]);
    const workflows = await dbos.listWorkflows({
      workflowIDs: [`stub-run:${id}`],
    });
    assert.equal(rows.rowCount, committed ? 1 : 0);
    assert.equal(workflows.length, committed ? 1 : 0);
    if (committed) await terminal(id);
    evidence.cases.push(
      `SIGKILL ${committed ? 'after' : 'before'} commit: domain and workflow agree`,
    );
  }
  console.log(JSON.stringify(evidence, null, 2));
} catch (error) {
  console.error(error);
  // Logs contain no request bodies, keys or environment dumps.
  for (const child of children)
    if (child.log.includes('ERROR') || child.process.exitCode)
      console.error(child.log);
  process.exitCode = 1;
} finally {
  await Promise.all(children.map((child) => stop(child)));
  await dbos?.destroy();
  if (runs.length) {
    await pool.query('delete from stub.stub_runs where id=ANY($1::uuid[])', [
      runs,
    ]);
    await redis.del(
      ...runs.flatMap((id) => [
        `${workspace}:stub:${id}:stream`,
        `${workspace}:stub:${id}:state`,
      ]),
    );
  }
  await pool.end();
  await redis.quit();
}
