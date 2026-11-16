import type { ValidationError } from 'class-validator';
import { mapValidationErrors } from './validation.pipe.js';

function validationError(
  property: string,
  constraints: Record<string, string> | undefined,
  children: ValidationError[] = [],
): ValidationError {
  return {
    property,
    constraints,
    children,
  } as ValidationError;
}

describe('mapValidationErrors', () => {
  it('maps nested and array field paths to stable codes', () => {
    const fields = mapValidationErrors([
      validationError('email', { isEmail: 'email must be an email' }),
      validationError('items', { arrayMinSize: 'too few items' }, [
        validationError('0', undefined, [
          validationError('sku', {
            isNotEmpty: 'sku should not be empty',
            isUuid: 'sku must be a UUID',
          }),
        ]),
      ]),
    ]);

    expect(fields).toEqual([
      { path: 'email', code: 'INVALID_EMAIL' },
      { path: 'items', code: 'TOO_FEW_ITEMS' },
      { path: 'items[0].sku', code: 'REQUIRED' },
      { path: 'items[0].sku', code: 'INVALID_UUID' },
    ]);
  });

  it('deduplicates repeated path and code pairs', () => {
    const fields = mapValidationErrors([
      validationError('quantity', {
        isInt: 'quantity must be an integer',
        isNumber: 'quantity must be a number',
      }),
    ]);

    expect(fields).toEqual([{ path: 'quantity', code: 'INVALID_TYPE' }]);
  });

  it('uses a safe fallback for unknown constraints', () => {
    const fields = mapValidationErrors([
      validationError('name', {
        futureConstraint: 'raw message is not exposed',
      }),
    ]);

    expect(fields).toEqual([{ path: 'name', code: 'INVALID_VALUE' }]);
  });

  it('formats paths for root array validation errors', () => {
    const fields = mapValidationErrors([
      validationError('0', undefined, [
        validationError('email', { isEmail: 'email must be an email' }),
      ]),
    ]);

    expect(fields).toEqual([{ path: '[0].email', code: 'INVALID_EMAIL' }]);
  });
});
