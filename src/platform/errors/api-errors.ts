// Public error contract. Keep this module free of Nest/server dependencies.
export const API_ERRORS = {
  BAD_REQUEST: { code: 'BAD_REQUEST', messageKey: 'errors.badRequest' },
  UNAUTHORIZED: { code: 'UNAUTHORIZED', messageKey: 'errors.unauthorized' },
  FORBIDDEN: { code: 'FORBIDDEN', messageKey: 'errors.forbidden' },
  NOT_FOUND: { code: 'NOT_FOUND', messageKey: 'errors.notFound' },
  CONFLICT: { code: 'CONFLICT', messageKey: 'errors.conflict' },
  PRECONDITION_FAILED: {
    code: 'PRECONDITION_FAILED',
    messageKey: 'errors.preconditionFailed',
  },
  RATE_LIMITED: { code: 'RATE_LIMITED', messageKey: 'errors.rateLimited' },
  DEPENDENCY_UNAVAILABLE: {
    code: 'DEPENDENCY_UNAVAILABLE',
    messageKey: 'errors.dependencyUnavailable',
  },
  VALIDATION_FAILED: {
    code: 'VALIDATION_FAILED',
    messageKey: 'errors.validationFailed',
  },
  INTERNAL_ERROR: { code: 'INTERNAL_ERROR', messageKey: 'errors.internal' },
} as const;

export type ApiErrorDescriptor = (typeof API_ERRORS)[keyof typeof API_ERRORS];
export type ApiErrorCode = ApiErrorDescriptor['code'];
export type ApiErrorMessageKey = ApiErrorDescriptor['messageKey'];
