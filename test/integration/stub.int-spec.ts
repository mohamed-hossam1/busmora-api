import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { inArray } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { ConfigService } from '@nestjs/config';
import {
  schema,
  stubRuns,
} from '../../src/platform/database/database.schema.js';
import { StubRepository } from '../../src/stub/stub.repository.js';
import {
  parseCursor,
  parseStreamSequence,
  readStubFrames,
  StubStreamService,
} from '../../src/stub/services/stream/stub-stream.service.js';
import { resolveTestDatabaseConfig } from '../support/test-database.js';

const pool = new Pool({ connectionString: resolveTestDatabaseConfig().url });
const db = drizzle(pool, { schema });
const redis = new Redis(
  process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6380/15',
);
const runs: string[] = [];
const workspace = randomUUID();

beforeAll(async () => {
  await migrate(db, { migrationsFolder: 'drizzle' });
});
afterAll(async () => {
  if (runs.length) {
    await db.delete(stubRuns).where(inArray(stubRuns.id, runs));
    await redis.del(
      ...runs.flatMap((id) => [
        `${workspace}:stub:${id}:stream`,
        `${workspace}:stub:${id}:state`,
      ]),
    );
  }
  await redis.quit();
  await pool.end();
});

describe('SSE replay and snapshot', () => {
  const id = randomUUID();
  runs.push(id);
  const key = `${workspace}:stub:${id}:stream`;
  const snapshot = {
    version: 'v1' as const,
    run_id: id,
    status: 'completed' as const,
    result_summary: 'done',
  };
  const event = (sequence: number) => ({
    version: 'v1',
    run_id: id,
    event_id: `${id}.${sequence}`,
    sequence,
    event: 'status',
    status: sequence === 2 ? 'completed' : 'running',
    occurred_at: new Date().toISOString(),
    snapshot,
  });
  beforeEach(async () => {
    await redis.del(key, `${workspace}:stub:${id}:state`);
    for (let i = 0; i < 3; i++)
      await redis.xadd(key, '*', 'event', JSON.stringify(event(i)));
  });
  it('replays only missing events in order, then reads incrementally by lastEntryId', async () => {
    const initial = await readStubFrames(
      redis,
      workspace,
      id,
      parseCursor(id, `${id}.0`),
      snapshot,
    );
    expect(initial.frames.map((frame) => frame.id)).toEqual([
      `${id}.1`,
      `${id}.2`,
    ]);
    expect(initial.lastEntryId).toBeDefined();
    expect(initial.terminal).toBe(true);

    const idle = await readStubFrames(redis, workspace, id, 2, snapshot, {
      lastEntryId: initial.lastEntryId,
    });
    expect(idle.frames).toEqual([]);
    expect(idle.lastEntryId).toBe(initial.lastEntryId);

    const event3 = { ...event(3), status: 'running' as const };
    await redis.xadd(key, '*', 'event', JSON.stringify(event3));
    const incremental = await readStubFrames(
      redis,
      workspace,
      id,
      2,
      snapshot,
      { lastEntryId: initial.lastEntryId },
    );
    expect(incremental.frames.map((frame) => frame.id)).toEqual([`${id}.3`]);
    expect(incremental.lastEntryId).not.toBe(initial.lastEntryId);
  });
  it('emits an explicit authoritative reset after MAXLEN eviction, including a new client', async () => {
    await redis.hset(`${workspace}:stub:${id}:state`, {
      run_id: id,
      status: 'completed',
      result_summary: 'done',
      sequence: '2',
    });
    // Even when the next event is retained, the supplied cursor itself expired.
    await redis.xtrim(key, 'MAXLEN', 2);
    for (const after of [0, -1]) {
      const { frames } = await readStubFrames(
        redis,
        workspace,
        id,
        after,
        snapshot,
      );
      expect(frames).toHaveLength(1);
      expect(frames[0].event).toBe('reset');
      expect(frames[0].data.snapshot).toMatchObject(snapshot);
      expect(frames[0].id).toBe(`${id}.2`);
    }
  });
  it('emits a contract-valid reset frame carrying error details for a failed run', async () => {
    const error = {
      version: 'v1' as const,
      code: 'stub.injected_failure',
      message: 'boom',
      kind: 'terminal' as const,
    };
    const failedSnapshot = {
      version: 'v1' as const,
      run_id: id,
      status: 'failed' as const,
      result_summary: null,
      error,
    };
    await redis.hset(`${workspace}:stub:${id}:state`, {
      run_id: id,
      status: 'failed',
      result_summary: '',
      error: JSON.stringify(error),
      sequence: '1',
    });
    await redis.xtrim(key, 'MAXLEN', 1);
    const { frames } = await readStubFrames(
      redis,
      workspace,
      id,
      0,
      failedSnapshot,
    );
    expect(frames).toHaveLength(1);
    expect(frames[0].event).toBe('reset');
    expect(frames[0].data.status).toBe('failed');
    expect(frames[0].data.error).toEqual(error);
    expect(frames[0].data.snapshot).toEqual(failedSnapshot);
  });
  it('falls back to PostgreSQL snapshot when Redis keys have expired after completion', async () => {
    await redis.del(key, `${workspace}:stub:${id}:state`);
    const { frames, terminal } = await readStubFrames(
      redis,
      workspace,
      id,
      -1,
      snapshot,
    );
    expect(terminal).toBe(true);
    expect(frames).toHaveLength(1);
    expect(frames[0].event).toBe('reset');
    expect(frames[0].data.snapshot).toEqual(snapshot);
  });
  it('rejects malformed and cross-run cursors', () => {
    expect(() => parseCursor(id, `${randomUUID()}.0`)).toThrow();
    expect(() => parseCursor(id, `${id}.-1`)).toThrow();
    expect(parseStreamSequence(id, undefined, '0')).toBe(0);
    expect(parseStreamSequence(id, undefined, `${id}.1`)).toBe(1);
    expect(parseStreamSequence(id, `${id}.2`, '0')).toBe(2);
    expect(() => parseStreamSequence(id, undefined, '-1')).toThrow();
    expect(() => parseStreamSequence(id, undefined, 'bad')).toThrow();
  });

  it('refreshes stale pending fallback and emits reset if Redis expires mid-stream', async () => {
    const expiredRunId = randomUUID();
    runs.push(expiredRunId);
    const repository = new StubRepository(db);
    await db.insert(stubRuns).values({
      id: expiredRunId,
      workspaceId: workspace,
      status: 'pending',
    });
    const streamService = new StubStreamService(
      repository,
      new ConfigService({}),
      redis,
    );
    const openEvents = await streamService.openStream(workspace, expiredRunId);

    // Simulate worker completion in PostgreSQL without live Redis keys (or after TTL expiry).
    await repository.recordTerminal({
      version: 'v1',
      run_id: expiredRunId,
      workspace_id: workspace,
      trace_id: 'expired-mid-stream',
      status: 'completed',
      result_summary: 'finished while redis expired',
    });

    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 3000);
    const chunks: string[] = [];
    try {
      for await (const chunk of openEvents(abort.signal)) {
        chunks.push(chunk);
        if (chunk.includes('event: reset')) {
          abort.abort();
          break;
        }
      }
    } finally {
      clearTimeout(timer);
    }
    const resetChunk = chunks.find((chunk) => chunk.includes('event: reset'));
    expect(resetChunk).toBeDefined();
    expect(resetChunk).toContain('"status":"completed"');
    expect(resetChunk).toContain('finished while redis expired');
  });
});
