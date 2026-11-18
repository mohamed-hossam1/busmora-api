import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule, ObserveInstrument } from './app.module.js';
import { configureHttp } from './platform/http/configure-http.js';
import { CONFIG_KEYS } from './platform/config/config.keys.js';
import { EnvVariables } from './platform/config/env.validation.js';
import { createConsoleLogger } from './platform/logging/logger.config.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    instrument: ObserveInstrument,
  });

  const config = app.get(ConfigService<EnvVariables, true>);
  const nodeEnv = config.getOrThrow(CONFIG_KEYS.APP.NODE_ENV, { infer: true });

  app.useLogger(createConsoleLogger(nodeEnv));

  configureHttp(app);

  await app.listen(config.getOrThrow(CONFIG_KEYS.APP.PORT, { infer: true }));
}
await bootstrap();
