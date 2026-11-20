import { NextResponse } from 'next/server';
import { z } from 'zod';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { requireAuthApi } from '@/lib/auth/api';
import { withUser } from '@/lib/db/client';
import { recurringSeries } from '@/lib/db/schema';
import { WorkspaceRepo } from '@/lib/data/repository';
import { audit } from '@/lib/auth/session';
import { buildRecurringView } from '@/lib/finance/view/recurring-view';
import { todayIn } from '@/lib/finance/period';
import { aiConfigured } from '@/lib/ai/service';

export const dynamic = 'force-dynamic';

/**
 * Everything that repeats, in one place (see recurring-view.ts): what you set up or
 * confirmed, what Pockit found in your bank (detected, or suggested from two charges),
 * subscriptions seen once, transfers that repeat, what you said isn't recurring or
 * ended, credit card due dates and debts, and the totals. Changes go through POST
 * below and /api/schedules.
 */
export async function GET() {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const repo = new WorkspaceRepo(ctx.user.id, ctx.workspace.id, ctx.workspace.baseCurrency);
  // aiCheck: Claude can be asked about these lines (POST ./ai), once a key is set up.
  return NextResponse.json({ ...(await buildRecurringView(repo, ctx.user.id, ctx.workspace.id, ctx.user.timezone)), aiCheck: aiConfigured() });
}

const body = z.object({
  action: z.enum(['not-recurring', 'ended', 'restore']),
  name: z.string().trim().min(1).max(120),
});

/**
 * "This isn't recurring", "this ended" (a cancelled subscription), and the undo.
 * Stored as a cancelled, not-wanted series row under the name. Not recurring leaves it
 * out of detection for good; ended leaves it out until it's charged again after today.
 */
export async function POST(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'That could not be saved.' }, { status: 400 });
  const { action, name } = parsed.data;
  const today = todayIn(ctx.user.timezone);
  const scope = and(eq(recurringSeries.workspaceId, ctx.workspace.id), eq(recurringSeries.isManual, false), eq(recurringSeries.status, 'cancelled'), eq(recurringSeries.isWanted, false), eq(recurringSeries.name, name));
  await withUser(ctx.user.id, async (tx) => {
    // One answer per name, however many times it's sent: a second tap while the first
    // is still saving waits here, then finds the first one's row and updates it. (Two
    // taps used to make two rows, and the name was listed twice.)
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`recurring:${ctx.workspace.id}:${name}`}))`);
    if (action === 'restore') { await tx.delete(recurringSeries).where(scope); return; }
    const endDate = action === 'ended' ? today : null;
    const existing = await tx.select({ id: recurringSeries.id }).from(recurringSeries).where(scope).orderBy(recurringSeries.createdAt);
    if (existing.length) {
      await tx.update(recurringSeries).set({ endDate, notes: action, updatedAt: new Date() }).where(eq(recurringSeries.id, existing[0]!.id));
      // Tidy duplicates left by the old behaviour.
      if (existing.length > 1) await tx.delete(recurringSeries).where(inArray(recurringSeries.id, existing.slice(1).map((r) => r.id)));
    } else {
      await tx.insert(recurringSeries).values({
        workspaceId: ctx.workspace.id, name, merchantName: name, kind: 'other', amountMinor: 0n, currency: ctx.workspace.baseCurrency,
        cadence: 'custom', status: 'cancelled', isWanted: false, isManual: false, endDate, notes: action,
      });
    }
  });
  await audit({ actorUserId: ctx.user.id, workspaceId: ctx.workspace.id, action: `recurring.${action}`, entity: 'recurring', entityId: name.slice(0, 60) });
  return NextResponse.json({ ok: true });
}
