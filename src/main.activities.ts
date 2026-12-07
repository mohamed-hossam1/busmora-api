import { existsSync } from 'node:fs';
import { NativeConnection, Worker } from '@temporalio/worker';
import { Pool } from 'pg';
import { validateEnv } from './platform/config/env.validation.js';

const role = 'api-activities';
const taskQueue = 'platform';

async function main(): Promise<void> {
  const nodeEnv = process.env.NODE_ENV;
  const envFile = nodeEnv === 'test' ? '.env.test' : '.env';
  if (nodeEnv !== 'production' && existsSync(envFile)) process.loadEnvFile(envFile);

  const config = validateEnv(process.env);
  if (!config.DATABASE_URL) throw new Error('DATABASE_URL is required for api-activities');
  const pool = new Pool({ connectionString: config.DATABASE_URL });
  let connection: NativeConnection | undefined;
  try {
    await pool.query('SELECT 1');
    connection = await NativeConnection.connect({ address: config.TEMPORAL_ADDRESS });
    const worker = await Worker.create({
      connection,
      namespace: config.TEMPORAL_NAMESPACE,
      taskQueue,
      activities: {
        'platform.bootstrap_ping': async () => role,
      },
    });
    process.stdout.write(`${role} ready on Temporal task queue ${taskQueue}\n`);
    await worker.run();
  } finally {
    await Promise.all([connection?.close(), pool.end()]);
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${role} failed to start: ${error instanceof Error ? error.name : 'Error'}\n`,
  );
  process.exitCode = 1;
});
