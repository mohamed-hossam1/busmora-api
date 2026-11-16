import { HttpException } from '@nestjs/common';
import { ValidationFailedException } from '../http/validation.pipe.js';
import { API_ERRORS, type ApiErrorDescriptor } from './api-errors.js';

type ErrorMapping = ApiErrorDescriptor & { status: number };

const HTTP_ERRORS: Partial<Record<number, ApiErrorDescriptor>> = {
  400: API_ERRORS.BAD_REQUEST,
  401: API_ERRORS.UNAUTHORIZED,
  403: API_ERRORS.FORBIDDEN,
  404: API_ERRORS.NOT_FOUND,
  409: API_ERRORS.CONFLICT,
  422: API_ERRORS.PRECONDITION_FAILED,
  429: API_ERRORS.RATE_LIMITED,
  503: API_ERRORS.DEPENDENCY_UNAVAILABLE,
};

export function mapError(exception: unknown): ErrorMapping {
  if (exception instanceof ValidationFailedException) {
    return {
      status: 400,
      ...API_ERRORS.VALIDATION_FAILED,
    };
  }

  const status =
    exception instanceof HttpException
      ? exception.getStatus()
      : (getHttpErrorStatus(exception) ?? 500);

  return {
    status,
    ...(HTTP_ERRORS[status] ?? API_ERRORS.INTERNAL_ERROR),
  };
}

// Express body-parser errors carry a status rather than being HttpExceptions.
function getHttpErrorStatus(exception: unknown): number | undefined {
  if (typeof exception !== 'object' || exception === null) return undefined;

  const { status, statusCode } = exception as {
    status?: unknown;
    statusCode?: unknown;
  };
  const value = typeof status === 'number' ? status : statusCode;
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 400 &&
    value <= 599
    ? value
    : undefined;
}
