import { ApiProperty } from '@nestjs/swagger';
import { API_ERRORS } from './api-errors.js';

const ERROR_CODES = Object.values(API_ERRORS).map(
  (descriptor) => descriptor.code,
);

export class ApiFieldErrorDto {
  @ApiProperty({
    description: 'Dot/bracket path of the offending field.',
    example: 'items[0].sku',
  })
  path: string;

  @ApiProperty({
    description: 'Stable, machine-readable field error code.',
    example: 'INVALID_UUID',
  })
  code: string;
}

export class ApiErrorDetailsDto {
  @ApiProperty({
    description: 'Machine-readable error code.',
    enum: ERROR_CODES,
    example: 'VALIDATION_FAILED',
  })
  code: string;

  @ApiProperty({
    description: 'Localization key used to resolve the client-facing message.',
    example: 'errors.validationFailed',
  })
  messageKey: string;

  @ApiProperty({
    description:
      'Additional structured details about the error. The shape depends on the error code.',
    type: 'object',
    additionalProperties: true,
    example: { fields: [{ path: 'email', code: 'INVALID_EMAIL' }] },
  })
  details: Record<string, unknown>;

  @ApiProperty({
    description:
      'Correlation identifier that matches the X-Request-Id response header.',
    format: 'uuid',
    example: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
  })
  correlationId: string;
}

export class ApiErrorResponseDto {
  @ApiProperty({
    description:
      'Standardized error envelope returned for every failed request.',
    type: ApiErrorDetailsDto,
  })
  error: ApiErrorDetailsDto;
}
