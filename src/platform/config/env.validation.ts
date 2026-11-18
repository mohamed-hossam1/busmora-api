import { plainToInstance } from 'class-transformer';
import { IsIn, IsInt, Max, Min, validateSync } from 'class-validator';
import { CONFIG_KEYS } from './config.keys.js';

export const ENVIRONMENTS = ['development', 'test', 'production'] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

export class EnvVariables {
  @IsIn(ENVIRONMENTS, {
    message: 'must be development, test, or production',
  })
  NODE_ENV: Environment;

  @IsInt({ message: 'must be an integer' })
  @Min(1, { message: 'must be at least 1' })
  @Max(65535, { message: 'must be at most 65535' })
  PORT: number;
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

  const instance = plainToInstance(
    EnvVariables,
    {
      ...config,
      [CONFIG_KEYS.APP.NODE_ENV]: nodeEnv,
      [CONFIG_KEYS.APP.PORT]: resolvedPort,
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
