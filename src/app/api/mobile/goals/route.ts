import { NextResponse } from 'next/server';
import { todayIn } from '@/lib/finance/period';
import { isRealDate } from '@/lib/http/ids';
import { z } from 'zod';
import { requireAuthApi } from '@/lib/auth/api';
import { withUser } from '@/lib/db/client';
import { goalContributions, goals } from '@/lib/db/schema';
import { audit } from '@/lib/auth/session';
import { inferKind } from '@/lib/finance/goal-kinds';
import { startMonth } from '@/lib/finance/goal-start';
import { GoalStartsNotReady, writeGoalStart } from '@/lib/data/goal-starts';

export const dynamic = 'force-dynamic';

const dollars = z.number().nonnegative().max(100_000_000);

const createSchema = z.object({
  name: z.string().trim().min(1, 'Give the goal a name').max(80),
  target: dollars.refine((n) => n > 0, 'Enter how much you want to save'),
  saved: dollars.optional(),
  targetDate: z.string().refine(isRealDate, 'Pick a real date.').nullable().optional(),
  /** Put toward it each month, in dollars: part of the monthly plan. */
  monthly: dollars.optional(),
  /** Start saving in a later month (any day in it; stored as the 1st). Omitted: now. */
  startsOn: z.string().refine(isRealDate, 'Pick a real date.').nullable().optional(),
});

const toMinor = (n: number) => BigInt(Math.round(n * 100));

/** Create a goal from the app. Amounts arrive in dollars, are stored in cents. */
export async function POST(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  const input = parsed.data;

  let rows: { id: string }[];
  try { rows = await withUser(ctx.user.id, async (tx) => {
    const made = await tx.insert(goals).values({
      workspaceId: ctx.workspace.id,
      name: input.name,
      kind: inferKind(input.name, null) as typeof goals.$inferInsert.kind,
      targetMinor: toMinor(input.target),
      currentMinor: toMinor(input.saved ?? 0),
      currency: ctx.workspace.baseCurrency,
      targetDate: input.targetDate ?? null,
      monthlyContributionMinor: input.monthly ? toMinor(input.monthly) : null,
    }).returning({ id: goals.id });
    const starts = startMonth(input.startsOn, todayIn(ctx.user.timezone));
    if (starts) await writeGoalStart(tx, ctx.workspace.id, made[0]!.id, starts);
    // What's already saved shows in the history as a starting balance, not as this month's saving.
    if (input.saved) {
      await tx.insert(goalContributions).values({ workspaceId: ctx.workspace.id, goalId: made[0]!.id, occurredOn: todayIn(ctx.user.timezone), amountMinor: toMinor(input.saved), source: 'opening', note: 'Already saved' });
    }
    return made;
  }); } catch (e) {
    if (e instanceof GoalStartsNotReady) return NextResponse.json({ error: e.message }, { status: 503 });
    throw e;
  }
  await audit({ actorUserId: ctx.user.id, workspaceId: ctx.workspace.id, action: 'goal.create', entity: 'goal', entityId: rows[0]!.id });
  return NextResponse.json({ ok: true, id: rows[0]!.id }, { status: 201 });
}
