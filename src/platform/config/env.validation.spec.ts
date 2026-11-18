import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CONFIG_KEYS } from './config.keys.js';
import { EnvVariables, validateEnv } from './env.validation.js';

describe('validateEnv', () => {
  describe('NODE_ENV validation', () => {
    it('requires NODE_ENV without a default value', () => {
      expect(() => validateEnv({})).toThrowError(
        /NODE_ENV: must be development, test, or production/,
      );
    });

    it('rejects invalid NODE_ENV values', () => {
      expect(() =>
        validateEnv({ [CONFIG_KEYS.APP.NODE_ENV]: 'staging' }),
      ).toThrowError(/NODE_ENV: must be development, test, or production/);
    });

    it.each(['development', 'test', 'production'] as const)(
      'accepts valid NODE_ENV "%s"',
      (env) => {
        const result = validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: env,
          [CONFIG_KEYS.APP.PORT]: 4000,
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
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it('requires explicitly configured PORT in development when empty string', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: '   ',
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it('requires explicitly configured PORT in test when missing', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'test',
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it('requires explicitly configured PORT in production when missing', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'production',
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it('requires explicitly configured PORT in production when empty string', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'production',
          [CONFIG_KEYS.APP.PORT]: '',
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it.each(['development', 'test', 'production'] as const)(
      'accepts explicitly configured PORT in %s',
      (env) => {
        const result = validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: env,
          [CONFIG_KEYS.APP.PORT]: '8080',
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
      });
      expect(result.PORT).toBe(5000);
      expect(typeof result.PORT).toBe('number');
    });

    it('accepts PORT when already provided as a number', () => {
      const result = validateEnv({
        [CONFIG_KEYS.APP.NODE_ENV]: 'development',
        [CONFIG_KEYS.APP.PORT]: 5000,
      });
      expect(result.PORT).toBe(5000);
      expect(typeof result.PORT).toBe('number');
    });

    it('rejects non-numeric string PORT values without partial parsing', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: '3000abc',
        }),
      ).toThrowError(/PORT:.*must be an integer/);

      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: 'not-a-port',
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it('rejects decimal string values for PORT', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: '3000.5',
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it('rejects boolean values when implicit conversion is disabled', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: true,
        }),
      ).toThrowError(/PORT:.*must be an integer/);
    });

    it('rejects PORT below 1', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: '0',
        }),
      ).toThrowError(/PORT:.*must be at least 1/);
    });

    it('rejects PORT above 65535', () => {
      expect(() =>
        validateEnv({
          [CONFIG_KEYS.APP.NODE_ENV]: 'development',
          [CONFIG_KEYS.APP.PORT]: '70000',
        }),
      ).toThrowError(/PORT:.*must be at most 65535/);
    });

    it('accepts boundary ports 1 and 65535', () => {
      const min = validateEnv({
        [CONFIG_KEYS.APP.NODE_ENV]: 'development',
        [CONFIG_KEYS.APP.PORT]: '1',
      });
      expect(min.PORT).toBe(1);

      const max = validateEnv({
        [CONFIG_KEYS.APP.NODE_ENV]: 'development',
        [CONFIG_KEYS.APP.PORT]: '65535',
      });
      expect(max.PORT).toBe(65535);
    });
  });

  describe('configuration transformation and preservation', () => {
    it('returns an instance of EnvVariables', () => {
      const result = validateEnv({
        [CONFIG_KEYS.APP.NODE_ENV]: 'development',
        [CONFIG_KEYS.APP.PORT]: 3000,
      });
      expect(result).toBeInstanceOf(EnvVariables);
    });

    it('preserves unrelated environment entries', () => {
      const result = validateEnv({
        [CONFIG_KEYS.APP.NODE_ENV]: 'development',
        [CONFIG_KEYS.APP.PORT]: 3000,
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

      expect(port).toBe(4000);
      expect(typeof port).toBe('number');
      expect(nodeEnv).toBe('development');
    });
  });
});
