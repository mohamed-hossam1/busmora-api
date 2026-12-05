export const POSTGRES_PROTOCOLS = ['postgresql:', 'postgres:'] as const;

export type PostgresUrlErrorReason = 'invalid' | 'protocol' | 'database';

export type PostgresUrlParseResult =
  | { ok: true; url: URL; database: string }
  | { ok: false; reason: PostgresUrlErrorReason };

/**
 * Parses and validates a PostgreSQL connection string.
 *
 * Dependency-free so it can be shared by the NestJS runtime, Drizzle Kit
 * (tooling) and the test harness. Callers map `reason` to their own message.
 */
export function parsePostgresUrl(value: string): PostgresUrlParseResult {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, reason: 'invalid' };
  }

  if (!(POSTGRES_PROTOCOLS as readonly string[]).includes(url.protocol)) {
    return { ok: false, reason: 'protocol' };
  }

  const database = url.pathname.replace(/^\//, '');
  if (database === '') {
    return { ok: false, reason: 'database' };
  }

  return { ok: true, url, database };
}