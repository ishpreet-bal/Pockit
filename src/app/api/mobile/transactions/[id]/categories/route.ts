import { NextResponse } from 'next/server';
import { isUuid } from '@/lib/http/ids';
import { z } from 'zod';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { requireAuthApi } from '@/lib/auth/api';
import { withUser } from '@/lib/db/client';
import { categories, transactions, transactionSplits } from '@/lib/db/schema';
import { audit } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

const putSchema = z.object({
  lines: z.array(z.object({ categoryId: z.string().uuid(), amount: z.number().positive().max(10_000_000) })).min(2).max(10),
});

/**
 * Split one purchase across categories: $120 at Costco as $90 Groceries and $30
 * Household. The lines must add up to the purchase, to the cent. Spending by
 * category, budgets and the plan all count the lines instead of the whole.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const parsed = putSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Add at least two parts, each with a category and an amount.' }, { status: 400 });
  const lines = parsed.data.lines.map((l) => ({ categoryId: l.categoryId, minor: BigInt(Math.round(l.amount * 100)) }));

  const result = await withUser(ctx.user.id, async (tx) => {
    const [t] = await tx.select({ amountMinor: transactions.baseAmountMinor, type: transactions.type }).from(transactions)
      .where(and(eq(transactions.id, id), eq(transactions.workspaceId, ctx.workspace.id), isNull(transactions.deletedAt))).limit(1);
    if (!t) return { status: 404, error: 'That transaction could not be found.' };
    if (t.type !== 'expense' && t.type !== 'income') return { status: 400, error: 'Only purchases and income can be split by category.' };
    const total = t.amountMinor < 0n ? -t.amountMinor : t.amountMinor;
    const sum = lines.reduce((s, l) => s + l.minor, 0n);
    if (sum !== total) return { status: 400, error: `The parts add up to ${(Number(sum) / 100).toFixed(2)}, not ${(Number(total) / 100).toFixed(2)}.` };
    // Every category must be one of this workspace's.
    const ids = [...new Set(lines.map((l) => l.categoryId))];
    const owned = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.workspaceId, ctx.workspace.id), inArray(categories.id, ids)));
    if (owned.length !== ids.length) return { status: 400, error: 'One of those categories isn’t yours.' };
    const sign = t.amountMinor < 0n ? -1n : 1n;
    await tx.delete(transactionSplits).where(and(eq(transactionSplits.transactionId, id), eq(transactionSplits.workspaceId, ctx.workspace.id)));
    await tx.insert(transactionSplits).values(lines.map((l, i) => ({ workspaceId: ctx.workspace.id, transactionId: id, categoryId: l.categoryId, amountMinor: l.minor * sign, sortOrder: i })));
    return { status: 200 };
  });
  if (result.status !== 200) return NextResponse.json({ error: result.error }, { status: result.status });
  await audit({ actorUserId: ctx.user.id, workspaceId: ctx.workspace.id, action: 'transaction.split_categories', entity: 'transaction', entityId: id });
  return NextResponse.json({ ok: true });
}

/** Back to one category for the whole purchase. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await withUser(ctx.user.id, (tx) => tx.delete(transactionSplits).where(and(eq(transactionSplits.transactionId, id), eq(transactionSplits.workspaceId, ctx.workspace.id))));
  await audit({ actorUserId: ctx.user.id, workspaceId: ctx.workspace.id, action: 'transaction.unsplit_categories', entity: 'transaction', entityId: id });
  return NextResponse.json({ ok: true });
}
