import { randomUUID } from 'node:crypto';
import { DBOS, DBOSClient } from '@dbos-inc/dbos-sdk';
import { jest } from '@jest/globals';
import { Pool, type PoolClient } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { inArray } from 'drizzle-orm';
import { StubRepository } from '../../src/stub/stub.repository.js';
import {
  StubRecordService,
  StubService,
} from '../../src/stub/services/core/stub.service.js';
import {
  schema,
  stubRuns,
} from '../../src/platform/database/database.schema.js';
import { createWorkflowClient } from '../../src/platform/dbos/dbos-client.js';
import { resolveTestDatabaseConfig } from '../support/test-database.js';

const pool = new Pool({ connectionString: resolveTestDatabaseConfig().url });
const db = drizzle(pool, { schema });
const repository = new StubRepository(db);
const service = new StubService(pool, repository);
const recordService = new StubRecordService(repository);
const runs: string[] = [];
let client: DBOSClient;
const input = () => {
  const run_id = randomUUID();
  runs.push(run_id);
  return { run_id, workspace_id: randomUUID(), trace_id: 'atomic-start' };
};
const workflowId = (id: string) => `stub-run:${id}`;

beforeAll(async () => {
  await migrate(db, { migrationsFolder: 'drizzle' });
  DBOS.setConfig({
    name: 'busmora-api-test',
    systemDatabaseUrl: resolveTestDatabaseConfig().url,
  });
  await DBOS.launch();
  await DBOS.shutdown();
  client = await createWorkflowClient(pool);
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  await service.onModuleDestroy();
  if (client && runs.length) await client.deleteWorkflows(runs.map(workflowId));
  if (runs.length) await db.delete(stubRuns).where(inArray(stubRuns.id, runs));
  await client?.destroy();
  await pool.end();
});

it('commits the domain run and its portable DBOS workflow together without a running worker', async () => {
  const payload = input();
  await service.start(payload);
  expect(
    await repository.get(payload.workspace_id, payload.run_id),
  ).toMatchObject({ status: 'pending' });
  const [workflow] = await client.listWorkflows({
    workflowIDs: [workflowId(payload.run_id)],
    loadInput: true,
  });
  expect(workflow).toMatchObject({
    status: 'ENQUEUED',
    workflowName: 'workers.stub_run',
    applicationName: 'workers-workflows',
  });
});

it('keeps both writes invisible outside the transaction until commit', async () => {
  const payload = input();
  // The original method is called with the spy receiver below.
  // oxlint-disable-next-line typescript/unbound-method
  const enqueue = DBOSClient.prototype.enqueuePortableInTransaction;
  jest
    .spyOn(DBOSClient.prototype, 'enqueuePortableInTransaction')
    .mockImplementationOnce(async function (
      this: DBOSClient,
      pg,
      options,
      args,
      named,
    ) {
      const handle = await enqueue.call(this, pg, options, args, named);
      expect(
        (
          await pool.query('SELECT id FROM stub.stub_runs WHERE id=$1', [
            payload.run_id,
          ])
        ).rows,
      ).toEqual([]);
      expect(
        await client.listWorkflows({
          workflowIDs: [workflowId(payload.run_id)],
        }),
      ).toEqual([]);
      const [inside] = (
        await pg.query('SELECT id FROM stub.stub_runs WHERE id=$1', [
          payload.run_id,
        ])
      ).rows;
      expect(inside.id).toBe(payload.run_id);
      return handle;
    });
  await service.start(payload);
  expect(
    await client.listWorkflows({ workflowIDs: [workflowId(payload.run_id)] }),
  ).toHaveLength(1);
});

it('rolls back the domain run when enqueue fails and releases the connection', async () => {
  const payload = input();
  jest
    .spyOn(DBOSClient.prototype, 'enqueuePortableInTransaction')
    .mockRejectedValueOnce(new Error('enqueue failed'));
  await expect(service.start(payload)).rejects.toThrow('enqueue failed');
  expect(
    await repository.get(payload.workspace_id, payload.run_id),
  ).toBeUndefined();
  expect(
    await client.listWorkflows({ workflowIDs: [workflowId(payload.run_id)] }),
  ).toEqual([]);
  await service.start(payload);
  expect(
    await client.listWorkflows({ workflowIDs: [workflowId(payload.run_id)] }),
  ).toHaveLength(1);
});

it('rolls back the queued workflow too when failure occurs after its insert', async () => {
  const payload = input();
  // The original method is called with the spy receiver below.
  // oxlint-disable-next-line typescript/unbound-method
  const enqueue = DBOSClient.prototype.enqueuePortableInTransaction;
  jest
    .spyOn(DBOSClient.prototype, 'enqueuePortableInTransaction')
    .mockImplementationOnce(async function (
      this: DBOSClient,
      pg,
      options,
      args,
      named,
    ) {
      await enqueue.call(this, pg, options, args, named);
      throw new Error('failure before commit');
    });
  await expect(service.start(payload)).rejects.toThrow('failure before commit');
  expect(
    await repository.get(payload.workspace_id, payload.run_id),
  ).toBeUndefined();
  expect(
    await client.listWorkflows({ workflowIDs: [workflowId(payload.run_id)] }),
  ).toEqual([]);
});

it('does not enqueue when the domain insert fails', async () => {
  const payload = input();
  await service.start(payload);
  const enqueue = jest.spyOn(
    DBOSClient.prototype,
    'enqueuePortableInTransaction',
  );
  await expect(service.start(payload)).rejects.toThrow();
  expect(enqueue).not.toHaveBeenCalled();
  expect(
    await client.listWorkflows({ workflowIDs: [workflowId(payload.run_id)] }),
  ).toHaveLength(1);
});

it('uses the checked-out pg client for both Drizzle writes and SDK enqueue', async () => {
  const payload = input();
  let transaction: PoolClient | undefined;
  const create = repository.create.bind(repository);
  jest
    .spyOn(repository, 'create')
    .mockImplementationOnce(async (data, tx) => {
      await create(data, tx);
    });
  // The original method is called with the spy receiver below.
  // oxlint-disable-next-line typescript/unbound-method
  const enqueue = DBOSClient.prototype.enqueuePortableInTransaction;
  jest
    .spyOn(DBOSClient.prototype, 'enqueuePortableInTransaction')
    .mockImplementationOnce(async function (
      this: DBOSClient,
      pg,
      options,
      args,
      named,
    ) {
      transaction = pg as PoolClient;
      const result = await pg.query(
        'SELECT id FROM stub.stub_runs WHERE id=$1',
        [payload.run_id],
      );
      expect(result.rows).toEqual([{ id: payload.run_id }]);
      return enqueue.call(this, pg, options, args, named);
    });
  await service.start(payload);
  expect(transaction).toBeDefined();
});

it('records a terminal result once and isolates workspaces', async () => {
  const payload = input();
  await service.start(payload);
  const record = { ...payload, status: 'completed', result_summary: 'done' };
  expect((await recordService.record(record)).recorded).toBe(true);
  const before = await repository.get(payload.workspace_id, payload.run_id);
  expect((await recordService.record(record)).recorded).toBe(false);
  expect(
    (await repository.get(payload.workspace_id, payload.run_id))?.updatedAt,
  ).toEqual(before?.updatedAt);
  expect(await repository.get(randomUUID(), payload.run_id)).toBeUndefined();
  await expect(
    recordService.record({ ...record, workspace_id: randomUUID() }),
  ).rejects.toThrow();
  expect(
    (await repository.get(payload.workspace_id, payload.run_id))?.status,
  ).toBe('completed');
});
