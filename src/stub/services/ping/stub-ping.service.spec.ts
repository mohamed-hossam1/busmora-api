import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { jest } from '@jest/globals';
import { StubPingService } from './stub-ping.service.js';

describe('StubPingService', () => {
  const originalFetch = globalThis.fetch;
  const { privateKey } = generateKeyPairSync('ed25519');
  const privatePem = privateKey
    .export({ type: 'pkcs8', format: 'pem' })
    .toString();
  const identity = {
    workspace_id: randomUUID(),
    user_id: randomUUID(),
    trace_id: 'ping-trace',
  };

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('logs and rejects when the service JWT key is missing', async () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const service = new StubPingService(
      new ConfigService({ AI_HTTP_URL: 'http://127.0.0.1:8100' }),
    );

    await expect(service.ping(identity)).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(errorSpy).toHaveBeenCalledWith(
      'Service JWT private key is not configured',
    );
  });

  it('logs failure reason and rejects on mismatched identity or upstream failure', async () => {
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const service = new StubPingService(
      new ConfigService({
        AI_HTTP_URL: 'http://127.0.0.1:8100',
        SERVICE_JWT_PRIVATE_KEY: privatePem,
      }),
    );

    globalThis.fetch = jest.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          role: 'ai-http',
          service_version: '0.1.0',
          contracts_version: '0.1.0',
          trace_id: 'wrong-trace',
          workspace_id: identity.workspace_id,
          user_id: identity.user_id,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expect(service.ping(identity)).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Internal stub ping identity mismatch'),
    );
  });
});
