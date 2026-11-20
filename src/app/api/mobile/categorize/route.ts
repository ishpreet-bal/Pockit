import { NextResponse } from 'next/server';
import { and, desc, eq, gte, inArray, isNull } from 'drizzle-orm';
import { requireAuthApi } from '@/lib/auth/api';
import { withUser } from '@/lib/db/client';
import { categories as categoriesTable, transactions } from '@/lib/db/schema';
import { aiConfigured } from '@/lib/ai/service';
import { suggestCategories } from '@/lib/ai/categorize';
import { consentNeeded } from '@/lib/ai/consent';
import { todayIn, addDays } from '@/lib/finance/period';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Claude's suggested category for each purchase with none (the last 90 days, up to
 * 60). Suggestions only: the app shows them, and the person accepts each (or all),
 * which saves them like any category they pick.
 */
export async function POST() {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  if (!aiConfigured()) return NextResponse.json({ available: false, items: [] });
  const since = addDays(todayIn(ctx.user.timezone), -90);
  const [rows, cats] = await withUser(ctx.user.id, (tx) => Promise.all([
    tx.select({ id: transactions.id, date: transactions.postedDate, description: transactions.description, original: transactions.originalDescription,
      merchantName: transactions.merchantName, amountMinor: transactions.baseAmountMinor })
      .from(transactions).where(and(eq(transactions.workspaceId, ctx.workspace.id), isNull(transactions.deletedAt), isNull(transactions.categoryId),
        inArray(transactions.type, ['expense', 'refund']), gte(transactions.postedDate, since)))
      .orderBy(desc(transactions.postedDate)).limit(60),
    tx.select({ id: categoriesTable.id, name: categoriesTable.name, parentId: categoriesTable.parentId, kind: categoriesTable.kind })
      .from(categoriesTable).where(and(eq(categoriesTable.workspaceId, ctx.workspace.id), eq(categoriesTable.isArchived, false))),
  ]));
  if (!rows.length) return NextResponse.json({ available: true, items: [] });
  const expense = cats.filter((c) => c.kind === 'expense');
  const nameOf = new Map(cats.map((c) => [c.id, c.name]));
  const r = await suggestCategories({ userId: ctx.user.id },
    rows.map((t) => ({ key: t.id, text: [t.merchantName, t.original ?? t.description].filter(Boolean).join(' · '), amount: Math.abs(Number(t.amountMinor)) / 100, date: t.date })),
    expense.map((c) => ({ id: c.id, name: c.name, parent: c.parentId ? nameOf.get(c.parentId) ?? null : null })));
  if (!r.ok) {
    if (r.reason === 'no-consent') return NextResponse.json(consentNeeded(), { status: 403 });
    return NextResponse.json({ available: true, items: [], error: r.message }, { status: r.reason === 'limit' ? 429 : 200 });
  }
  const by = new Map(r.data.suggestions.map((s) => [s.key, s]));
  return NextResponse.json({
    available: true,
    items: rows.map((t) => {
      const s = by.get(t.id);
      return {
        id: t.id, date: t.date, name: t.merchantName ?? t.description, bankText: t.original ?? t.description, amountMinor: -Math.abs(Number(t.amountMinor)),
        suggestion: s && s.categoryId ? { categoryId: s.categoryId, category: nameOf.get(s.categoryId) ?? '', confidence: s.confidence, what: s.what } : null,
      };
    }),
  });
}
