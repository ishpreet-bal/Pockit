import { describe, expect, it } from 'vitest';
import { accountType, balanceMinor, categorySlug, signedMinor, textType, txType } from './map';

describe('Plaid → Pockit', () => {
  it('maps account types', () => {
    expect(accountType({ type: 'depository', subtype: 'checking' })).toBe('chequing');
    expect(accountType({ type: 'depository', subtype: 'savings' })).toBe('savings');
    expect(accountType({ type: 'credit', subtype: 'credit card' })).toBe('credit_card');
    expect(accountType({ type: 'loan', subtype: 'mortgage' })).toBe('mortgage');
  });

  it('a $12.50 coffee lowers chequing but raises what’s owed on a card', () => {
    const coffee = { amount: 12.5, personal_finance_category: { primary: 'FOOD_AND_DRINK', detailed: 'FOOD_AND_DRINK_COFFEE' } };
    expect(signedMinor(coffee, 'chequing')).toBe(-1250n);
    expect(signedMinor(coffee, 'credit_card')).toBe(1250n);
    expect(txType(coffee, 'chequing')).toBe('expense');
    expect(categorySlug(coffee)).toBe('coffee');
  });

  it('pay is income; a card refund is a refund; transfers never count as spending', () => {
    expect(txType({ amount: -2100, personal_finance_category: { primary: 'INCOME', detailed: 'INCOME_WAGES' } }, 'chequing')).toBe('income');
    expect(txType({ amount: -40, personal_finance_category: { primary: 'GENERAL_MERCHANDISE', detailed: 'X' } }, 'credit_card')).toBe('refund');
    expect(txType({ amount: 500, personal_finance_category: { primary: 'TRANSFER_OUT', detailed: 'X' } }, 'chequing')).toBe('transfer');
    expect(txType({ amount: 300, personal_finance_category: { primary: 'LOAN_PAYMENTS', detailed: 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT' } }, 'chequing')).toBe('debt_payment');
    expect(txType({ amount: -300, personal_finance_category: { primary: 'LOAN_PAYMENTS', detailed: 'X' } }, 'credit_card')).toBe('transfer');
  });

  it('falls back from detailed to broad categories', () => {
    expect(categorySlug({ personal_finance_category: { primary: 'TRAVEL', detailed: 'TRAVEL_FLIGHTS' } })).toBe('travel');
    expect(categorySlug({ personal_finance_category: null })).toBeNull();
  });
});

describe('bank token sealing', () => {
  it('round-trips and is not readable at rest', async () => {
    process.env.AUTH_SECRET = 'x'.repeat(40);
    const { sealToken, openToken } = await import('./plaid');
    const ws = '11111111-1111-4111-8111-111111111111';
    const sealed = sealToken('access-sandbox-123', ws);
    expect(sealed).not.toContain('access-sandbox');
    expect(sealed.startsWith('v2.')).toBe(true);
    expect(openToken(sealed, ws)).toBe('access-sandbox-123');
    // Change one character for certain (choosing by that character, not its
    // neighbour: otherwise about 1 run in 64 "tampered" nothing and the test failed).
    const flip = sealed.at(-2) === 'A' ? 'B' : 'A';
    const tampered = sealed.slice(0, -2) + flip + sealed.slice(-1);
    expect(tampered).not.toBe(sealed);
    expect(() => openToken(tampered, ws)).toThrow();
  });

  it('a token copied onto another space will not open', async () => {
    process.env.AUTH_SECRET = 'x'.repeat(40);
    const { sealToken, openToken, TokenUnreadable } = await import('./plaid');
    const sealed = sealToken('access-sandbox-123', '11111111-1111-4111-8111-111111111111');
    expect(() => openToken(sealed, '22222222-2222-4222-8222-222222222222')).toThrow(TokenUnreadable);
  });

  it('a dedicated BANK_TOKEN_KEY is used, and older tokens still open', async () => {
    process.env.AUTH_SECRET = 'x'.repeat(40);
    const { sealToken, openToken } = await import('./plaid');
    const ws = '11111111-1111-4111-8111-111111111111';
    const before = sealToken('old', ws);
    process.env.BANK_TOKEN_KEY = 'k'.repeat(40);
    const after = sealToken('new', ws);
    expect(openToken(before, ws)).toBe('old');
    expect(openToken(after, ws)).toBe('new');
    process.env.AUTH_SECRET = 'y'.repeat(40); // rotating AUTH_SECRET no longer disconnects banks
    expect(openToken(after, ws)).toBe('new');
    expect(() => openToken(before, ws)).toThrow();
    delete process.env.BANK_TOKEN_KEY;
  });
});

describe('what the bank\'s own wording says', () => {
  const misc = { primary: 'GENERAL_SERVICES', detailed: 'GENERAL_SERVICES_OTHER_GENERAL_SERVICES' };
  it('a card payment is never spending, on either side', () => {
    expect(txType({ amount: -642, name: 'PAYMENT - THANK YOU', personal_finance_category: misc }, 'credit_card')).toBe('transfer');
    expect(txType({ amount: -642, name: 'PAIEMENT - MERCI', personal_finance_category: misc }, 'credit_card')).toBe('transfer');
    expect(txType({ amount: 642, name: 'AMEX BILL PYMT', personal_finance_category: misc }, 'chequing')).toBe('debt_payment');
    expect(txType({ amount: 300, name: 'CIBC VISA PAYMENT', personal_finance_category: misc }, 'chequing')).toBe('debt_payment');
    expect(txType({ amount: 300, name: 'TD VISA PREAUTH PYMT', personal_finance_category: misc }, 'chequing')).toBe('debt_payment');
  });
  it('a refund on a card is still a refund', () => {
    expect(txType({ amount: -40, name: 'AMAZON.CA REFUND', personal_finance_category: misc }, 'credit_card')).toBe('refund');
  });
  it('moving money between your own accounts is a transfer', () => {
    expect(txType({ amount: 200, name: 'TFR-TO 6123456', personal_finance_category: misc }, 'chequing')).toBe('transfer');
    expect(txType({ amount: 200, name: 'Online Banking transfer to savings', personal_finance_category: misc }, 'chequing')).toBe('transfer');
  });
  it('an e-Transfer you send is money gone, even if the bank calls it a transfer', () => {
    expect(txType({ amount: 1450, name: 'SEND E-TFR ***Jx2 E-TRANSFER', personal_finance_category: { primary: 'TRANSFER_OUT', detailed: 'TRANSFER_OUT_ACCOUNT_TRANSFER' } }, 'chequing')).toBe('expense');
    // Money sent TO you could be a friend paying back: not income, Plaid's call stands.
    expect(textType('E-TRANSFER RECEIVED Sam', 'chequing', false)).toBeNull();
  });
  it('a fee charged to a card is spending, even filed under loan payments; the instalment it plans is not', () => {
    const loan = { primary: 'LOAN_PAYMENTS', detailed: 'LOAN_PAYMENTS_OTHER_PAYMENT' };
    expect(txType({ amount: 12.99, name: 'Membership Fee Installment', personal_finance_category: loan }, 'credit_card')).toBe('expense');
    expect(txType({ amount: 2.58, name: 'Monthly Installment Fee', personal_finance_category: loan }, 'credit_card')).toBe('expense');
    expect(txType({ amount: 120, name: 'ANNUAL FEE', personal_finance_category: loan }, 'credit_card')).toBe('expense');
    expect(txType({ amount: 3.5, name: 'FRAIS MENSUELS', personal_finance_category: loan }, 'credit_card')).toBe('expense');
    // Repaying a purchase already counted: still not spending.
    expect(txType({ amount: 41.66, name: 'PLAN IT INSTALLMENT', personal_finance_category: loan }, 'credit_card')).toBe('transfer');
    // A payment onto the card is still a payment, whatever its wording.
    expect(txType({ amount: -100, name: 'PAYMENT - THANK YOU', personal_finance_category: loan }, 'credit_card')).toBe('transfer');
  });
  it('an ordinary purchase is left to Plaid', () => {
    expect(textType('TIM HORTONS #1234', 'chequing', true)).toBeNull();
    expect(textType('VISA DEBIT PURCHASE LOBLAWS', 'chequing', true)).toBeNull();
  });
});


describe('card balances count pending purchases', () => {
  const card = (balances: { current: number | null; available?: number | null; limit?: number | null }) => ({ account_id: 'c', name: 'Amex', type: 'credit', subtype: 'credit card', balances });
  it('adds what the limit says is pending beyond the posted balance', () => {
    // $5,000 limit, $777 posted, $4,100 available: $123 is pending and lands on the next bill.
    expect(balanceMinor(card({ current: 777, available: 4100, limit: 5000 }), 'credit_card')).toBe(90000n);
  });
  it('is just the current balance when the bank gives no limit or available', () => {
    expect(balanceMinor(card({ current: 642.55, available: 4357.45 }), 'credit_card')).toBe(64255n);
    expect(balanceMinor(card({ current: 642.55, limit: 5000 }), 'credit_card')).toBe(64255n);
  });
  it('never subtracts, and ignores numbers that make no sense', () => {
    expect(balanceMinor(card({ current: 500, available: 4600, limit: 5000 }), 'credit_card')).toBe(50000n);
    expect(balanceMinor(card({ current: 500, available: -9000, limit: 5000 }), 'credit_card')).toBe(50000n);
  });
  it('leaves bank accounts alone', () => {
    expect(balanceMinor({ account_id: 'a', name: 'Chq', type: 'depository', subtype: 'checking', balances: { current: 2840.17, available: 2790.17 } }, 'chequing')).toBe(284017n);
  });
});

describe('card payments out of chequing, in the wording Canadian banks use', () => {
  it('are card payments, never purchases', async () => {
    const { txType } = await import('./map');
    for (const name of ['PAYMENT CIBC VISA', 'Internet Banking BILL PAY AMEX', 'TD VISA PYMT', 'MBNA MASTERCARD PMT']) {
      expect(txType({ amount: 1200, name, personal_finance_category: { primary: 'GENERAL_SERVICES', detailed: '' } }, 'chequing'), name).toBe('debt_payment');
    }
    expect(txType({ amount: 42, name: 'VISA DEBIT PURCHASE LOBLAWS', personal_finance_category: { primary: 'FOOD_AND_DRINK', detailed: '' } }, 'chequing')).toBe('expense');
  });
});
