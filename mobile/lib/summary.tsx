import { AppState } from 'react-native';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';
import { PREVIEW, useSession } from './session';
import { previewSummary } from '@/data/preview';
import { checkBudgetAlerts, syncBillReminders } from './reminders';

export interface Summary {
  currency: string;
  today: string;
  hasData: boolean;
  hasBalance: boolean;
  /** Bank connection: switched on for this server, and whether this person has connected one. */
  bank?: { available: boolean; connected: boolean };
  /** The space being viewed — a shared household shows its name on Home. */
  space?: { name: string; shared: boolean };
  /** The monthly plan: income − bills − debt − budgets − savings = free. */
  plan?: {
    incomeMinor: number; billsMinor: number; debtMinor: number; budgetsMinor: number; savingsMinor: number; freeMinor: number;
    income: { name: string; monthlyMinor: number }[];
    bills: { name: string; monthlyMinor: number; kind: 'bill' | 'debt' | 'saving' }[];
    goals: { id: string; name: string; monthlyMinor: number; paused: boolean }[];
  };
  /** Right now, line by line: an estimate built from real balances. */
  allowance?: {
    availableMinor: number; bankMinor: number; cardsMinor: number; billsMinor: number; savingsLeftMinor: number; plannedLeftMinor: number;
    payday: string | null;
    lines: { key: 'bank' | 'cards' | 'bills' | 'savings' | 'planned' | 'available'; label: string; minor: number }[];
  };
  /** Next calendar month from what's scheduled in it. */
  nextMonth?: {
    month: string; freeMinor: number; cardPaymentsMinor: number; missing: ('payday' | 'budgets')[];
    lines: { key: 'income' | 'bills' | 'debt' | 'budgets' | 'savings'; label: string; minor: number; items: { name: string; minor: number; date?: string; note?: string }[] }[];
  };
  /** Money in this month, reconciled with expected paydays (nothing counted twice). */
  incomeMonth?: {
    receivedPay: { id: string; name: string; date: string; amountMinor: number; forDate: string | null }[];
    extra: { id: string; name: string; date: string; amountMinor: number }[];
    refunds: { id: string; name: string; date: string; amountMinor: number }[];
    upcoming: { seriesKey: string; name: string; date: string; amountMinor: number }[];
    notSeen: { seriesKey: string; name: string; date: string; amountMinor: number }[];
    transfersInMinor: number; receivedPayMinor: number; extraMinor: number; refundsMinor: number; upcomingMinor: number; notSeenMinor: number; projectedMinor: number;
  };
  /** Per card: owed at the bank, the statement, purchases since it. */
  /** Pock's insight cards: how many are new since last opened (the dot), and the most pressing. */
  guidance?: { unseen: number; count: number; top: { title: string; tone: string } | null };
  cardDetail?: {
    id: string; name: string; balanceMinor: number; statementMinor: number | null; dueDate: string | null; statementDate: string | null; sinceStatementMinor: number | null; sinceStatementCount: number;
    /** The bank's balance, a payment on its way to it, and the balance once that arrives. */
    owedMinor?: number; onItsWayMinor?: number; owedAfterPaymentsMinor?: number;
    /** The last statement, what's still due from it, and the minimum. */
    statementBalanceMinor?: number | null; stillDueMinor?: number | null; minimumMinor?: number | null;
  }[];
  /** Card payments that left an everyday account and haven't reached the card yet, or need matching. */
  cardPayments?: { transactionId: string; amountMinor: number; date: string; state: 'on-its-way' | 'needs-match'; from: string; cardId: string | null; card: string | null }[];
  month?: { incomeMinor: number; spentMinor: number; savedMinor: number; prevIncomeMinor: number; prevSpentMinor: number; prevSpentSoFarMinor?: number };
  calendar?: { date: string; name: string; amountMinor: number; kind: 'bill' | 'income' | 'saving' | 'goal' }[];
  insights?: { key: string; headline: string; detail: string | null; severity: 'info' | 'notice' | 'attention'; parts?: { label: string; value: string }[] | null }[];
  history?: { month: string; incomeMinor: number; spentMinor: number }[];
  /** Split expenses still waiting on money back. */
  owed?: { minor: number; count: number };
  home: {
    safeToSpendMinor: number;
    explanation: string;
    short: boolean;
    daysLeft: number;
    nextIncome: { name: string; date: string; amountMinor: number } | null;
    upcoming: { name: string; date: string; amountMinor: number }[];
    /** Credit card payments coming up (reminders: card balances already count against safe to spend). */
    cards?: CardDue[];
    /** Every account in the safe-to-spend sum, and what's set aside. */
    parts?: { id: string; name: string; type: string; minor: number; role: 'spending' | 'card' | 'set-aside'; bankMinor?: number; onItsWayMinor?: number }[];
    /** Bills counted before payday (or this month when no pay is known). */
    dueBeforePaydayMinor?: number;
    trend: { month: string; netMinor: number }[];
  };
  spending: {
    spentMinor: number;
    spentDeltaMinor: number | null;
    periodStart?: string;
    periodEnd?: string;
    daily?: { date: string; amountMinor: number }[];
    budgetMinor: number | null;
    categories: { id: string; name: string; icon: string | null; amountMinor: number; budgetMinor: number | null }[];
    recent: { id: string; name: string; date: string; amountMinor: number; icon: string | null; category: string | null }[];
  };
  goals: {
    id: string; name: string; currentMinor: number; targetMinor: number; targetDate: string | null;
    monthlyMinor: number | null; achieved: boolean; status: 'done' | 'open' | 'behind' | 'on_track';
    plannedMinor?: number | null; paused?: boolean; /** Saving starts in this later month (YYYY-MM-01). */ startsOn?: string | null; contributedThisMonthMinor?: number; projected?: string | null; neededMinor?: number | null;
  }[];
  invest: {
    totalValueMinor: number;
    gainMinor: number;
    gainPct: number | null;
    totals?: { currency: string; valueMinor: number; gainMinor: number; gainPct: number | null; recordedCount: number }[];
    holdings: { id?: string; symbol: string | null; name: string; currency?: string; valueMinor: number; gainMinor: number; changePct: number | null; valuation?: 'quote' | 'recorded'; source?: string; asOf?: string | null }[];
    watchlist: { symbol: string; name: string; currency?: string | null; priceMinor: number | null; changePct: number | null; simulated?: boolean; source?: string | null; asOf?: string | null }[];
  };
}

