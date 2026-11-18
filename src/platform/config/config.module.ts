import { ConfigModule } from '@nestjs/config';
import { CONFIG_KEYS } from './config.keys.js';
import { validateEnv } from './env.validation.js';

const nodeEnv = process.env[CONFIG_KEYS.APP.NODE_ENV];

export const AppConfigModule = ConfigModule.forRoot({
  isGlobal: true,
  ignoreEnvFile: nodeEnv === 'production',
  skipProcessEnv: true,
  validate: validateEnv,
});
