import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureHttp } from './../src/platform/http/configure-http.js';
import {
  setupSwagger,
  SWAGGER_JSON_URL,
  SWAGGER_PATH,
} from './../src/platform/docs/swagger.js';

async function createApp(
  nodeEnv: 'development' | 'test' | 'production',
): Promise<INestApplication<App>> {
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app: INestApplication<App> = moduleFixture.createNestApplication();
  configureHttp(app);
  setupSwagger(app, nodeEnv);
  await app.init();
  return app;
}

describe('Swagger documentation (e2e)', () => {
  describe('when enabled (test)', () => {
    let app: INestApplication<App>;

    beforeAll(async () => {
      app = await createApp('test');
    });

    afterAll(async () => {
      await app.close();
    });

    it('serves the Swagger UI', async () => {
      const response = await request(app.getHttpServer())
        .get(`/${SWAGGER_PATH}`)
        .expect(200);

      expect(response.headers['content-type']).toContain('text/html');
    });

    it('serves the OpenAPI JSON document', async () => {
      const response = await request(app.getHttpServer())
        .get(`/${SWAGGER_JSON_URL}`)
        .expect(200);

      expect(response.body.openapi).toBe('3.0.0');
      expect(response.body.info).toMatchObject({
        title: 'BUSMORA API',
        version: '1',
      });
    });

    it('reflects the /v1 URI versioning strategy', async () => {
      const response = await request(app.getHttpServer())
        .get(`/${SWAGGER_JSON_URL}`)
        .expect(200);

      expect(response.body.paths).toHaveProperty('/v1');
      expect(response.body.paths['/v1'].get).toBeDefined();
      expect(response.body.paths['/']).toBeUndefined();
    });

    it('documents the success and error response schemas', async () => {
      const response = await request(app.getHttpServer())
        .get(`/${SWAGGER_JSON_URL}`)
        .expect(200);

      const schemas = response.body.components.schemas;
      expect(schemas).toHaveProperty('AppResponse');
      expect(schemas).toHaveProperty('ApiErrorResponseDto');
      expect(schemas).toHaveProperty('ApiErrorDetailsDto');
      expect(schemas.ApiErrorResponseDto.properties.error.allOf[0].$ref).toBe(
        '#/components/schemas/ApiErrorDetailsDto',
      );
      expect(schemas.ApiErrorDetailsDto.properties).toMatchObject({
        code: expect.any(Object),
        messageKey: expect.any(Object),
        details: expect.any(Object),
        correlationId: expect.any(Object),
      });

      const okResponse = response.body.paths['/v1'].get.responses['200'];
      expect(okResponse.headers).toHaveProperty('X-Request-Id');
      expect(response.body.paths['/v1'].get.responses['500']).toBeDefined();
    });

    it('does not declare authentication schemes', async () => {
      const response = await request(app.getHttpServer())
        .get(`/${SWAGGER_JSON_URL}`)
        .expect(200);

      expect(response.body.components.securitySchemes).toBeUndefined();
      expect(response.body.security).toBeUndefined();
    });
  });

  describe('when disabled (production)', () => {
    let app: INestApplication<App>;

    beforeAll(async () => {
      app = await createApp('production');
    });

    afterAll(async () => {
      await app.close();
    });

    it('does not serve the Swagger UI', async () => {
      await request(app.getHttpServer()).get(`/${SWAGGER_PATH}`).expect(404);
    });

    it('does not serve the OpenAPI JSON document', async () => {
      await request(app.getHttpServer())
        .get(`/${SWAGGER_JSON_URL}`)
        .expect(404);
    });
  });
});
