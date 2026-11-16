import { VersioningType } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { ApiExceptionFilter } from '../errors/api-exception.filter.js';
import { requestIdMiddleware } from './request-id.middleware.js';
import { createValidationPipe } from './validation.pipe.js';

export function configureHttp(app: INestApplication): void {
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });
  app.use(requestIdMiddleware);
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ApiExceptionFilter());
}
