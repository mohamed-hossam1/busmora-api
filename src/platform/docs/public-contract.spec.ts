import { Test } from '@nestjs/testing';
import type { Pool } from 'pg';
import { HealthController } from '../health/health.controller.js';
import { DATABASE_POOL } from '../database/database.constants.js';
import { configureHttp } from '../http/configure-http.js';
import { createPublicContract } from './swagger.js';

describe('public API contract', () => {
  it('publishes typed ready and unavailable responses for the existing health route', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: DATABASE_POOL, useValue: {} as Pool }],
    }).compile();
    const app = moduleRef.createNestApplication();

    try {
      configureHttp(app, { frontendOrigin: 'http://localhost:3001' });
      const document = createPublicContract(app);
      expect(document.paths['/health/live']?.get?.responses?.['200']).toMatchObject({
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/LiveHealthResponseDto' },
          },
        },
      });
      expect(document.components?.schemas?.['LiveHealthResponseDto']).toMatchObject({
        required: expect.arrayContaining(['status', 'role']),
      });
      const responses = document.paths['/health/ready']?.get?.responses;

      expect(responses?.['200']).toMatchObject({
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ReadyHealthResponseDto' },
          },
        },
      });
      expect(responses?.['503']).toMatchObject({
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/UnavailableHealthResponseDto' },
          },
        },
      });
      expect(document.components?.schemas?.['ReadyHealthResponseDto']).toMatchObject({
        required: expect.arrayContaining(['status', 'role', 'checks']),
        properties: { status: expect.any(Object) },
      });
    } finally {
      await app.close();
    }
  });
});
