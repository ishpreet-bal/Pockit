import 'server-only';
import { and, desc, eq, gte, inArray, isNull, isNotNull, sql } from 'drizzle-orm';
import { withUser } from '@/lib/db/client';
import {
  accountEvents, accountMatches, accounts, bankConnections, categories, debts, goals, holdings, recurringSeries,
  transactionMatches, transactions,
} from '@/lib/db/schema';
import { displayAccountName } from './names';
import { assessAccount, matchTransactions, sameInstitution, type MatchAccount, type MatchConfidence, type MatchTxn } from './match';

/**
 * What happens to history when a bank or card changes. See docs/AUDIT-2026-11.md.
 *
 * Three rules hold throughout:
 *  1. Nothing is ever hard-deleted. "Remove" hides a transaction (deleted_at) and
 *     records which bank it went with, so it can be brought back.
 *  2. An account Pockit no longer hears from stops counting as money you have
 *     (is_active = false) but keeps its transactions, so spending history, budgets
 *     and reports for those months stay exactly as they were.
 *  3. A transaction that may already be recorded is held out of every total until
 *     the person decides. Never merged, never dropped, on a guess.
 *
 * The tables these use arrive with migration 0024. Before Setup has run it, bank
 * syncs work exactly as they did, and the new choices say Setup is needed.
 */

type Tx = Parameters<Parameters<typeof withUser>[1]>[0];
export interface Ctx { userId: string; workspaceId: string }

const tableMissing = (e: unknown): boolean => {
  const err = e as { code?: string; cause?: { code?: string } } | null;
  return err?.code === '42P01' || err?.cause?.code === '42P01';
};

export class HistoryNotReady extends Error {
  constructor() { super('This needs Pockit’s latest database update. Run Setup, then try again.'); }
}

/** Run in a savepoint; null when 0024 hasn't been applied yet. */
async function ifReady<T>(tx: Tx, run: (sp: Tx) => Promise<T>): Promise<T | null> {
  // A savepoint, so a missing table rolls back only this step (the transaction is
  // typed as the database handle by withUser; at runtime it's a transaction).
  try { return await tx.transaction((sp) => run(sp as unknown as Tx)); } catch (e) { if (tableMissing(e)) return null; throw e; }
}

const minor = (v: unknown) => BigInt(v as string);
/** As people read it: money in positive, money out negative, whatever the account. */
function shown(type: string, amountMinor: bigint, normal: string): number {
  const raw = Number(amountMinor);
  const move = type === 'transfer' || type === 'investment' || type === 'debt_payment';
  const incoming = move ? (normal === 'credit' ? raw < 0 : raw > 0) : type === 'income' || type === 'refund';
  return incoming ? Math.abs(raw) : -Math.abs(raw);
}

/* ------------------------------------------------------------------ */
/* Disconnecting a bank                                                */
/* ------------------------------------------------------------------ */

/** A connected bank's accounts and their history, for choosing what to keep. */
export async function connectionHistory(ctx: Ctx, connectionId: string) {
  return withUser(ctx.userId, async (tx) => {
    const conn = (await tx.select({ id: bankConnections.id, institution: bankConnections.institutionName }).from(bankConnections)
      .where(and(eq(bankConnections.id, connectionId), eq(bankConnections.workspaceId, ctx.workspaceId))).limit(1))[0];
    if (!conn) return null;
    const accts = await tx.select({ id: accounts.id, name: accounts.name, institution: accounts.institution, mask: accounts.mask, type: accounts.type, normal: accounts.normalBalance })
      .from(accounts).where(and(eq(accounts.workspaceId, ctx.workspaceId), eq(accounts.externalProvider, `plaid:${connectionId}`), isNull(accounts.deletedAt)));
    const ids = accts.map((a) => a.id);
    const rows = ids.length ? await tx.select({
      id: transactions.id, accountId: transactions.accountId, date: transactions.postedDate, name: transactions.merchantName, description: transactions.description,
      amountMinor: transactions.amountMinor, type: transactions.type, category: categories.name,
    }).from(transactions).leftJoin(categories, eq(categories.id, transactions.categoryId))
      .where(and(eq(transactions.workspaceId, ctx.workspaceId), inArray(transactions.accountId, ids), isNull(transactions.deletedAt)))
      .orderBy(desc(transactions.postedDate)).limit(5000) : [];
    const normal = new Map(accts.map((a) => [a.id, a.normal]));
    return {
      id: conn.id,
      institution: conn.institution,
      accounts: accts.map((a) => {
        const mine = rows.filter((r) => r.accountId === a.id);
        return {
          id: a.id, name: displayAccountName(a.name, a.institution, a.mask), type: a.type, count: mine.length,
          first: mine.length ? mine[mine.length - 1]!.date : null, last: mine.length ? mine[0]!.date : null,
        };
      }),
      transactions: rows.map((r) => ({
        id: r.id, accountId: r.accountId, date: r.date, name: r.name ?? r.description, category: r.category,
        amountMinor: shown(r.type, minor(r.amountMinor), normal.get(r.accountId) ?? 'debit'),
      })),
    };
  });
}

