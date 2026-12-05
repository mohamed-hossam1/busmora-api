import { CONFIG_KEYS } from '../../src/platform/config/config.keys.js';
import { parsePostgresUrl } from '../../src/platform/config/postgres-url.js';

export const TEST_DATABASE_URL_KEY = 'TEST_DATABASE_URL';
export const DATABASE_URL_KEY = 'DATABASE_URL';

export interface TestDatabaseConfig {
  url: string;
  database: string;
}

export class TestDatabaseConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TestDatabaseConfigurationError';
  }
}

/**
 * Resolves the dedicated test database connection from the environment.
 *
 * This is test-only infrastructure. It never falls back to the development
 * `DATABASE_URL` and refuses to run when the test database is missing,
 * malformed, non-PostgreSQL, or looks like a production database.
 */
export function resolveTestDatabaseConfig(
  env: NodeJS.ProcessEnv = process.env,
): TestDatabaseConfig {
  const rawUrl = env[TEST_DATABASE_URL_KEY];

  if (rawUrl === undefined || rawUrl.trim() === '') {
    throw new TestDatabaseConfigurationError(
      `${TEST_DATABASE_URL_KEY} is not set. Database tests require an explicitly configured, dedicated test database. Refusing to run.`,
    );
  }

  const result = parsePostgresUrl(rawUrl);
  if (!result.ok) {
    switch (result.reason) {
      case 'invalid':
        throw new TestDatabaseConfigurationError(
          `${TEST_DATABASE_URL_KEY} is not a valid connection URL.`,
        );
      case 'protocol':
        throw new TestDatabaseConfigurationError(
          `${TEST_DATABASE_URL_KEY} must use a PostgreSQL connection string (postgres:// or postgresql://). SQLite and other engines are not permitted.`,
        );
      case 'database':
        throw new TestDatabaseConfigurationError(
          `${TEST_DATABASE_URL_KEY} must include a database name.`,
        );
    }
  }

  if (env[CONFIG_KEYS.APP.NODE_ENV] === 'production') {
    throw new TestDatabaseConfigurationError(
      'Database tests must never run with NODE_ENV=production.',
    );
  }

  const database = result.database;

  if (/prod/i.test(database)) {
    throw new TestDatabaseConfigurationError(
      `${TEST_DATABASE_URL_KEY} points at a database named "${database}" which looks like a production database. Refusing to run.`,
    );
  }

  const developmentUrl = env[DATABASE_URL_KEY];
  if (
    developmentUrl !== undefined &&
    developmentUrl.trim() !== '' &&
    developmentUrl === rawUrl
  ) {
    throw new TestDatabaseConfigurationError(
      `${TEST_DATABASE_URL_KEY} must be different from ${DATABASE_URL_KEY}. Refusing to run against the development database.`,
    );
  }

  return { url: rawUrl, database };
}
