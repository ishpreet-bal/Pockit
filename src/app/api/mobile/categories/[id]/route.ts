import { NextResponse } from 'next/server';
import { z } from 'zod';
import { and, eq, ne } from 'drizzle-orm';
import { requireAuthApi } from '@/lib/auth/api';
import { withUser } from '@/lib/db/client';
import {
  budgetAllocations, categories, importCandidates, merchantRules, merchants, receiptItems, recurringSeries, transactionSplits, transactions, vendors,
} from '@/lib/db/schema';
import { isUuid } from '@/lib/http/ids';

export const dynamic = 'force-dynamic';

const rename = z.object({ name: z.string().trim().min(1).max(40) });

/** Rename one of your spending categories. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'That category could not be found.' }, { status: 404 });
  const parsed = rename.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Give the category a name (up to 40 characters).' }, { status: 400 });
  const result = await withUser(ctx.user.id, async (tx) => {
    const own = await tx.select({ id: categories.id, kind: categories.kind }).from(categories)
      .where(and(eq(categories.id, id), eq(categories.workspaceId, ctx.workspace.id), eq(categories.isArchived, false))).limit(1);
    if (!own[0]) return 'missing' as const;
    const clash = await tx.select({ id: categories.id }).from(categories)
      .where(and(eq(categories.workspaceId, ctx.workspace.id), eq(categories.kind, own[0].kind), eq(categories.isArchived, false), ne(categories.id, id)));
    const names = await tx.select({ name: categories.name }).from(categories).where(and(eq(categories.workspaceId, ctx.workspace.id), ne(categories.id, id), eq(categories.isArchived, false)));
    if (clash.length && names.some((n) => n.name.toLowerCase() === parsed.data.name.toLowerCase())) return 'taken' as const;
    await tx.update(categories).set({ name: parsed.data.name, updatedAt: new Date() }).where(eq(categories.id, id));
    return 'ok' as const;
  });
  if (result === 'missing') return NextResponse.json({ error: 'That category could not be found.' }, { status: 404 });
  if (result === 'taken') return NextResponse.json({ error: 'You already have a category with that name.' }, { status: 409 });
  return NextResponse.json({ ok: true });
}

const remove = z.object({ moveTo: z.string().uuid() });

/**
 * Delete a spending category without losing history: everything filed under it
 * (purchases, splits, rules, recurring bills, receipts) moves to the category you
 * choose, its budget line goes, and the category itself is archived, not erased.
 * Its subcategories move along with it.
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'That category could not be found.' }, { status: 404 });
  const parsed = remove.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Choose where its purchases should go.' }, { status: 400 });
  const { moveTo } = parsed.data;
  if (moveTo === id) return NextResponse.json({ error: 'Choose a different category for its purchases.' }, { status: 400 });

  const result = await withUser(ctx.user.id, async (tx) => {
    const both = await tx.select({ id: categories.id, kind: categories.kind, parentId: categories.parentId }).from(categories)
      .where(and(eq(categories.workspaceId, ctx.workspace.id), eq(categories.isArchived, false)));
    const gone = both.find((c) => c.id === id);
    const into = both.find((c) => c.id === moveTo);
    if (!gone || !into) return 'missing' as const;
    if (gone.kind !== into.kind) return 'kind' as const;
    if (into.parentId === id) return 'child' as const;
    if (both.filter((c) => c.kind === 'expense' && c.parentId === null).length <= 1 && gone.parentId === null) return 'last' as const;

    // The category and its subcategories all fold into the chosen one.
    const ids = [id, ...both.filter((c) => c.parentId === id).map((c) => c.id)];
    let moved = 0;
    for (const from of ids) {
      const r = await tx.update(transactions).set({ categoryId: moveTo }).where(and(eq(transactions.workspaceId, ctx.workspace.id), eq(transactions.categoryId, from))).returning({ id: transactions.id });
      moved += r.length;
      await tx.update(transactionSplits).set({ categoryId: moveTo }).where(eq(transactionSplits.categoryId, from));
      await tx.update(merchants).set({ defaultCategoryId: moveTo }).where(eq(merchants.defaultCategoryId, from));
      await tx.update(merchantRules).set({ categoryId: moveTo }).where(eq(merchantRules.categoryId, from));
      await tx.update(recurringSeries).set({ categoryId: moveTo }).where(eq(recurringSeries.categoryId, from));
      await tx.update(receiptItems).set({ categoryId: moveTo }).where(eq(receiptItems.categoryId, from));
      await tx.update(importCandidates).set({ categoryId: moveTo }).where(eq(importCandidates.categoryId, from));
      await tx.update(vendors).set({ categoryId: moveTo }).where(eq(vendors.categoryId, from));
      await tx.delete(budgetAllocations).where(eq(budgetAllocations.categoryId, from));
      await tx.update(categories).set({ isArchived: true, updatedAt: new Date() }).where(eq(categories.id, from));
    }
    return { moved };
  });
  if (result === 'missing') return NextResponse.json({ error: 'That category could not be found.' }, { status: 404 });
  if (result === 'kind') return NextResponse.json({ error: 'Move its purchases to another spending category.' }, { status: 400 });
  if (result === 'child') return NextResponse.json({ error: 'Choose a category outside the one you’re deleting.' }, { status: 400 });
  if (result === 'last') return NextResponse.json({ error: 'Keep at least one spending category.' }, { status: 400 });
  return NextResponse.json({ ok: true, moved: result.moved });
}
