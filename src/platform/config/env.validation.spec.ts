import { generateKeyPairSync } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CONFIG_KEYS } from './config.keys.js';
import {
  EnvVariables,
  ENVIRONMENTS,
  type Environment,
  validateEnv,
} from './env.validation.js';

const VALID_ORIGIN = 'http://localhost:3000';
const VALID_DATABASE_URL =
  'postgresql://busmora:secret@localhost:5434/busmora_dev';
const VALID_TEST_DATABASE_URL =
  'postgresql://busmora_test:secret@localhost:5433/busmora_test';

function databaseConfig(env: Environment): Record<string, string> {
  return env === 'test'
    ? { [CONFIG_KEYS.DATABASE.TEST_URL]: VALID_TEST_DATABASE_URL }
    : { [CONFIG_KEYS.DATABASE.URL]: VALID_DATABASE_URL };
}

function baseConfig(env: Environment): Record<string, unknown> {
  return {
    [CONFIG_KEYS.APP.NODE_ENV]: env,
    [CONFIG_KEYS.APP.PORT]: 4000,
    [CONFIG_KEYS.FRONTEND_ORIGIN]:
      env === 'production' ? 'https://busmora.com' : VALID_ORIGIN,
    ...databaseConfig(env),
  };
}

describe('validateEnv', () => {
  describe('NODE_ENV validation', () => {
    it('requires NODE_ENV without a default value', () => {
      expect(() => validateEnv({})).toThrow(
        /NODE_ENV: must be development, test, or production/,
      );
    });

    it('rejects invalid NODE_ENV values', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'staging',
          [CONFIG_KEYS.APP.PORT]: 4000,
          [CONFIG_KEYS.FRONTEND_ORIGIN]: VALID_ORIGIN,
          [CONFIG_KEYS.DATABASE.URL]: VALID_DATABASE_URL,
        }),
      ).toThrow(/NODE_ENV: must be development, test, or production/);
    });

    it.each(ENVIRONMENTS)('accepts valid NODE_ENV "%s"', (env) => {
      const result = validateEnv(baseConfig(env));
      expect(result.NODE_ENV).toBe(env);
    });
  });

  describe('PORT requirement without default values', () => {
    it('requires explicitly configured PORT in development when missing', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.FRONTEND_ORIGIN]: VALID_ORIGIN,
          [CONFIG_KEYS.DATABASE.URL]: VALID_DATABASE_URL,
        }),
      ).toThrow(/PORT:.*must be an integer/);
    });

    it('requires explicitly configured PORT in development when empty string', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: '   ',
          [CONFIG_KEYS.FRONTEND_ORIGIN]: VALID_ORIGIN,
          [CONFIG_KEYS.DATABASE.URL]: VALID_DATABASE_URL,
        }),
      ).toThrow(/PORT:.*must be an integer/);
    });

    it('requires explicitly configured PORT in test when missing', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'test',
          [CONFIG_KEYS.FRONTEND_ORIGIN]: VALID_ORIGIN,
          [CONFIG_KEYS.DATABASE.TEST_URL]: VALID_TEST_DATABASE_URL,
        }),
      ).toThrow(/PORT:.*must be an integer/);
    });

    it('requires explicitly configured PORT in production when missing', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'production',
          [CONFIG_KEYS.FRONTEND_ORIGIN]: 'https://busmora.com',
          [CONFIG_KEYS.DATABASE.URL]: VALID_DATABASE_URL,
        }),
      ).toThrow(/PORT:.*must be an integer/);
    });

    it('requires explicitly configured PORT in production when empty string', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'production',
          [CONFIG_KEYS.APP.PORT]: '',
          [CONFIG_KEYS.FRONTEND_ORIGIN]: 'https://busmora.com',
          [CONFIG_KEYS.DATABASE.URL]: VALID_DATABASE_URL,
        }),
      ).toThrow(/PORT:.*must be an integer/);
    });

    it.each(ENVIRONMENTS)('accepts explicitly configured PORT in %s', (env) => {
      const result = validateEnv({
        ...baseConfig(env),
        [CONFIG_KEYS.APP.PORT]: '8080',
      });
      expect(result.PORT).toBe(8080);
    });
  });

  describe('PORT numeric validation and parsing', () => {
    it('parses valid numeric string PORT explicitly to a number', () => {
      const result = validateEnv({
        ...baseConfig('development'),
        [CONFIG_KEYS.APP.PORT]: '5000',
      });
      expect(result.PORT).toBe(5000);
      expect(typeof result.PORT).toBe('number');
    });

    it('accepts PORT when already provided as a number', () => {
      const result = validateEnv({
        ...baseConfig('development'),
        [CONFIG_KEYS.APP.PORT]: 5000,
      });
      expect(result.PORT).toBe(5000);
      expect(typeof result.PORT).toBe('number');
    });

    it('rejects non-numeric string PORT values without partial parsing', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.APP.PORT]: '3000abc',
        }),
      ).toThrow(/PORT:.*must be an integer/);

      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.APP.PORT]: 'not-a-port',
        }),
      ).toThrow(/PORT:.*must be an integer/);
    });

    it('rejects decimal string values for PORT', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.APP.PORT]: '3000.5',
        }),
      ).toThrow(/PORT:.*must be an integer/);
    });

    it('rejects boolean values when implicit conversion is disabled', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.APP.PORT]: true,
        }),
      ).toThrow(/PORT:.*must be an integer/);
    });

    it('rejects PORT below 1', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.APP.PORT]: '0',
        }),
      ).toThrow(/PORT:.*must be at least 1/);
    });

    it('rejects PORT above 65535', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.APP.PORT]: '70000',
        }),
      ).toThrow(/PORT:.*must be at most 65535/);
    });

    it('accepts boundary ports 1 and 65535', () => {
      const min = validateEnv({
        ...baseConfig('development'),
        [CONFIG_KEYS.APP.PORT]: '1',
      });
      expect(min.PORT).toBe(1);

      const max = validateEnv({
        ...baseConfig('development'),
        [CONFIG_KEYS.APP.PORT]: '65535',
      });
      expect(max.PORT).toBe(65535);
    });
  });

  it('uses application configuration without a separate DBOS database URL', () => {
    expect(validateEnv(baseConfig('development')).DATABASE_URL).toBe(
      VALID_DATABASE_URL,
    );
    expect(validateEnv(baseConfig('test')).TEST_DATABASE_URL).toBe(
      VALID_TEST_DATABASE_URL,
    );
  });

  it('defaults test REDIS_URL to the isolated test port 6380 and allows omitting stub URLs in production', () => {
    const dev = validateEnv(baseConfig('development'));
    expect(dev.REDIS_URL).toBe('redis://127.0.0.1:6379/0');
    expect(dev.AI_HTTP_URL).toBe('http://127.0.0.1:8100');

    const test = validateEnv(baseConfig('test'));
    expect(test.REDIS_URL).toBe('redis://127.0.0.1:6380/15');
    expect(test.AI_HTTP_URL).toBe('http://127.0.0.1:8100');

    const prod = validateEnv(baseConfig('production'));
    expect(prod.REDIS_URL).toBeUndefined();
    expect(prod.AI_HTTP_URL).toBeUndefined();
  });

  describe('FRONTEND_ORIGIN validation', () => {
    it('requires FRONTEND_ORIGIN without a default value', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.DATABASE.URL]: VALID_DATABASE_URL,
        }),
      ).toThrow(/FRONTEND_ORIGIN:.*is required/);
    });

    it('rejects FRONTEND_ORIGIN when empty string', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.FRONTEND_ORIGIN]: '',
        }),
      ).toThrow(/FRONTEND_ORIGIN:.*is required/);
    });

    it('rejects FRONTEND_ORIGIN when whitespace only', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.FRONTEND_ORIGIN]: '   ',
        }),
      ).toThrow(/FRONTEND_ORIGIN:.*is required/);
    });

    it('rejects non-string FRONTEND_ORIGIN values', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.FRONTEND_ORIGIN]: 1234,
        }),
      ).toThrow(/FRONTEND_ORIGIN:.*must be a string/);
    });

    it('rejects malformed non-URL values', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.FRONTEND_ORIGIN]: 'not-a-valid-origin',
        }),
      ).toThrow(/FRONTEND_ORIGIN:.*must be a valid URL/);
    });

    it('rejects non-http/https protocols', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.FRONTEND_ORIGIN]: 'ftp://localhost:3000',
        }),
      ).toThrow(/FRONTEND_ORIGIN:.*must use http or https protocol/);

      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.FRONTEND_ORIGIN]: 'ws://localhost:3000',
        }),
      ).toThrow(/FRONTEND_ORIGIN:.*must use http or https protocol/);
    });

    it('rejects wildcard origins', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.FRONTEND_ORIGIN]: '*',
        }),
      ).toThrow(/FRONTEND_ORIGIN:.*must not contain wildcards/);

      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.FRONTEND_ORIGIN]: 'https://*.busmora.com',
        }),
      ).toThrow(/FRONTEND_ORIGIN:.*must not contain wildcards/);
    });

    it('rejects origins with paths or trailing slashes', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.FRONTEND_ORIGIN]: 'http://localhost:3000/',
        }),
      ).toThrow(
        /FRONTEND_ORIGIN:.*must be an origin without paths, query parameters, or credentials/,
      );

      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.FRONTEND_ORIGIN]: 'http://localhost:3000/app',
        }),
      ).toThrow(
        /FRONTEND_ORIGIN:.*must be an origin without paths, query parameters, or credentials/,
      );
    });

    it('rejects origins with query parameters', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.FRONTEND_ORIGIN]: 'http://localhost:3000?tab=1',
        }),
      ).toThrow(
        /FRONTEND_ORIGIN:.*must be an origin without paths, query parameters, or credentials/,
      );
    });

    it('rejects origins with user credentials', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.FRONTEND_ORIGIN]: 'http://admin:secret@localhost:3000',
        }),
      ).toThrow(
        /FRONTEND_ORIGIN:.*must be an origin without paths, query parameters, or credentials/,
      );
    });

    it('rejects origins with hash fragments', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.FRONTEND_ORIGIN]: 'http://localhost:3000#section',
        }),
      ).toThrow(
        /FRONTEND_ORIGIN:.*must be an origin without paths, query parameters, or credentials/,
      );
    });

    it('rejects HTTP frontend origins in production', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('production'),
          [CONFIG_KEYS.FRONTEND_ORIGIN]: 'http://localhost:3000',
        }),
      ).toThrow(/FRONTEND_ORIGIN:.*must use HTTPS in production/);

      expect(() =>
        validateEnv({
          ...baseConfig('production'),
          [CONFIG_KEYS.FRONTEND_ORIGIN]: 'http://busmora.com',
        }),
      ).toThrow(/FRONTEND_ORIGIN:.*must use HTTPS in production/);
    });

    it('accepts HTTPS frontend origins in production', () => {
      const result = validateEnv(baseConfig('production'));
      expect(result.FRONTEND_ORIGIN).toBe('https://busmora.com');
    });

    it.each(['development', 'test'] as const)(
      'accepts HTTP frontend origins in %s',
      (env) => {
        const result = validateEnv(baseConfig(env));
        expect(result.FRONTEND_ORIGIN).toBe('http://localhost:3000');
      },
    );

    it('accepts HTTPS frontend origins in development and test', () => {
      const result = validateEnv({
        ...baseConfig('development'),
        [CONFIG_KEYS.FRONTEND_ORIGIN]: 'https://localhost:3000',
      });
      expect(result.FRONTEND_ORIGIN).toBe('https://localhost:3000');
    });
  });

  describe('DATABASE_URL validation', () => {
    it('requires DATABASE_URL in development when missing', () => {
      const config = baseConfig('development');
      delete config[CONFIG_KEYS.DATABASE.URL];
      expect(() => validateEnv(config)).toThrow(
        /DATABASE_URL:.*is required in the development environment/,
      );
    });

    it('requires DATABASE_URL in production when missing', () => {
      const config = baseConfig('production');
      delete config[CONFIG_KEYS.DATABASE.URL];
      expect(() => validateEnv(config)).toThrow(
        /DATABASE_URL:.*is required in the production environment/,
      );
    });

    it('does not require DATABASE_URL in test', () => {
      const result = validateEnv(baseConfig('test'));
      expect(result.TEST_DATABASE_URL).toBe(VALID_TEST_DATABASE_URL);
      expect(result.DATABASE_URL).toBeUndefined();
    });

    it('rejects non-PostgreSQL DATABASE_URL values', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.DATABASE.URL]: 'mysql://user:pass@localhost:3306/db',
        }),
      ).toThrow(
        /DATABASE_URL:.*must use a PostgreSQL connection string \(postgres:\/\/ or postgresql:\/\/\)/,
      );

      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.DATABASE.URL]: 'not-a-url',
        }),
      ).toThrow(/DATABASE_URL:.*must be a valid PostgreSQL connection URL/);
    });

    it('rejects a DATABASE_URL without a database name', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.DATABASE.URL]: 'postgresql://user:pass@localhost:5432',
        }),
      ).toThrow(/DATABASE_URL:.*must include a database name/);
    });

    it('rejects an empty DATABASE_URL in development', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('development'),
          [CONFIG_KEYS.DATABASE.URL]: '   ',
        }),
      ).toThrow(/DATABASE_URL:.*is required in the development environment/);
    });
  });

  describe('TEST_DATABASE_URL validation', () => {
    it('requires TEST_DATABASE_URL in test when missing', () => {
      const config = baseConfig('test');
      delete config[CONFIG_KEYS.DATABASE.TEST_URL];
      expect(() => validateEnv(config)).toThrow(
        /TEST_DATABASE_URL:.*is required in the test environment/,
      );
    });

    it('refuses to use DATABASE_URL as a fallback for the test database', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('test'),
          [CONFIG_KEYS.DATABASE.TEST_URL]: VALID_DATABASE_URL,
          [CONFIG_KEYS.DATABASE.URL]: VALID_DATABASE_URL,
        }),
      ).toThrow(
        /TEST_DATABASE_URL:.*must be different from DATABASE_URL in the test environment/,
      );
    });

    it('rejects a non-PostgreSQL TEST_DATABASE_URL', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('test'),
          [CONFIG_KEYS.DATABASE.TEST_URL]: 'sqlite://./test.db',
        }),
      ).toThrow(/TEST_DATABASE_URL:.*must use a PostgreSQL connection string/);
    });

    it('rejects a TEST_DATABASE_URL without a database name', () => {
      expect(() =>
        validateEnv({
          ...baseConfig('test'),
          [CONFIG_KEYS.DATABASE.TEST_URL]:
            'postgresql://user:pass@localhost:5432',
        }),
      ).toThrow(/TEST_DATABASE_URL:.*must include a database name/);
    });
  });

  describe('configuration transformation and preservation', () => {
    it('returns an instance of EnvVariables', () => {
      const result = validateEnv(baseConfig('development'));
      expect(result).toBeInstanceOf(EnvVariables);
      expect(result.FRONTEND_ORIGIN).toBe(VALID_ORIGIN);
    });

    it('preserves unrelated environment entries', () => {
      const result = validateEnv({
        ...baseConfig('development'),
        OBSERVE_APP_KEY: 'test-app-key',
        CUSTOM_SETTING: 'active',
      }) as EnvVariables & { OBSERVE_APP_KEY: string; CUSTOM_SETTING: string };

      expect(result.OBSERVE_APP_KEY).toBe('test-app-key');
      expect(result.CUSTOM_SETTING).toBe('active');
    });

    it('normalizes single-line SERVICE_JWT_PRIVATE_KEY and ignores blank values', () => {
      const blank = validateEnv({
        ...baseConfig('development'),
        [CONFIG_KEYS.SERVICE_JWT_PRIVATE_KEY]: '   ',
      });
      expect(blank.SERVICE_JWT_PRIVATE_KEY).toBeUndefined();

      const pem = generateKeyPairSync('ed25519')
        .privateKey.export({ type: 'pkcs8', format: 'pem' })
        .toString()
        .trim();
      const singleLine = pem.replaceAll('\n', '\\n');
      const parsed = validateEnv({
        ...baseConfig('development'),
        [CONFIG_KEYS.SERVICE_JWT_PRIVATE_KEY]: singleLine,
      });
      expect(parsed.SERVICE_JWT_PRIVATE_KEY).toBe(pem);
    });
  });

  describe('ConfigService integration', () => {
    const originalEnv = { ...process.env };

    beforeEach(() => {
      process.env = { ...originalEnv };
    });

    afterEach(() => {
      process.env = originalEnv;
    });

    it('provides type-safe access through ConfigService<EnvVariables, true>', async () => {
      process.env[CONFIG_KEYS.APP.NODE_ENV] = 'development';
      process.env[CONFIG_KEYS.APP.PORT] = '4000';
      process.env[CONFIG_KEYS.FRONTEND_ORIGIN] = VALID_ORIGIN;
      process.env[CONFIG_KEYS.DATABASE.URL] = VALID_DATABASE_URL;

      const moduleRef = await Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({
            validate: validateEnv,
            ignoreEnvFile: true,
          }),
        ],
      }).compile();

      const configService =
        moduleRef.get<ConfigService<EnvVariables, true>>(ConfigService);

      const port = configService.getOrThrow(CONFIG_KEYS.APP.PORT, {
        infer: true,
      });
      const nodeEnv = configService.getOrThrow(CONFIG_KEYS.APP.NODE_ENV, {
        infer: true,
      });
      const origin = configService.getOrThrow(CONFIG_KEYS.FRONTEND_ORIGIN, {
        infer: true,
      });
      const databaseUrl = configService.getOrThrow(CONFIG_KEYS.DATABASE.URL, {
        infer: true,
      });

      expect(port).toBe(4000);
      expect(typeof port).toBe('number');
      expect(nodeEnv).toBe('development');
      expect(origin).toBe(VALID_ORIGIN);
      expect(databaseUrl).toBe(VALID_DATABASE_URL);
    });
  });
});
