import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthApi } from '@/lib/auth/api';
import { withUser } from '@/lib/db/client';
import { accounts } from '@/lib/db/schema';
import { audit } from '@/lib/auth/session';
import { addDays, todayIn } from '@/lib/finance/period';

export const dynamic = 'force-dynamic';

const body = z.object({
  name: z.string().trim().min(1, 'Give the account a name.').max(60),
  type: z.enum(['chequing', 'savings', 'investment', 'credit_card', 'cash']),
  /** Dollars in it now (or owed, for a card). */
  balance: z.number().min(-10_000_000).max(100_000_000),
});

/**
 * Add an account by hand: a TFSA at a bank Pockit can't connect, cash in a jar,
 * a card. The balance counts from tomorrow, as with any balance read off an app
 * today (today's spending is already in it).
 */
export async function POST(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details and try again.' }, { status: 400 });
  const { name, type, balance } = parsed.data;
  const made = await withUser(ctx.user.id, (tx) => tx.insert(accounts).values({
    workspaceId: ctx.workspace.id, name, type,
    normalBalance: type === 'credit_card' ? 'credit' : 'debit',
    currency: ctx.workspace.baseCurrency,
    openingBalanceMinor: BigInt(Math.round(balance * 100)),
    openingBalanceDate: addDays(todayIn(ctx.user.timezone), 1),
  }).returning({ id: accounts.id }));
  await audit({ actorUserId: ctx.user.id, workspaceId: ctx.workspace.id, action: 'account.create', entity: 'account', entityId: made[0]!.id });
  return NextResponse.json({ ok: true, id: made[0]!.id });
}
