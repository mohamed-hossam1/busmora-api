import { Pool } from 'pg';

process.loadEnvFile('.env');

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is missing. Run `npm run pg:init` first.');
}

const pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
try {
  await pool.query('SELECT 1');
  process.stdout.write('PostgreSQL connection OK (SELECT 1).\n');
} catch {
  process.stderr.write('PostgreSQL connection failed. Check DATABASE_URL and that PostgreSQL is running.\n');
  process.exitCode = 1;
} finally {
  await pool.end();
}
