import { describe, expect, it } from 'vitest';
import { cardFigures, inTransitByCard, looksLikeCardPayment, reconcileCardPayments, type ReconAccount, type ReconTxn } from './reconcile';

const chq: ReconAccount = { id: 'chq', name: 'CIBC Chequing', type: 'chequing', normalBalance: 'debit' };
const visa: ReconAccount = { id: 'visa', name: 'CIBC Dividend Visa', type: 'credit_card', normalBalance: 'credit' };
const amex: ReconAccount = { id: 'amex', name: 'American Express Cobalt', type: 'credit_card', normalBalance: 'credit' };
let n = 0;
const tx = (p: Partial<ReconTxn> & Pick<ReconTxn, 'accountId' | 'postedDate' | 'amountMinor'>): ReconTxn => ({ id: `t${++n}`, description: '', type: 'transfer', transferGroupId: null, ...p });

describe('card payment wording', () => {
  it('recognises the ways a chequing account says it paid a card', () => {
    for (const d of ['PAYMENT CIBC VISA', 'Internet Banking BILL PAY AMEX', 'MBNA MASTERCARD PMT', 'Credit card payment', 'TD VISA PYMT']) expect(looksLikeCardPayment(d), d).toBe(true);
    for (const d of ['VISA DEBIT PURCHASE LOBLAWS', 'Netflix', 'E-TRANSFER Sam', 'Rent payment']) expect(looksLikeCardPayment(d), d).toBe(false);
  });
});

