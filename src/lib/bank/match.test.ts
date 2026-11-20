import { describe, expect, it } from 'vitest';
import { assessAccount, matchTransactions, sameInstitution, type MatchAccount, type MatchTxn } from './match';

let n = 0;
const t = (date: string, amount: number, description: string, over: Partial<MatchTxn> = {}): MatchTxn =>
  ({ id: `t${++n}`, date, amountMinor: BigInt(amount), currency: 'CAD', description, merchantName: null, ...over });
const acct = (over: Partial<MatchAccount>): MatchAccount => ({
  id: `a${++n}`, name: 'Cobalt Card', type: 'credit_card', currency: 'CAD', institution: 'American Express (Canada)', mask: '1008',
  connected: false, isActive: true, txns: [], ...over,
});
const day = (d: number) => new Date(Date.UTC(2026, 9, 1) + d * 86_400_000).toISOString().slice(0, 10);

/** Two months of card life. */
const history = () => [
  t(day(0), 1299, 'MEMBERSHIP FEE INSTALLMENT'), t(day(2), 485, 'TIM HORTONS #4412'), t(day(2), 485, 'TIM HORTONS #4412'),
  t(day(5), 13248, 'LOBLAWS #1032'), t(day(9), 5810, 'SHELL C04021'), t(day(14), 2790, 'CLAUDE.AI SUBSCRIPTION'),
  t(day(20), 8999, 'AMAZON.CA*2K4LM'), t(day(31), 1299, 'MEMBERSHIP FEE INSTALLMENT'), t(day(33), 625, 'TIM HORTONS #4412'),
  t(day(40), 6592, "NOFRILLS JOE'S #3021"), t(day(44), 2790, 'CLAUDE.AI SUBSCRIPTION'), t(day(50), 4260, 'LCBO/RAO #217'),
];
/** The same purchases as the bank sends them again: new ids, dates a day off sometimes. */
const resent = (xs: MatchTxn[]) => xs.map((x, i) => ({ ...x, id: `re${++n}`, date: i % 4 === 1 ? day(Number(new Date(x.date).getTime() - Date.UTC(2026, 9, 1)) / 86_400_000 + 1) : x.date }));

describe('matching transactions one to one', () => {
  it('identical transactions imported twice pair up, every one', () => {
    const old = history();
    const { pairs, unmatched } = matchTransactions(resent(old), old);
    expect(pairs).toHaveLength(old.length);
    expect(unmatched).toHaveLength(0);
    expect(new Set(pairs.map((p) => p.existingId)).size).toBe(old.length);
  });

  it('two real identical coffees stay two; a third new one stays new', () => {
    const old = [t(day(2), 485, 'TIM HORTONS #4412'), t(day(2), 485, 'TIM HORTONS #4412')];
    const incoming = [t(day(2), 485, 'TIM HORTONS #4412'), t(day(2), 485, 'TIM HORTONS #4412'), t(day(2), 485, 'TIM HORTONS #4412')];
    const { pairs, unmatched } = matchTransactions(incoming, old);
    expect(pairs).toHaveLength(2);
    expect(unmatched).toHaveLength(1);
  });

  it('same shop and amount on different weeks is not a duplicate', () => {
    const { pairs } = matchTransactions([t(day(30), 485, 'TIM HORTONS #4412')], [t(day(2), 485, 'TIM HORTONS #4412')]);
    expect(pairs).toHaveLength(0);
  });

  it('a different amount is never the same transaction, even a cent off', () => {
    expect(matchTransactions([t(day(2), 486, 'TIM HORTONS')], [t(day(2), 485, 'TIM HORTONS')]).pairs).toHaveLength(0);
  });

  it('money in and money out of the same size never pair', () => {
    expect(matchTransactions([t(day(2), -2499, 'AMAZON REFUND')], [t(day(2), 2499, 'AMAZON REFUND')]).pairs).toHaveLength(0);
  });

  it('a close call is flagged as unsure, never certain', () => {
    // Same amount, four days apart, wording changed completely: worth asking, not merging.
    const { pairs } = matchTransactions([t(day(6), 5000, 'POS PURCHASE 88213')], [t(day(2), 5000, 'SQ *BLACKBIRD BAKING')]);
    expect(pairs.map((p) => p.confidence)).toEqual(['unsure']);
    const near = matchTransactions([t(day(4), 5000, 'BLACKBIRD BAKING CO')], [t(day(2), 5000, 'SQ *BLACKBIRD BAKING')]);
    expect(near.pairs[0]?.confidence).toMatch(/likely|unsure/);
  });

  it('works without any bank ids at all', () => {
    const typed = [t(day(5), 13248, 'Loblaws groceries')];
    const { pairs } = matchTransactions([t(day(5), 13248, 'LOBLAWS #1032', { merchantName: 'Loblaws' })], typed);
    expect(pairs).toHaveLength(1);
  });
});

