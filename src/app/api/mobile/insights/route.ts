import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthApi } from '@/lib/auth/api';
import { WorkspaceRepo } from '@/lib/data/repository';
import { buildOverview } from '@/lib/finance/view/overview';
import { loadGuidance, recordGuidance } from '@/lib/finance/view/guidance-view';

export const dynamic = 'force-dynamic';

/**
 * Pock's insight cards: what's happening, why it matters, what to do, from the
 * verified picture (guidance.ts). Recomputed on every request, so a new transaction,
 * a paid bill or a payday changes them straight away. Dismissed ones are listed apart
 * so they can be looked at again.
 */
export async function GET() {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const repo = new WorkspaceRepo(ctx.user.id, ctx.workspace.id, ctx.workspace.baseCurrency);
  const d = await buildOverview(repo, ctx.user.timezone, ctx.user.locale);
  const g = await loadGuidance(ctx.user.id, ctx.workspace.id, d);
  return NextResponse.json({
    today: d.today,
    currency: d.currency,
    insights: g.visible,
    dismissed: g.dismissed.map((i) => ({ id: i.id, title: i.title, kind: i.kind })),
    unseen: g.unseen,
  });
}

const body = z.object({
  action: z.enum(['seen', 'dismiss', 'restore']),
  /** For dismiss and restore: the card. Seen marks every card shown. */
  id: z.string().max(200).optional(),
});

/**
 * Seen (clears Pock's dot), dismiss, or bring back. The figures a dismissal is tied
 * to are worked out here again, never taken from the request.
 */
export async function POST(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (parsed.data.action !== 'seen' && !parsed.data.id)) return NextResponse.json({ error: 'That wasn’t understood.' }, { status: 400 });
  const repo = new WorkspaceRepo(ctx.user.id, ctx.workspace.id, ctx.workspace.baseCurrency);
  const d = await buildOverview(repo, ctx.user.timezone, ctx.user.locale);
  const g = await loadGuidance(ctx.user.id, ctx.workspace.id, d);
  const { action, id } = parsed.data;
  const items = action === 'seen' ? g.visible : g.all.filter((i) => i.id === id);
  if (action !== 'seen' && !items.length) return NextResponse.json({ error: 'That card has changed. Pull to refresh.' }, { status: 404 });
  await recordGuidance(ctx.user.id, ctx.workspace.id, action, items);
  return NextResponse.json({ ok: true });
}
