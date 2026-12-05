import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { CONFIG_KEYS } from '../../src/platform/config/config.keys.js';
import { DatabaseModule } from '../../src/platform/database/database.module.js';
import {
  DATABASE_POOL,
  DRIZZLE_CLIENT,
} from '../../src/platform/database/database.constants.js';
import type { Database } from '../../src/platform/database/database.providers.js';
import { resolveTestDatabaseConfig } from '../support/test-database.js';

const testDatabase = resolveTestDatabaseConfig();

async function createApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        validate: () => ({
          [CONFIG_KEYS.APP.NODE_ENV]: 'test',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.FRONTEND_ORIGIN]: 'http://localhost:3000',
          [CONFIG_KEYS.DATABASE.TEST_URL]: testDatabase.url,
        }),
      }),
      DatabaseModule,
    ],
  }).compile();

  const app = moduleRef.createNestApplication();
  await app.init();
  return app;
}

describe('DatabaseModule (integration)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('initializes a Drizzle client that can query the test database', async () => {
    const db = app.get<Database>(DRIZZLE_CLIENT);
    const result = await db.execute(sql`SELECT 1 AS ok`);
    expect(result.rows[0]?.ok).toBe(1);
  });

  it('verifies connectivity during startup (SELECT 1 succeeded)', () => {
    expect(app.get<Database>(DRIZZLE_CLIENT)).toBeDefined();
  });
});

describe('DatabaseModule shutdown (integration)', () => {
  it('closes the PostgreSQL pool when the application shuts down', async () => {
    const app = await createApp();
    const pool = app.get<Pool>(DATABASE_POOL);

    await app.close();

    await expect(pool.query('SELECT 1')).rejects.toThrow();
  });
});
