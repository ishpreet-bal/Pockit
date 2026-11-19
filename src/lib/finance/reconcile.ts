/**
 * Card payments, reconciled across accounts.
 *
 * A card paid from chequing is ONE transfer with two sides: money leaves chequing,
 * and what's owed on the card goes down. The two sides come from different places
 * (often different banks), with different wording, and on different days: the
 * chequing side usually posts first while the card issuer shows the payment as
 * pending for a day or three. Treated as unrelated, the payment is either counted
 * as spending, or (more often) counted twice in "available to spend": once as
 * money gone from chequing and again as the card balance the bank hasn't reduced yet.
 *
 * This module, pure and tested, decides:
 * - pairs: a chequing payment and the card's payment received, same amount, the
 *   card side within a week. Both sides then share a transfer group, so neither is
 *   ever spending or income;
 * - on its way: a payment that left chequing whose card side hasn't arrived. The
 *   card keeps showing what the bank says (it isn't marked paid early), but what's
 *   available to spend doesn't take the same money off twice;
 * - needs a match: still unmatched after ten days, or Pockit can't tell which card
 *   it paid. The person picks the card, or says it wasn't a card payment.
 */

import type { IsoDate } from './types';

export interface ReconAccount { id: string; name: string; type: string; normalBalance: 'debit' | 'credit' }
export interface ReconTxn {
  id: string;
  accountId: string;
  postedDate: IsoDate;
  description: string;
  type: string;
  /** Signed in the account's own direction: on a card, a payment received is negative (less owed). */
  amountMinor: bigint;
  transferGroupId: string | null;
  /** The person said which card this paid. */
  paysAccountId?: string | null;
  /** The person said this isn't a card payment. */
  notCardPayment?: boolean;
}

export interface InTransit {
  txnId: string;
  fromAccountId: string;
  /** The card it paid, when known (said by the person, or the only card that fits). */
  cardAccountId: string | null;
  amountMinor: bigint;
  date: IsoDate;
  state: 'on-its-way' | 'needs-match';
}

export interface Reconciliation {
  /** New pairs to record (both sides get the same transfer group). */
  pairs: { fromId: string; toId: string }[];
  inTransit: InTransit[];
}

/** Wording a chequing account uses for paying a card. Broader than the bank sync's first guess on purpose. */
const CARD_WORDS = /\b(visa|master\s*card|mastercard|mc|amex|american\s+express|mbna|capital\s+one|credit\s*card|card)\b/i;
const PAY_WORDS = /\b(payment|pymt|pmt|bill\s*pay(ment)?|paiement)\b/i;
const NOT_A_CARD_PAYMENT = /\bvisa\s+debit\b|\bdebit\s+card\b|\bpurchase\b/i;
export function looksLikeCardPayment(description: string): boolean {
  return CARD_WORDS.test(description) && PAY_WORDS.test(description) && !NOT_A_CARD_PAYMENT.test(description);
}

const isCard = (a: ReconAccount) => a.normalBalance === 'credit' && (a.type === 'credit_card' || a.type === 'line_of_credit');
const days = (a: IsoDate, b: IsoDate) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);
const abs = (n: bigint) => (n < 0n ? -n : n);

/** Brand words that tie a payment's wording to one card (e.g. "AMEX" to "American Express Cobalt"). */
const BRANDS: [RegExp, RegExp][] = [
  [/\bvisa\b/i, /\bvisa\b/i],
  [/\bmaster\s*card|\bmc\b/i, /\bmaster\s*card|\bmc\b/i],
  [/\bamex\b|american\s+express/i, /\bamex\b|american\s+express|cobalt/i],
  [/\bmbna\b/i, /\bmbna\b/i],
  [/capital\s+one/i, /capital\s+one/i],
];
function guessCard(description: string, cards: ReconAccount[]): string | null {
  if (cards.length === 1) return cards[0]!.id;
  for (const [inDesc, inName] of BRANDS) {
    if (!inDesc.test(description)) continue;
    const fits = cards.filter((c) => inName.test(c.name));
    if (fits.length === 1) return fits[0]!.id;
  }
  return null;
}

export const ON_ITS_WAY_DAYS = 10;
const PAIR_WINDOW = { before: 2, after: 7 };

