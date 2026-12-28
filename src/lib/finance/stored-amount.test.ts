import { describe, expect, it } from 'vitest';
import { storedAmount } from './stored-amount';

describe('storedAmount', () => {
  it('signs new purchases and income in the account’s own direction', () => {
    expect(storedAmount('expense', 500n, 'debit')).toBe(-500n);
    expect(storedAmount('expense', 500n, 'credit')).toBe(500n);
    expect(storedAmount('income', 500n, 'debit')).toBe(500n);
    expect(storedAmount('refund', 500n, 'credit')).toBe(-500n);
    expect(storedAmount('transfer', 500n, 'debit')).toBe(-500n);
  });

  it('keeps a transfer that came in coming in when its amount is edited', () => {
    expect(storedAmount('transfer', 600n, 'debit', { amountMinor: 500n, normalBalance: 'debit' })).toBe(600n);
    expect(storedAmount('transfer', 600n, 'debit', { amountMinor: -500n, normalBalance: 'debit' })).toBe(-600n);
  });

  it('keeps a card payment paying the card down', () => {
    expect(storedAmount('transfer', 600n, 'credit', { amountMinor: -500n, normalBalance: 'credit' })).toBe(-600n);
  });

  it('keeps the direction of the money when a transfer moves to the other kind of account', () => {
    // Into chequing, re-filed as into the card: still in, which on a card is negative.
    expect(storedAmount('transfer', 500n, 'credit', { amountMinor: 500n, normalBalance: 'debit' })).toBe(-500n);
  });

  it('follows the type, not the past, once it says which way', () => {
    expect(storedAmount('expense', 500n, 'debit', { amountMinor: 500n, normalBalance: 'debit' })).toBe(-500n);
    expect(storedAmount('income', 500n, 'debit', { amountMinor: -500n, normalBalance: 'debit' })).toBe(500n);
  });
});
