import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { DRIZZLE_CLIENT } from '../platform/database/database.constants.js';
import type {
  Database,
  DatabaseTransaction,
} from '../platform/database/database.providers.js';
import type {
  StubRunInput,
  StubRecordInput,
} from '../platform/contracts/contracts.js';
import { stubRuns } from './stub.schema.js';

@Injectable()
export class StubRepository {
  constructor(@Inject(DRIZZLE_CLIENT) private readonly db: Database) {}

  async create(input: StubRunInput, tx: DatabaseTransaction): Promise<void> {
    await tx
      .insert(stubRuns)
      .values({ id: input.run_id, workspaceId: input.workspace_id });
  }

  async get(workspaceId: string, runId: string) {
    const [row] = await this.db
      .select()
      .from(stubRuns)
      .where(
        and(eq(stubRuns.id, runId), eq(stubRuns.workspaceId, workspaceId)),
      );
    return row;
  }

  async recordTerminal(payload: StubRecordInput) {
    const rows = await this.db
      .update(stubRuns)
      .set({
        status: payload.status,
        resultSummary: payload.result_summary,
        errorCode: payload.error?.code ?? null,
        errorMessage: payload.error?.message ?? null,
        errorKind: payload.error?.kind ?? null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(stubRuns.id, payload.run_id),
          eq(stubRuns.workspaceId, payload.workspace_id),
          sql`${stubRuns.status} NOT IN ('completed','failed')`,
        ),
      )
      .returning();
    const actual =
      rows[0] ?? (await this.get(payload.workspace_id, payload.run_id));
    return { actual, recorded: rows.length === 1 };
  }
}
