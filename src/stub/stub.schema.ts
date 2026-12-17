import { sql } from 'drizzle-orm';
import {
  pgSchema,
  uuid,
  text,
  timestamp,
  index,
  check,
} from 'drizzle-orm/pg-core';

export const stub = pgSchema('stub');
export const runStatus = stub.enum('run_status', [
  'pending',
  'running',
  'completed',
  'failed',
]);
export const stubRuns = stub.table(
  'stub_runs',
  {
    id: uuid().primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    status: runStatus().default('pending').notNull(),
    resultSummary: text('result_summary'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    errorKind: text('error_kind'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index('stub_runs_workspace_idx').on(t.workspaceId),
    check(
      'stub_runs_error_kind',
      sql`${t.errorKind} IS NULL OR ${t.errorKind} IN ('retryable','terminal','unknown')`,
    ),
  ],
);
