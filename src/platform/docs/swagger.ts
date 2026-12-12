import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Environment } from '../config/env.validation.js';

export const SWAGGER_PATH = 'docs';
export const SWAGGER_JSON_URL = 'docs-json';

export function createPublicContract(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('BUSMORA API')
    .setDescription(
      'Backend API for the BUSMORA AI Marketing Director platform.',
    )
    .setVersion('1')
    .build();

  return SwaggerModule.createDocument(app, config);
}

export function setupSwagger(
  app: INestApplication,
  nodeEnv: Environment,
): void {
  if (nodeEnv === 'production') return;

  const document = createPublicContract(app);

  SwaggerModule.setup(SWAGGER_PATH, app, document, {
    jsonDocumentUrl: SWAGGER_JSON_URL,
  });
}
