import { appendFileSync, copyFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { Pool } from 'pg';

const envPath = '.env';
const examplePath = '.env.example';
const requiredUrls = [
  ['DATABASE_URL', 5434],
  ['DBOS_SYSTEM_DATABASE_URL', 5434],
  ['TEST_DATABASE_URL', 5435],
];

export function ensureEnvironmentFile(path = envPath, example = examplePath) {
  if (!existsSync(path)) {
    copyFileSync(example, path);
    process.stdout.write('Created .env from .env.example.\n');
    return;
  }

  const current = readFileSync(path, 'utf8');
  const defaults = readFileSync(example, 'utf8');
  const entries = defaults
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*([A-Z_]+)=(.*)$/))
    .filter(Boolean)
    .map(([, key, value]) => [key, value]);
  const missing = entries.filter(([key]) => !hasEnvKey(current, key));
  if (missing.length === 0) return;

  const additions = missing.map(([key, value]) => `${key}=${value}`);
  appendFileSync(path, `${current.endsWith('\n') || current.length === 0 ? '' : '\n'}${additions.join('\n')}\n`);
  process.stdout.write(`Added missing local settings to ${path} without replacing existing values.\n`);
}

function hasEnvKey(content, key) {
  return content.split(/\r?\n/).some((line) => new RegExp(`^\\s*${key}\\s*=`).test(line));
}

export function assertLocalDatabaseUrl(key, value, expectedPort) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${key} must be a valid PostgreSQL URL.`);
  }

  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error(`${key} must use the PostgreSQL protocol.`);
  }
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error(`${key} must point to localhost for this local setup command.`);
  }
  if (url.port !== String(expectedPort)) {
    throw new Error(`${key} must use local port ${expectedPort} for this Compose stack.`);
  }
  if (!url.pathname || url.pathname === '/') {
    throw new Error(`${key} must include a database name.`);
  }
}

export function extractDatabaseName(key, value) {
  const url = new URL(value);
  const dbName = url.pathname.replace(/^\/+/, '');
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(dbName)) {
    throw new Error(`${key} database name must be a valid PostgreSQL identifier.`);
  }
  return dbName;
}

export async function ensureDatabaseExists(adminConnectionString, targetKey, targetDatabaseUrl) {
  const dbName = extractDatabaseName(targetKey, targetDatabaseUrl);
  const pool = new Pool({ connectionString: adminConnectionString, connectionTimeoutMillis: 5000 });
  try {
    const result = await pool.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (result.rowCount === 0) {
      await pool.query(`CREATE DATABASE "${dbName}"`);
      process.stdout.write(`Created database ${dbName}.\n`);
    }
  } finally {
    await pool.end();
  }
}

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { stdio: 'inherit', env });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed.`);
}

function runNpmScript(script, env) {
  const npmCli = process.env.npm_execpath;
  if (!npmCli) throw new Error('Run pg:init through npm so its CLI path is available.');
  run(process.execPath, [npmCli, 'run', script], env);
}

function hasMigrationFiles() {
  if (!existsSync('drizzle')) return false;
  return readdirSync('drizzle', { recursive: true }).some((file) => String(file).endsWith('.sql'));
}

export async function main() {
  ensureEnvironmentFile();
  process.loadEnvFile(envPath);

  for (const [key, port] of requiredUrls) {
    const value = process.env[key];
    if (!value) throw new Error(`${key} is missing from .env.`);
    assertLocalDatabaseUrl(key, value, port);
  }

  run('docker', ['compose', 'up', '-d', '--wait', 'postgres']);
  run('docker', ['compose', '-f', 'docker-compose.test.yml', 'up', '-d', '--wait', 'postgres-test']);
  await ensureDatabaseExists(
    process.env.DATABASE_URL,
    'DBOS_SYSTEM_DATABASE_URL',
    process.env.DBOS_SYSTEM_DATABASE_URL,
  );
  run(process.execPath, ['scripts/pg-check.mjs']);

  if (await hasMigrationFiles()) {
    runNpmScript('db:migrate', { ...process.env, NODE_ENV: 'development' });
  }
  runNpmScript('test:integration', {
    ...process.env,
    NODE_ENV: 'test',
  });

  process.stdout.write('PostgreSQL initialization and integration connection tests passed.\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : 'PostgreSQL setup failed'}\n`);
    process.exitCode = 1;
  });
}
