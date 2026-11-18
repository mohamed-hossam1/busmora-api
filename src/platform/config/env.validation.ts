import { plainToInstance } from 'class-transformer';
import {
  IsDefined,
  IsIn,
  IsInt,
  Max,
  Min,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  validateSync,
} from 'class-validator';
import { CONFIG_KEYS } from './config.keys.js';

export const ENVIRONMENTS = ['development', 'test', 'production'] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

@ValidatorConstraint({ name: 'isFrontendOrigin', async: false })
export class IsFrontendOriginConstraint implements ValidatorConstraintInterface {
  private message =
    'must be a valid HTTP or HTTPS origin without paths, query parameters, or credentials';

  validate(value: unknown, args?: ValidationArguments): boolean {
    if (typeof value !== 'string') {
      this.message = 'must be a string';
      return false;
    }

    if (value.trim() === '') {
      this.message = 'is required';
      return false;
    }

    if (value.includes('*')) {
      this.message = 'must not contain wildcards';
      return false;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(value);
    } catch {
      this.message = 'must be a valid URL';
      return false;
    }

    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      this.message = 'must use http or https protocol';
      return false;
    }

    if (parsedUrl.origin !== value) {
      this.message =
        'must be an origin without paths, query parameters, or credentials';
      return false;
    }

    const object = args?.object as Partial<EnvVariables> | undefined;
    const isProduction = object?.NODE_ENV === 'production';
    if (isProduction && parsedUrl.protocol !== 'https:') {
      this.message = 'must use HTTPS in production';
      return false;
    }

    return true;
  }

  defaultMessage(): string {
    return this.message;
  }
}

export class EnvVariables {
  @IsIn(ENVIRONMENTS, {
    message: 'must be development, test, or production',
  })
  NODE_ENV: Environment;

  @IsInt({ message: 'must be an integer' })
  @Min(1, { message: 'must be at least 1' })
  @Max(65535, { message: 'must be at most 65535' })
  PORT: number;

  @IsDefined({ message: 'is required' })
  @Validate(IsFrontendOriginConstraint)
  FRONTEND_ORIGIN: string;
}

export function validateEnv(config: Record<string, unknown>): EnvVariables {
  const nodeEnv = config[CONFIG_KEYS.APP.NODE_ENV];
  const rawPort = config[CONFIG_KEYS.APP.PORT];
  const isMissingPort =
    rawPort === undefined ||
    (typeof rawPort === 'string' && rawPort.trim() === '');

  let resolvedPort: unknown = rawPort;
  if (typeof rawPort === 'string' && /^\d+$/.test(rawPort.trim())) {
    resolvedPort = Number.parseInt(rawPort.trim(), 10);
  } else if (isMissingPort) {
    resolvedPort = undefined;
  }

  const rawOrigin = config[CONFIG_KEYS.FRONTEND_ORIGIN];
  const isMissingOrigin =
    rawOrigin === undefined ||
    (typeof rawOrigin === 'string' && rawOrigin.trim() === '');
  const resolvedOrigin = isMissingOrigin ? undefined : rawOrigin;

  const instance = plainToInstance(
    EnvVariables,
    {
      ...config,
      [CONFIG_KEYS.APP.NODE_ENV]: nodeEnv,
      [CONFIG_KEYS.APP.PORT]: resolvedPort,
      [CONFIG_KEYS.FRONTEND_ORIGIN]: resolvedOrigin,
    },
    { enableImplicitConversion: false },
  );

  const errors = validateSync(instance, {
    validationError: { target: false, value: false },
  });

  if (errors.length > 0) {
    const reasons = errors.map(
      ({ property, constraints }) =>
        `${property}: ${Object.values(constraints ?? {}).join(', ')}`,
    );
    throw new Error(`Invalid configuration: ${reasons.join('; ')}`);
  }

  return instance;
}
