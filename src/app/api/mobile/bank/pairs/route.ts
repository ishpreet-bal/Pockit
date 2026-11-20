import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthApi } from '@/lib/auth/api';
import { audit } from '@/lib/auth/session';
import { decidePairs, HistoryNotReady, reviewDetail } from '@/lib/bank/lifecycle';

export const dynamic = 'force-dynamic';

/** Transactions held back as possibly already recorded, still waiting for the person. */
export async function GET() {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  try { return NextResponse.json(await reviewDetail({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, null)); }
  catch (e) { if (e instanceof HistoryNotReady) return NextResponse.json({ error: e.message }, { status: 503 }); throw e; }
}

const body = z.object({ decisions: z.array(z.object({ id: z.string().uuid(), status: z.enum(['duplicate', 'distinct']) })).min(1).max(5000) });

/** Same transaction (the new copy stays hidden) or two real ones (it comes back). Answering twice changes nothing. */
export async function POST(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Nothing to save.' }, { status: 400 });
  try {
    const result = await decidePairs({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, parsed.data.decisions);
    await audit({ actorUserId: ctx.user.id, workspaceId: ctx.workspace.id, action: 'bank.pairs.decide', entity: 'transaction_match', entityId: String(result.decided) });
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof HistoryNotReady) return NextResponse.json({ error: e.message }, { status: 503 });
    throw e;
  }
}