export type DisconnectChoice = { mode: 'keep' } | { mode: 'remove' } | { mode: 'select'; keepIds: string[] };

/**
 * Disconnect a bank and decide what happens to its history.
 *
 * Disconnecting and deleting are two different things: the connection always goes;
 * the transactions go only when asked. Either way the accounts stop counting as
 * money you have, because their balances will never be updated again. Accounts
 * left with no transactions (everything removed) are hidden as well.
 *
 * The bank's own end (Plaid) is called by the route before this, so a failure there
 * never leaves Pockit half-disconnected.
 */
export async function disconnectConnection(ctx: Ctx, connectionId: string, choice: DisconnectChoice, today: string) {
  return withUser(ctx.userId, async (tx) => {
    const conn = (await tx.select().from(bankConnections)
      .where(and(eq(bankConnections.id, connectionId), eq(bankConnections.workspaceId, ctx.workspaceId))).limit(1))[0];
    if (!conn) return null;
    const accts = await tx.select({ id: accounts.id, name: accounts.name, notes: accounts.notes }).from(accounts)
      .where(and(eq(accounts.workspaceId, ctx.workspaceId), eq(accounts.externalProvider, `plaid:${conn.id}`)));
    const ids = accts.map((a) => a.id);
    const live = ids.length ? await tx.select({ id: transactions.id }).from(transactions)
      .where(and(eq(transactions.workspaceId, ctx.workspaceId), inArray(transactions.accountId, ids), isNull(transactions.deletedAt))) : [];
    const keep = choice.mode === 'keep' ? new Set(live.map((r) => r.id)) : choice.mode === 'remove' ? new Set<string>() : new Set(choice.keepIds);
    const removing = live.map((r) => r.id).filter((id) => !keep.has(id));

    // Removed, not erased: each row says which bank it went with, so it can come back.
    const stamp = { removedWithBank: { connectionId: conn.id, institution: conn.institutionName, on: today } };
    for (let i = 0; i < removing.length; i += 500) {
      await tx.update(transactions).set({ deletedAt: new Date(), updatedAt: new Date(), provenance: sql`coalesce(${transactions.provenance}, '{}'::jsonb) || ${JSON.stringify(stamp)}::jsonb` })
        .where(and(eq(transactions.workspaceId, ctx.workspaceId), inArray(transactions.id, removing.slice(i, i + 500))));
    }

    const note = `Disconnected from ${conn.institutionName ?? 'the bank'} on ${today}. Its history is kept; its balance no longer counts.`;
    const emptied: string[] = [];
    for (const a of accts) {
      const left = removing.length ? (await tx.select({ n: sql<number>`count(*)::int` }).from(transactions)
        .where(and(eq(transactions.accountId, a.id), isNull(transactions.deletedAt))))[0]!.n : 1;
      if (left === 0) emptied.push(a.id);
      await tx.update(accounts).set({
        externalProvider: null, externalId: null, isActive: false, lastSyncedAt: null, updatedAt: new Date(),
        notes: a.notes ? `${a.notes}\n${note}` : note,
        ...(left === 0 ? { deletedAt: new Date() } : {}),
      }).where(eq(accounts.id, a.id));
    }
    // A bank removed while a "have I seen this card before?" question was open: the question goes too.
    if (ids.length) {
      await ifReady(tx, async (sp) => {
        await sp.delete(accountMatches).where(and(eq(accountMatches.workspaceId, ctx.workspaceId), eq(accountMatches.status, 'pending'), inArray(accountMatches.newAccountId, ids)));
        if (accts.length) await sp.insert(accountEvents).values(accts.map((a) => ({
          workspaceId: ctx.workspaceId, accountId: a.id, kind: 'disconnected' as const, institution: conn.institutionName, createdBy: ctx.userId,
          details: { connectionId: conn.id, mode: choice.mode, removed: removing.length, kept: live.length - removing.length },
        })));
      });
    }
    await tx.delete(bankConnections).where(eq(bankConnections.id, conn.id));
    return { institution: conn.institutionName, accounts: accts.length, kept: live.length - removing.length, removed: removing.length, hiddenAccounts: emptied.length };
  });
}

/* ------------------------------------------------------------------ */
/* Connecting: is this an account Pockit already has?                  */
/* ------------------------------------------------------------------ */

export interface IncomingRow { key: string; accountId: string; date: string; amountMinor: bigint; currency: string; description: string; merchantName: string | null }
export interface Hold { accountMatchId: string | null; existingId: string; confidence: MatchConfidence; score: number; reasons: string[] }

/**
 * Before a sync inserts a new account's transactions: compare the account with the
 * ones already here, open a question for the person when it looks like one of them,
 * and say which incoming transactions to hold (they look already recorded).
 *
 * Runs for accounts created in this sync, and for accounts whose question is still
 * open (so a second sync before they answer doesn't slip duplicates in).
 *
 * Returns null when the 0024 tables don't exist yet: the sync then works as before.
 */
