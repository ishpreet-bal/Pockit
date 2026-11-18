import { NextResponse } from 'next/server';
import { z } from 'zod';
import { and, eq, isNull } from 'drizzle-orm';
import { requireAuthApi } from '@/lib/auth/api';
import { withUser } from '@/lib/db/client';
import { accounts, debts, recurringSeries } from '@/lib/db/schema';
import { WorkspaceRepo } from '@/lib/data/repository';
import { audit } from '@/lib/auth/session';
import { cardsDue } from '@/lib/finance/cards';
import { detectRecurring, mergeRecurring } from '@/lib/finance/recurring';
import { manualScheduleToSeries, nextOccurrence } from '@/lib/finance/schedule';
import { normalizeMerchant } from '@/lib/finance/duplicates';
import { lineMonthly } from '@/lib/finance/plan';
import { todayIn } from '@/lib/finance/period';

export const dynamic = 'force-dynamic';

const n = (v: bigint | number | null | undefined) => (v === null || v === undefined ? null : Number(v));

/**
 * Everything that repeats, in one place: what you set up, what Pockit found in the
 * bank (with its next date and monthly cost), what you said isn't recurring, credit
 * card payments with their due dates, and debts. Read-only here; changes go through
 * POST below and /api/schedules.
 */
export async function GET() {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { user, workspace } = ctx;
  const today = todayIn(user.timezone);
  const repo = new WorkspaceRepo(user.id, workspace.id, workspace.baseCurrency);
  const [accts, categories, txns, manual, dismissed, cardRows, debtRows] = await Promise.all([
    repo.listAccounts(), repo.listCategories(), repo.listTransactions(), repo.listManualSchedules(), repo.listDismissedRecurring(),
    withUser(user.id, (tx) => tx.select({
      id: accounts.id, name: accounts.name, mask: accounts.mask, institution: accounts.institution,
      paymentDueDate: accounts.paymentDueDate, paymentDueDay: accounts.paymentDueDay,
      statementBalanceMinor: accounts.statementBalanceMinor, minimumPaymentMinor: accounts.minimumPaymentMinor,
      lastPaymentDate: accounts.lastPaymentDate, lastStatementDate: accounts.lastStatementDate,
    }).from(accounts).where(and(eq(accounts.workspaceId, workspace.id), eq(accounts.type, 'credit_card'), eq(accounts.isActive, true), isNull(accounts.deletedAt)))),
    withUser(user.id, (tx) => tx.select().from(debts).where(and(eq(debts.workspaceId, workspace.id), eq(debts.isActive, true)))),
  ]);
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const detected = detectRecurring(txns, today, undefined, new Map(accts.map((a) => [a.id, a.normalBalance])), new Map(categories.map((c) => [c.id, c.slug])));
  const mine = manual.filter((m) => m.isActive);
  const found = mergeRecurring(mine.map((m) => manualScheduleToSeries(m, today)), detected, dismissed, normalizeMerchant)
    .filter((s) => !s.key.startsWith('manual:') && s.type !== 'transfer');

  return NextResponse.json({
    today,
    yours: mine.map((m) => ({
      id: m.id, name: m.name, amountMinor: Math.abs(Number(m.amountMinor)), cadence: m.cadence, interval: m.interval, dayOfMonth: m.dayOfMonth ?? null,
      direction: m.direction, type: m.type, next: nextOccurrence(m, today), category: m.categoryId ? catName.get(m.categoryId) ?? null : null,
      monthlyMinor: lineMonthly({ amountMinor: Math.abs(Number(m.amountMinor)), intervalDays: manualScheduleToSeries(m, today).intervalDays, cadence: m.cadence }),
    })),
    found: found.map((s) => ({
      key: s.key, name: s.name, amountMinor: Math.abs(Number(s.amountMinor)), cadence: s.cadence, next: s.nextExpectedDate,
      kind: s.kind, type: s.type, times: s.occurrenceCount, category: s.categoryId ? catName.get(s.categoryId) ?? null : null,
      monthlyMinor: lineMonthly({ amountMinor: Math.abs(Number(s.amountMinor)), intervalDays: s.intervalDays, cadence: s.cadence }),
    })),
    notRecurring: dismissed,
    cards: cardsDue(cardRows.map((r) => ({ ...r, balanceMinor: null, statementBalanceMinor: n(r.statementBalanceMinor), minimumPaymentMinor: n(r.minimumPaymentMinor) })), today),
    debts: debtRows.map((d) => ({ id: d.id, name: d.name, balanceMinor: Number(d.balanceMinor), minPaymentMinor: n(d.minPaymentMinor), paymentDay: d.paymentDay })),
  });
}

const body = z.object({
  action: z.enum(['not-recurring', 'restore']),
  name: z.string().trim().min(1).max(120),
});

/**
 * "This isn't recurring" (and its undo). Stored as a cancelled, not-wanted series
 * row under the name, so detection leaves anything by that name out from now on.
 */
export async function POST(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'That could not be saved.' }, { status: 400 });
  const { action, name } = parsed.data;
  const scope = and(eq(recurringSeries.workspaceId, ctx.workspace.id), eq(recurringSeries.isManual, false), eq(recurringSeries.status, 'cancelled'), eq(recurringSeries.isWanted, false), eq(recurringSeries.name, name));
  await withUser(ctx.user.id, async (tx) => {
    const existing = await tx.select({ id: recurringSeries.id }).from(recurringSeries).where(scope).limit(1);
    if (action === 'not-recurring' && !existing.length) {
      await tx.insert(recurringSeries).values({
        workspaceId: ctx.workspace.id, name, merchantName: name, kind: 'other', amountMinor: 0n, currency: ctx.workspace.baseCurrency,
        cadence: 'custom', status: 'cancelled', isWanted: false, isManual: false,
      });
    }
    if (action === 'restore' && existing.length) await tx.delete(recurringSeries).where(scope);
  });
  await audit({ actorUserId: ctx.user.id, workspaceId: ctx.workspace.id, action: `recurring.${action}`, entity: 'recurring', entityId: name.slice(0, 60) });
  return NextResponse.json({ ok: true });
}
