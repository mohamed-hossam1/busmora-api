import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import type { DBOSClient } from '@dbos-inc/dbos-sdk';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';
import {
  DATABASE_POOL,
  DRIZZLE_CLIENT,
} from '../../../platform/database/database.constants.js';
import type { Database } from '../../../platform/database/database.providers.js';
import { schema } from '../../../platform/database/database.schema.js';
import {
  validatePayload,
  workflowContract,
  type StubRecordInput,
  type StubRecordOutput,
  type StubRunInput,
} from '../../../platform/contracts/contracts.js';
import {
  createWorkflowClient,
  enqueuePortableWorkflowInTransaction,
} from '../../../platform/dbos/dbos-client.js';
import { StubRepository } from '../../stub.repository.js';

export interface StubOutcomeRecorder {
  record(input: unknown): Promise<StubRecordOutput>;
}

export async function enqueueStubRun(
  workflows: DBOSClient,
  transaction: PoolClient,
  payload: StubRunInput,
): Promise<void> {
  const contract = workflowContract('workers.stub_run');
  await enqueuePortableWorkflowInTransaction(
    workflows,
    transaction,
    {
      workflowID: `stub-run:${payload.run_id}`,
      workflowName: contract.name,
      applicationName: contract.application_name,
      queueName: contract.queue_name,
    },
    payload,
  );
}

@Injectable()
export class StubService implements OnModuleDestroy {
  private workflows?: Promise<DBOSClient>;

  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    @Inject(StubRepository) private readonly repository: StubRepository,
    @Inject(DRIZZLE_CLIENT) _db?: Database,
  ) {}

  async start(input: StubRunInput): Promise<void> {
    const payload = validatePayload('dbos/workers.stub_run/input.json', {
      version: 'v1',
      ...input,
    });
    // Initialize SDK metadata before opening the domain transaction.
    this.workflows ??= createWorkflowClient(this.pool).catch((error) => {
      this.workflows = undefined;
      throw error;
    });
    // Reuse the checked-out pg client for both Drizzle writes and DBOS enqueue.
    const workflows = await this.workflows;
    const client = await this.pool.connect();
    try {
      await drizzle(client, { schema }).transaction(async (tx) => {
        await this.repository.create(payload, tx);
        await enqueueStubRun(workflows, client, payload);
      });
    } finally {
      client.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await (await this.workflows)?.destroy();
  }
}

@Injectable()
export class StubRecordService implements StubOutcomeRecorder {
  constructor(
    @Inject(StubRepository) private readonly repository: StubRepository,
  ) {}

  async record(input: unknown): Promise<StubRecordOutput> {
    const payload: StubRecordInput = validatePayload(
      'dbos/platform.stub_record/input.json',
      input,
    );
    // Only record terminal outcomes (completed & failed).
    if (payload.status !== 'completed' && payload.status !== 'failed')
      throw new Error('Expected a terminal stub result');
    const { actual, recorded } = await this.repository.recordTerminal(payload);
    if (!actual) throw new Error('Stub run not found');
    return validatePayload('dbos/platform.stub_record/output.json', {
      version: 'v1',
      run_id: actual.id,
      status: actual.status,
      recorded,
    });
  }
}
