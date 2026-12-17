import { randomUUID } from 'node:crypto';
import { Logger, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { jest } from '@jest/globals';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { configureHttp } from '../src/platform/http/configure-http.js';
import { StubController } from '../src/stub/stub.controller.js';
import { StubPingService } from '../src/stub/services/ping/stub-ping.service.js';
import { StubStreamService } from '../src/stub/services/stream/stub-stream.service.js';
import { StubService } from '../src/stub/services/core/stub.service.js';
import { shouldRegisterStubWorkflows } from '../src/stub/stub.workflows.js';

describe('stub acceptance (e2e)', () => {
  let app: INestApplication<App>;
  const start = jest.fn<StubService['start']>();
  const ping = jest.fn<StubPingService['ping']>();
  const openStream = jest.fn<StubStreamService['openStream']>();
  const input = { workspace_id: randomUUID(), trace_id: 'stub-acceptance' };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [StubController],
      providers: [
        { provide: StubService, useValue: { start } },
        { provide: StubPingService, useValue: { ping } },
        { provide: StubStreamService, useValue: { openStream } },
        {
          provide: ConfigService,
          useValue: new ConfigService({ NODE_ENV: 'test' }),
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    configureHttp(app);
    await app.init();
  });

  beforeEach(() => {
    start.mockReset().mockResolvedValue(undefined);
    ping.mockReset();
    openStream.mockReset();
  });

  afterAll(async () => app?.close());

  it('acknowledges the atomic start without waiting for worker execution', async () => {
    const response = await request(app.getHttpServer())
      .post('/v1/stub/runs')
      .send(input)
      .expect(202);
    expect(response.body).toEqual({
      run_id: expect.any(String),
      status: 'accepted',
      stream_url: `/v1/streams/stub/${response.body.run_id}?workspace_id=${input.workspace_id}`,
    });
    expect(start).toHaveBeenCalledWith({
      ...input,
      run_id: response.body.run_id,
    });
  });

  it('waits for the run and queue transaction to commit before acknowledging', async () => {
    let commit!: () => void;
    let begin!: () => void;
    const committed = new Promise<void>((resolve) => {
      commit = resolve;
    });
    const started = new Promise<void>((resolve) => {
      begin = resolve;
    });
    start.mockImplementation(() => {
      begin();
      return committed;
    });
    let acknowledged = false;
    const response = request(app.getHttpServer())
      .post('/v1/stub/runs')
      .send(input)
      .expect(202)
      .then(() => {
        acknowledged = true;
      });
    try {
      await started;
      expect(acknowledged).toBe(false);
    } finally {
      commit();
      await response;
    }
    expect(acknowledged).toBe(true);
  });

  it('does not acknowledge when enqueue or the domain transaction fails', async () => {
    start.mockRejectedValue(new Error('transaction failed'));
    await request(app.getHttpServer())
      .post('/v1/stub/runs')
      .send(input)
      .expect(500);
  });

  it('passes the after query parameter through to the stream service', async () => {
    const runId = randomUUID();
    openStream.mockResolvedValue(async function* () {
      yield `id: ${runId}.1\nevent: progress\ndata: {"sequence":1}\n\n`;
    });

    const response = await request(app.getHttpServer())
      .get(`/v1/streams/stub/${runId}?workspace_id=${input.workspace_id}&after=0`)
      .expect(200);

    expect(openStream).toHaveBeenCalledWith(
      input.workspace_id,
      runId,
      undefined,
      '0',
    );
    expect(response.text).toContain(`id: ${runId}.1`);
  });

  it('logs unexpected SSE stream errors rather than swallowing them', async () => {
    const runId = randomUUID();
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    openStream.mockResolvedValue(async function* () {
      yield '';
      throw new Error('redis connection lost');
    });

    try {
      await request(app.getHttpServer())
        .get(`/v1/streams/stub/${runId}?workspace_id=${input.workspace_id}`)
        .expect(200);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining(`Stub SSE stream failed runId=${runId}`),
      );
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('blocks stub HTTP requests and workflow registration in production', async () => {
    expect(shouldRegisterStubWorkflows('production')).toBe(false);
    expect(shouldRegisterStubWorkflows('test')).toBe(true);

    const moduleRef = await Test.createTestingModule({
      controllers: [StubController],
      providers: [
        { provide: StubService, useValue: { start } },
        { provide: StubPingService, useValue: { ping } },
        { provide: StubStreamService, useValue: { openStream } },
        {
          provide: ConfigService,
          useValue: new ConfigService({ NODE_ENV: 'production' }),
        },
      ],
    }).compile();
    const prodApp = moduleRef.createNestApplication();
    configureHttp(prodApp);
    await prodApp.init();
    try {
      await request(prodApp.getHttpServer())
        .post('/v1/stub/runs')
        .send(input)
        .expect(403);
    } finally {
      await prodApp.close();
    }
  });
});
