import { NextResponse } from 'next/server';
import { todayIn } from '@/lib/finance/period';
import { isRealDate, isUuid } from '@/lib/http/ids';
import { z } from 'zod';
import { and, desc, eq, sql } from 'drizzle-orm';
import { requireAuthApi } from '@/lib/auth/api';
import { withUser } from '@/lib/db/client';
import { goals, goalContributions } from '@/lib/db/schema';
import { audit } from '@/lib/auth/session';
import { startMonth } from '@/lib/finance/goal-start';
import { GoalStartsNotReady, writeGoalStart } from '@/lib/data/goal-starts';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  /** Money put toward the goal (negative takes some back out). Recorded as a contribution. */
  add: z.number().min(-100_000_000).max(100_000_000).refine((n) => n !== 0).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  target: z.number().positive().max(100_000_000).optional(),
  targetDate: z.string().refine(isRealDate, 'Pick a real date.').nullable().optional(),
  /** What goes to this goal each month, in dollars (null clears it). Part of the monthly plan. */
  monthly: z.number().nonnegative().max(10_000_000).nullable().optional(),
  /** With add: money you already had, so it isn't counted as this month's saving. */
  alreadyHad: z.boolean().optional(),
  /** Pause a goal (it takes nothing from the plan) or start it again. */
  paused: z.boolean().optional(),
  /** Start saving in a later month (null: start now). */
  startsOn: z.string().refine(isRealDate, 'Pick a real date.').nullable().optional(),
});

const toMinor = (n: number) => BigInt(Math.round(n * 100));

/**
 * Change a goal: add money to it, or edit its name, amount or date.
 *
 * Adding money writes a contribution row as well as moving the total, so the
 * history of how a goal filled up is kept. The total never goes below zero, and a
 * goal that reaches its target is marked achieved (and un-marked if money comes out).
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'That could not be saved.' }, { status: 400 });
  const input = parsed.data;

  let updated: { currentMinor: number; targetMinor: number; achieved: boolean } | 'empty' | null;
  try { updated = await withUser(ctx.user.id, async (tx) => {
    const where = and(eq(goals.id, id), eq(goals.workspaceId, ctx.workspace.id));
    const found = await tx.select({ current: goals.currentMinor }).from(goals).where(where).limit(1).for('update');
    if (found.length === 0) return null;

    if (input.add !== undefined) {
      // Only what's there can come out. Recording more than that would hand the
      // difference back as new money when the entry is later removed or corrected.
      const current = found[0]!.current;
      const asked = toMinor(input.add);
      const amount = current + asked < 0n ? -current : asked;
      if (amount === 0n) return 'empty';
      await tx.insert(goalContributions).values({ workspaceId: ctx.workspace.id, goalId: id, occurredOn: todayIn(ctx.user.timezone), amountMinor: amount, source: input.alreadyHad ? 'opening' : 'manual' });
      await tx.update(goals).set({ currentMinor: sql`greatest(0, ${goals.currentMinor} + ${amount})`, updatedAt: new Date() }).where(where);
    }
    if (input.startsOn !== undefined) await writeGoalStart(tx, ctx.workspace.id, id, startMonth(input.startsOn, todayIn(ctx.user.timezone)));
    if (input.monthly !== undefined || input.paused !== undefined || input.startsOn !== undefined) {
      await tx.update(goals).set({
        ...(input.monthly !== undefined ? { monthlyContributionMinor: input.monthly === null ? null : toMinor(input.monthly) } : {}),
        ...(input.paused !== undefined ? { status: input.paused ? 'paused' as const : 'active' as const } : {}),
        updatedAt: new Date(),
      }).where(where);
    }
    if (input.name !== undefined || input.target !== undefined || input.targetDate !== undefined) {
      await tx.update(goals).set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.target !== undefined ? { targetMinor: toMinor(input.target) } : {}),
        ...(input.targetDate !== undefined ? { targetDate: input.targetDate } : {}),
        updatedAt: new Date(),
      }).where(where);
    }
    // Keep status in step with the numbers.
    const [g] = await tx.select({ current: goals.currentMinor, target: goals.targetMinor, status: goals.status }).from(goals).where(where);
    const reached = g!.target > 0n && g!.current >= g!.target;
    if (reached && g!.status !== 'achieved') await tx.update(goals).set({ status: 'achieved', achievedAt: new Date() }).where(where);
    if (!reached && g!.status === 'achieved' && !input.paused) await tx.update(goals).set({ status: 'active', achievedAt: null }).where(where);
    return { currentMinor: Number(g!.current), targetMinor: Number(g!.target), achieved: reached };
  }); } catch (e) {
    if (e instanceof GoalStartsNotReady) return NextResponse.json({ error: e.message }, { status: 503 });
    throw e;
  }

  if (updated === 'empty') return NextResponse.json({ error: 'There’s nothing in this goal to take out.' }, { status: 400 });
  if (!updated) return NextResponse.json({ error: 'Goal not found' }, { status: 404 });
  await audit({ actorUserId: ctx.user.id, workspaceId: ctx.workspace.id, action: input.add !== undefined ? 'goal.contribute' : 'goal.update', entity: 'goal', entityId: id });
  return NextResponse.json({ ok: true, ...updated });
}

/** One goal's contribution history, newest first. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const rows = await withUser(ctx.user.id, (tx) => tx.select({ id: goalContributions.id, date: goalContributions.occurredOn, amountMinor: goalContributions.amountMinor, source: goalContributions.source, note: goalContributions.note })
    .from(goalContributions).where(and(eq(goalContributions.goalId, id), eq(goalContributions.workspaceId, ctx.workspace.id)))
    .orderBy(desc(goalContributions.occurredOn), desc(goalContributions.createdAt)).limit(100));
  return NextResponse.json({ contributions: rows.map((r) => ({ ...r, amountMinor: Number(r.amountMinor) })) });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const removed = await withUser(ctx.user.id, (tx) =>
    tx.delete(goals).where(and(eq(goals.id, id), eq(goals.workspaceId, ctx.workspace.id))).returning({ id: goals.id }),
  );
  if (removed.length === 0) return NextResponse.json({ error: 'Goal not found' }, { status: 404 });
  await audit({ actorUserId: ctx.user.id, workspaceId: ctx.workspace.id, action: 'goal.delete', entity: 'goal', entityId: id });
  return NextResponse.json({ ok: true });
}
