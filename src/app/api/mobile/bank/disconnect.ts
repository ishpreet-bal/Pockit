import 'server-only';
import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { withUser } from '@/lib/db/client';
import { bankConnections } from '@/lib/db/schema';
import { openToken, removeItem } from '@/lib/bank/plaid';
import { disconnectConnection, type DisconnectChoice } from '@/lib/bank/lifecycle';
import { audit } from '@/lib/auth/session';
import { todayIn } from '@/lib/finance/period';

type Ctx = { user: { id: string; timezone: string; isGuest?: boolean }; workspace: { id: string } };

/**
 * Shared by both disconnect endpoints. The bank's end first (Plaid forgets the
 * login); then, in one database transaction, the accounts retire and the history is
 * kept or removed as asked. A bank that's already gone at Plaid is still forgotten here.
 */
export async function disconnect(ctx: Ctx, connectionId: string, choice: DisconnectChoice) {
  const conn = (await withUser(ctx.user.id, (tx) => tx.select({ id: bankConnections.id, token: bankConnections.accessTokenEnc, ws: bankConnections.workspaceId })
    .from(bankConnections).where(and(eq(bankConnections.id, connectionId), eq(bankConnections.workspaceId, ctx.workspace.id))).limit(1)))[0];
  if (!conn) return NextResponse.json({ error: 'That bank isn’t connected any more.' }, { status: 404 });
  try { await removeItem(openToken(conn.token, conn.ws)); } catch { /* already gone at Plaid: still forget it here */ }
  const result = await disconnectConnection({ userId: ctx.user.id, workspaceId: ctx.workspace.id }, conn.id, choice, todayIn(ctx.user.timezone));
  if (!result) return NextResponse.json({ error: 'That bank isn’t connected any more.' }, { status: 404 });
  await audit({ actorUserId: ctx.user.id, workspaceId: ctx.workspace.id, action: 'bank.disconnect', entity: 'bank_connection', entityId: conn.id,
    metadata: { institution: result.institution, mode: choice.mode, kept: result.kept, removed: result.removed } });
  return NextResponse.json({ ok: true, ...result });
}
