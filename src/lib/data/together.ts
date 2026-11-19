/**
 * Together: a shared space's members, invitations, split, settlements, budget and
 * balances. Every query here runs as the signed-in person (row-level security), so
 * the database itself limits what's visible and who may change what (drizzle/0022):
 * only the owner adds or removes members or changes the split; joining only works
 * with a valid invite; a settlement can only be recorded by one of its two people.
 */
import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { withUser, withoutUser } from '@/lib/db/client';
import { spaceInvites, spaceSettlements, spaceSplitShares, transactions, userProfiles, users, workspaceMembers } from '@/lib/db/schema';
import { getUserWorkspaces } from '@/lib/auth/session';
import { WorkspaceRepo } from '@/lib/data/repository';
import { buildOverview } from '@/lib/finance/view/overview';
import { balances } from '@/lib/finance/split';

export const INVITE_DAYS = 7;
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const display = (m: { name: string | null; email: string }) => m.name?.trim() || m.email.split('@')[0]!;

/** The shared space, if this person is in it. */
export async function sharedSpace(userId: string, spaceId: string) {
  const mine = await getUserWorkspaces(userId);
  return mine.find((w) => w.id === spaceId && w.kind === 'household') ?? null;
}

async function membersOf(userId: string, spaceId: string) {
  // Who's in it: the membership rows are visible to members (RLS); names come from
  // the users table, read server-side for these ids only.
  const rows = await withUser(userId, (tx) => tx.select({ userId: workspaceMembers.userId, role: workspaceMembers.role, since: workspaceMembers.createdAt })
    .from(workspaceMembers).where(eq(workspaceMembers.workspaceId, spaceId)));
  if (!rows.length) return [];
  const names = await withoutUser((tx) => tx.select({ id: users.id, email: users.email, name: userProfiles.displayName })
    .from(users).leftJoin(userProfiles, eq(userProfiles.userId, users.id)).where(inArray(users.id, rows.map((r) => r.userId))));
  const byId = new Map(names.map((n) => [n.id, n]));
  return rows.map((r) => ({ userId: r.userId, role: r.role, name: byId.get(r.userId) ? display(byId.get(r.userId)!) : 'Member', since: r.since }));
}

