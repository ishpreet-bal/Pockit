import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthApi } from '@/lib/auth/api';
import { audit } from '@/lib/auth/session';
import { removedBatches, restoreRemoved } from '@/lib/bank/lifecycle';

export const dynamic = 'force-dynamic';

/** Transactions removed when a bank was disconnected, grouped by bank: what Restore can bring back. */
export async function GET() {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  return NextResponse.json({ removed: await removedBatches({ userId: ctx.user.id, workspaceId: ctx.workspace.id }) });
}

const body = z.object({ connectionId: z.string().uuid() });

/** Bring them back. Anything already back in Pockit (the bank was reconnected) is skipped, never doubled. Repeating it changes nothing. */
export async function POST(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Which bank?' }, { status: 400 });
  const r = await restoreRemoved({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, parsed.data.connectionId);
  await audit({ actorUserId: ctx.user.id, workspaceId: ctx.workspace.id, action: 'bank.restore', entity: 'bank_connection', entityId: parsed.data.connectionId, metadata: r });
  return NextResponse.json({ ok: true, ...r });
}
