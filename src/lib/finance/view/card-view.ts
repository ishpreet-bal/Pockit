import 'server-only';
import { and, eq, gte, inArray, isNull } from 'drizzle-orm';
import { withUser } from '@/lib/db/client';
import { accounts, transactions } from '@/lib/db/schema';
import { cardsDue, type CardDue } from '@/lib/finance/cards';
import { cardFigures } from '@/lib/finance/reconcile';
import type { OverviewData } from './overview';
import { displayAccountName } from '@/lib/bank/names';

const n = (v: bigint | number | null | undefined) => (v === null || v === undefined ? null : Number(v));

export async function loadCardRows(userId: string, workspaceId: string) {
  return withUser(userId, (tx) => tx.select({
    id: accounts.id, name: accounts.name, mask: accounts.mask, institution: accounts.institution,
    paymentDueDate: accounts.paymentDueDate, paymentDueDay: accounts.paymentDueDay,
    statementBalanceMinor: accounts.statementBalanceMinor, minimumPaymentMinor: accounts.minimumPaymentMinor,
    lastPaymentDate: accounts.lastPaymentDate, lastStatementDate: accounts.lastStatementDate,
  }).from(accounts).where(and(eq(accounts.workspaceId, workspaceId), eq(accounts.type, 'credit_card'), eq(accounts.isActive, true), isNull(accounts.deletedAt))))
    // Readable card names ("Amex ••1008", not the holder's name and a reference).
    .then((rows) => rows.map((r) => ({ ...r, name: displayAccountName(r.name, r.institution, r.mask) })));
}
export type CardRow = Awaited<ReturnType<typeof loadCardRows>>[number];

/** Due dates from the statement, or a day of the month typed in by hand. */
export const cardsDueFrom = (cardRows: CardRow[], today: string): CardDue[] => cardsDue(cardRows.map((r) => ({
  ...r, balanceMinor: null,
  statementBalanceMinor: n(r.statementBalanceMinor), minimumPaymentMinor: n(r.minimumPaymentMinor),
})), today);

/**
 * Each card's figures, kept apart (owed now, on its way, statement, still due,
 * minimum), and card payments still on their way or needing a match. One place, so
 * Home, the Plan screen and guidance can never disagree about a card.
 */
export async function cardDetails(userId: string, workspaceId: string, d: OverviewData, cardRows: CardRow[], cards: CardDue[], cardIds: Iterable<string>) {
  const t0 = new Date(`${d.today.slice(0, 7)}-01T12:00:00Z`);
  // Each card: what the bank says is owed, the statement, and the actual purchases since it.
  const statementFrom = new Map(cardRows.filter((r) => r.lastStatementDate).map((r) => [r.id, r.lastStatementDate!]));
  const cardTxns = cardRows.length ? await withUser(userId, (tx) => tx.select({ accountId: transactions.accountId, date: transactions.postedDate, amountMinor: transactions.baseAmountMinor, type: transactions.type, name: transactions.description })
    .from(transactions).where(and(eq(transactions.workspaceId, workspaceId), inArray(transactions.accountId, [...cardIds]), isNull(transactions.deletedAt), gte(transactions.postedDate, new Date(t0.getTime() - 62 * 86_400_000).toISOString().slice(0, 10))))) : [];
  const cardDetail = cardRows.map((r) => {
    const from = statementFrom.get(r.id) ?? null;
    // Purchases (and refunds) after the statement closed. Payments and transfers aren't spending.
    const since = from ? cardTxns.filter((t) => t.accountId === r.id && t.date > from && (t.type === 'expense' || t.type === 'refund')) : [];
    const due = cards.find((x) => x.id === r.id);
    const part = d.position.cashParts.find((p) => p.accountId === r.id);
    // Payments received on the card since the statement was issued (its own side of a card payment).
    const paidSince = from ? cardTxns.filter((t) => t.accountId === r.id && t.date > from && t.type === 'transfer' && Number(t.amountMinor) < 0).reduce((t, x) => t - Number(x.amountMinor), 0) : 0;
    const fig = cardFigures({
      owedMinor: part?.bankMinor ?? part?.minor ?? 0n,
      statementMinor: r.statementBalanceMinor, statementDate: from, dueDate: due?.dueDate ?? null, minimumMinor: r.minimumPaymentMinor,
      paidSinceStatementMinor: BigInt(paidSince), onItsWayMinor: part?.onItsWayMinor ?? 0n,
    });
    return {
      id: r.id, name: r.name,
      /** What's taken off what you can spend: the bank's balance less payments already on their way. */
      balanceMinor: n(part?.minor ?? 0n),
      /** The three figures that are easy to mix up, kept apart. */
      owedMinor: n(fig.owedMinor), onItsWayMinor: n(fig.onItsWayMinor), owedAfterPaymentsMinor: n(fig.owedAfterPaymentsMinor),
      statementBalanceMinor: n(fig.statementMinor), stillDueMinor: n(fig.stillDueMinor), minimumMinor: n(fig.minimumMinor),
      statementMinor: due && !due.paid ? due.statementMinor : null, dueDate: due?.dueDate ?? null,
      statementDate: from,
      sinceStatementMinor: from ? since.reduce((t, x) => t + Number(x.amountMinor), 0) : null,
      sinceStatementCount: since.length,
    };
  });
  // Card payments that left an everyday account and haven't reached the card yet, or need matching by hand.
  const accountName = new Map([...d.position.cashParts.map((p) => [p.accountId, p.name] as const), ...cardRows.map((r) => [r.id, r.name] as const)]);
  const cardPayments = d.position.cardPayments.map((p) => ({
    transactionId: p.txnId, amountMinor: Number(p.amountMinor), date: p.date, state: p.state,
    from: accountName.get(p.fromAccountId) ?? 'Your account', cardId: p.cardAccountId, card: p.cardAccountId ? accountName.get(p.cardAccountId) ?? null : null,
  }));

  return { cardDetail, cardPayments };
}
