import { Pool } from 'pg';

process.loadEnvFile('.env');

const targets = [
  ['DATABASE_URL', process.env.DATABASE_URL],
  ['DBOS_SYSTEM_DATABASE_URL', process.env.DBOS_SYSTEM_DATABASE_URL],
];

for (const [key, connectionString] of targets) {
  if (!connectionString) {
    throw new Error(`${key} is missing. Run \`npm run pg:init\` first.`);
  }

  const pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
  try {
    await pool.query('SELECT 1');
    process.stdout.write(`PostgreSQL connection OK for ${key} (SELECT 1).\n`);
  } catch {
    process.stderr.write(`PostgreSQL connection failed. Check ${key} and that PostgreSQL is running.\n`);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}