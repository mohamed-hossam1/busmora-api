import { ConfigService } from '@nestjs/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import { CONFIG_KEYS } from '../config/config.keys.js';
import type { EnvVariables } from '../config/env.validation.js';
import { DATABASE_POOL, DRIZZLE_CLIENT } from './database.constants.js';
import { schema } from './database.schema.js';

export type Database = NodePgDatabase<typeof schema>;

/**
 * Transaction client that a Business Service passes explicitly to the
 * repository methods participating in a transaction it owns.
 *
 * Derived from the Drizzle Database provider so it always matches the
 * installed drizzle-orm version and the node-postgres driver. It is the
 * exact client Drizzle hands to the `db.transaction` callback.
 */
export type DatabaseTransaction = Parameters<
  Parameters<Database['transaction']>[0]
>[0];

export const databasePoolProvider = {
  provide: DATABASE_POOL,
  inject: [ConfigService],
  useFactory: (config: ConfigService<EnvVariables, true>): Pool => {
    const nodeEnv = config.get(CONFIG_KEYS.APP.NODE_ENV, { infer: true });
    const connectionString =
      nodeEnv === 'test'
        ? config.get(CONFIG_KEYS.DATABASE.TEST_URL, { infer: true })
        : config.get(CONFIG_KEYS.DATABASE.URL, { infer: true });

    const poolConfig: PoolConfig = { connectionString };
    if (nodeEnv === 'production') {
      poolConfig.ssl = { rejectUnauthorized: true };
    }

    return new Pool(poolConfig);
  },
};

export const drizzleProvider = {
  provide: DRIZZLE_CLIENT,
  inject: [DATABASE_POOL],
  useFactory: (pool: Pool): Database => drizzle(pool, { schema }),
};
