import 'server-only';
import { sql } from 'drizzle-orm';
import type { withUser } from '@/lib/db/client';

/**
 * When saving for a goal starts (goals.starts_on, migration 0023).
 *
 * Kept out of the Drizzle table on purpose: Drizzle lists every declared column in
 * every select and insert, so a deployment that reaches a database without the
 * column yet (it's added by running Setup after the deploy) would fail on every
 * goal, Home included. Here each read and write runs in its own savepoint, and a
 * missing column just means "every goal starts now" until Setup has run.
 */
type Tx = Parameters<Parameters<typeof withUser>[1]>[0];

const columnMissing = (e: unknown): boolean => {
  const err = e as { code?: string; cause?: { code?: string } } | null;
  return err?.code === '42703' || err?.cause?.code === '42703';
};

/** Goal id → first day of the month saving starts, for goals that have one. */
export async function readGoalStarts(tx: Tx, workspaceId: string): Promise<Map<string, string>> {
  try {
    const rows = await tx.transaction(async (sp) => (await sp.execute(sql`
      select id::text as id, starts_on::text as starts_on from pockit.goals
      where workspace_id = ${workspaceId} and starts_on is not null`)) as unknown as { id: string; starts_on: string }[]);
    return new Map(rows.map((r) => [r.id, r.starts_on]));
  } catch (e) {
    if (columnMissing(e)) return new Map();
    throw e;
  }
}

export class GoalStartsNotReady extends Error {
  constructor() { super('Starting a goal in a later month needs Pockit’s latest database update. Run Setup, then try again.'); }
}

/** Set (or clear, with null) when saving for a goal starts. */
export async function writeGoalStart(tx: Tx, workspaceId: string, goalId: string, startsOn: string | null): Promise<void> {
  try {
    await tx.transaction((sp) => sp.execute(sql`update pockit.goals set starts_on = ${startsOn}::date where id = ${goalId} and workspace_id = ${workspaceId}`));
  } catch (e) {
    if (!columnMissing(e)) throw e;
    // Clearing a start that can't exist is already done; setting one needs the update.
    if (startsOn !== null) throw new GoalStartsNotReady();
  }
}