interface SummaryValue {
  data: Summary | null;
  error: string | null;
  refreshing: boolean;
  refresh: () => Promise<void>;
}

const Ctx = createContext<SummaryValue | null>(null);

/**
 * One request feeds all four tabs, loaded once when the tabs appear and again on
 * pull-to-refresh. The last good copy stays on screen if a refresh fails, so a
 * dropped connection shows a note rather than blanking someone's balance.
 */
/** Connected banks catch up in the background (only if stale), then the numbers refresh again. */
function catchUp(refresh: () => Promise<void>) {
  void api<{ synced: { ok: boolean; added?: number; updated?: number }[] }>('/api/mobile/bank/sync', { body: { ifStale: true } })
    .then((r) => { if (r.synced.some((x) => x.ok)) void refresh(); }).catch(() => {});
}

export function SummaryProvider({ children }: { children: ReactNode }) {
  const { status } = useSession();
  const [data, setData] = useState<Summary | null>(PREVIEW ? previewSummary : null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    if (PREVIEW) return;
    setRefreshing(true);
    try {
      const next = await api<Summary>('/api/mobile/summary');
      setData(next);
      // Fresh bills mean fresh reminders; failures here never block the numbers.
      void syncBillReminders(next).catch(() => {});
      void checkBudgetAlerts(next).catch(() => {});
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your numbers.');
    } finally { setRefreshing(false); }
  }, []);

  const { demo } = useSession();
  useEffect(() => {
    // Demo shows sample figures; leaving it (or signing out) must not leave them behind.
    if (PREVIEW) { setData(previewSummary); return; }
    if (status === 'signed-in') {
      void refresh();
      catchUp(refresh);
    }
    else setData(null);
  }, [status, demo, refresh]);

  // Coming back to Pockit after a while: banks catch up (if they haven't in the
  // last half hour) and the numbers refresh, so new purchases are just there.
  useEffect(() => {
    if (status !== 'signed-in' || PREVIEW) return;
    let away = 0;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') { away = Date.now(); return; }
      if (away && Date.now() - away > 5 * 60_000) { void refresh(); catchUp(refresh); }
    });
    return () => sub.remove();
  }, [status, refresh]);

  return <Ctx.Provider value={{ data, error, refreshing, refresh }}>{children}</Ctx.Provider>;
}

export function useSummary() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSummary outside SummaryProvider');
  return v;
}

export interface CardDue {
  id: string; name: string; mask: string | null; dueDate: string; daysLeft: number;
  statementMinor: number | null; minimumMinor: number | null; paid: boolean; source: 'statement' | 'day';
}
