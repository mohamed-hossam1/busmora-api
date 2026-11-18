import { describe, expect, it } from 'vitest';
import {
  createConsoleLogger,
  LOG_LEVELS,
  SENSITIVE_FIELDS,
} from './logger.config.js';

describe('Logger Architecture (Unit)', () => {
  function captureOutput(fn: () => void): { stdout: string; stderr: string } {
    let stdout = '';
    let stderr = '';
    const originalStdoutWrite = process.stdout.write.bind(process.stdout);
    const originalStderrWrite = process.stderr.write.bind(process.stderr);

    process.stdout.write = (chunk: string | Uint8Array) => {
      stdout += typeof chunk === 'string' ? chunk : chunk.toString();
      return true;
    };
    process.stderr.write = (chunk: string | Uint8Array) => {
      stderr += typeof chunk === 'string' ? chunk : chunk.toString();
      return true;
    };

    try {
      fn();
    } finally {
      process.stdout.write = originalStdoutWrite;
      process.stderr.write = originalStderrWrite;
    }

    return { stdout, stderr };
  }

  describe('1. JSON structured logging', () => {
    it('outputs valid single-line JSON with standard fields', () => {
      const logger = createConsoleLogger('development');

      const { stdout } = captureOutput(() => {
        logger.log('Application initialized', 'Bootstrap');
      });

      expect(stdout.trim()).not.toBe('');
      const parsed = JSON.parse(stdout.trim()) as Record<string, unknown>;

      expect(parsed).toMatchObject({
        level: 'log',
        pid: process.pid,
        message: 'Application initialized',
        context: 'Bootstrap',
      });
      expect(typeof parsed.timestamp).toBe('number');
    });

    it('outputs JSON on error with stack and context', () => {
      const logger = createConsoleLogger('development');

      const { stderr } = captureOutput(() => {
        logger.error(
          'Database query failed',
          '    at QueryRunner.query (/db/query.ts:42:15)',
          'DatabaseModule',
        );
      });

      expect(stderr.trim()).not.toBe('');
      const parsed = JSON.parse(stderr.trim()) as Record<string, unknown>;

      expect(parsed).toMatchObject({
        level: 'error',
        pid: process.pid,
        message: 'Database query failed',
        context: 'DatabaseModule',
        stack: '    at QueryRunner.query (/db/query.ts:42:15)',
      });
      expect(typeof parsed.timestamp).toBe('number');
    });
  });

  describe('2. Log levels follow NODE_ENV', () => {
    it('enables debug, log, warn, error in development', () => {
      const logger = createConsoleLogger('development');

      expect(LOG_LEVELS.development).toEqual(['debug', 'log', 'warn', 'error']);
      expect(logger.isLevelEnabled('debug')).toBe(true);
      expect(logger.isLevelEnabled('log')).toBe(true);
      expect(logger.isLevelEnabled('warn')).toBe(true);
      expect(logger.isLevelEnabled('error')).toBe(true);
      expect(logger.isLevelEnabled('verbose')).toBe(false);
    });

    it('enables only error in test', () => {
      const logger = createConsoleLogger('test');

      expect(LOG_LEVELS.test).toEqual(['error']);
      expect(logger.isLevelEnabled('error')).toBe(true);
      expect(logger.isLevelEnabled('log')).toBe(false);
      expect(logger.isLevelEnabled('warn')).toBe(false);
      expect(logger.isLevelEnabled('debug')).toBe(false);
      expect(logger.isLevelEnabled('verbose')).toBe(false);
    });

    it('enables log, warn, error in production (debug is disabled)', () => {
      const logger = createConsoleLogger('production');

      expect(LOG_LEVELS.production).toEqual(['log', 'warn', 'error']);
      expect(logger.isLevelEnabled('log')).toBe(true);
      expect(logger.isLevelEnabled('warn')).toBe(true);
      expect(logger.isLevelEnabled('error')).toBe(true);
      expect(logger.isLevelEnabled('debug')).toBe(false);
      expect(logger.isLevelEnabled('verbose')).toBe(false);
    });

    it('suppresses logs below the enabled environment level', () => {
      const prodLogger = createConsoleLogger('production');

      const { stdout: debugStdout } = captureOutput(() => {
        prodLogger.debug('Debug detail should be ignored');
      });
      expect(debugStdout).toBe('');

      const { stdout: logStdout } = captureOutput(() => {
        prodLogger.log('Standard log is printed');
      });
      expect(logStdout.trim()).not.toBe('');
      const parsed = JSON.parse(logStdout.trim()) as { message: string };
      expect(parsed.message).toBe('Standard log is printed');
    });

    it('suppresses log/warn/debug in test environment', () => {
      const testLogger = createConsoleLogger('test');

      const { stdout } = captureOutput(() => {
        testLogger.log('Log message');
        testLogger.warn('Warn message');
        testLogger.debug('Debug message');
      });
      expect(stdout).toBe('');

      const { stderr } = captureOutput(() => {
        testLogger.error('Error message');
      });
      expect(stderr.trim()).not.toBe('');
    });
  });

  describe('3. Sensitive data protection and redaction', () => {
    it('defines sensitive fields matching requirements', () => {
      expect(SENSITIVE_FIELDS).toEqual([
        'password',
        'token',
        'authorization',
        'cookie',
      ]);
    });

    it('redacts sensitive fields at root and nested levels', () => {
      const logger = createConsoleLogger('development');

      const { stdout } = captureOutput(() => {
        logger.log({
          event: 'AUTH_SUCCESS',
          userId: 'user-123',
          password: 'super-secret-password',
          token: 'jwt-access-token',
          authorization: 'Bearer jwt-token',
          cookie: 'session_id=abc123xyz',
          metadata: {
            safe: 'visible-info',
            password: 'nested-secret-password',
            userToken: {
              token: 'deeply-nested-token',
            },
          },
        });
      });

      const parsed = JSON.parse(stdout.trim()) as {
        message: {
          event: string;
          userId: string;
          password: string;
          token: string;
          authorization: string;
          cookie: string;
          metadata: {
            safe: string;
            password: string;
            userToken: {
              token: string;
            };
          };
        };
      };

      expect(parsed.message.event).toBe('AUTH_SUCCESS');
      expect(parsed.message.userId).toBe('user-123');
      expect(parsed.message.metadata.safe).toBe('visible-info');

      expect(parsed.message.password).toBe('[REDACTED]');
      expect(parsed.message.token).toBe('[REDACTED]');
      expect(parsed.message.authorization).toBe('[REDACTED]');
      expect(parsed.message.cookie).toBe('[REDACTED]');
      expect(parsed.message.metadata.password).toBe('[REDACTED]');
      expect(parsed.message.metadata.userToken.token).toBe('[REDACTED]');

      expect(stdout).not.toContain('super-secret-password');
      expect(stdout).not.toContain('jwt-access-token');
      expect(stdout).not.toContain('session_id=abc123xyz');
      expect(stdout).not.toContain('nested-secret-password');
      expect(stdout).not.toContain('deeply-nested-token');
    });

    it('redacts sensitive fields case-insensitively', () => {
      const logger = createConsoleLogger('development');

      const { stdout } = captureOutput(() => {
        logger.log({
          PASSWORD: 'uppercase-secret',
          Token: 'capitalized-token',
          AUTHORIZATION: 'caps-auth',
          Cookie: 'capitalized-cookie',
        });
      });

      const parsed = JSON.parse(stdout.trim()) as {
        message: Record<string, string>;
      };

      expect(parsed.message.PASSWORD).toBe('[REDACTED]');
      expect(parsed.message.Token).toBe('[REDACTED]');
      expect(parsed.message.AUTHORIZATION).toBe('[REDACTED]');
      expect(parsed.message.Cookie).toBe('[REDACTED]');

      expect(stdout).not.toContain('uppercase-secret');
      expect(stdout).not.toContain('capitalized-token');
    });
  });
});
