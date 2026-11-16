import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import type { ApiFieldError } from '../errors/api-error-response.js';
import { API_ERRORS } from '../errors/api-errors.js';

export class ValidationFailedException extends BadRequestException {
  constructor(readonly fields: readonly ApiFieldError[]) {
    super(API_ERRORS.VALIDATION_FAILED.code);
  }
}

export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    transformOptions: { enableImplicitConversion: false },
    validationError: { target: false, value: false },
    exceptionFactory: (errors) =>
      new ValidationFailedException(mapValidationErrors(errors)),
  });
}

const CONSTRAINT_ERROR_CODES: Readonly<Record<string, string>> = {
  whitelistValidation: 'UNKNOWN_PROPERTY',
  isDefined: 'REQUIRED',
  isNotEmpty: 'REQUIRED',
  isNotEmptyObject: 'REQUIRED',
  arrayNotEmpty: 'REQUIRED',
  isString: 'INVALID_TYPE',
  isBoolean: 'INVALID_TYPE',
  isNumber: 'INVALID_TYPE',
  isInt: 'INVALID_TYPE',
  isArray: 'INVALID_TYPE',
  isObject: 'INVALID_TYPE',
  isDate: 'INVALID_TYPE',
  nestedValidation: 'INVALID_TYPE',
  isEnum: 'INVALID_ENUM',
  isEmail: 'INVALID_EMAIL',
  isUuid: 'INVALID_UUID',
  isUrl: 'INVALID_URL',
  isPhoneNumber: 'INVALID_PHONE',
  isDateString: 'INVALID_DATE',
  isIso8601: 'INVALID_DATE',
  minLength: 'TOO_SHORT',
  maxLength: 'TOO_LONG',
  isLength: 'INVALID_LENGTH',
  min: 'TOO_SMALL',
  max: 'TOO_LARGE',
  matches: 'INVALID_FORMAT',
  isIn: 'INVALID_VALUE',
  isNotIn: 'INVALID_VALUE',
  arrayMinSize: 'TOO_FEW_ITEMS',
  arrayMaxSize: 'TOO_MANY_ITEMS',
  arrayUnique: 'DUPLICATE_ITEMS',
  isPositive: 'OUT_OF_RANGE',
  isNegative: 'OUT_OF_RANGE',
};

export function mapValidationErrors(
  errors: readonly ValidationError[],
  parentPath = '',
): ApiFieldError[] {
  return errors.flatMap((error) => {
    const path = /^\d+$/.test(error.property)
      ? `${parentPath}[${error.property}]`
      : parentPath
        ? `${parentPath}.${error.property}`
        : error.property;
    const codes = new Set(
      Object.keys(error.constraints ?? {}).map(
        (constraint) => CONSTRAINT_ERROR_CODES[constraint] ?? 'INVALID_VALUE',
      ),
    );

    return [
      ...Array.from(codes, (code) => ({ path, code })),
      ...mapValidationErrors(error.children ?? [], path),
    ];
  });
}