export async function findHolds(tx: Tx, ctx: Ctx, input: {
  connectionId: string;
  /** Accounts of this connection: which are new this sync, and which the bank still returns. */
  syncAccounts: { id: string; isNew: boolean }[];
  liveExternalIds: Set<string>;
  incoming: IncomingRow[];
}): Promise<Map<string, Hold> | null> {
  const holds = new Map<string, Hold>();
  const syncIds = input.syncAccounts.map((a) => a.id);
  if (!syncIds.length || !input.incoming.length) return holds;
  const open = await ifReady(tx, (sp) => sp.select({ id: accountMatches.id, newAccountId: accountMatches.newAccountId, existingAccountId: accountMatches.existingAccountId })
    .from(accountMatches).where(and(eq(accountMatches.workspaceId, ctx.workspaceId), eq(accountMatches.status, 'pending'), inArray(accountMatches.newAccountId, syncIds))));
  if (open === null) return null;
  const fresh = input.syncAccounts.filter((a) => a.isNew).map((a) => a.id);
  if (!fresh.length && !open.length) return holds;

  const all = await tx.select({
    id: accounts.id, name: accounts.name, type: accounts.type, currency: accounts.currency, institution: accounts.institution, mask: accounts.mask,
    externalProvider: accounts.externalProvider, externalId: accounts.externalId, isActive: accounts.isActive,
  }).from(accounts).where(and(eq(accounts.workspaceId, ctx.workspaceId), isNull(accounts.deletedAt)));
  const freshSet = new Set(fresh);
  const candidates = all.filter((a) => !freshSet.has(a.id));
  const since = new Date(Date.now() - 550 * 86_400_000).toISOString().slice(0, 10);
  const rows = candidates.length ? await tx.select({
    id: transactions.id, accountId: transactions.accountId, date: transactions.postedDate, amountMinor: transactions.amountMinor, currency: transactions.currency,
    description: transactions.description, original: transactions.originalDescription, merchantName: transactions.merchantName,
  }).from(transactions).where(and(eq(transactions.workspaceId, ctx.workspaceId), isNull(transactions.deletedAt), gte(transactions.postedDate, since),
    inArray(transactions.accountId, candidates.map((a) => a.id)))) : [];
  const txnsOf = new Map<string, MatchTxn[]>();
  for (const r of rows) txnsOf.set(r.accountId, [...(txnsOf.get(r.accountId) ?? []), {
    id: r.id, date: r.date, amountMinor: minor(r.amountMinor), currency: r.currency, description: r.original ?? r.description, merchantName: r.merchantName,
  }]);
  const incomingOf = (accountId: string) => input.incoming.filter((t) => t.accountId === accountId)
    .map((t) => ({ id: t.key, date: t.date, amountMinor: t.amountMinor, currency: t.currency, description: t.description, merchantName: t.merchantName }));
  const provider = `plaid:${input.connectionId}`;
  const asMatch = (a: (typeof all)[number], txns: MatchTxn[]): MatchAccount => ({
    id: a.id, name: a.name, type: a.type, currency: a.currency, institution: a.institution, mask: a.mask, isActive: a.isActive, txns,
    // An account of this same login that the bank no longer returns (a replaced card) isn't connected any more.
    connected: Boolean(a.externalProvider) && (a.externalProvider !== provider || input.liveExternalIds.has(a.externalId ?? '')),
    gone: a.externalProvider === provider && !input.liveExternalIds.has(a.externalId ?? ''),
  });

  for (const id of fresh) {
    const me = all.find((a) => a.id === id);
    if (!me) continue;
    const mine = incomingOf(id);
    const [best] = assessAccount(asMatch(me, mine), candidates.map((c) => asMatch(c, txnsOf.get(c.id) ?? [])));
    if (!best) continue;
    const made = await tx.insert(accountMatches).values({
      workspaceId: ctx.workspaceId, newAccountId: id, existingAccountId: best.existingAccountId, kind: best.kind, score: best.score,
      reasons: best.reasons, stats: best.stats,
    }).onConflictDoNothing().returning({ id: accountMatches.id });
    const matchId = made[0]?.id ?? null;
    for (const p of best.pairs) holds.set(p.incomingId, { accountMatchId: matchId, existingId: p.existingId, confidence: p.confidence, score: p.score, reasons: p.reasons });
  }
  // Still waiting for an answer: new arrivals that are already recorded on the other account are held too.
  for (const m of open) {
    const { pairs } = matchTransactions(incomingOf(m.newAccountId), txnsOf.get(m.existingAccountId) ?? []);
    for (const p of pairs) holds.set(p.incomingId, { accountMatchId: m.id, existingId: p.existingId, confidence: p.confidence, score: p.score, reasons: p.reasons });
  }
  return holds;
}

