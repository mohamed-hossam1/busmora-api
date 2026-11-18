import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AppConfigModule } from './platform/config/config.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    AppConfigModule,
    ObserveModule.forRootAsync({
      useFactory: async () => {
        // Observe reads its existing credentials after ConfigModule loads .env.
        await ConfigModule.envVariablesLoaded;
        return { serviceId: 'busmora-api' };
      },
    }),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
