import { NextResponse } from 'next/server';
import { isUuid, realDate } from '@/lib/http/ids';
import { z } from 'zod';
import { eq, and, inArray, isNull, ne, sql } from 'drizzle-orm';
import { requireAuthApi } from '@/lib/auth/api';
import { withUser, type Db } from '@/lib/db/client';
import { transactions, merchantRules, accounts as accountsTable } from '@/lib/db/schema';
import { WorkspaceRepo } from '@/lib/data/repository';
import { parseMoney, absMinor, MoneyParseError } from '@/lib/money';
import { normalizeMerchant } from '@/lib/finance/duplicates';
import { storedAmount } from '@/lib/finance/stored-amount';
import { audit } from '@/lib/auth/session';

const MOVES = new Set<string>(['transfer', 'investment', 'debt_payment']);

/** The other side of a transfer, when Pockit recorded it (a bank's own row is never touched). */
const recordedOtherSide = (tx: Db, workspaceId: string, id: string, group: string) =>
  tx.select().from(transactions).where(and(
    eq(transactions.workspaceId, workspaceId), eq(transactions.transferGroupId, group),
    ne(transactions.id, id), eq(transactions.source, 'manual'), isNull(transactions.deletedAt),
  ));

const patchSchema = z.object({
  postedDate: realDate.optional(),
  description: z.string().trim().min(1).max(300).optional(),
  amount: z.string().min(1).optional(),
  type: z.enum(['expense', 'income', 'transfer', 'refund', 'investment', 'debt_payment']).optional(),
  categoryId: z.string().uuid().nullable().optional(),
  accountId: z.string().uuid().optional(),
  businessClassification: z.enum(['personal', 'business']).optional(),
  notes: z.string().max(2000).nullable().optional(),
  isRecurring: z.boolean().optional(),
  /** "This looks wrong": flagged for a second look; cleared once reviewed. */
  needsReview: z.boolean().optional(),
  /** Remember this category for this merchant in future (spec: learn my choices). */
  rememberCategory: z.boolean().optional(),
  /** Matching a payment by hand: which card it paid (reconcile.ts), or null to clear. */
  paysAccountId: z.string().uuid().nullable().optional(),
  /** "This isn't a card payment", whatever the wording says. */
  notCardPayment: z.boolean().optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Transaction not found' }, { status: 404 });

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }
  const input = parsed.data;

  const repo = new WorkspaceRepo(ctx.user.id, ctx.workspace.id, ctx.workspace.baseCurrency);
  const accounts = await repo.listAccounts();

  const existing = await withUser(ctx.user.id, (tx) =>
    tx.select().from(transactions).where(and(
      eq(transactions.id, id),
      eq(transactions.workspaceId, ctx.workspace.id),
      isNull(transactions.deletedAt),
    )).limit(1),
  );
  const current = existing[0];
  if (!current) return NextResponse.json({ error: 'Transaction not found' }, { status: 404 });

  const account = accounts.find((a) => a.id === (input.accountId ?? current.accountId));
  if (!account) return NextResponse.json({ error: 'Account not found' }, { status: 404 });

  const values: Record<string, unknown> = {};
  if (input.postedDate) values.postedDate = input.postedDate;
  if (input.description) {
    values.description = input.description; values.merchantName = input.description;
    // Named by the person: the bank sync's tidying never renames it back.
    values.provenance = { ...((current.provenance as Record<string, unknown> | null) ?? {}), ...((values.provenance as Record<string, unknown> | undefined) ?? {}), namedBy: 'person' };
  }
  if (input.categoryId !== undefined) {
    values.categoryId = input.categoryId;
    // Chosen by the person: a later "remember this" for the same shop never overrides it.
    values.provenance = { ...((current.provenance as Record<string, unknown> | null) ?? {}), ...((values.provenance as Record<string, unknown> | undefined) ?? {}), categorizedBy: 'person' };
  }
  if (input.accountId) values.accountId = input.accountId;
  if (input.businessClassification) values.businessClassification = input.businessClassification;
  if (input.notes !== undefined) values.notes = input.notes;
  if (input.isRecurring !== undefined) values.isRecurring = input.isRecurring;
  if (input.needsReview !== undefined) values.needsReview = input.needsReview;

  const nextType = input.type ?? current.type;
  if (input.type) {
    values.type = input.type;
    // The person's call (e.g. "leave it out of budgets"): the bank sync's tidying never changes it back.
    values.provenance = { ...((current.provenance as Record<string, unknown> | null) ?? {}), ...((values.provenance as Record<string, unknown> | undefined) ?? {}), typedBy: 'person' };
  }

  // Re-sign whenever the amount, the type or the account changes, since all three
  // determine the direction the amount must be stored in.
  if (input.amount !== undefined || input.type || input.accountId) {
    let magnitude: bigint;
    if (input.amount !== undefined) {
      try {
        const value = parseMoney(input.amount, account.currency);
        if (value === null) return NextResponse.json({ error: 'Enter an amount' }, { status: 400 });
        magnitude = absMinor(value);
      } catch (error) {
        if (error instanceof MoneyParseError) {
          return NextResponse.json({ error: 'That amount could not be read' }, { status: 400 });
        }
        throw error;
      }
    } else {
      magnitude = absMinor(BigInt(current.amountMinor as unknown as string));
    }
    if (magnitude === 0n) return NextResponse.json({ error: 'Amount must not be zero' }, { status: 400 });

    const before = accounts.find((a) => a.id === current.accountId) ?? account;
    const signed = storedAmount(nextType, magnitude, account.normalBalance, {
      amountMinor: BigInt(current.amountMinor as unknown as string), normalBalance: before.normalBalance,
    });
    values.amountMinor = signed;
    values.baseAmountMinor = signed;
  }

  // Matching a card payment by hand.
  let cardSide: { accountId: string; currency: string; amountMinor: bigint; group: string } | null = null;
  if (input.paysAccountId !== undefined || input.notCardPayment !== undefined) {
    const card = input.paysAccountId ? accounts.find((a) => a.id === input.paysAccountId && a.normalBalance === 'credit') : null;
    if (input.paysAccountId && !card) return NextResponse.json({ error: 'That card wasn’t found.' }, { status: 404 });
    values.provenance = {
      ...((current.provenance as Record<string, unknown> | null) ?? {}), ...((values.provenance as Record<string, unknown> | undefined) ?? {}),
      paysAccountId: input.notCardPayment ? null : input.paysAccountId ?? null, notCardPayment: input.notCardPayment === true,
    };
    if (card && current.type === 'expense') values.type = 'debt_payment';
    // A card added by hand has no bank to send its side, so it's recorded now and
    // both balances move together. A bank-connected card's side arrives with its
    // next sync and is paired then.
    const cardId = card?.id ?? null;
    const manualCard = cardId ? !(await withUser(ctx.user.id, (tx) => tx.select({ p: accountsTable.externalProvider }).from(accountsTable)
      .where(and(eq(accountsTable.id, cardId), eq(accountsTable.workspaceId, ctx.workspace.id))).limit(1)))[0]?.p : false;
    if (card && manualCard && !current.transferGroupId) {
      const raw = BigInt(current.amountMinor as unknown as string);
      cardSide = { accountId: card.id, currency: card.currency, amountMinor: raw < 0n ? raw : -raw, group: crypto.randomUUID() };
      values.transferGroupId = cardSide.group;
    }
  }

  if (Object.keys(values).length === 0) return NextResponse.json({ ok: true, id });

  await withUser(ctx.user.id, async (tx) => {
    await tx.update(transactions).set(values).where(and(
      eq(transactions.id, id),
      eq(transactions.workspaceId, ctx.workspace.id),
    ));
    // The other side of a transfer Pockit recorded moves with this one, or money
    // would appear or vanish between the person's own accounts.
    const amount = values.amountMinor as bigint | undefined;
    if (!current.transferGroupId || !MOVES.has(nextType) || (amount === undefined && !input.postedDate)) return;
    for (const other of await recordedOtherSide(tx, ctx.workspace.id, id, current.transferGroupId)) {
      const was = BigInt(other.amountMinor as unknown as string);
      const next = amount === undefined || other.currency !== current.currency ? was : was < 0n ? -absMinor(amount) : absMinor(amount);
      await tx.update(transactions).set({
        ...(next !== was ? { amountMinor: next, baseAmountMinor: next } : {}),
        ...(input.postedDate ? { postedDate: input.postedDate } : {}),
        updatedAt: new Date(),
      }).where(and(eq(transactions.id, other.id), eq(transactions.workspaceId, ctx.workspace.id)));
    }
  });
  if (cardSide) {
    const from = accounts.find((a) => a.id === current.accountId);
    const label = `Payment from ${from?.name ?? 'your account'}`;
    await repo.insertTransaction({
      accountId: cardSide.accountId, postedDate: current.postedDate, description: label, originalDescription: label, merchantName: null,
      amountMinor: cardSide.amountMinor, currency: cardSide.currency, baseAmountMinor: cardSide.amountMinor,
      type: 'transfer', categoryId: null, businessClassification: 'personal', notes: null, source: 'manual', transferGroupId: cardSide.group,
    });
  }

  // Correcting a category is the clearest possible signal of intent, so it becomes a
  // visible rule rather than hidden model state.
  let alsoChanged = 0;
  if (input.rememberCategory && input.categoryId) {
    const pattern = normalizeMerchant(input.description ?? current.merchantName ?? current.description);
    if (pattern.length >= 3) {
      await withUser(ctx.user.id, async (tx) => {
        const existingRule = await tx.select({ id: merchantRules.id }).from(merchantRules).where(and(
          eq(merchantRules.workspaceId, ctx.workspace.id),
          eq(merchantRules.pattern, pattern),
        )).limit(1);
        if (existingRule[0]) {
          await tx.update(merchantRules)
            .set({ categoryId: input.categoryId, isActive: true })
            .where(eq(merchantRules.id, existingRule[0].id));
        } else {
          await tx.insert(merchantRules).values({
            workspaceId: ctx.workspace.id,
            matchType: 'contains',
            pattern,
            categoryId: input.categoryId,
            source: 'learned',
            priority: 150,
          });
        }
        // Past purchases from the same shop follow, as long as nobody chose theirs by
        // hand: fixing Tim Hortons once fixes every Tim Hortons, not just the next one.
        const like = `%${pattern.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        const moved = await tx.update(transactions)
          .set({ categoryId: input.categoryId!, updatedAt: new Date(), provenance: sql`coalesce(${transactions.provenance}, '{}'::jsonb) || '{"categorizedBy":"rule"}'::jsonb` })
          .where(and(
            eq(transactions.workspaceId, ctx.workspace.id),
            ne(transactions.id, id),
            isNull(transactions.deletedAt),
            eq(transactions.type, nextType),
            sql`coalesce(${transactions.provenance}->>'categorizedBy', '') <> 'person'`,
            sql`lower(coalesce(${transactions.merchantName}, '') || ' ' || coalesce(${transactions.originalDescription}, '') || ' ' || ${transactions.description}) like ${like}`,
          ))
          .returning({ id: transactions.id });
        alsoChanged = moved.length;
      });
    }
  }

  await audit({
    actorUserId: ctx.user.id, workspaceId: ctx.workspace.id,
    action: 'transaction.update', entity: 'transaction', entityId: id,
    metadata: { fields: Object.keys(values) },
  });

  return NextResponse.json({ ok: true, id, alsoChanged });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Transaction not found' }, { status: 404 });

  // Soft delete: the row leaves every view and every total, but an accidental
  // deletion is recoverable rather than final.
  const removed = await withUser(ctx.user.id, async (tx) => {
    const now = new Date();
    const gone = await tx.update(transactions).set({ deletedAt: now }).where(and(
      eq(transactions.id, id),
      eq(transactions.workspaceId, ctx.workspace.id),
      isNull(transactions.deletedAt),
    )).returning({ id: transactions.id, group: transactions.transferGroupId });
    // A transfer is one thing with two sides: the side Pockit wrote goes too. A side
    // that came from a bank is the bank's record, and stays.
    if (gone[0]?.group) {
      const others = await recordedOtherSide(tx, ctx.workspace.id, id, gone[0].group);
      if (others.length) await tx.update(transactions).set({ deletedAt: now }).where(and(
        eq(transactions.workspaceId, ctx.workspace.id), inArray(transactions.id, others.map((o) => o.id)),
      ));
    }
    return gone;
  });

  if (removed.length === 0) return NextResponse.json({ error: 'Transaction not found' }, { status: 404 });

  await audit({
    actorUserId: ctx.user.id, workspaceId: ctx.workspace.id,
    action: 'transaction.delete', entity: 'transaction', entityId: id,
  });

  return NextResponse.json({ ok: true });
}

/** Duplicate a transaction — the fastest way to enter something that repeats irregularly. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Transaction not found' }, { status: 404 });

  const rows = await withUser(ctx.user.id, (tx) =>
    tx.select().from(transactions).where(and(
      eq(transactions.id, id),
      eq(transactions.workspaceId, ctx.workspace.id),
      isNull(transactions.deletedAt),
    )).limit(1),
  );
  const source = rows[0];
  if (!source) return NextResponse.json({ error: 'Transaction not found' }, { status: 404 });

  const created = await withUser(ctx.user.id, async (tx) => {
    // Repeating a transfer repeats both of its sides, tied together as a new pair.
    const others = source.transferGroupId ? await recordedOtherSide(tx, ctx.workspace.id, id, source.transferGroupId) : [];
    const group = others.length ? crypto.randomUUID() : null;
    return tx.insert(transactions).values([source, ...others].map((row) => ({
      workspaceId: row.workspaceId,
      accountId: row.accountId,
      postedDate: row.postedDate,
      description: row.description,
      originalDescription: row.originalDescription,
      merchantName: row.merchantName,
      merchantId: row.merchantId,
      amountMinor: BigInt(row.amountMinor as unknown as string),
      currency: row.currency,
      baseAmountMinor: BigInt(row.baseAmountMinor as unknown as string),
      baseCurrency: row.baseCurrency,
      type: row.type,
      categoryId: row.categoryId,
      businessClassification: row.businessClassification,
      notes: row.notes,
      source: 'manual' as const,
      transferGroupId: group,
      createdBy: ctx.user.id,
    }))).returning({ id: transactions.id });
  });

  return NextResponse.json({ ok: true, id: created[0]!.id });
}
