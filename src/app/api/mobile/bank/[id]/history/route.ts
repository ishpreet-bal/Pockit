import { NextResponse } from 'next/server';
import { requireAuthApi } from '@/lib/auth/api';
import { isUuid } from '@/lib/http/ids';
import { connectionHistory } from '@/lib/bank/lifecycle';

export const dynamic = 'force-dynamic';

/** A connected bank's accounts and transactions, for choosing what to keep before disconnecting. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Which bank?' }, { status: 400 });
  const history = await connectionHistory({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, id);
  if (!history) return NextResponse.json({ error: 'That bank isn’t connected any more.' }, { status: 404 });
  return NextResponse.json(history);
}
