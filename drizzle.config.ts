import { existsSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';
import { parsePostgresUrl } from './src/platform/config/postgres-url.js';

const ENVIRONMENTS = ['development', 'test', 'production'] as const;
type Environment = (typeof ENVIRONMENTS)[number];

function resolveNodeEnv(): Environment {
  const raw = process.env.NODE_ENV;
  if (raw === undefined || raw.trim() === '') {
    return 'development';
  }
  if (!ENVIRONMENTS.includes(raw as Environment)) {
    throw new Error(
      `NODE_ENV must be one of ${ENVIRONMENTS.join(', ')} (received "${raw}").`,
    );
  }
  return raw as Environment;
}

// Drizzle Kit runs outside NestJS DI, so it reads the environment directly.
// This is a tooling boundary; application runtime never accesses process.env.
function loadEnvFile(nodeEnv: Environment): void {
  const file = nodeEnv === 'test' ? '.env.test' : '.env';
  if (existsSync(file)) {
    process.loadEnvFile(file);
  }
}

function resolveDatabaseUrl(nodeEnv: Environment): string {
  const key = nodeEnv === 'test' ? 'TEST_DATABASE_URL' : 'DATABASE_URL';
  const raw = process.env[key];

  if (raw === undefined || raw.trim() === '') {
    throw new Error(
      `${key} is required to run Drizzle Kit (NODE_ENV=${nodeEnv}). Refusing to fall back to another database.`,
    );
  }

  const result = parsePostgresUrl(raw);
  if (!result.ok) {
    switch (result.reason) {
      case 'invalid':
        throw new Error(`${key} is not a valid connection URL.`);
      case 'protocol':
        throw new Error(
          `${key} must use a PostgreSQL connection string (postgres:// or postgresql://).`,
        );
      case 'database':
        throw new Error(`${key} must include a database name.`);
    }
  }

  if (nodeEnv === 'test' && /prod/i.test(result.database)) {
    throw new Error(
      `${key} points at a database that looks like a production database. Refusing to run.`,
    );
  }

  return raw;
}

const nodeEnv = resolveNodeEnv();
loadEnvFile(nodeEnv);

export default defineConfig({
  schema: './src/platform/database/database.schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: resolveDatabaseUrl(nodeEnv),
  },
  strict: true,
  verbose: true,
});
