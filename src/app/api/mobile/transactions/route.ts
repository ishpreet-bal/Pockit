import { NextResponse } from 'next/server';
import { isRealDate } from '@/lib/http/ids';
import { requireAuthApi } from '@/lib/auth/api';
import { WorkspaceRepo } from '@/lib/data/repository';
import { listShares } from '@/lib/data/cost-shares';
import { todayIn } from '@/lib/finance/period';
import { aiConfigured } from '@/lib/ai/service';
import { categorySpendingAmount, categoryWithDescendants, inCategoryScope, type CategoryScope } from '@/lib/finance/ledger';

export const dynamic = 'force-dynamic';

const MONTH = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;

function monthRange(month: string) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, '0')}` };
}

/**
 * One month of transactions for the app's Spending → See all screen, plus what the
 * "add a purchase" sheet needs (categories and accounts), in one request.
 *
 * Transfers between your own accounts are left out, as they are everywhere else:
 * they are neither spending nor income. Amounts are signed for display — money in
 * positive, money out negative — regardless of how the account stores them.
 */
export async function GET(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;

  const params = new URL(request.url).searchParams;
  const requested = params.get('month') ?? '';
  const month = MONTH.test(requested) ? requested : todayIn(ctx.user.timezone).slice(0, 7);
  const q = (params.get('q') ?? '').trim().toLowerCase();
  // Activity: any date range, a category, an account, a sort, and whether to show what's left out of budgets.
  // A custom range is real dates, in order, and at most about three years, so one request stays light.
  const from = params.get('from'); const to = params.get('to');
  const okRange = from && to && isRealDate(from) && isRealDate(to) && from <= to
    && Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) <= 3 * 366 * 86_400_000;
  const range = okRange ? { start: from, end: to } : monthRange(month);
  const categoryFilter = params.get('category');
  const accountFilter = params.get('account');
  const sort = params.get('sort') ?? 'newest';
  const withExcluded = params.get('excluded') === '1';

  const repo = new WorkspaceRepo(ctx.user.id, ctx.workspace.id, ctx.workspace.baseCurrency);
  // A category view needs splits and shared purchases: they decide what belongs to it
  // and how much, exactly as the Spending totals count it.
  const [txns, categories, accounts, shares] = await Promise.all([
    repo.listTransactions({ range, includeSplits: Boolean(categoryFilter), includeShares: Boolean(categoryFilter) }),
    repo.listCategories(),
    repo.listAccounts(),
    listShares({ userId: ctx.user.id, workspaceId: ctx.workspace.id }),
  ]);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const shareOf = new Map(shares.map((s) => [s.transactionId, s]));

  const accountById = new Map(accounts.map((a) => [a.id, a]));
  // "Transportation" means Transportation and everything under it (Gas, Transit…),
  // the same set its Spending and budget figures add up. See ledger.categoryWithDescendants.
  const scope: CategoryScope | null = !categoryFilter ? null : categoryFilter === 'none' ? 'uncategorised' : categoryWithDescendants(categoryFilter, categories);
  const rows = txns
    .filter((t) => withExcluded || t.type !== 'transfer')
    .filter((t) => !scope || inCategoryScope(t, scope))
    .filter((t) => !accountFilter || t.accountId === accountFilter)
    .map((t) => {
      const cat = t.categoryId ? byId.get(t.categoryId) : undefined;
      const magnitude = Math.abs(Number(t.baseAmountMinor));
      // Money moving between your own accounts (a TFSA contribution, a card payment)
      // shows from the account's side: out of chequing is −, into the TFSA is +.
      // Purchases and income keep their usual sign.
      const move = t.type === 'transfer' || t.type === 'investment' || t.type === 'debt_payment';
      const onCredit = accountById.get(t.accountId)?.normalBalance === 'credit';
      const raw = Number(t.baseAmountMinor);
      const incoming = move ? (onCredit ? raw < 0 : raw > 0) : t.type === 'income' || t.type === 'refund';
      return {
        id: t.id,
        name: t.merchantName ?? t.description,
        date: t.postedDate,
        amountMinor: incoming ? magnitude : -magnitude,
        category: cat?.name ?? null,
        categoryId: t.categoryId,
        icon: cat?.icon ?? null,
        account: accountById.get(t.accountId)?.name ?? null,
        accountId: t.accountId,
        /** Left out of spending and budgets (stored as a transfer). */
        excluded: t.type === 'transfer',
        /** Between your own accounts: not spending or income, so not in the totals. */
        move,
        type: t.type,
        /** In a category view: how much of this counts toward that category (a split's part, your share). */
        inCategoryMinor: scope ? Number(categorySpendingAmount(t, scope)) : null,
        split: (() => {
          const s = shareOf.get(t.id);
          return s ? { label: s.label, mineMinor: s.mineMinor, owedMinor: s.owedMinor } : null;
        })(),
      };
    })
    .filter((t) => !q || t.name.toLowerCase().includes(q) || (t.category ?? '').toLowerCase().includes(q))
    .sort((a, b) => sort === 'oldest' ? a.date.localeCompare(b.date)
      : sort === 'largest' ? Math.abs(b.amountMinor) - Math.abs(a.amountMinor)
      : sort === 'smallest' ? Math.abs(a.amountMinor) - Math.abs(b.amountMinor)
      : b.date.localeCompare(a.date));

  return NextResponse.json({
    month,
    range,
    transactions: rows,
    totals: {
      // Spending and income only: moving money between your own accounts is neither.
      outMinor: rows.filter((r) => r.amountMinor < 0 && !r.move).reduce((s, r) => s - r.amountMinor, 0),
      inMinor: rows.filter((r) => r.amountMinor > 0 && !r.move).reduce((s, r) => s + r.amountMinor, 0),
      /**
       * In a category view: spending in that category over these dates, net of refunds,
       * your share only. Equal to the category's Spending figure for the same dates.
       */
      categoryMinor: scope ? rows.reduce((s, r) => s + (r.inCategoryMinor ?? 0), 0) : null,
    },
    /** Claude can suggest categories for uncategorised purchases (POST /api/mobile/categorize). */
    aiCategorize: aiConfigured(),
    /** The categories a category view covers: itself and everything under it. */
    scope: scope && scope !== 'uncategorised' ? categories.filter((c) => scope.has(c.id)).map((c) => c.name) : null,
    categories: categories
      .filter((c) => c.kind === 'expense' || c.kind === 'income')
      .map((c) => ({ id: c.id, name: c.name, icon: c.icon, kind: c.kind, parentId: c.parentId })),
    // Accounts no longer updating (a disconnected bank, a replaced card) are still
    // here to filter by: their history is. Marked so they read as past.
    accounts: [...accounts.filter((a) => a.isActive), ...accounts.filter((a) => !a.isActive && txns.some((t) => t.accountId === a.id))]
      .map((a) => ({ id: a.id, name: a.isActive ? a.name : `${a.name} (past)`, type: a.type, currency: a.currency, active: a.isActive })),
  });
}
