/**
 * Is a newly connected account one Pockit already has? And which of its
 * transactions are already recorded?
 *
 * Pure and deterministic, like duplicate detection for imports (finance/duplicates.ts,
 * whose pair score this reuses): the same history always gives the same answer, and
 * every answer carries its reasons in words. Nothing here decides anything for the
 * person: it proposes, and a person chooses. An AI never makes this call.
 *
 * Why not just the card number? A replacement card has a new number, and a
 * reconnected bank gives every account and transaction new ids. So the evidence is:
 *   - the bank, the kind of account and its currency (required to agree);
 *   - the last four digits and the account's name (strong when they agree);
 *   - the transactions themselves: matched one to one on exact amount, date and
 *     merchant, so two real $5.25 coffees on the same day stay two;
 *   - when the old account went quiet and the new one began (a replacement card
 *     takes over where the old one stopped).
 */
import { scorePair } from '@/lib/finance/duplicates';
import { diffDays } from '@/lib/finance/period';
import { shortInstitution } from './names';

/* ------------------------------------------------------------------ */
/* Transactions, one to one                                            */
/* ------------------------------------------------------------------ */

export interface MatchTxn {
  id: string;
  date: string;
  /** Signed, in the account's own direction (a purchase on a card is positive). */
  amountMinor: bigint;
  currency: string;
  description: string;
  merchantName: string | null;
}

export type MatchConfidence = 'certain' | 'likely' | 'unsure';

export interface TxnPair {
  incomingId: string;
  existingId: string;
  confidence: MatchConfidence;
  score: number;
  reasons: string[];
}

/**
 * Pair incoming transactions with existing ones, each used at most once. The best
 * pairs are taken first, so with two identical coffees on each side both pair up,
 * and with two incoming and one existing, one pairs and one is new.
 *
 * Amount must be exactly equal, in the same direction and currency: a bank
 * re-sending a transaction never changes its amount. Dates may differ by up to
 * five days (posting vs. purchase date, or a different provider), with the score
 * falling as they drift.
 */
export function matchTransactions(incoming: readonly MatchTxn[], existing: readonly MatchTxn[]): { pairs: TxnPair[]; unmatched: string[] } {
  const byAmount = new Map<string, MatchTxn[]>();
  for (const e of existing) {
    const k = `${e.currency}|${e.amountMinor}`;
    byAmount.set(k, [...(byAmount.get(k) ?? []), e]);
  }
  const candidates: (TxnPair & { gap: number })[] = [];
  for (const t of incoming) {
    for (const e of byAmount.get(`${t.currency}|${t.amountMinor}`) ?? []) {
      // Both sides are on "the same account" for this comparison: that's the question being asked.
      const m = scorePair(
        { postedDate: t.date, amountMinor: t.amountMinor, merchantName: t.merchantName, description: t.description, accountId: 'acct' },
        { id: e.id, postedDate: e.date, amountMinor: e.amountMinor, merchantName: e.merchantName, description: e.description, accountId: 'acct' },
      );
      if (m.score < 50) continue;
      const confidence: MatchConfidence = m.confidence === 'certain' ? 'certain' : m.confidence === 'likely' ? 'likely' : 'unsure';
      const reasons = m.reasons.filter((r) => r.points > 0 && r.factor !== 'account').map((r) => r.detail);
      candidates.push({ incomingId: t.id, existingId: e.id, confidence, score: m.score, reasons, gap: Math.abs(diffDays(t.date, e.date)) });
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.gap - b.gap || a.incomingId.localeCompare(b.incomingId) || a.existingId.localeCompare(b.existingId));
  const usedIn = new Set<string>();
  const usedEx = new Set<string>();
  const pairs: TxnPair[] = [];
  for (const c of candidates) {
    if (usedIn.has(c.incomingId) || usedEx.has(c.existingId)) continue;
    usedIn.add(c.incomingId); usedEx.add(c.existingId);
    pairs.push({ incomingId: c.incomingId, existingId: c.existingId, confidence: c.confidence, score: c.score, reasons: c.reasons });
  }
  return { pairs, unmatched: incoming.filter((t) => !usedIn.has(t.id)).map((t) => t.id) };
}

/* ------------------------------------------------------------------ */
/* Accounts                                                            */
/* ------------------------------------------------------------------ */

export interface MatchAccount {
  id: string;
  name: string;
  type: string;
  currency: string;
  institution: string | null;
  mask: string | null;
  /** Still connected to a bank and updating. */
  connected: boolean;
  /** The bank used to send it and no longer lists it (a card it replaced). */
  gone?: boolean;
  isActive: boolean;
  txns: MatchTxn[];
}

export type AccountMatchKind = 'reconnect' | 'replacement' | 'overlap';

export interface AccountAssessment {
  existingAccountId: string;
  kind: AccountMatchKind;
  /** 0-100. Shown to the person only as words; used to rank. */
  score: number;
  reasons: string[];
  pairs: TxnPair[];
  stats: {
    incomingInOverlap: number;
    matched: number;
    certain: number;
    likely: number;
    unsure: number;
    overlapFrom: string | null;
    overlapTo: string | null;
    existingLastDate: string | null;
    incomingFirstDate: string | null;
  };
}

/** Banks name themselves differently in different places: "American Express (Canada)" and "Amex". */
export function sameInstitution(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const norm = (s: string) => shortInstitution(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  return norm(a) === norm(b);
}

const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !/^\d+$/.test(w)));
function nameSimilarity(a: string, b: string, institution: string | null): number {
  const strip = (s: string) => (institution ? s.replace(institution, '') : s);
  const A = words(strip(a)); const B = words(strip(b));
  if (!A.size || !B.size) return 0;
  let both = 0;
  for (const w of A) if (B.has(w)) both++;
  return both / (A.size + B.size - both);
}

