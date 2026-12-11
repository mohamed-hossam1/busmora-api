import { existsSync } from 'node:fs';
import { DBOS } from '@dbos-inc/dbos-sdk';
import { Pool } from 'pg';
import { validateEnv } from './platform/config/env.validation.js';

const role = 'api-workflows';
const queueName = 'platform';

async function main(): Promise<void> {
  const nodeEnv = process.env.NODE_ENV;
  const envFile = nodeEnv === 'test' ? '.env.test' : '.env';
  if (nodeEnv !== 'production' && existsSync(envFile)) process.loadEnvFile(envFile);

  const config = validateEnv(process.env);
  if (!config.DATABASE_URL) throw new Error('DATABASE_URL is required for api-workflows');
  const pool = new Pool({ connectionString: config.DATABASE_URL });
  try {
    await pool.query('SELECT 1');
    DBOS.setConfig({
      name: role,
      systemDatabaseUrl: config.DBOS_SYSTEM_DATABASE_URL,
      applicationVersion: process.env.npm_package_version,
    });
    DBOS.registerWorkflow(
      async function platformBootstrapPing() {
        return role;
      },
      { name: 'platform.bootstrap_ping' },
    );
    await DBOS.launch();
    await DBOS.registerQueue(queueName);
    process.stdout.write(`${role} ready on DBOS queue ${queueName}\n`);
    await new Promise<void>((resolve) => {
      process.once('SIGINT', resolve);
      process.once('SIGTERM', resolve);
    });
  } finally {
    await Promise.all([DBOS.shutdown(), pool.end()]);
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${role} failed to start: ${error instanceof Error ? error.name : 'Error'}\n`,
  );
  process.exitCode = 1;
});
