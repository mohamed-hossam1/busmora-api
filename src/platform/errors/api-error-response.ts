import type { ApiErrorCode, ApiErrorMessageKey } from './api-errors.js';

export interface ApiErrorResponse {
  readonly error: {
    readonly code: ApiErrorCode;
    readonly messageKey: ApiErrorMessageKey;
    readonly details: Record<string, unknown>;
    readonly correlationId: string;
  };
}

export interface ApiFieldError {
  readonly path: string;
  readonly code: string;
}
