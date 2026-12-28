import { NextResponse } from 'next/server';
import { realDate } from '@/lib/http/ids';
import { z } from 'zod';
import { requireAuthApi } from '@/lib/auth/api';
import { WorkspaceRepo } from '@/lib/data/repository';
import { parseMoney, absMinor, MoneyParseError } from '@/lib/money';
import { normalizeMerchant } from '@/lib/finance/duplicates';
import { storedAmount } from '@/lib/finance/stored-amount';
import { audit } from '@/lib/auth/session';

const schema = z.object({
  amount: z.string().min(1),
  description: z.string().trim().min(1).max(300),
  accountId: z.string().uuid(),
  categoryId: z.string().uuid().nullable().optional(),
  postedDate: realDate,
  type: z.enum(['expense', 'income', 'transfer', 'refund', 'investment', 'debt_payment']),
  businessClassification: z.enum(['personal', 'business']).default('personal'),
  notes: z.string().max(2000).nullable().optional(),
  /** For money moving between your own accounts (paying a card, topping up savings): the other side. */
  toAccountId: z.string().uuid().optional(),
});

export async function POST(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }
  const input = parsed.data;

  const repo = new WorkspaceRepo(ctx.user.id, ctx.workspace.id, ctx.workspace.baseCurrency);
  const accounts = await repo.listAccounts();
  const account = accounts.find((a) => a.id === input.accountId);
  if (!account) return NextResponse.json({ error: 'Account not found' }, { status: 404 });

  let magnitude: bigint;
  try {
    const parsedAmount = parseMoney(input.amount, account.currency);
    if (parsedAmount === null) return NextResponse.json({ error: 'Enter an amount' }, { status: 400 });
    magnitude = absMinor(parsedAmount);
  } catch (e) {
    if (e instanceof MoneyParseError) return NextResponse.json({ error: 'That amount could not be read' }, { status: 400 });
    throw e;
  }
  if (magnitude === 0n) return NextResponse.json({ error: 'Amount must not be zero' }, { status: 400 });

  // Store the amount signed in the ACCOUNT's own direction. For an asset account an
  // expense decreases the balance; for a credit card it increases what is owed.
  const signed = storedAmount(input.type, magnitude, account.normalBalance);

  // Paying a card or moving money between your own accounts is one transfer with
  // two sides: both are recorded, tied together, so neither is spending and both
  // balances move at once.
  const to = input.toAccountId ? accounts.find((a) => a.id === input.toAccountId) : undefined;
  if (input.toAccountId && (!to || to.id === account.id)) return NextResponse.json({ error: 'Pick the other account it went to.' }, { status: 400 });
  if (to && input.type !== 'transfer' && input.type !== 'debt_payment' && input.type !== 'investment') return NextResponse.json({ error: 'Only a transfer or a card payment goes to another account.' }, { status: 400 });
  // The same number in two currencies isn't the same money, and there's no rate here to convert with.
  if (to && to.currency !== account.currency) return NextResponse.json({ error: `${account.name} is in ${account.currency} and ${to.name} is in ${to.currency}. Add each side on its own, with the amount in its own currency.` }, { status: 400 });
  const group = to ? crypto.randomUUID() : null;

  const merchantName = input.description.trim();
  const normalized = normalizeMerchant(merchantName);
  const merchantId = normalized ? await repo.upsertMerchant(merchantName, normalized, input.categoryId ?? null) : null;

  const id = await repo.insertTransaction({
    accountId: account.id,
    postedDate: input.postedDate,
    description: merchantName,
    originalDescription: merchantName,
    merchantName,
    amountMinor: signed,
    currency: account.currency,
    // Same currency as the workspace base in the manual-entry path; the import
    // pipeline supplies a converted value and the rate it used.
    baseAmountMinor: signed,
    type: input.type,
    categoryId: input.categoryId ?? null,
    businessClassification: input.businessClassification,
    notes: input.notes ?? null,
    source: 'manual',
    transferGroupId: group,
  });

  if (to) {
    // Into an asset account the balance goes up; into a card, what's owed goes down.
    const toSigned = to.normalBalance === 'credit' ? -magnitude : magnitude;
    const label = to.normalBalance === 'credit' ? `Payment from ${account.name}` : `From ${account.name}`;
    await repo.insertTransaction({
      accountId: to.id, postedDate: input.postedDate, description: label, originalDescription: label, merchantName: null,
      amountMinor: toSigned, currency: to.currency, baseAmountMinor: toSigned,
      type: input.type === 'investment' ? 'investment' : 'transfer', categoryId: null,
      businessClassification: input.businessClassification, notes: null, source: 'manual', transferGroupId: group,
    });
  }

  await audit({
    actorUserId: ctx.user.id, workspaceId: ctx.workspace.id,
    action: 'transaction.create', entity: 'transaction', entityId: id,
  });

  return NextResponse.json({ ok: true, id, merchantId });
}