export function reconcileCardPayments(input: { accounts: ReconAccount[]; txns: ReconTxn[]; today: IsoDate }): Reconciliation {
  const byId = new Map(input.accounts.map((a) => [a.id, a]));
  const cards = input.accounts.filter(isCard);
  if (!cards.length) return { pairs: [], inTransit: [] };

  // Payments out of an everyday account, not yet paired.
  const outs = input.txns
    .filter((t) => !t.transferGroupId && !t.notCardPayment && byId.get(t.accountId)?.normalBalance === 'debit' && t.amountMinor < 0n)
    .filter((t) => t.paysAccountId || ((t.type === 'debt_payment' || t.type === 'transfer' || t.type === 'expense') && looksLikeCardPayment(t.description)))
    .sort((a, b) => a.postedDate.localeCompare(b.postedDate));
  // Payments received on a card, not yet paired.
  const ins = input.txns.filter((t) => !t.transferGroupId && byId.get(t.accountId) && isCard(byId.get(t.accountId)!) && t.amountMinor < 0n && (t.type === 'transfer' || t.type === 'debt_payment' || t.type === 'refund'));

  const used = new Set<string>();
  const pairs: { fromId: string; toId: string }[] = [];
  const inTransit: InTransit[] = [];
  for (const out of outs) {
    const amount = abs(out.amountMinor);
    const hint = out.paysAccountId ?? guessCard(out.description, cards);
    const candidates = ins
      .filter((i) => !used.has(i.id) && abs(i.amountMinor) === amount)
      .filter((i) => { const d = days(i.postedDate, out.postedDate); return d >= -PAIR_WINDOW.before && d <= PAIR_WINDOW.after; })
      .filter((i) => !out.paysAccountId || i.accountId === out.paysAccountId)
      .sort((a, b) => Number(b.accountId === hint) - Number(a.accountId === hint) || Math.abs(days(a.postedDate, out.postedDate)) - Math.abs(days(b.postedDate, out.postedDate)));
    const hit = candidates[0];
    if (hit) { used.add(hit.id); pairs.push({ fromId: out.id, toId: hit.id }); continue; }
    const age = days(input.today, out.postedDate);
    if (age < 0) continue; // scheduled for later: not money that has moved
    inTransit.push({
      txnId: out.id, fromAccountId: out.accountId, cardAccountId: hint, amountMinor: amount, date: out.postedDate,
      state: hint && age <= ON_ITS_WAY_DAYS ? 'on-its-way' : 'needs-match',
    });
  }
  return { pairs, inTransit };
}

/**
 * Per card: what's on its way to it. Taken off what's owed when working out what's
 * available to spend (the money has already left chequing), never off the balance
 * the bank reports. Only payments tied to a card count; an unknown card counts for none.
 */
export function inTransitByCard(r: Reconciliation): Map<string, bigint> {
  const m = new Map<string, bigint>();
  for (const t of r.inTransit) if (t.cardAccountId) m.set(t.cardAccountId, (m.get(t.cardAccountId) ?? 0n) + t.amountMinor);
  return m;
}

/**
 * The three card numbers that are easy to mix up:
 * - owed now: the current balance (the bank's), purchases since the statement included;
 * - statement balance: what the last statement said;
 * - still due: the statement balance less what's been paid since it was issued
 *   (payments received on the card, and ones on their way), never below zero.
 */
export function cardFigures(input: {
  owedMinor: bigint; statementMinor: bigint | null; statementDate: IsoDate | null; dueDate: IsoDate | null; minimumMinor: bigint | null;
  paidSinceStatementMinor: bigint; onItsWayMinor: bigint;
}) {
  const afterPayments = input.owedMinor - input.onItsWayMinor;
  const due = input.statementMinor === null ? null : input.statementMinor - input.paidSinceStatementMinor - input.onItsWayMinor;
  return {
    owedMinor: input.owedMinor,
    onItsWayMinor: input.onItsWayMinor,
    owedAfterPaymentsMinor: afterPayments < 0n ? 0n : afterPayments,
    statementMinor: input.statementMinor,
    stillDueMinor: due === null ? null : due < 0n ? 0n : due,
    dueDate: input.dueDate,
    minimumMinor: input.minimumMinor,
  };
}
