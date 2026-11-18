import { VersioningType } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CONFIG_KEYS } from '../config/config.keys.js';
import { ApiExceptionFilter } from '../errors/api-exception.filter.js';
import { REQUEST_ID_HEADER, requestIdMiddleware } from './request-id.middleware.js';
import { createValidationPipe } from './validation.pipe.js';

export interface ConfigureHttpOptions {
  frontendOrigin?: string;
}

export function configureHttp(
  app: INestApplication,
  options?: ConfigureHttpOptions,
): void {
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  app.useSecurityHeaders();

  let frontendOrigin = options?.frontendOrigin;
  if (!frontendOrigin) {
    try {
      const configService = app.get(ConfigService, { strict: false });
      frontendOrigin =
        configService?.get(CONFIG_KEYS.FRONTEND_ORIGIN)
    } catch {
      // ConfigService is not available in isolated test fixtures
    }
  }

  if (frontendOrigin) {
    app.enableCors({
      origin: frontendOrigin,
      credentials: true,
      exposedHeaders: [REQUEST_ID_HEADER],
    });
  }

  app.use(requestIdMiddleware);
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ApiExceptionFilter());
}
