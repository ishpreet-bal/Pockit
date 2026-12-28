import { NextResponse } from 'next/server';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { requireAuthApi } from '@/lib/auth/api';
import { isUuid } from '@/lib/http/ids';
import { withUser } from '@/lib/db/client';
import { accounts } from '@/lib/db/schema';
import { audit } from '@/lib/auth/session';
import { WorkspaceRepo } from '@/lib/data/repository';

export const dynamic = 'force-dynamic';

const body = z.object({
  /** The day of the month a card's payment is due, or null to forget it. */
  paymentDueDay: z.number().int().min(1).max(31).nullable().optional(),
  /** Count this account as spending money in "safe to spend": true, false, or null for Pockit's default. */
  countsAsSpending: z.boolean().nullable().optional(),
}).refine((b) => b.paymentDueDay !== undefined || b.countsAsSpending !== undefined, 'Nothing to change.');

/**
 * Change one account: when a card's payment is due (for banks that don't share
 * statements; a date from the statement still wins), and whether it counts as
 * spending money.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Pick a day from 1 to 31.' }, { status: 400 });
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
  if (parsed.data.paymentDueDay !== undefined) {
    const changed = await withUser(ctx.user.id, (tx) => tx.update(accounts)
      .set({ paymentDueDay: parsed.data.paymentDueDay, updatedAt: new Date() })
      .where(and(eq(accounts.id, id), eq(accounts.workspaceId, ctx.workspace.id), eq(accounts.type, 'credit_card')))
      .returning({ id: accounts.id }));
    if (!changed.length) return NextResponse.json({ error: 'Card not found.' }, { status: 404 });
  }
  if (parsed.data.countsAsSpending !== undefined) {
    const repo = new WorkspaceRepo(ctx.user.id, ctx.workspace.id, ctx.workspace.baseCurrency);
    let ok = false;
    try { ok = await repo.setSpendingChoice(id, parsed.data.countsAsSpending); }
    catch { return NextResponse.json({ error: 'Pockit is finishing an update. Try again in a minute.' }, { status: 503 }); }
    if (!ok) return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
  }
  await audit({ actorUserId: ctx.user.id, workspaceId: ctx.workspace.id, action: 'account.update', entity: 'account', entityId: id, metadata: { fields: Object.keys(parsed.data) } });
  return NextResponse.json({ ok: true });
}
