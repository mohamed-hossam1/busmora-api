import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { jest } from '@jest/globals';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { Pool } from 'pg';
import { AppModule } from '../src/app.module.js';
import { configureHttp } from '../src/platform/http/configure-http.js';
import { DATABASE_POOL } from '../src/platform/database/database.constants.js';

describe('backend health probes (e2e)', () => {
  let app: INestApplication<App>;
  const query = jest
    .fn<Pool['query']>()
    .mockResolvedValue({ rows: [{ '?column?': 1 }] } as never);
  const pool = {
    query,
    end: jest.fn<Pool['end']>().mockResolvedValue(undefined),
  } as unknown as Pool;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DATABASE_POOL)
      .useValue(pool)
      .compile();

    app = moduleRef.createNestApplication();
    configureHttp(app);
    await app.init();
  });

  beforeEach(() => query.mockClear());

  afterAll(async () => app?.close());

  it('reports the API process is live without a dependency check', async () => {
    await request(app.getHttpServer())
      .get('/health/live')
      .expect(200)
      .expect({ status: 'live', role: 'api-http' });
    expect(query).not.toHaveBeenCalled();
  });

  it('reports PostgreSQL readiness and hides connection errors', async () => {
    query.mockRejectedValueOnce(new Error('password=must-not-leak'));

    const response = await request(app.getHttpServer())
      .get('/health/ready')
      .expect(503);

    expect(response.body).toEqual({
      status: 'not_ready',
      role: 'api-http',
      checks: { postgres: { ok: false } },
    });
    expect(response.text).not.toContain('must-not-leak');
  });

  it('reports ready when PostgreSQL responds', async () => {
    const response = await request(app.getHttpServer())
      .get('/health/ready')
      .expect(200);

    expect(response.body).toEqual({
      status: 'ready',
      role: 'api-http',
      checks: { postgres: { ok: true } },
    });
    expect(query).toHaveBeenCalledWith('SELECT 1');
  });
});