/** After the rows exist: record why each held one was held. */
export async function recordHolds(tx: Tx, ctx: Ctx, held: { transactionId: string; hold: Hold }[]): Promise<void> {
  if (!held.length) return;
  await ifReady(tx, (sp) => sp.insert(transactionMatches).values(held.map(({ transactionId, hold }) => ({
    workspaceId: ctx.workspaceId, accountMatchId: hold.accountMatchId, incomingTransactionId: transactionId, existingTransactionId: hold.existingId,
    confidence: hold.confidence, score: hold.score, reasons: hold.reasons,
  }))).onConflictDoNothing());
}

/* ------------------------------------------------------------------ */
/* What the person sees and decides                                    */
/* ------------------------------------------------------------------ */

async function accountSummaries(tx: Tx, ctx: Ctx, ids: string[]) {
  if (!ids.length) return new Map<string, { id: string; name: string; institution: string | null; mask: string | null; type: string; isActive: boolean; connected: boolean; count: number; first: string | null; last: string | null }>();
  const accts = await tx.select({ id: accounts.id, name: accounts.name, institution: accounts.institution, mask: accounts.mask, type: accounts.type, isActive: accounts.isActive, ext: accounts.externalProvider })
    .from(accounts).where(and(eq(accounts.workspaceId, ctx.workspaceId), inArray(accounts.id, ids)));
  // Its history as the person would count it: what's in Pockit, plus what's held back
  // waiting for their answer (a just-connected account is otherwise "empty").
  const counted = sql`(${transactions.deletedAt} is null or (${transactions.provenance}->>'heldAsPossibleDuplicate' = 'true' and ${transactions.provenance}->>'duplicateOfRecorded' is null))`;
  const counts = await tx.select({
    accountId: transactions.accountId, n: sql<number>`count(*) filter (where ${counted})::int`,
    first: sql<string>`(min(${transactions.postedDate}) filter (where ${counted}))::text`, last: sql<string>`(max(${transactions.postedDate}) filter (where ${counted}))::text`,
  }).from(transactions).where(inArray(transactions.accountId, ids)).groupBy(transactions.accountId);
  const c = new Map(counts.map((r) => [r.accountId, r]));
  return new Map(accts.map((a) => [a.id, {
    id: a.id, name: displayAccountName(a.name, a.institution, a.mask), institution: a.institution, mask: a.mask, type: a.type, isActive: a.isActive,
    connected: Boolean(a.ext), count: c.get(a.id)?.n ?? 0, first: c.get(a.id)?.first ?? null, last: c.get(a.id)?.last ?? null,
  }]));
}

/** Open questions: accounts that may be ones Pockit already has, and transactions still to check. */
export async function listReviews(ctx: Ctx) {
  return withUser(ctx.userId, async (tx) => {
    const got = await ifReady(tx, async (sp) => {
      const matches = await sp.select().from(accountMatches).where(and(eq(accountMatches.workspaceId, ctx.workspaceId), eq(accountMatches.status, 'pending')));
      const pairCounts = await sp.select({ matchId: transactionMatches.accountMatchId, n: sql<number>`count(*)::int` }).from(transactionMatches)
        .where(and(eq(transactionMatches.workspaceId, ctx.workspaceId), eq(transactionMatches.status, 'pending'))).groupBy(transactionMatches.accountMatchId);
      return { matches, pairCounts };
    });
    if (!got) return { matches: [], toCheck: 0 };
    const pendingIds = new Set(got.matches.map((m) => m.id));
    const summaries = await accountSummaries(tx, ctx, [...new Set(got.matches.flatMap((m) => [m.newAccountId, m.existingAccountId]))]);
    return {
      matches: got.matches.map((m) => ({
        id: m.id, kind: m.kind, reasons: m.reasons, stats: m.stats,
        newAccount: summaries.get(m.newAccountId) ?? null, existingAccount: summaries.get(m.existingAccountId) ?? null,
        held: got.pairCounts.find((p) => p.matchId === m.id)?.n ?? 0,
      })),
      // Transactions still to check once their account question was answered (the unsure ones).
      toCheck: got.pairCounts.filter((p) => !p.matchId || !pendingIds.has(p.matchId)).reduce((t, p) => t + p.n, 0),
    };
  });
}

