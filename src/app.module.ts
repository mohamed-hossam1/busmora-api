import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AppConfigModule } from './platform/config/config.module.js';
import { DatabaseModule } from './platform/database/database.module.js';
import { HealthController } from './platform/health/health.controller.js';
import { StubModule } from './stub/stub.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    ...(process.env.NODE_ENV === 'production' ? [] : [StubModule]),
    ObserveModule.forRootAsync({
      useFactory: async () => {
        // Observe reads its existing credentials after ConfigModule loads .env.
        await ConfigModule.envVariablesLoaded;
        return { serviceId: 'busmora-api' };
      },
    }),
  ],
  controllers: [AppController, HealthController],
  providers: [AppService],
})
export class AppModule {}