describe('reconciling a $1,200 card payment', () => {
  const out = () => tx({ accountId: 'chq', postedDate: '2026-11-18', amountMinor: -120000n, description: 'PAYMENT CIBC VISA', type: 'debt_payment' });

  it('pairs the chequing side with the card side: one transfer, no expense', () => {
    const o = out();
    const i = tx({ accountId: 'visa', postedDate: '2026-11-19', amountMinor: -120000n, description: 'PAYMENT - THANK YOU' });
    const r = reconcileCardPayments({ accounts: [chq, visa], txns: [o, i], today: '2026-11-19' });
    expect(r.pairs).toEqual([{ fromId: o.id, toId: i.id }]);
    expect(r.inTransit).toEqual([]);
  });

  it('card side not there yet: on its way to the Visa, and not counted twice', () => {
    const o = out();
    const r = reconcileCardPayments({ accounts: [chq, visa], txns: [o], today: '2026-11-19' });
    expect(r.inTransit).toEqual([{ txnId: o.id, fromAccountId: 'chq', cardAccountId: 'visa', amountMinor: 120000n, date: '2026-11-18', state: 'on-its-way' }]);
    expect(inTransitByCard(r).get('visa')).toBe(120000n);
  });

  it('the worked example: $3,000 → $1,800 in chequing, $1,200 → $0 owed', () => {
    const r = reconcileCardPayments({ accounts: [chq, visa], txns: [out()], today: '2026-11-19' });
    const f = cardFigures({ owedMinor: 120000n, statementMinor: 120000n, statementDate: '2026-11-05', dueDate: '2026-11-28', minimumMinor: 1000n, paidSinceStatementMinor: 0n, onItsWayMinor: inTransitByCard(r).get('visa')! });
    expect(f.owedMinor).toBe(120000n); // what the bank says, not marked paid early
    expect(f.onItsWayMinor).toBe(120000n);
    expect(f.owedAfterPaymentsMinor).toBe(0n);
    expect(f.stillDueMinor).toBe(0n);
  });

  it('still unmatched after ten days: needs a match', () => {
    const r = reconcileCardPayments({ accounts: [chq, visa], txns: [out()], today: '2026-12-01' });
    expect(r.inTransit[0]!.state).toBe('needs-match');
  });

  it('two cards: the wording picks the card, and it pairs with that card only', () => {
    const o = tx({ accountId: 'chq', postedDate: '2026-11-18', amountMinor: -50000n, description: 'BILL PAY AMEX', type: 'debt_payment' });
    const onVisa = tx({ accountId: 'visa', postedDate: '2026-11-18', amountMinor: -50000n });
    const onAmex = tx({ accountId: 'amex', postedDate: '2026-11-19', amountMinor: -50000n });
    const r = reconcileCardPayments({ accounts: [chq, visa, amex], txns: [o, onVisa, onAmex], today: '2026-11-20' });
    expect(r.pairs).toEqual([{ fromId: o.id, toId: onAmex.id }]);
  });

  it('two cards and no clue: it can\'t say which, so it asks', () => {
    const o = tx({ accountId: 'chq', postedDate: '2026-11-18', amountMinor: -50000n, description: 'Credit card payment', type: 'debt_payment' });
    const r = reconcileCardPayments({ accounts: [chq, visa, amex], txns: [o], today: '2026-11-19' });
    expect(r.inTransit[0]).toMatchObject({ cardAccountId: null, state: 'needs-match' });
    expect(inTransitByCard(r).size).toBe(0); // an unknown card changes nothing
  });

  it('the person said which card: that card, even with no brand in the wording', () => {
    const o = tx({ accountId: 'chq', postedDate: '2026-11-18', amountMinor: -50000n, description: 'ONLINE PAYMENT 1234', type: 'transfer', paysAccountId: 'amex' });
    const r = reconcileCardPayments({ accounts: [chq, visa, amex], txns: [o], today: '2026-11-19' });
    expect(r.inTransit[0]).toMatchObject({ cardAccountId: 'amex', state: 'on-its-way' });
  });

  it('“not a card payment” is respected, and amounts must match exactly', () => {
    const o = tx({ accountId: 'chq', postedDate: '2026-11-18', amountMinor: -120000n, description: 'PAYMENT CIBC VISA', notCardPayment: true });
    const near = tx({ accountId: 'chq', postedDate: '2026-11-18', amountMinor: -120000n, description: 'PAYMENT CIBC VISA', type: 'debt_payment' });
    const off = tx({ accountId: 'visa', postedDate: '2026-11-19', amountMinor: -119900n });
    const r = reconcileCardPayments({ accounts: [chq, visa], txns: [o, near, off], today: '2026-11-19' });
    expect(r.pairs).toEqual([]);
    expect(r.inTransit.map((t) => t.txnId)).toEqual([near.id]);
  });

  it('already paired transfers, and money between chequing and savings, are left alone', () => {
    const paired = tx({ accountId: 'chq', postedDate: '2026-11-18', amountMinor: -120000n, description: 'PAYMENT CIBC VISA', transferGroupId: 'g' });
    const toSavings = tx({ accountId: 'chq', postedDate: '2026-11-18', amountMinor: -30000n, description: 'Transfer to savings' });
    const r = reconcileCardPayments({ accounts: [chq, visa], txns: [paired, toSavings], today: '2026-11-19' });
    expect(r).toEqual({ pairs: [], inTransit: [] });
  });

  it('a payment dated in the future is not money that has moved', () => {
    const later = tx({ accountId: 'chq', postedDate: '2026-11-25', amountMinor: -120000n, description: 'PAYMENT CIBC VISA', type: 'debt_payment' });
    expect(reconcileCardPayments({ accounts: [chq, visa], txns: [later], today: '2026-11-19' }).inTransit).toEqual([]);
  });

  it('what\'s still due takes off payments made since the statement', () => {
    const f = cardFigures({ owedMinor: 90000n, statementMinor: 60000n, statementDate: '2026-11-05', dueDate: '2026-11-28', minimumMinor: 1000n, paidSinceStatementMinor: 20000n, onItsWayMinor: 0n });
    expect(f.stillDueMinor).toBe(40000n);
    expect(f.owedAfterPaymentsMinor).toBe(90000n);
  });
});