/** One question in full: both accounts, and every transaction pair side by side. Without an id: every pair still to check. */
export async function reviewDetail(ctx: Ctx, matchId: string | null) {
  return withUser(ctx.userId, async (tx) => {
    const got = await ifReady(tx, async (sp) => {
      const match = matchId ? (await sp.select().from(accountMatches).where(and(eq(accountMatches.id, matchId), eq(accountMatches.workspaceId, ctx.workspaceId))).limit(1))[0] ?? null : null;
      const pairs = await sp.select().from(transactionMatches).where(and(eq(transactionMatches.workspaceId, ctx.workspaceId),
        matchId ? eq(transactionMatches.accountMatchId, matchId) : eq(transactionMatches.status, 'pending')));
      return { match, pairs };
    });
    if (!got) throw new HistoryNotReady();
    if (matchId && !got.match) return null;
    const txIds = [...new Set(got.pairs.flatMap((p) => [p.incomingTransactionId, p.existingTransactionId]))];
    const rows = txIds.length ? await tx.select({
      id: transactions.id, accountId: transactions.accountId, date: transactions.postedDate, name: transactions.merchantName, description: transactions.description,
      original: transactions.originalDescription, amountMinor: transactions.amountMinor, type: transactions.type, category: categories.name, normal: accounts.normalBalance,
    }).from(transactions).innerJoin(accounts, eq(accounts.id, transactions.accountId)).leftJoin(categories, eq(categories.id, transactions.categoryId))
      .where(and(eq(transactions.workspaceId, ctx.workspaceId), inArray(transactions.id, txIds))) : [];
    const summaries = await accountSummaries(tx, ctx, [...new Set([...rows.map((r) => r.accountId), ...(got.match ? [got.match.newAccountId, got.match.existingAccountId] : [])])]);
    const side = (id: string) => {
      const r = rows.find((x) => x.id === id);
      return r ? { id: r.id, date: r.date, name: r.name ?? r.description, bankText: r.original ?? r.description, category: r.category, account: summaries.get(r.accountId)?.name ?? null, amountMinor: shown(r.type, minor(r.amountMinor), r.normal) } : null;
    };
    return {
      match: got.match ? {
        id: got.match.id, kind: got.match.kind, status: got.match.status, reasons: got.match.reasons, stats: got.match.stats,
        newAccount: summaries.get(got.match.newAccountId) ?? null, existingAccount: summaries.get(got.match.existingAccountId) ?? null,
      } : null,
      pairs: got.pairs
        .map((p) => ({ id: p.id, confidence: p.confidence, reasons: p.reasons, status: p.status, incoming: side(p.incomingTransactionId), existing: side(p.existingTransactionId) }))
        .filter((p) => p.incoming && p.existing)
        .sort((a, b) => b.existing!.date.localeCompare(a.existing!.date)),
    };
  });
}

export type MatchDecision = 'replace' | 'merge' | 'separate';

/**
 * The person's answer to "is this the card you had before?".
 *
 *   replace   The new card takes over. The old one keeps its history but stops
 *             counting as money (or debt) you have, and is linked to its replacement.
 *   merge     One account: the old account's transactions move onto the new one
 *             (each remembers where it came from) and the old account is hidden.
 *   separate  Two accounts. Everything held back comes in as its own transaction.
 *
 * Held transactions: confident matches are kept as duplicates (the original, with
 * any category or name the person gave it, stays; the new copy stays hidden); close
 * calls stay held for the person to check one by one. `duplicate` and `distinct`
 * override that per pair (from the review screen).
 */
