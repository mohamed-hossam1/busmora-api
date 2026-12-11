import { Module } from '@nestjs/common';
import { DATABASE_POOL, DRIZZLE_CLIENT } from './database.constants.js';
import { DatabaseLifecycle } from './database.lifecycle.js';
import { databasePoolProvider, drizzleProvider } from './database.providers.js';

@Module({
  providers: [databasePoolProvider, drizzleProvider, DatabaseLifecycle],
  exports: [DATABASE_POOL, DRIZZLE_CLIENT],
})
export class DatabaseModule {}
