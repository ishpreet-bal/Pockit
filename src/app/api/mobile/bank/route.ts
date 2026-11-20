import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { requireAuthApi } from '@/lib/auth/api';
import { withUser } from '@/lib/db/client';
import { bankConnections } from '@/lib/db/schema';
import { plaidConfigured } from '@/lib/bank/plaid';
import { listReviews } from '@/lib/bank/lifecycle';
import { disconnect } from './disconnect';

export const dynamic = 'force-dynamic';

/** Connected banks, their status, and when they last synced. */
export async function GET() {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const rows = await withUser(ctx.user.id, (tx) => tx.select({
    id: bankConnections.id, institution: bankConnections.institutionName, status: bankConnections.status,
    error: bankConnections.error, lastSyncedAt: bankConnections.lastSyncedAt,
  }).from(bankConnections).where(eq(bankConnections.workspaceId, ctx.workspace.id)));
  // Open questions from connecting: "is this the card you had before?", and transactions to check.
  const reviews = await listReviews({ userId: ctx.user.id, workspaceId: ctx.workspace.id });
  return NextResponse.json({ available: plaidConfigured(), connections: rows, reviews: reviews.matches, toCheck: reviews.toCheck });
}

/**
 * Disconnect a bank (the original endpoint, kept for older app builds). Its history is
 * kept, and its accounts stop counting as money you have. The choice of what to keep
 * is POST /api/mobile/bank/[id]/disconnect.
 */
export async function DELETE(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Which bank?' }, { status: 400 });
  return disconnect(ctx, id, { mode: 'keep' });
}
