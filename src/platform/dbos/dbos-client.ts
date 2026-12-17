import { DBOSClient } from '@dbos-inc/dbos-sdk';
import type { Pool, PoolClient } from 'pg';

export interface PortableWorkflowEnqueueOptions {
  workflowID: string;
  workflowName: string;
  applicationName: string;
  queueName: string;
}

export function createWorkflowClient(pool: Pool): Promise<DBOSClient> {
  const url = pool.options.connectionString;
  if (!url)
    throw new Error('DBOS requires the configured application database pool');
  return DBOSClient.create({
    systemDatabaseUrl: url,
    systemDatabasePool: pool,
    systemDatabaseSchemaName: 'dbos',
    applicationName: 'api-http',
  });
}

export async function enqueuePortableWorkflowInTransaction(
  workflows: DBOSClient,
  transaction: PoolClient,
  options: PortableWorkflowEnqueueOptions,
  payload: unknown,
): Promise<void> {
  await workflows.enqueuePortableInTransaction(
    transaction,
    {
      workflowID: options.workflowID,
      workflowName: options.workflowName,
      applicationName: options.applicationName,
      queueName: options.queueName,
      workflowIDReusePolicy: 'return-existing',
    },
    [payload],
  );
}
