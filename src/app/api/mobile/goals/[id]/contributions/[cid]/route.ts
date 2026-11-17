import { NextResponse } from 'next/server';
import { isRealDate, isUuid } from '@/lib/http/ids';
import { z } from 'zod';
import { and, eq, sql } from 'drizzle-orm';
import { requireAuthApi } from '@/lib/auth/api';
import { withUser } from '@/lib/db/client';
import { goalContributions, goals } from '@/lib/db/schema';
import { audit } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  /** The amount in dollars; negative is money taken out. */
  amount: z.number().min(-100_000_000).max(100_000_000).refine((n) => n !== 0).optional(),
  date: z.string().refine(isRealDate, 'Pick a real date.').optional(),
  /** Money you already had before (a starting balance): not counted as this month's saving. */
  alreadyHad: z.boolean().optional(),
}).refine((b) => b.amount !== undefined || b.date !== undefined || b.alreadyHad !== undefined, 'Nothing to change.');

const toMinor = (n: number) => BigInt(Math.round(n * 100));

/** The goal and the contribution, both in this workspace, or null. */
async function find(tx: Parameters<Parameters<typeof withUser>[1]>[0], workspaceId: string, goalId: string, id: string) {
  const rows = await tx.select({ amountMinor: goalContributions.amountMinor }).from(goalContributions)
    .innerJoin(goals, eq(goals.id, goalContributions.goalId))
    .where(and(eq(goalContributions.id, id), eq(goalContributions.goalId, goalId), eq(goalContributions.workspaceId, workspaceId), eq(goals.workspaceId, workspaceId)))
    .limit(1);
  return rows[0] ?? null;
}

/** Keep "achieved" in step with the total after a change. */
async function settle(tx: Parameters<Parameters<typeof withUser>[1]>[0], workspaceId: string, goalId: string) {
  const where = and(eq(goals.id, goalId), eq(goals.workspaceId, workspaceId));
  const [g] = await tx.select({ current: goals.currentMinor, target: goals.targetMinor, status: goals.status }).from(goals).where(where);
  if (!g) return;
  const reached = g.target > 0n && g.current >= g.target;
  if (reached && g.status === 'active') await tx.update(goals).set({ status: 'achieved', achievedAt: new Date() }).where(where);
  if (!reached && g.status === 'achieved') await tx.update(goals).set({ status: 'active', achievedAt: null }).where(where);
}

/** Correct one entry in a goal's history: its amount, its date, or that it was money you already had. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; cid: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id, cid } = await params;
  if (!isUuid(id) || !isUuid(cid)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'That could not be saved.' }, { status: 400 });
  const input = parsed.data;
  const ok = await withUser(ctx.user.id, async (tx) => {
    const found = await find(tx, ctx.workspace.id, id, cid);
    if (!found) return false;
    const next = input.amount !== undefined ? toMinor(input.amount) : found.amountMinor;
    await tx.update(goalContributions).set({
      amountMinor: next,
      ...(input.date ? { occurredOn: input.date } : {}),
      ...(input.alreadyHad !== undefined ? { source: input.alreadyHad ? 'opening' : 'manual' } : {}),
    }).where(and(eq(goalContributions.id, cid), eq(goalContributions.workspaceId, ctx.workspace.id)));
    const delta = next - found.amountMinor;
    if (delta !== 0n) await tx.update(goals).set({ currentMinor: sql`greatest(0, ${goals.currentMinor} + ${delta})`, updatedAt: new Date() }).where(and(eq(goals.id, id), eq(goals.workspaceId, ctx.workspace.id)));
    await settle(tx, ctx.workspace.id, id);
    return true;
  });
  if (!ok) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await audit({ actorUserId: ctx.user.id, workspaceId: ctx.workspace.id, action: 'goal.contribution.update', entity: 'goal', entityId: id });
  return NextResponse.json({ ok: true });
}

/** Remove one entry: the goal's total goes back down (or up, for money taken out). */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; cid: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id, cid } = await params;
  if (!isUuid(id) || !isUuid(cid)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const ok = await withUser(ctx.user.id, async (tx) => {
    const found = await find(tx, ctx.workspace.id, id, cid);
    if (!found) return false;
    await tx.delete(goalContributions).where(and(eq(goalContributions.id, cid), eq(goalContributions.workspaceId, ctx.workspace.id)));
    await tx.update(goals).set({ currentMinor: sql`greatest(0, ${goals.currentMinor} - ${found.amountMinor})`, updatedAt: new Date() }).where(and(eq(goals.id, id), eq(goals.workspaceId, ctx.workspace.id)));
    await settle(tx, ctx.workspace.id, id);
    return true;
  });
  if (!ok) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await audit({ actorUserId: ctx.user.id, workspaceId: ctx.workspace.id, action: 'goal.contribution.delete', entity: 'goal', entityId: id });
  return NextResponse.json({ ok: true });
}
