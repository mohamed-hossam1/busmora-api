import { ConsoleLogger, type LogLevel } from '@nestjs/common';
import type { Environment } from '../config/env.validation.js';

export const LOG_LEVELS: Record<Environment, LogLevel[]> = {
  development: ['debug', 'log', 'warn', 'error'],
  test: ['error'],
  production: ['log', 'warn', 'error'],
};

export const SENSITIVE_FIELDS = [
  'password',
  'token',
  'authorization',
  'cookie',
] as const;

export function createConsoleLogger(environment: Environment): ConsoleLogger {
  return new ConsoleLogger({
    json: true,
    logLevels: LOG_LEVELS[environment],
    redact: [...SENSITIVE_FIELDS],
  });
}
