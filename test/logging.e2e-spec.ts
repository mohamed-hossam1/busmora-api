import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { jest } from '@jest/globals';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { configureHttp } from '../src/platform/http/configure-http.js';
import { REQUEST_ID_HEADER } from '../src/platform/http/request-id.middleware.js';
import { createConsoleLogger } from '../src/platform/logging/logger.config.js';

@Controller('logging-test')
class LoggingTestController {
  @Get('success')
  success(): { ok: boolean } {
    return { ok: true };
  }

  @Get('created')
  @HttpCode(HttpStatus.CREATED)
  created(): { id: string } {
    return { id: 'created-1' };
  }

  @Get('expected-400')
  expectedBadRequest(): never {
    throw new BadRequestException('invalid client query');
  }

  @Get('expected-404')
  expectedNotFound(): never {
    throw new NotFoundException('entity not found');
  }

  @Get('unexpected-500')
  unexpected500(): never {
    throw new Error('database password=super-secret-connection-string');
  }

  @Get('unexpected-non-error')
  unexpectedNonError(): never {
    throw 'unhandled primitive string failure';
  }
}

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('Logging Architecture (e2e)', () => {
  let app: INestApplication<App>;
  let consoleLogger: ReturnType<typeof createConsoleLogger>;
  let capturedStdout: string[] = [];
  let capturedStderr: string[] = [];
  let originalStdoutWrite: typeof process.stdout.write;
  let originalStderrWrite: typeof process.stderr.write;

  beforeAll(async () => {
    originalStdoutWrite = process.stdout.write.bind(process.stdout);
    originalStderrWrite = process.stderr.write.bind(process.stderr);

    process.stdout.write = (chunk: string | Uint8Array) => {
      capturedStdout.push(typeof chunk === 'string' ? chunk : chunk.toString());
      return true;
    };
    process.stderr.write = (chunk: string | Uint8Array) => {
      capturedStderr.push(typeof chunk === 'string' ? chunk : chunk.toString());
      return true;
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [LoggingTestController],
    }).compile();

    app = moduleRef.createNestApplication();
    consoleLogger = createConsoleLogger('development');
    app.useLogger(consoleLogger);
    configureHttp(app);
    await app.init();
  });

  beforeEach(() => {
    capturedStdout = [];
    capturedStderr = [];
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
    process.stdout.write = originalStdoutWrite;
    process.stderr.write = originalStderrWrite;
  });

  it('does not log successful HTTP requests (no automatic HTTP logging)', async () => {
    const loggerLogSpy = jest.spyOn(consoleLogger, 'log');
    const loggerDebugSpy = jest.spyOn(consoleLogger, 'debug');
    const loggerWarnSpy = jest.spyOn(consoleLogger, 'warn');
    const loggerErrorSpy = jest.spyOn(consoleLogger, 'error');

    const res = await request(app.getHttpServer())
      .get('/v1/logging-test/success')
      .expect(200);

    expect(res.body).toEqual({ ok: true });
    expect(res.headers[REQUEST_ID_HEADER.toLowerCase()]).toMatch(UUID_V4);

    expect(loggerLogSpy).not.toHaveBeenCalled();
    expect(loggerDebugSpy).not.toHaveBeenCalled();
    expect(loggerWarnSpy).not.toHaveBeenCalled();
    expect(loggerErrorSpy).not.toHaveBeenCalled();
    expect(capturedStdout).toHaveLength(0);
    expect(capturedStderr).toHaveLength(0);
  });

  it('does not log expected 4xx HTTP errors', async () => {
    const loggerErrorSpy = jest.spyOn(consoleLogger, 'error');

    const res400 = await request(app.getHttpServer())
      .get('/v1/logging-test/expected-400')
      .expect(400);

    expect(res400.body).toEqual({
      error: {
        code: 'BAD_REQUEST',
        messageKey: 'errors.badRequest',
        details: {},
        correlationId: res400.headers[REQUEST_ID_HEADER.toLowerCase()],
      },
    });

    const res404 = await request(app.getHttpServer())
      .get('/v1/logging-test/expected-404')
      .expect(404);

    expect(res404.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        messageKey: 'errors.notFound',
        details: {},
        correlationId: res404.headers[REQUEST_ID_HEADER.toLowerCase()],
      },
    });

    expect(loggerErrorSpy).not.toHaveBeenCalled();
    expect(capturedStderr).toHaveLength(0);
  });

  it('logs unexpected 5xx errors exactly once with correlation ID in JSON format', async () => {
    const loggerErrorSpy = jest.spyOn(consoleLogger, 'error');

    const res = await request(app.getHttpServer())
      .get('/v1/logging-test/unexpected-500?token=superSecretQueryToken')
      .set('Authorization', 'Bearer secret-request-header')
      .set('Cookie', 'session=secret-session-cookie')
      .send({ password: 'secret-request-body' })
      .expect(500);

    const correlationId = res.headers[REQUEST_ID_HEADER.toLowerCase()];
    expect(correlationId).toMatch(UUID_V4);

    // Existing API error contract remains intact
    expect(res.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        messageKey: 'errors.internal',
        details: {},
        correlationId,
      },
    });

    // Logged exactly once
    expect(loggerErrorSpy).toHaveBeenCalledTimes(1);

    // Output is structured JSON written to stderr
    expect(capturedStderr.length).toBeGreaterThan(0);
    const combinedStderr = capturedStderr.join('');
    const parsed = JSON.parse(combinedStderr.trim()) as {
      level: string;
      pid: number;
      timestamp: number;
      message: string;
      context: string;
      stack?: string;
    };

    expect(parsed.level).toBe('error');
    expect(parsed.context).toBe('ApiExceptionFilter');
    expect(parsed.message).toContain(`correlationId=${correlationId}`);
    expect(parsed.message).toContain('code=INTERNAL_ERROR');
    expect(parsed.message).toContain('status=500');
    expect(parsed.message).toContain('method=GET');
    expect(parsed.message).toContain('path=/v1/logging-test/unexpected-500');

    // Query strings, headers, and request bodies are excluded
    expect(combinedStderr).not.toContain('superSecretQueryToken');
    expect(combinedStderr).not.toContain('secret-request-header');
    expect(combinedStderr).not.toContain('secret-session-cookie');
    expect(combinedStderr).not.toContain('secret-request-body');

    // Sensitive exception message is excluded from log message and stack
    expect(combinedStderr).not.toContain('super-secret-connection-string');
    expect(combinedStderr).not.toContain('database password');

    // Stack contains frames only
    expect(parsed.stack).toBeDefined();
    const stackLines = (parsed.stack ?? '').split('\n');
    for (const line of stackLines) {
      expect(line.trimStart().startsWith('at ')).toBe(true);
    }
  });

  it('handles and logs unexpected non-Error throws safely once', async () => {
    const loggerErrorSpy = jest.spyOn(consoleLogger, 'error');

    const res = await request(app.getHttpServer())
      .get('/v1/logging-test/unexpected-non-error')
      .expect(500);

    const correlationId = res.headers[REQUEST_ID_HEADER.toLowerCase()];

    expect(res.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        messageKey: 'errors.internal',
        details: {},
        correlationId,
      },
    });

    expect(loggerErrorSpy).toHaveBeenCalledTimes(1);

    const combinedStderr = capturedStderr.join('');
    const parsed = JSON.parse(combinedStderr.trim()) as {
      level: string;
      message: string;
      context: string;
    };

    expect(parsed.level).toBe('error');
    expect(parsed.context).toBe('ApiExceptionFilter');
    expect(parsed.message).toContain(`correlationId=${correlationId}`);
    expect(parsed.message).toContain('exception=string');
    expect(combinedStderr).not.toContain('unhandled primitive string failure');
  });
});