describe('is this account one Pockit already has?', () => {
  it('the same card reconnected after being disconnected: reconnect, its history matched', () => {
    const before = acct({ txns: history() });
    const again = acct({ connected: true, txns: resent(before.txns) });
    const [a] = assessAccount(again, [before]);
    expect(a).toMatchObject({ existingAccountId: before.id, kind: 'reconnect' });
    expect(a!.stats.certain + a!.stats.likely).toBe(before.txns.length);
    expect(a!.reasons.join(' ')).toMatch(/Same last four digits/);
  });

  it('a lost card replaced with a new number, sharing the old history: replacement', () => {
    const lost = acct({ mask: '1008', txns: history() });
    const replacement = acct({ mask: '2214', connected: true, txns: [...resent(lost.txns.slice(6)), t(day(55), 1500, 'UBER* TRIP')] });
    const [a] = assessAccount(replacement, [lost]);
    expect(a).toMatchObject({ kind: 'replacement' });
    expect(a!.reasons.join(' ')).toMatch(/Different card number/);
  });

  it('a replacement with no shared history, starting as the old card stopped: still asked', () => {
    const lost = acct({ mask: '1008', isActive: false, txns: history().slice(0, 8) }); // last used day 31
    const replacement = acct({ mask: '2214', connected: true, txns: [t(day(36), 2790, 'CLAUDE.AI SUBSCRIPTION'), t(day(40), 4100, 'COSTCO')] });
    const [a] = assessAccount(replacement, [lost]);
    expect(a?.kind).toBe('replacement');
    expect(a!.reasons.join(' ')).toMatch(/stopped 5 days before/);
  });

  it('a genuinely new card at the same bank, while the old one is still in use: not asked', () => {
    const inUse = acct({ mask: '1008', connected: true, name: 'Cobalt Card', txns: [...history(), t(day(60), 900, 'STARBUCKS'), t(day(62), 1200, 'PRESTO')] });
    const brandNew = acct({ mask: '7777', connected: true, name: 'Aeroplan Reserve', txns: [t(day(58), 5000, 'AIR CANADA'), t(day(61), 1500, 'UBER')] });
    expect(assessAccount(brandNew, [inUse])).toEqual([]);
  });

  it('a different bank, a different kind of account or currency is never matched', () => {
    const old = acct({ txns: history() });
    expect(assessAccount(acct({ institution: 'CIBC', txns: resent(old.txns) }), [old])).toEqual([]);
    expect(assessAccount(acct({ type: 'chequing', txns: resent(old.txns) }), [old])).toEqual([]);
    expect(assessAccount(acct({ currency: 'USD', txns: resent(old.txns) }), [old])).toEqual([]);
  });

  it('history typed in or imported by hand (no bank name) is matched by its transactions alone', () => {
    const typed = acct({ institution: null, mask: null, name: 'My Amex', connected: false, txns: history() });
    const [a] = assessAccount(acct({ connected: true, txns: resent(typed.txns) }), [typed]);
    expect(a?.kind).toBe('reconnect');
  });

  it('the same bank connected twice at once: overlap', () => {
    const first = acct({ connected: true, mask: null, txns: history() });
    const second = acct({ connected: true, mask: null, txns: resent(first.txns) });
    expect(assessAccount(second, [first])[0]?.kind).toBe('overlap');
  });

  it('a few coincidences are not enough', () => {
    const old = acct({ connected: true, mask: '1008', name: 'Cobalt Card', txns: history() });
    const other = acct({ connected: true, mask: '9999', name: 'Platinum', txns: [t(day(14), 2790, 'CLAUDE.AI SUBSCRIPTION'), ...Array.from({ length: 20 }, (_, i) => t(day(i * 2 + 1), 1000 + i, `SHOP ${i}`))] });
    expect(assessAccount(other, [old])).toEqual([]);
  });

  it('knows a bank by its different names', () => {
    expect(sameInstitution('American Express (Canada)', 'American Express')).toBe(true);
    expect(sameInstitution('Canadian Imperial Bank of Commerce', 'CIBC')).toBe(true);
    expect(sameInstitution('TD', 'RBC')).toBe(false);
  });
});