export async function spaceDetail(userId: string, spaceId: string, timezone: string, locale: string) {
  const space = await sharedSpace(userId, spaceId);
  if (!space) return null;
  const now = new Date();
  const [members, invites, shares, settled, spent] = await Promise.all([
    membersOf(userId, spaceId),
    withUser(userId, (tx) => tx.select({ code: spaceInvites.code, email: spaceInvites.email, expiresAt: spaceInvites.expiresAt, link: spaceInvites.tokenHash })
      .from(spaceInvites).where(and(eq(spaceInvites.workspaceId, spaceId), isNull(spaceInvites.usedAt), isNull(spaceInvites.revokedAt), gt(spaceInvites.expiresAt, now)))
      .orderBy(desc(spaceInvites.createdAt))),
    withUser(userId, (tx) => tx.select().from(spaceSplitShares).where(eq(spaceSplitShares.workspaceId, spaceId))),
    withUser(userId, (tx) => tx.select().from(spaceSettlements).where(eq(spaceSettlements.workspaceId, spaceId)).orderBy(desc(spaceSettlements.settledOn), desc(spaceSettlements.createdAt))),
    // Who paid for what in the space, ever: purchases less refunds, by the person who added them.
    withUser(userId, (tx) => tx.select({ by: transactions.createdBy, amt: transactions.baseAmountMinor, type: transactions.type, date: transactions.postedDate })
      .from(transactions).where(and(eq(transactions.workspaceId, spaceId), isNull(transactions.deletedAt), inArray(transactions.type, ['expense', 'refund'])))),
  ]);
  // The latest shared purchases, with who added each.
  const recentRows = await withUser(userId, (tx) => tx.select({ id: transactions.id, description: transactions.description, merchant: transactions.merchantName, date: transactions.postedDate, amt: transactions.baseAmountMinor, type: transactions.type, by: transactions.createdBy })
    .from(transactions).where(and(eq(transactions.workspaceId, spaceId), isNull(transactions.deletedAt), inArray(transactions.type, ['expense', 'refund'])))
    .orderBy(desc(transactions.postedDate), desc(transactions.createdAt)).limit(8));
  const repo = new WorkspaceRepo(userId, spaceId, space.baseCurrency);
  const d = await buildOverview(repo, timezone, locale);
  const month = d.today.slice(0, 7);

  const paid = new Map<string, number>();
  const paidThisMonth = new Map<string, number>();
  // Every purchase counts toward what the space spent, including ones added by
  // someone who has since left or deleted their account.
  let thisMonthTotal = 0;
  for (const r of spent) {
    if (r.date > d.today) continue;
    const v = (r.type === 'refund' ? -1 : 1) * Math.abs(Number(r.amt));
    if (r.date.startsWith(month)) thisMonthTotal += v;
    if (!r.by) continue;
    paid.set(r.by, (paid.get(r.by) ?? 0) + v);
    if (r.date.startsWith(month)) paidThisMonth.set(r.by, (paidThisMonth.get(r.by) ?? 0) + v);
  }
  const weight = new Map(shares.map((s) => [s.userId, s.weightBps]));
  const name = new Map(members.map((m) => [m.userId, m.userId === userId ? 'You' : m.name]));
  const result = balances(
    members.map((m) => ({ id: m.userId, name: name.get(m.userId)!, weightBps: shares.length ? weight.get(m.userId) ?? 0 : null })),
    paid,
    settled.map((s) => ({ from: s.fromUser, to: s.toUser, amountMinor: Number(s.amountMinor) })),
  );
  const budget = d.budgetStatus;
  const byMembers = members.reduce((t, m) => t + (paidThisMonth.get(m.userId) ?? 0), 0);
  const former = thisMonthTotal - byMembers;
  const pct = (v: number) => (thisMonthTotal ? Math.round((v / thisMonthTotal) * 100) : 0);

  return {
    id: space.id, name: space.name, currency: space.baseCurrency, you: userId, owner: space.role === 'owner',
    members: members.map((m) => ({ userId: m.userId, name: name.get(m.userId)!, role: m.role, you: m.userId === userId })),
    invites: invites.map((i) => ({ code: i.code, email: i.email, expiresAt: i.expiresAt.toISOString(), kind: i.email ? 'email' : i.link ? 'link' : 'code' })),
    split: { mode: shares.length ? 'custom' as const : 'equal' as const, people: result.people.map((p) => ({ userId: p.id, name: p.name, pct: p.sharePct })) },
    budget: budget ? { totalMinor: Number(budget.totalTargetMinor), spentMinor: Number(budget.totalSpentMinor), remainingMinor: Number(budget.totalRemainingMinor) } : null,
    thisMonth: {
      spentMinor: thisMonthTotal,
      /** Who paid what toward the space this month. */
      contributions: [
        ...members.map((m) => ({ userId: m.userId, name: name.get(m.userId)!, paidMinor: paidThisMonth.get(m.userId) ?? 0, pct: pct(paidThisMonth.get(m.userId) ?? 0) })),
        // Paid by people no longer in the space: still part of what it spent.
        ...(former ? [{ userId: 'former', name: 'Former members', paidMinor: former, pct: pct(former) }] : []),
      ],
    },
    balances: result,
    /** The latest shared purchases (who added each). */
    recent: recentRows.map((r) => ({ id: r.id, name: r.merchant ?? r.description, date: r.date, amountMinor: (r.type === 'refund' ? -1 : 1) * Math.abs(Number(r.amt)), by: r.by ? name.get(r.by) ?? 'A former member' : null })),
    /** Shared bills coming up in the next few weeks. */
    upcoming: d.position.soonCommitments.filter((c) => c.kind === 'bill').slice(0, 6).map((c) => ({ name: c.name, date: c.date, amountMinor: Math.abs(Number(c.amountMinor)) })),
    settlements: settled.map((s) => ({
      id: s.id, fromUserId: s.fromUser, from: name.get(s.fromUser) ?? 'A former member', toUserId: s.toUser, to: name.get(s.toUser) ?? 'A former member',
      amountMinor: Number(s.amountMinor), date: s.settledOn, note: s.note, yours: s.createdBy === userId,
    })),
  };
}

