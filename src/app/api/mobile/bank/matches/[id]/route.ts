import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthApi } from '@/lib/auth/api';
import { isUuid } from '@/lib/http/ids';
import { audit } from '@/lib/auth/session';
import { todayIn } from '@/lib/finance/period';
import { decideMatch, HistoryNotReady, reviewDetail } from '@/lib/bank/lifecycle';

export const dynamic = 'force-dynamic';

/** "Is this the card you had before?": both accounts, why Pockit asks, and the overlapping transactions. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  try {
    const detail = await reviewDetail({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, id);
    return detail ? NextResponse.json(detail) : NextResponse.json({ error: 'Not found.' }, { status: 404 });
  } catch (e) {
    if (e instanceof HistoryNotReady) return NextResponse.json({ error: e.message }, { status: 503 });
    throw e;
  }
}

const body = z.object({
  decision: z.enum(['replace', 'merge', 'separate']),
  /** From the review screen: pairs the person marked as the same transaction, or as two. */
  duplicate: z.array(z.string().uuid()).max(5000).optional(),
  distinct: z.array(z.string().uuid()).max(5000).optional(),
});

/** The answer. Sent twice (a double tap), the first answer stands and the second changes nothing. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Choose what to do with this account.' }, { status: 400 });
  try {
    const result = await decideMatch({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, id, parsed.data.decision,
      { duplicate: parsed.data.duplicate, distinct: parsed.data.distinct }, todayIn(ctx.user.timezone));
    if ('error' in result) return NextResponse.json({ error: 'That question was already closed.' }, { status: 404 });
    if (!('alreadyDecided' in result)) await audit({ actorUserId: ctx.user.id, workspaceId: ctx.workspace.id, action: `bank.match.${parsed.data.decision}`, entity: 'account_match', entityId: id, metadata: result });
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof HistoryNotReady) return NextResponse.json({ error: e.message }, { status: 503 });
    throw e;
  }
}
