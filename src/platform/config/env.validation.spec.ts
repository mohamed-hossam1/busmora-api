import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CONFIG_KEYS } from './config.keys.js';
import { EnvVariables, validateEnv } from './env.validation.js';

const VALID_ORIGIN = 'http://localhost:3000';

describe('validateEnv', () => {
  describe('NODE_ENV validation', () => {
    it('requires NODE_ENV without a default value', () => {
      expect(() => validateEnv({})).toThrowError(
        /NODE_ENV: must be development, test, or production/,
      );
    });

    it('rejects invalid NODE_ENV values', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'staging',
          [CONFIG_KEYS.APP.PORT]: 4000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
        }),
      ).toThrowError(/NODE_ENV: must be development, test, or production/);
    });

    it.each(['development', 'test', 'production'] as const)(
      'accepts valid NODE_ENV "%s"',
      (env) => {
        const origin =
          env === 'production' ? 'https://busmora.com' : VALID_ORIGIN;
        const result = validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: env,
          [CONFIG_KEYS.APP.PORT]: 4000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: origin,
        });
        expect(result.NODE_ENV).toBe(env);
      },
    );
  });

  describe('PORT requirement without default values', () => {
    it('requires explicitly configured PORT in development when missing', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it('requires explicitly configured PORT in development when empty string', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: '   ',
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it('requires explicitly configured PORT in test when missing', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'test',
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it('requires explicitly configured PORT in production when missing', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'production',
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'https://busmora.com',
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it('requires explicitly configured PORT in production when empty string', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'production',
          [CONFIG_KEYS.APP.PORT]: '',
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'https://busmora.com',
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it.each(['development', 'test', 'production'] as const)(
      'accepts explicitly configured PORT in %s',
      (env) => {
        const origin =
          env === 'production' ? 'https://busmora.com' : VALID_ORIGIN;
        const result = validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: env,
          [CONFIG_KEYS.APP.PORT]: '8080',
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: origin,
        });
        expect(result.PORT).toBe(8080);
      },
    );
  });

  describe('PORT numeric validation and parsing', () => {
    it('parses valid numeric string PORT explicitly to a number', () => {
      const result = validateEnv({
        [CONFIG_KEYS.APP.NODE_ENV]: 'development',
        [CONFIG_KEYS.APP.PORT]: '5000',
        [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
      });
      expect(result.PORT).toBe(5000);
      expect(typeof result.PORT).toBe('number');
    });

    it('accepts PORT when already provided as a number', () => {
      const result = validateEnv({
        [CONFIG_KEYS.APP.NODE_ENV]: 'development',
        [CONFIG_KEYS.APP.PORT]: 5000,
        [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
      });
      expect(result.PORT).toBe(5000);
      expect(typeof result.PORT).toBe('number');
    });

    it('rejects non-numeric string PORT values without partial parsing', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: '3000abc',
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
        }),
      ).toThrowError(/PORT:.*must be an integer/);

      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 'not-a-port',
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it('rejects decimal string values for PORT', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: '3000.5',
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it('rejects boolean values when implicit conversion is disabled', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: true,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it('rejects PORT below 1', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: '0',
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
        }),
      ).toThrowError(/PORT:.*must be at least 1/);
    });

    it('rejects PORT above 65535', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: '70000',
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
        }),
      ).toThrowError(/PORT:.*must be at most 65535/);
    });

    it('accepts boundary ports 1 and 65535', () => {
      const min = validateEnv({
        [CONFIG_KEYS.APP.NODE_ENV]: 'development',
        [CONFIG_KEYS.APP.PORT]: '1',
        [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
      });
      expect(min.PORT).toBe(1);

      const max = validateEnv({
        [CONFIG_KEYS.APP.NODE_ENV]: 'development',
        [CONFIG_KEYS.APP.PORT]: '65535',
        [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
      });
      expect(max.PORT).toBe(65535);
    });
  });

  describe('FRONTEND_ORIGIN validation', () => {
    it('requires FRONTEND_ORIGIN without a default value', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 3000,
        }),
      ).toThrowError(/FRONTEND_ORIGIN:.*is required/);
    });

    it('rejects FRONTEND_ORIGIN when empty string', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: '',
        }),
      ).toThrowError(/FRONTEND_ORIGIN:.*is required/);
    });

    it('rejects FRONTEND_ORIGIN when whitespace only', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: '   ',
        }),
      ).toThrowError(/FRONTEND_ORIGIN:.*is required/);
    });

    it('rejects non-string FRONTEND_ORIGIN values', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 1234,
        }),
      ).toThrowError(/FRONTEND_ORIGIN:.*must be a string/);
    });

    it('rejects malformed non-URL values', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'not-a-valid-origin',
        }),
      ).toThrowError(/FRONTEND_ORIGIN:.*must be a valid URL/);
    });

    it('rejects non-http/https protocols', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'ftp://localhost:3000',
        }),
      ).toThrowError(/FRONTEND_ORIGIN:.*must use http or https protocol/);

      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'ws://localhost:3000',
        }),
      ).toThrowError(/FRONTEND_ORIGIN:.*must use http or https protocol/);
    });

    it('rejects wildcard origins', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: '*',
        }),
      ).toThrowError(/FRONTEND_ORIGIN:.*must not contain wildcards/);

      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'https://*.busmora.com',
        }),
      ).toThrowError(/FRONTEND_ORIGIN:.*must not contain wildcards/);
    });

    it('rejects origins with paths or trailing slashes', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'http://localhost:3000/',
        }),
      ).toThrowError(
        /FRONTEND_ORIGIN:.*must be an origin without paths, query parameters, or credentials/,
      );

      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'http://localhost:3000/app',
        }),
      ).toThrowError(
        /FRONTEND_ORIGIN:.*must be an origin without paths, query parameters, or credentials/,
      );
    });

    it('rejects origins with query parameters', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'http://localhost:3000?tab=1',
        }),
      ).toThrowError(
        /FRONTEND_ORIGIN:.*must be an origin without paths, query parameters, or credentials/,
      );
    });

    it('rejects origins with user credentials', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'http://admin:secret@localhost:3000',
        }),
      ).toThrowError(
        /FRONTEND_ORIGIN:.*must be an origin without paths, query parameters, or credentials/,
      );
    });

    it('rejects origins with hash fragments', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'http://localhost:3000#section',
        }),
      ).toThrowError(
        /FRONTEND_ORIGIN:.*must be an origin without paths, query parameters, or credentials/,
      );
    });

    it('rejects HTTP frontend origins in production', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'production',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'http://localhost:3000',
        }),
      ).toThrowError(/FRONTEND_ORIGIN:.*must use HTTPS in production/);

      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'production',
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'http://busmora.com',
        }),
      ).toThrowError(/FRONTEND_ORIGIN:.*must use HTTPS in production/);
    });

    it('accepts HTTPS frontend origins in production', () => {
      const result = validateEnv({
        [CONFIG_KEYS.APP.NODE_ENV]: 'production',
        [CONFIG_KEYS.APP.PORT]: 3000,
        [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'https://busmora.com',
      });
      expect(result.FRONTEND_ORIGIN).toBe('https://busmora.com');
    });

    it.each(['development', 'test'] as const)(
      'accepts HTTP frontend origins in %s',
      (env) => {
        const result = validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: env,
          [CONFIG_KEYS.APP.PORT]: 3000,
          [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'http://localhost:3000',
        });
        expect(result.FRONTEND_ORIGIN).toBe('http://localhost:3000');
      },
    );

    it('accepts HTTPS frontend origins in development and test', () => {
      const result = validateEnv({
        [CONFIG_KEYS.APP.NODE_ENV]: 'development',
        [CONFIG_KEYS.APP.PORT]: 3000,
        [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'https://localhost:3000',
      });
      expect(result.FRONTEND_ORIGIN).toBe('https://localhost:3000');
    });

    it('accepts both nested APP.FRONTEND_ORIGIN and top-level FRONTEND_ORIGIN keys', () => {
      const nested = validateEnv({
        [CONFIG_KEYS.APP.NODE_ENV]: 'development',
        [CONFIG_KEYS.APP.PORT]: 3000,
        [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: 'http://localhost:3000',
      });
      expect(nested.FRONTEND_ORIGIN).toBe('http://localhost:3000');

      const topLevel = validateEnv({
        [CONFIG_KEYS.APP.NODE_ENV]: 'development',
        [CONFIG_KEYS.APP.PORT]: 3000,
        [CONFIG_KEYS.FRONTEND_ORIGIN]: 'http://localhost:3000',
      });
      expect(topLevel.FRONTEND_ORIGIN).toBe('http://localhost:3000');
    });
  });

  describe('configuration transformation and preservation', () => {
    it('returns an instance of EnvVariables', () => {
      const result = validateEnv({
        [CONFIG_KEYS.APP.NODE_ENV]: 'development',
        [CONFIG_KEYS.APP.PORT]: 3000,
        [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
      });
      expect(result).toBeInstanceOf(EnvVariables);
      expect(result.FRONTEND_ORIGIN).toBe(VALID_ORIGIN);
    });

    it('preserves unrelated environment entries', () => {
      const result = validateEnv({
        [CONFIG_KEYS.APP.NODE_ENV]: 'development',
        [CONFIG_KEYS.APP.PORT]: 3000,
        [CONFIG_KEYS.APP.FRONTEND_ORIGIN]: VALID_ORIGIN,
        OBSERVE_APP_KEY: 'test-app-key',
        CUSTOM_SETTING: 'active',
      }) as EnvVariables & { OBSERVE_APP_KEY: string; CUSTOM_SETTING: string };

      expect(result.OBSERVE_APP_KEY).toBe('test-app-key');
      expect(result.CUSTOM_SETTING).toBe('active');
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
      process.env[CONFIG_KEYS.APP.FRONTEND_ORIGIN] = VALID_ORIGIN;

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
      const origin = configService.getOrThrow(CONFIG_KEYS.APP.FRONTEND_ORIGIN, {
        infer: true,
      });
      const topLevelOrigin = configService.getOrThrow(
        CONFIG_KEYS.FRONTEND_ORIGIN,
        { infer: true },
      );

      expect(port).toBe(4000);
      expect(typeof port).toBe('number');
      expect(nodeEnv).toBe('development');
      expect(origin).toBe(VALID_ORIGIN);
      expect(topLevelOrigin).toBe(VALID_ORIGIN);
    });
  });
});