export async function decideMatch(ctx: Ctx, matchId: string, decision: MatchDecision, overrides: { duplicate?: string[]; distinct?: string[] } = {}, today: string) {
  return withUser(ctx.userId, async (tx) => {
    const got = await ifReady(tx, async (sp) => (await sp.select().from(accountMatches)
      .where(and(eq(accountMatches.id, matchId), eq(accountMatches.workspaceId, ctx.workspaceId))).for('update').limit(1))[0] ?? null);
    if (got === null) {
      // Either no such question, or 0024 isn't applied: tell them apart.
      const ready = await ifReady(tx, (sp) => sp.select({ id: accountMatches.id }).from(accountMatches).limit(1));
      if (ready === null) throw new HistoryNotReady();
      return { error: 'not-found' as const };
    }
    // Already answered (a second tap, or another device): the first answer stands.
    if (got.status !== 'pending') return { ok: true as const, alreadyDecided: true, status: got.status };
    const pairs = await tx.select().from(transactionMatches).where(and(eq(transactionMatches.accountMatchId, got.id), eq(transactionMatches.status, 'pending')));
    const dup = new Set(overrides.duplicate ?? []); const distinct = new Set(overrides.distinct ?? []);
    const toDuplicate: string[] = []; const toDistinct: string[] = [];
    for (const p of pairs) {
      if (distinct.has(p.id)) toDistinct.push(p.id);
      else if (dup.has(p.id)) toDuplicate.push(p.id);
      else if (decision === 'separate') toDistinct.push(p.id);
      else if (p.confidence !== 'unsure') toDuplicate.push(p.id);
      // else: a close call, still held for the person to check.
    }
    await settlePairs(tx, ctx, pairs.filter((p) => toDuplicate.includes(p.id)), 'duplicate');
    await settlePairs(tx, ctx, pairs.filter((p) => toDistinct.includes(p.id)), 'distinct');

    const [newAcct] = await tx.select().from(accounts).where(eq(accounts.id, got.newAccountId)).limit(1);
    const [oldAcct] = await tx.select().from(accounts).where(eq(accounts.id, got.existingAccountId)).limit(1);
    if (!newAcct || !oldAcct) return { error: 'not-found' as const };
    const newName = displayAccountName(newAcct.name, newAcct.institution, newAcct.mask);
    let moved = 0;
    if (decision === 'replace') {
      const note = `Replaced by ${newName} on ${today}. Its history is kept.`;
      await tx.update(accounts).set({ isActive: false, updatedAt: new Date(), notes: oldAcct.notes ? `${oldAcct.notes}\n${note}` : note }).where(eq(accounts.id, oldAcct.id));
      await tx.insert(accountEvents).values({ workspaceId: ctx.workspaceId, accountId: oldAcct.id, kind: 'replaced_by', otherAccountId: newAcct.id, institution: oldAcct.institution, createdBy: ctx.userId });
    } else if (decision === 'merge') {
      // The old account's history becomes the new one's, each row remembering where it came from.
      const r = await tx.update(transactions).set({
        accountId: newAcct.id, updatedAt: new Date(),
        provenance: sql`coalesce(${transactions.provenance}, '{}'::jsonb) || ${JSON.stringify({ movedFromAccount: { id: oldAcct.id, name: displayAccountName(oldAcct.name, oldAcct.institution, oldAcct.mask), on: today } })}::jsonb`,
      }).where(and(eq(transactions.workspaceId, ctx.workspaceId), eq(transactions.accountId, oldAcct.id), isNull(transactions.deletedAt))).returning({ id: transactions.id });
      moved = r.length;
      // What pointed at the old account now points at the one that carries on.
      for (const table of [goals, holdings, debts, recurringSeries] as const) {
        await tx.update(table).set({ accountId: newAcct.id } as never).where(and(eq(table.workspaceId, ctx.workspaceId), eq(table.accountId, oldAcct.id)));
      }
      const note = `Merged into ${newName} on ${today}.`;
      await tx.update(accounts).set({ isActive: false, deletedAt: new Date(), updatedAt: new Date(), notes: oldAcct.notes ? `${oldAcct.notes}\n${note}` : note }).where(eq(accounts.id, oldAcct.id));
      await tx.insert(accountEvents).values({ workspaceId: ctx.workspaceId, accountId: oldAcct.id, kind: 'merged_into', otherAccountId: newAcct.id, institution: oldAcct.institution, createdBy: ctx.userId, details: { moved } });
    } else {
      await tx.insert(accountEvents).values({ workspaceId: ctx.workspaceId, accountId: newAcct.id, kind: 'kept_separate', otherAccountId: oldAcct.id, institution: newAcct.institution, createdBy: ctx.userId });
    }
    await tx.update(accountMatches).set({ status: decision === 'replace' ? 'replaced' : decision === 'merge' ? 'merged' : 'separate', decidedBy: ctx.userId, decidedAt: new Date() })
      .where(eq(accountMatches.id, got.id));
    return { ok: true as const, duplicates: toDuplicate.length, broughtIn: toDistinct.length, stillToCheck: pairs.length - toDuplicate.length - toDistinct.length, moved };
  });
}

/** Settle held pairs: a duplicate stays hidden (the original stands); a distinct one comes back. */
async function settlePairs(tx: Tx, ctx: Ctx, pairs: { id: string; incomingTransactionId: string }[], status: 'duplicate' | 'distinct') {
  if (!pairs.length) return;
  await tx.update(transactionMatches).set({ status, decidedAt: new Date() }).where(inArray(transactionMatches.id, pairs.map((p) => p.id)));
  const ids = pairs.map((p) => p.incomingTransactionId);
  if (status === 'distinct') {
    await tx.update(transactions).set({ deletedAt: null, updatedAt: new Date() }).where(and(eq(transactions.workspaceId, ctx.workspaceId), inArray(transactions.id, ids), isNotNull(transactions.deletedAt)));
  } else {
    await tx.update(transactions).set({ updatedAt: new Date(), provenance: sql`coalesce(${transactions.provenance}, '{}'::jsonb) || '{"duplicateOfRecorded": true}'::jsonb` })
      .where(and(eq(transactions.workspaceId, ctx.workspaceId), inArray(transactions.id, ids)));
  }
}

/** The person's call on individual held transactions: the same one, or two real ones. */
export async function decidePairs(ctx: Ctx, decisions: { id: string; status: 'duplicate' | 'distinct' }[]) {
  return withUser(ctx.userId, async (tx) => {
    const ids = decisions.map((d) => d.id);
    const got = await ifReady(tx, (sp) => sp.select({ id: transactionMatches.id, incomingTransactionId: transactionMatches.incomingTransactionId }).from(transactionMatches)
      .where(and(eq(transactionMatches.workspaceId, ctx.workspaceId), inArray(transactionMatches.id, ids), eq(transactionMatches.status, 'pending'))).for('update'));
    if (got === null) throw new HistoryNotReady();
    const by = new Map(decisions.map((d) => [d.id, d.status]));
    await settlePairs(tx, ctx, got.filter((p) => by.get(p.id) === 'duplicate'), 'duplicate');
    await settlePairs(tx, ctx, got.filter((p) => by.get(p.id) === 'distinct'), 'distinct');
    return { decided: got.length };
  });
}