export async function createInvite(userId: string, spaceId: string, email: string | null) {
  // 8 letters from an alphabet without look-alikes (no 0/O, 1/I/L), for typing in;
  // and a long random token for the link, of which only the hash is kept.
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const code = [...randomBytes(8)].map((b) => alphabet[b % alphabet.length]).join('');
  const token = randomBytes(24).toString('base64url');
  await withUser(userId, (tx) => tx.insert(spaceInvites).values({
    code, workspaceId: spaceId, createdBy: userId, expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
    email: email ? email.trim().toLowerCase() : null, tokenHash: hashToken(token),
  }));
  return { code, token };
}

/**
 * Join with a typed code or a link's token. The check happens in the database
 * (redeem_space_invite): unused, not revoked, not expired, and for this person's
 * email if the invite names one.
 */
export async function redeemInvite(userId: string, input: { code?: string; token?: string }): Promise<{ id: string } | { error: 'invalid' | 'someone-else' }> {
  const code = input.code ? input.code.toUpperCase().replace(/[^A-Z0-9]/g, '') : null;
  const hash = input.token ? hashToken(input.token) : null;
  try {
    const rows = await withUser(userId, (tx) => tx.execute(sql`select pockit.redeem_space_invite(${code}, ${hash}) as id`));
    const id = (rows as unknown as { rows?: { id: string | null }[] }).rows?.[0]?.id ?? (rows as unknown as { id: string | null }[])[0]?.id ?? null;
    return id ? { id } : { error: 'invalid' };
  } catch (e) {
    if (String((e as { message?: string; cause?: { message?: string } })?.cause?.message ?? (e as Error).message).includes('invite_for_someone_else')) return { error: 'someone-else' };
    throw e;
  }
}

export async function revokeInvite(userId: string, spaceId: string, code: string) {
  const r = await withUser(userId, (tx) => tx.update(spaceInvites).set({ revokedAt: new Date() })
    .where(and(eq(spaceInvites.workspaceId, spaceId), eq(spaceInvites.code, code), isNull(spaceInvites.usedAt))).returning({ code: spaceInvites.code }));
  return r.length > 0;
}

export async function removeMember(userId: string, spaceId: string, memberId: string) {
  const r = await withUser(userId, (tx) => tx.delete(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, spaceId), eq(workspaceMembers.userId, memberId))).returning({ id: workspaceMembers.userId }));
  return r.length > 0;
}

export async function setSplit(userId: string, spaceId: string, shares: { userId: string; bps: number }[] | null) {
  return withUser(userId, async (tx) => {
    await tx.delete(spaceSplitShares).where(eq(spaceSplitShares.workspaceId, spaceId));
    if (shares) await tx.insert(spaceSplitShares).values(shares.map((s) => ({ workspaceId: spaceId, userId: s.userId, weightBps: s.bps })));
    const left = await tx.select({ n: sql<number>`count(*)::int` }).from(spaceSplitShares).where(eq(spaceSplitShares.workspaceId, spaceId));
    return (left[0]?.n ?? 0) === (shares?.length ?? 0);
  });
}

export async function recordSettlement(userId: string, spaceId: string, s: { from: string; to: string; amountMinor: bigint; date: string; note: string | null }) {
  const r = await withUser(userId, (tx) => tx.insert(spaceSettlements).values({
    workspaceId: spaceId, fromUser: s.from, toUser: s.to, amountMinor: s.amountMinor, settledOn: s.date, note: s.note, createdBy: userId,
  }).returning({ id: spaceSettlements.id }));
  return r[0]!.id;
}

export async function deleteSettlement(userId: string, spaceId: string, id: string) {
  const r = await withUser(userId, (tx) => tx.delete(spaceSettlements)
    .where(and(eq(spaceSettlements.workspaceId, spaceId), eq(spaceSettlements.id, id))).returning({ id: spaceSettlements.id }));
  return r.length > 0;
}
