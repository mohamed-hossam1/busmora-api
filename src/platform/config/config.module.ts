import { ConfigModule } from '@nestjs/config';
import { CONFIG_KEYS } from './config.keys.js';
import { validateEnv } from './env.validation.js';

const nodeEnv = process.env[CONFIG_KEYS.APP.NODE_ENV];
const envFilePath = nodeEnv === 'test' ? '.env.test' : '.env';

export const AppConfigModule = ConfigModule.forRoot({
  isGlobal: true,
  envFilePath,
  // Production reads real environment variables (secrets); other envs read the file only.
  ignoreEnvFile: nodeEnv === 'production',
  skipProcessEnv: nodeEnv !== 'production',
  validate: validateEnv,
});