/** Accounts Pockit no longer hears from (disconnected, replaced, closed), with their history still here. */
export async function pastAccounts(ctx: Ctx) {
  return withUser(ctx.userId, async (tx) => {
    const rows = await tx.select({ id: accounts.id }).from(accounts)
      .where(and(eq(accounts.workspaceId, ctx.workspaceId), eq(accounts.isActive, false), isNull(accounts.deletedAt)));
    const summaries = await accountSummaries(tx, ctx, rows.map((r) => r.id));
    const events = await ifReady(tx, (sp) => sp.select().from(accountEvents).where(and(eq(accountEvents.workspaceId, ctx.workspaceId), inArray(accountEvents.accountId, rows.length ? rows.map((r) => r.id) : ['00000000-0000-0000-0000-000000000000'])))
      .orderBy(desc(accountEvents.createdAt))) ?? [];
    const names = await accountSummaries(tx, ctx, [...new Set(events.map((e) => e.otherAccountId).filter((x): x is string => Boolean(x)))]);
    return rows.map((r) => {
      const s = summaries.get(r.id)!;
      const e = events.find((x) => x.accountId === r.id);
      return {
        ...s,
        why: e?.kind === 'replaced_by' ? `Replaced by ${(() => { const o = names.get(e.otherAccountId ?? ''); return o ? `${o.name}${o.mask && !o.name.includes(o.mask) ? ` ••${o.mask}` : ''}` : 'a new card'; })()}`
          : e?.kind === 'disconnected' ? `Disconnected ${e.createdAt.toISOString().slice(0, 10)}` : 'No longer updating',
      };
    }).filter((a) => a.count > 0);
  });
}

/**
 * Something the bank still posts to a card that was replaced (a late refund) or to an
 * account merged into another. It's real money, so it's never dropped:
 *   - replaced: it goes on the old card's own history (which still counts in its month);
 *   - merged: it goes on the account it was merged into.
 * Either way it's first compared with the account that took over, because banks
 * sometimes send the same transaction on both: a look-alike is held for the person
 * to check, like any other possible duplicate.
 */
export async function routeRetired(tx: Tx, ctx: Ctx, rows: IncomingRow[], retired: Map<string, { deleted: boolean }>): Promise<{ target: Map<string, string>; holds: Map<string, Hold> }> {
  const target = new Map<string, string>();
  const holds = new Map<string, Hold>();
  if (!rows.length) return { target, holds };
  const ids = [...new Set(rows.map((r) => r.accountId))];
  const events = await ifReady(tx, (sp) => sp.select({ accountId: accountEvents.accountId, other: accountEvents.otherAccountId, kind: accountEvents.kind, at: accountEvents.createdAt })
    .from(accountEvents).where(and(eq(accountEvents.workspaceId, ctx.workspaceId), inArray(accountEvents.accountId, ids), inArray(accountEvents.kind, ['replaced_by', 'merged_into'])))
    .orderBy(desc(accountEvents.createdAt))) ?? [];
  const successor = new Map<string, string>();
  for (const e of events) if (e.other && !successor.has(e.accountId)) successor.set(e.accountId, e.other);
  const successors = [...new Set(successor.values())];
  const minDay = rows.reduce((m, r) => (r.date < m ? r.date : m), rows[0]!.date);
  const since = new Date(Date.parse(`${minDay}T12:00:00Z`) - 10 * 86_400_000).toISOString().slice(0, 10);
  const theirs = successors.length ? await tx.select({
    id: transactions.id, accountId: transactions.accountId, date: transactions.postedDate, amountMinor: transactions.amountMinor, currency: transactions.currency,
    description: transactions.description, original: transactions.originalDescription, merchantName: transactions.merchantName,
  }).from(transactions).where(and(eq(transactions.workspaceId, ctx.workspaceId), inArray(transactions.accountId, successors), isNull(transactions.deletedAt), gte(transactions.postedDate, since))) : [];
  for (const id of ids) {
    const next = successor.get(id);
    const mine = rows.filter((r) => r.accountId === id);
    // Merged away (hidden): onto the account that carries on. Replaced: its own history.
    for (const r of mine) target.set(r.key, retired.get(id)?.deleted && next ? next : id);
    if (!next) continue;
    const { pairs } = matchTransactions(
      mine.map((r) => ({ id: r.key, date: r.date, amountMinor: r.amountMinor, currency: r.currency, description: r.description, merchantName: r.merchantName })),
      theirs.filter((t) => t.accountId === next).map((t) => ({ id: t.id, date: t.date, amountMinor: minor(t.amountMinor), currency: t.currency, description: t.original ?? t.description, merchantName: t.merchantName })),
    );
    for (const p of pairs) holds.set(p.incomingId, { accountMatchId: null, existingId: p.existingId, confidence: p.confidence, score: p.score, reasons: p.reasons });
  }
  return { target, holds };
}

