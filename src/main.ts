import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule, ObserveInstrument } from './app.module.js';
import { configureHttp } from './platform/http/configure-http.js';
import { CONFIG_KEYS } from './platform/config/config.keys.js';
import { EnvVariables } from './platform/config/env.validation.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });

  configureHttp(app);

  const config = app.get(ConfigService<EnvVariables, true>);
  await app.listen(config.getOrThrow(CONFIG_KEYS.APP.PORT, { infer: true }));
}
await bootstrap();