const minDate = (xs: MatchTxn[]) => xs.reduce<string | null>((m, t) => (m === null || t.date < m ? t.date : m), null);
const maxDate = (xs: MatchTxn[]) => xs.reduce<string | null>((m, t) => (m === null || t.date > m ? t.date : m), null);

/** Below this an account is not worth asking about: it's simply a new account. */
export const ASK_THRESHOLD = 50;

/**
 * Compare a newly connected account with the accounts already here. Returns the
 * ones worth asking about, best first. An empty list means: a new account.
 *
 * Kinds:
 *   overlap      much of the new account's history is already recorded on that one
 *   reconnect    the same bank, kind and last four digits as an account that was
 *                disconnected (or added by hand)
 *   replacement  a card at the same bank whose old card went quiet as this one began
 */
export function assessAccount(incoming: MatchAccount, existing: readonly MatchAccount[]): AccountAssessment[] {
  const out: AccountAssessment[] = [];
  const firstIn = minDate(incoming.txns);
  for (const old of existing) {
    if (old.id === incoming.id) continue;
    if (old.type !== incoming.type || old.currency !== incoming.currency) continue;
    const bank = sameInstitution(old.institution, incoming.institution);
    // A typed-in account has no bank name; only its history can tie it to this one.
    if (!bank && old.institution) continue;

    // Only the stretch both accounts cover can overlap.
    const oldFirst = minDate(old.txns); const oldLast = maxDate(old.txns);
    const inLast = maxDate(incoming.txns);
    const from = oldFirst && firstIn ? (oldFirst > firstIn ? oldFirst : firstIn) : null;
    const to = oldLast && inLast ? (oldLast < inLast ? oldLast : inLast) : null;
    const pad = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const inWindow = from && to && from <= to ? incoming.txns.filter((t) => t.date >= pad(from, -5) && t.date <= pad(to, 5)) : [];
    const exWindow = from && to && from <= to ? old.txns.filter((t) => t.date >= pad(from, -5) && t.date <= pad(to, 5)) : [];
    const { pairs } = matchTransactions(inWindow, exWindow);
    const certain = pairs.filter((p) => p.confidence === 'certain').length;
    const likely = pairs.filter((p) => p.confidence === 'likely').length;
    const unsure = pairs.length - certain - likely;
    const strong = certain + likely;
    const ratio = inWindow.length ? strong / inWindow.length : 0;

    const sameMask = Boolean(old.mask && incoming.mask && old.mask === incoming.mask);
    const nameSim = nameSimilarity(old.name, incoming.name, incoming.institution);
    const quietDays = oldLast && firstIn ? diffDays(oldLast, firstIn) : null;
    const reasons: string[] = [];
    let score = 0;
    if (bank) { score += 15; reasons.push(`Same bank (${shortInstitution(incoming.institution!)})`); }
    if (sameMask) { score += 25; reasons.push(`Same last four digits (••${incoming.mask})`); }
    else if (old.mask && incoming.mask) reasons.push(`Different card number (••${old.mask} before, ••${incoming.mask} now)`);
    if (nameSim >= 0.5) { score += 10; reasons.push('Same account name'); }
    if (!old.connected) { score += 5; reasons.push(old.gone ? 'Your bank no longer lists the earlier one' : old.isActive ? 'The earlier one isn’t connected to a bank' : 'The earlier one was disconnected or closed'); }
    if (strong >= 3 && ratio >= 0.5) { score += 45; reasons.push(`${strong} of ${inWindow.length} transactions in the same weeks are already in Pockit`); }
    else if (strong >= 2 && ratio >= 0.2) { score += 20; reasons.push(`${strong} transactions are already in Pockit`); }

    let kind: AccountMatchKind | null = null;
    if (strong >= 3 && ratio >= 0.5) kind = !sameMask && old.mask && incoming.mask && bank ? 'replacement' : sameMask || !old.connected ? 'reconnect' : 'overlap';
    else if (bank && sameMask && !old.connected) kind = 'reconnect';
    else if (bank && incoming.type === 'credit_card' && !sameMask && quietDays !== null && quietDays >= -10 && quietDays <= 60 && (!old.connected || !old.isActive || quietDays >= 0)) {
      // The old card went quiet around when this one began: often a lost or replaced card.
      score += 20;
      reasons.push(quietDays > 0 ? `The earlier card stopped ${quietDays} day${quietDays === 1 ? '' : 's'} before this one started` : 'This card started as the earlier one stopped');
      kind = 'replacement';
    }
    if (!kind || score < ASK_THRESHOLD) continue;
    out.push({
      existingAccountId: old.id, kind, score: Math.min(100, score), reasons, pairs,
      stats: {
        incomingInOverlap: inWindow.length, matched: pairs.length, certain, likely, unsure,
        overlapFrom: from && to && from <= to ? from : null, overlapTo: from && to && from <= to ? to : null,
        existingLastDate: oldLast, incomingFirstDate: firstIn,
      },
    });
  }
  return out.sort((a, b) => b.score - a.score);
}
