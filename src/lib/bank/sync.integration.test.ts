import { describe, expect, it } from 'vitest';
// Runs only against a local database, with a test user and workspace:
//   DB_IT=1 IT_USER=<uuid> IT_WORKSPACE=<uuid> npx vitest run src/lib/bank/sync.integration.test.ts
const run = process.env.DB_IT === '1' && process.env.IT_USER && process.env.IT_WORKSPACE ? describe : describe.skip;

run('bank sync against a real database', () => {
  it('creates accounts, adds posted transactions once, applies changes and removals', async () => {
    const { applySync } = await import('./sync');
    const { withUser } = await import('@/lib/db/client');
    const { bankConnections, transactions, accounts } = await import('@/lib/db/schema');
    const { eq, and, isNull } = await import('drizzle-orm');
    const ctx = { userId: process.env.IT_USER!, workspaceId: process.env.IT_WORKSPACE!, currency: 'CAD' };
    const conn = (await withUser(ctx.userId, (tx) => tx.insert(bankConnections).values({ workspaceId: ctx.workspaceId, itemId: 'item-' + Date.now(), accessTokenEnc: 'v1.x.y.z', institutionName: 'Test Bank' }).returning({ id: bankConnections.id })))[0]!;
    const accts = [
      { account_id: 'chq', name: 'Chequing', mask: '1234', type: 'depository', subtype: 'checking', balances: { current: 1500.25, iso_currency_code: 'CAD' } },
      { account_id: 'cc', name: 'Visa', mask: '9876', type: 'credit', subtype: 'credit card', balances: { current: 320, iso_currency_code: 'CAD' } },
    ];
    const t = (id: string, account_id: string, amount: number, extra = {}) => ({ transaction_id: id, account_id, amount, date: '2026-10-03', name: 'TIM HORTONS #123', merchant_name: 'Tim Hortons', pending: false, personal_finance_category: { primary: 'FOOD_AND_DRINK', detailed: 'FOOD_AND_DRINK_COFFEE' }, ...extra });
    const first = await applySync(ctx, conn.id, 'Test Bank', accts, { added: [t('a', 'chq', 4.85), t('b', 'cc', 60), t('p', 'chq', 9, { pending: true }), t('pay', 'chq', -2100, { personal_finance_category: { primary: 'INCOME', detailed: 'INCOME_WAGES' } })], modified: [], removed: [] });
    expect(first).toEqual({ accounts: 2, added: 3, updated: 0, removed: 0 });
    const again = await applySync(ctx, conn.id, 'Test Bank', accts, { added: [t('a', 'chq', 4.85)], modified: [t('b', 'cc', 65)], removed: [{ transaction_id: 'pay' }] });
    expect(again).toEqual({ accounts: 2, added: 0, updated: 1, removed: 1 });
    const rows = await withUser(ctx.userId, (tx) => tx.select({ e: transactions.externalId, amt: transactions.amountMinor, type: transactions.type, del: transactions.deletedAt }).from(transactions).where(eq(transactions.workspaceId, ctx.workspaceId)));
    const by = Object.fromEntries(rows.filter((r) => r.e).map((r) => [r.e, r]));
    expect(by.a!.amt).toBe(-485n);          // coffee lowers chequing
    expect(by.b!.amt).toBe(6500n);          // card purchase raises what's owed, after the bank's correction
    expect(by.pay!.type).toBe('income');
    expect(by.pay!.del).not.toBeNull();     // removed by the bank → hidden
    expect(by.p).toBeUndefined();           // pending never stored
    const acc = await withUser(ctx.userId, (tx) => tx.select({ name: accounts.name, type: accounts.type, nb: accounts.normalBalance, bal: accounts.openingBalanceMinor }).from(accounts).where(and(eq(accounts.workspaceId, ctx.workspaceId), eq(accounts.externalProvider, 'plaid:' + conn.id))));
    expect(acc.find((a) => a.type === 'credit_card')).toMatchObject({ name: 'Test Bank Visa', nb: 'credit', bal: 32000n });
    expect(acc.find((a) => a.type === 'chequing')!.bal).toBe(150025n);
    void isNull;
  });

  it('a card paid from chequing: on its way until the card side posts, then one transfer', async () => {
    const { applySync } = await import('./sync');
    const { withUser } = await import('@/lib/db/client');
    const { bankConnections, transactions } = await import('@/lib/db/schema');
    const { eq, and, inArray } = await import('drizzle-orm');
    const { WorkspaceRepo } = await import('@/lib/data/repository');
    const { computePosition } = await import('@/lib/finance/position');
    const ctx = { userId: process.env.IT_USER!, workspaceId: process.env.IT_WORKSPACE!, currency: 'CAD' };
    const today = new Date().toISOString().slice(0, 10);
    const conn = (await withUser(ctx.userId, (tx) => tx.insert(bankConnections).values({ workspaceId: ctx.workspaceId, itemId: 'item-pay-' + Date.now(), accessTokenEnc: 'v1.x.y.z', institutionName: 'CIBC' }).returning({ id: bankConnections.id })))[0]!;
    const accts = (chq: number, owed: number) => [
      { account_id: 'chq2', name: 'Chequing', mask: '1111', type: 'depository', subtype: 'checking', balances: { current: chq, iso_currency_code: 'CAD' } },
      { account_id: 'visa2', name: 'Dividend Visa', mask: '2222', type: 'credit', subtype: 'credit card', balances: { current: owed, iso_currency_code: 'CAD' } },
    ];
    const t = (id: string, account_id: string, amount: number, name: string, primary: string, pending = false) => ({ transaction_id: id + Date.now(), account_id, amount, date: today, name, merchant_name: null, pending, personal_finance_category: { primary, detailed: primary } });
    const position = async () => {
      const repo = new WorkspaceRepo(ctx.userId, ctx.workspaceId, 'CAD');
      const [accounts, txns, categories] = await Promise.all([repo.listAccounts(), repo.listTransactions(), repo.listCategories()]);
      const mine = accounts.filter((a) => a.name.startsWith('CIBC'));
      return computePosition({ txns, accounts: mine, categories, series: [], today, currency: 'CAD' });
    };

    // 1. Payment pending at the bank: never stored; chequing and card as the banks say.
    await applySync(ctx, conn.id, 'CIBC', accts(3000, 1200), { added: [t('pend', 'chq2', 1200, 'PAYMENT CIBC VISA', 'GENERAL_SERVICES', true)], modified: [], removed: [] });
    let p = await position();
    expect(p.cardPayments).toEqual([]);

    // 2. Posted in chequing (the bank's balance moved); the card still says $1,200.
    const out = t('out', 'chq2', 1200, 'PAYMENT CIBC VISA', 'GENERAL_SERVICES');
    await applySync(ctx, conn.id, 'CIBC', accts(1800, 1200), { added: [out], modified: [], removed: [] });
    p = await position();
    const card = p.cashParts.find((x) => x.role === 'card')!;
    expect(card.bankMinor).toBe(120000n);      // the bank's figure is kept, not marked paid
    expect(card.onItsWayMinor).toBe(120000n);
    expect(card.minor).toBe(0n);               // and not taken off twice
    expect(p.cardPayments[0]).toMatchObject({ state: 'on-its-way', amountMinor: 120000n });
    const outRow = (await withUser(ctx.userId, (tx) => tx.select({ type: transactions.type }).from(transactions).where(and(eq(transactions.workspaceId, ctx.workspaceId), eq(transactions.externalId, out.transaction_id)))))[0]!;
    expect(outRow.type).toBe('debt_payment');  // a card payment, not a purchase

    // 3. The card side posts: both sides are tied together, nothing on its way.
    const into = t('in', 'visa2', -1200, 'PAYMENT - THANK YOU', 'LOAN_PAYMENTS');
    await applySync(ctx, conn.id, 'CIBC', accts(1800, 0), { added: [into], modified: [], removed: [] });
    p = await position();
    expect(p.cardPayments).toEqual([]);
    expect(p.cashParts.find((x) => x.role === 'card')!.minor).toBe(0n);
    const legs = await withUser(ctx.userId, (tx) => tx.select({ g: transactions.transferGroupId, type: transactions.type }).from(transactions).where(and(eq(transactions.workspaceId, ctx.workspaceId), inArray(transactions.externalId, [out.transaction_id, into.transaction_id]))));
    expect(legs).toHaveLength(2);
    expect(legs[0]!.g).toBeTruthy();
    expect(legs[0]!.g).toBe(legs[1]!.g);
  });
});
