import { existsSync } from 'node:fs';
import { DBOS } from '@dbos-inc/dbos-sdk';
import { Pool } from 'pg';
import { validateEnv } from './platform/config/env.validation.js';
import { drizzle } from 'drizzle-orm/node-postgres';
import { schema } from './platform/database/database.schema.js';
import { StubRepository } from './stub/stub.repository.js';
import { StubRecordService } from './stub/services/core/stub.service.js';
import {
  registerStubWorkflows,
  shouldRegisterStubWorkflows,
} from './stub/stub.workflows.js';

const role = 'api-workflows';
const queueName = 'platform';

async function main(): Promise<void> {
  const nodeEnv = process.env.NODE_ENV;
  const envFile = nodeEnv === 'test' ? '.env.test' : '.env';
  if (nodeEnv !== 'production' && existsSync(envFile))
    process.loadEnvFile(envFile);

  const config = validateEnv(process.env);
  const databaseUrl =
    nodeEnv === 'test' ? config.TEST_DATABASE_URL : config.DATABASE_URL;
  if (!databaseUrl)
    throw new Error('Domain database URL is required for api-workflows');
  const pool = new Pool({
    connectionString: databaseUrl,
    ...(nodeEnv === 'production' ? { ssl: { rejectUnauthorized: true } } : {}),
  });
  try {
    await pool.query('SELECT 1');
    DBOS.setConfig({
      name: role,
      systemDatabaseUrl: databaseUrl,
      systemDatabasePool: pool,
      systemDatabaseSchemaName: 'dbos',
      applicationVersion: process.env.npm_package_version,
    });
    DBOS.registerWorkflow(
      async function platformBootstrapPing() {
        return role;
      },
      { name: 'platform.bootstrap_ping' },
    );
    if (shouldRegisterStubWorkflows(config.NODE_ENV)) {
      registerStubWorkflows(
        new StubRecordService(new StubRepository(drizzle(pool, { schema }))),
      );
    }
    await DBOS.launch();
    await DBOS.registerQueue(queueName);
    process.stdout.write(`${role} ready on DBOS queue ${queueName}\n`);
    await new Promise<void>((resolve) => {
      process.once('SIGINT', resolve);
      process.once('SIGTERM', resolve);
    });
  } finally {
    await DBOS.shutdown();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${role} failed to start: ${error instanceof Error ? error.name : 'Error'}\n`,
  );
  process.exitCode = 1;
});
