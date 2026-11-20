import 'server-only';
import { randomUUID } from 'node:crypto';
import { and, eq, gte, isNull } from 'drizzle-orm';
import { withUser } from '@/lib/db/client';
import { accounts, transactions } from '@/lib/db/schema';
import { reconcileCardPayments } from '@/lib/finance/reconcile';

/**
 * After each bank sync: tie a card payment's two sides together (reconcile.ts).
 * Both sides get one transfer group; a chequing side that came in as a purchase
 * becomes a card payment, so it's never counted as spending. Returns how many
 * payments were paired. Payments still on their way are worked out live, not stored.
 */
export async function pairCardPayments(ctx: { userId: string; workspaceId: string }, today = new Date().toISOString().slice(0, 10)): Promise<number> {
  const since = new Date(Date.parse(`${today}T12:00:00Z`) - 45 * 86_400_000).toISOString().slice(0, 10);
  return withUser(ctx.userId, async (tx) => {
    const accts = await tx.select({ id: accounts.id, name: accounts.name, type: accounts.type, normalBalance: accounts.normalBalance })
      .from(accounts).where(eq(accounts.workspaceId, ctx.workspaceId));
    // Removed or held-back rows (deleted_at) are in nobody's totals, so they're never paired.
    const rows = await tx.select({
      id: transactions.id, accountId: transactions.accountId, postedDate: transactions.postedDate, description: transactions.description,
      type: transactions.type, amountMinor: transactions.amountMinor, transferGroupId: transactions.transferGroupId, provenance: transactions.provenance,
    }).from(transactions).where(and(eq(transactions.workspaceId, ctx.workspaceId), gte(transactions.postedDate, since), isNull(transactions.deletedAt)));
    const { pairs } = reconcileCardPayments({
      accounts: accts.map((a) => ({ ...a, normalBalance: a.normalBalance as 'debit' | 'credit' })),
      txns: rows.map((r) => ({
        ...r, amountMinor: BigInt(r.amountMinor as unknown as string),
        paysAccountId: (r.provenance as { paysAccountId?: string } | null)?.paysAccountId ?? null,
        notCardPayment: (r.provenance as { notCardPayment?: boolean } | null)?.notCardPayment === true,
      })),
      today,
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const p of pairs) {
      const group = randomUUID();
      const from = byId.get(p.fromId)!;
      await tx.update(transactions).set({ transferGroupId: group, ...(from.type === 'expense' ? { type: 'debt_payment' as const } : {}), updatedAt: new Date() })
        .where(and(eq(transactions.workspaceId, ctx.workspaceId), eq(transactions.id, p.fromId)));
      await tx.update(transactions).set({ transferGroupId: group, type: 'transfer', updatedAt: new Date() })
        .where(and(eq(transactions.workspaceId, ctx.workspaceId), eq(transactions.id, p.toId)));
    }
    return pairs.length;
  });
}
