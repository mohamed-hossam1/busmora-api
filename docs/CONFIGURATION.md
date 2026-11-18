# Configuration Management

This is the reference for application configuration management, environment validation, and type-safe access conventions.

Shared configuration lives in `src/platform/config/` and is initialized at application bootstrap.

---

## Overview and Principles

1. **Single Source of Truth**: `EnvVariables` in `src/platform/config/env.validation.ts` is the single source of truth for both TypeScript configuration types and `class-validator` runtime validation rules. No separate configuration interface is used.
2. **Fail-Fast Startup**: Validation occurs synchronously upon startup via `validateEnv()`. If any variable is missing, malformed, or out of range, the process fails immediately with clear diagnostic error messages.
3. **No Implicit Conversion**: Implicit type casting in `class-transformer` is disabled (`enableImplicitConversion: false`). Numeric properties like `PORT` are validated for strict numeric format before explicit parsing.
4. **Mandatory Configuration (No Defaults)**:
   - `NODE_ENV` is required without a default value (must be `'development' | 'test' | 'production'`).
   - `PORT` is required without a default value across all environments and must be explicitly configured in `.env` (or the environment).
5. **Direct NestJS Integration**: No custom wrapper services or unnecessary abstractions. Modules and components use standard `ConfigService<EnvVariables, true>` for inferable, type-safe configuration lookups.
6. **Centralized Key Access**: Environment variable names are defined in the immutable `CONFIG_KEYS` registry to prevent typos and ensure compile-time key verification.

---

## Configuration Keys

The centralized `CONFIG_KEYS` object is exported from `src/platform/config/config.keys.ts`:

```ts
export const CONFIG_KEYS = {
  APP: {
    NODE_ENV: 'NODE_ENV',
    PORT: 'PORT',
  },
} as const;
```

---

## Environment Variables Class (`EnvVariables`)

Defined in `src/platform/config/env.validation.ts`:

```ts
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
```

---

## Validation & Startup Pipeline (`validateEnv`)

During startup, `ConfigModule.forRoot({ validate: validateEnv })` passes loaded environment variables to `validateEnv()`.

```ts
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
```

---

## Type-Safe Configuration Access

Access configuration in `main.ts` or NestJS providers using `ConfigService<EnvVariables, true>`:

```ts
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule, ObserveInstrument } from './app.module.js';
import { configureHttp } from './platform/http/configure-http.js';
import { CONFIG_KEYS } from './platform/config/config.keys.js';
import { EnvVariables } from './platform/config/env.validation.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });

  configureHttp(app);

  const config = app.get(ConfigService<EnvVariables, true>);
  const port = config.getOrThrow(CONFIG_KEYS.APP.PORT, { infer: true });
  await app.listen(port);
}
await bootstrap();
```

---

## Environment File Conventions

- `.env.example`: Committed template defining all required variables with placeholder or local values.
  ```env
  NODE_ENV=development
  PORT=3000
  ```
- `.gitignore`: Ensures all `.env` and `.env.*` files are ignored except `.env.example`.
  ```gitignore
  .env
  .env.*
  !.env.example
  ```
- In `production`, `ignoreEnvFile: true` ensures the container supplies environment variables through the runtime environment.

---

## Files

| File | Responsibility |
| --- | --- |
| `src/platform/config/config.keys.ts` | Centralized `CONFIG_KEYS` key registry |
| `src/platform/config/env.validation.ts` | `EnvVariables` schema and `validateEnv()` validator |
| `src/platform/config/config.module.ts` | Global `AppConfigModule` registration with `ConfigModule.forRoot` |
| `src/platform/config/env.validation.spec.ts` | Unit and integration test coverage for validation rules |
| `docs/CONFIGURATION.md` | Configuration management reference documentation |
