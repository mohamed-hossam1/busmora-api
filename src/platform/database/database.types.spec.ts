import { describe, expect, it } from '@jest/globals';
import type { Database, DatabaseTransaction } from './database.providers.js';

// The transaction client Drizzle passes to the `db.transaction` callback.
type CallbackTransaction = Parameters<
  Parameters<Database['transaction']>[0]
>[0];

// Bidirectional assignability is enforced at compile time: if the derived
// `DatabaseTransaction` alias ever drifts from the real callback client,
// one of these declarations fails to type-check.
const callbackToAlias: DatabaseTransaction =
  null as unknown as CallbackTransaction;
const aliasToCallback: CallbackTransaction =
  null as unknown as DatabaseTransaction;

describe('DatabaseTransaction type', () => {
  it('is the exact client Drizzle passes to the transaction callback', () => {
    // Runtime is a trivial identity check; the real guarantee is the
    // compile-time assignability asserted above.
    expect(callbackToAlias).toBe(aliasToCallback);
  });
});