/* ------------------------------------------------------------------ */
/* Bringing back what was removed with a bank                          */
/* ------------------------------------------------------------------ */

/** Each bank whose transactions were removed when it was disconnected, and how many can come back. */
export async function removedBatches(ctx: Ctx) {
  return withUser(ctx.userId, async (tx) => {
    const rows = await tx.execute(sql`
      select provenance->'removedWithBank'->>'connectionId' as "connectionId",
             max(provenance->'removedWithBank'->>'institution') as institution,
             max(provenance->'removedWithBank'->>'on') as "on",
             count(*)::int as count
        from pockit.transactions
       where workspace_id = ${ctx.workspaceId} and deleted_at is not null and provenance ? 'removedWithBank'
       group by 1 order by 3 desc`) as unknown as { connectionId: string; institution: string | null; on: string; count: number }[];
    return [...rows];
  });
}

/**
 * Bring back what was removed with a bank. Each one returns to its own account
 * (shown again under Past accounts if it had been hidden), unless the same
 * transaction is already back in Pockit, for example because the bank was connected
 * again since. Those are skipped, so restoring never counts anything twice.
 */
export async function restoreRemoved(ctx: Ctx, connectionId: string) {
  return withUser(ctx.userId, async (tx) => {
    // One restore per bank at a time: a second tap waits, then finds nothing left to restore.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`restore:${ctx.workspaceId}:${connectionId}`}))`);
    const gone = await tx.select({
      id: transactions.id, accountId: transactions.accountId, date: transactions.postedDate, amountMinor: transactions.amountMinor, currency: transactions.currency,
      description: transactions.description, original: transactions.originalDescription, merchantName: transactions.merchantName,
    }).from(transactions).where(and(eq(transactions.workspaceId, ctx.workspaceId), isNotNull(transactions.deletedAt),
      sql`${transactions.provenance}->'removedWithBank'->>'connectionId' = ${connectionId}`));
    if (!gone.length) return { restored: 0, skipped: 0 };
    const accts = await tx.select({ id: accounts.id, type: accounts.type, institution: accounts.institution, deletedAt: accounts.deletedAt }).from(accounts).where(eq(accounts.workspaceId, ctx.workspaceId));
    const info = new Map(accts.map((a) => [a.id, a]));
    // Already back? Compared with live transactions on accounts of the same kind at the same bank.
    const from = gone.reduce((m, g) => (g.date < m ? g.date : m), gone[0]!.date);
    const live = await tx.select({
      id: transactions.id, accountId: transactions.accountId, date: transactions.postedDate, amountMinor: transactions.amountMinor, currency: transactions.currency,
      description: transactions.description, original: transactions.originalDescription, merchantName: transactions.merchantName,
    }).from(transactions).where(and(eq(transactions.workspaceId, ctx.workspaceId), isNull(transactions.deletedAt),
      gte(transactions.postedDate, new Date(Date.parse(`${from}T12:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10))));
    const asMatch = (r: (typeof gone)[number]) => ({ id: r.id, date: r.date, amountMinor: minor(r.amountMinor), currency: r.currency, description: r.original ?? r.description, merchantName: r.merchantName });
    const skip = new Set<string>();
    for (const accountId of new Set(gone.map((g) => g.accountId))) {
      const me = info.get(accountId);
      const peers = live.filter((l) => l.accountId !== accountId && info.get(l.accountId)?.type === me?.type && sameInstitution(info.get(l.accountId)?.institution ?? null, me?.institution ?? null));
      const { pairs } = matchTransactions(gone.filter((g) => g.accountId === accountId).map(asMatch), peers.map(asMatch));
      for (const p of pairs) if (p.confidence !== 'unsure') skip.add(p.incomingId);
    }
    const back = gone.filter((g) => !skip.has(g.id)).map((g) => g.id);
    for (let i = 0; i < back.length; i += 500) {
      await tx.update(transactions).set({ deletedAt: null, updatedAt: new Date(), provenance: sql`${transactions.provenance} - 'removedWithBank'` })
        .where(and(eq(transactions.workspaceId, ctx.workspaceId), inArray(transactions.id, back.slice(i, i + 500))));
    }
    // An account hidden because everything on it was removed shows again (as a past account).
    const reopened = [...new Set(gone.filter((g) => back.includes(g.id)).map((g) => g.accountId))].filter((id) => info.get(id)?.deletedAt);
    if (reopened.length) await tx.update(accounts).set({ deletedAt: null, updatedAt: new Date() }).where(inArray(accounts.id, reopened));
    // Skipped ones are already in Pockit: they stop being offered.
    if (skip.size) await tx.update(transactions).set({ provenance: sql`(${transactions.provenance} - 'removedWithBank') || '{"restoreSkipped": true}'::jsonb` })
      .where(and(eq(transactions.workspaceId, ctx.workspaceId), inArray(transactions.id, [...skip])));
    return { restored: back.length, skipped: skip.size };
  });
}
