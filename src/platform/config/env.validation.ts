import { CONFIG_KEYS } from './config.keys.js';
import { parsePostgresUrl } from './postgres-url.js';
import { parseServiceJwtPrivateKey } from './service-jwt-key.js';

export const ENVIRONMENTS = ['development', 'test', 'production'] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

export class EnvVariables {
  NODE_ENV: Environment;
  PORT: number;
  FRONTEND_ORIGIN: string;
  DATABASE_URL?: string;
  TEST_DATABASE_URL?: string;
  REDIS_URL?: string;
  AI_HTTP_URL?: string;
  SERVICE_JWT_PRIVATE_KEY?: string;
}

function isMissing(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === 'string' && value.trim() === '')
  );
}

function parsePort(value: unknown): number | undefined {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number.parseInt(value.trim(), 10);
  }
  return undefined;
}

function frontendOriginError(
  value: unknown,
  isProduction: boolean,
): string | undefined {
  if (isMissing(value)) return 'is required';
  if (typeof value !== 'string') return 'must be a string';
  if (value.includes('*')) return 'must not contain wildcards';

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'must be a valid URL';
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    return 'must use http or https protocol';
  }
  if (url.origin !== value) {
    return 'must be an origin without paths, query parameters, or credentials';
  }
  if (isProduction && url.protocol !== 'https:') {
    return 'must use HTTPS in production';
  }
  return undefined;
}

function postgresUrlError(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '') return 'is required';

  const result = parsePostgresUrl(value);
  if (result.ok) return undefined;

  switch (result.reason) {
    case 'invalid':
      return 'must be a valid PostgreSQL connection URL';
    case 'protocol':
      return 'must use a PostgreSQL connection string (postgres:// or postgresql://)';
    case 'database':
      return 'must include a database name';
  }
}

export function validateEnv(config: Record<string, unknown>): EnvVariables {
  const nodeEnv = config[CONFIG_KEYS.APP.NODE_ENV] as Environment;
  const isProduction = nodeEnv === 'production';
  const reasons: string[] = [];
  const addError = (key: string, message: string | undefined): void => {
    if (message) reasons.push(`${key}: ${message}`);
  };

  if (!ENVIRONMENTS.includes(nodeEnv)) {
    addError(
      CONFIG_KEYS.APP.NODE_ENV,
      'must be development, test, or production',
    );
  }

  const port = parsePort(config[CONFIG_KEYS.APP.PORT]);
  if (port === undefined) addError(CONFIG_KEYS.APP.PORT, 'must be an integer');
  else if (port < 1) addError(CONFIG_KEYS.APP.PORT, 'must be at least 1');
  else if (port > 65535)
    addError(CONFIG_KEYS.APP.PORT, 'must be at most 65535');

  addError(
    CONFIG_KEYS.FRONTEND_ORIGIN,
    frontendOriginError(config[CONFIG_KEYS.FRONTEND_ORIGIN], isProduction),
  );

  const databaseUrl = isMissing(config[CONFIG_KEYS.DATABASE.URL])
    ? undefined
    : config[CONFIG_KEYS.DATABASE.URL];
  const testDatabaseUrl = isMissing(config[CONFIG_KEYS.DATABASE.TEST_URL])
    ? undefined
    : config[CONFIG_KEYS.DATABASE.TEST_URL];

  addError(CONFIG_KEYS.DATABASE.URL, postgresUrlError(databaseUrl));
  addError(CONFIG_KEYS.DATABASE.TEST_URL, postgresUrlError(testDatabaseUrl));

  if (nodeEnv === 'test') {
    if (testDatabaseUrl === undefined) {
      addError(
        CONFIG_KEYS.DATABASE.TEST_URL,
        'is required in the test environment',
      );
    }
    if (
      databaseUrl !== undefined &&
      testDatabaseUrl !== undefined &&
      databaseUrl === testDatabaseUrl
    ) {
      addError(
        CONFIG_KEYS.DATABASE.TEST_URL,
        `must be different from ${CONFIG_KEYS.DATABASE.URL} in the test environment`,
      );
    }
  } else if (databaseUrl === undefined) {
    addError(
      CONFIG_KEYS.DATABASE.URL,
      `is required in the ${String(nodeEnv)} environment`,
    );
  }

  const redisUrl =
    config[CONFIG_KEYS.REDIS_URL] ??
    (nodeEnv === 'production'
      ? undefined
      : nodeEnv === 'test'
        ? 'redis://127.0.0.1:6380/15'
        : 'redis://127.0.0.1:6379/0');
  const aiHttpUrl =
    config[CONFIG_KEYS.AI_HTTP_URL] ??
    (nodeEnv === 'production' ? undefined : 'http://127.0.0.1:8100');
  for (const [key, value, protocols] of [
    [CONFIG_KEYS.REDIS_URL, redisUrl, ['redis:', 'rediss:']],
    [CONFIG_KEYS.AI_HTTP_URL, aiHttpUrl, ['http:', 'https:']],
  ] as const) {
    if (nodeEnv === 'production' && value === undefined) continue; // stub routes are disabled in production
    try {
      if (typeof value !== 'string') throw new Error();
      const url = new URL(value);
      if (!(protocols as readonly string[]).includes(url.protocol))
        throw new Error();
    } catch {
      addError(key, 'must be a valid service URL');
    }
  }
  const rawPrivateKey = isMissing(config[CONFIG_KEYS.SERVICE_JWT_PRIVATE_KEY])
    ? undefined
    : config[CONFIG_KEYS.SERVICE_JWT_PRIVATE_KEY];
  let privateKey: string | undefined;
  if (rawPrivateKey !== undefined) {
    try {
      if (typeof rawPrivateKey !== 'string') throw new Error();
      privateKey = parseServiceJwtPrivateKey(rawPrivateKey).normalizedPem;
    } catch {
      addError(
        CONFIG_KEYS.SERVICE_JWT_PRIVATE_KEY,
        'must be an Ed25519 or RSA PEM private key',
      );
    }
  }
  if (reasons.length > 0) {
    throw new Error(`Invalid configuration: ${reasons.join('; ')}`);
  }

  return Object.assign(new EnvVariables(), config, {
    [CONFIG_KEYS.APP.NODE_ENV]: nodeEnv,
    [CONFIG_KEYS.APP.PORT]: port,
    [CONFIG_KEYS.FRONTEND_ORIGIN]: config[CONFIG_KEYS.FRONTEND_ORIGIN],
    [CONFIG_KEYS.DATABASE.URL]: databaseUrl,
    [CONFIG_KEYS.DATABASE.TEST_URL]: testDatabaseUrl,
    [CONFIG_KEYS.REDIS_URL]: redisUrl,
    [CONFIG_KEYS.AI_HTTP_URL]: aiHttpUrl,
    [CONFIG_KEYS.SERVICE_JWT_PRIVATE_KEY]: privateKey,
  });
}
