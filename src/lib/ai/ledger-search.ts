/**
 * Finding transactions for Pock: "Magna Electronics purchases under $5", "everything
 * at Uber last month", "what's uncategorised". Pure and deterministic, so the same
 * words always find the same transactions, and what Pock proposes to change is
 * exactly what it showed the person.
 */

export interface SearchRow {
  id: string;
  date: string;
  name: string;
  /** The bank's own wording, when different from the cleaned-up name. */
  bankText: string | null;
  /** Magnitude in cents. */
  amountMinor: number;
  /** Money in (income, refund) or out. */
  incoming: boolean;
  type: string;
  categoryId: string | null;
  categoryName: string | null;
  accountName: string | null;
}

export interface SearchFilter {
  /** Words that must all appear in the name or the bank's wording, in any order. Partial words count ("magna electron"). */
  text?: string;
  /** Strictly below this many dollars ("under $5"). */
  amountUnder?: number;
  /** Strictly above. */
  amountOver?: number;
  /** At most / at least, inclusive. */
  amountAtMost?: number;
  amountAtLeast?: number;
  from?: string;
  to?: string;
  /** A category name, or "none" for uncategorised. Includes its sub-categories. */
  category?: string;
  account?: string;
  /** spending (default): purchases and refunds; income; any. */
  kind?: 'spending' | 'income' | 'any';
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();

export function describeFilter(f: SearchFilter): string {
  const parts: string[] = [];
  if (f.text) parts.push(`matching “${f.text}”`);
  const $ = (n: number) => `$${n % 1 ? n.toFixed(2) : n}`;
  if (f.amountUnder !== undefined) parts.push(`under ${$(f.amountUnder)}`);
  if (f.amountAtMost !== undefined) parts.push(`${$(f.amountAtMost)} or less`);
  if (f.amountOver !== undefined) parts.push(`over ${$(f.amountOver)}`);
  if (f.amountAtLeast !== undefined) parts.push(`${$(f.amountAtLeast)} or more`);
  if (f.from && f.to) parts.push(`${f.from} to ${f.to}`);
  else if (f.from) parts.push(`since ${f.from}`);
  else if (f.to) parts.push(`until ${f.to}`);
  if (f.category) parts.push(f.category === 'none' ? 'with no category' : `in ${f.category}`);
  if (f.account) parts.push(`on ${f.account}`);
  return parts.join(' · ');
}

/**
 * Which rows match. `categoryScope` turns a category name into the set of ids it
 * covers (itself and its children); null means no such category.
 */
export function searchTransactions(rows: readonly SearchRow[], f: SearchFilter, categoryScope: (name: string) => Set<string> | null): { rows: SearchRow[]; error?: string } {
  const words = f.text ? norm(f.text).split(' ').filter(Boolean) : [];
  let scope: Set<string> | 'none' | null = null;
  if (f.category) {
    if (norm(f.category) === 'none' || norm(f.category) === 'uncategorised' || norm(f.category) === 'uncategorized') scope = 'none';
    else {
      scope = categoryScope(f.category);
      if (!scope) return { rows: [], error: `There's no category called "${f.category}".` };
    }
  }
  const acct = f.account ? norm(f.account) : null;
  const kind = f.kind ?? 'spending';
  const out = rows.filter((r) => {
    if (kind === 'spending' && r.type !== 'expense' && r.type !== 'refund') return false;
    if (kind === 'income' && r.type !== 'income') return false;
    if (words.length) {
      const hay = norm(`${r.name} ${r.bankText ?? ''}`);
      if (!words.every((w) => hay.includes(w))) return false;
    }
    const dollars = r.amountMinor / 100;
    if (f.amountUnder !== undefined && !(dollars < f.amountUnder)) return false;
    if (f.amountOver !== undefined && !(dollars > f.amountOver)) return false;
    if (f.amountAtMost !== undefined && !(dollars <= f.amountAtMost)) return false;
    if (f.amountAtLeast !== undefined && !(dollars >= f.amountAtLeast)) return false;
    if (f.from && r.date < f.from) return false;
    if (f.to && r.date > f.to) return false;
    if (scope === 'none' && r.categoryId) return false;
    if (scope instanceof Set && !(r.categoryId && scope.has(r.categoryId))) return false;
    if (acct && !norm(r.accountName ?? '').includes(acct)) return false;
    return true;
  });
  return { rows: out };
}

/** What Pock reads back: enough to see what was found and to tell look-alikes apart, without every row. */
export function summarizeSearch(found: readonly SearchRow[], limit = 25) {
  const total = (xs: readonly SearchRow[]) => xs.reduce((t, r) => t + (r.incoming ? -r.amountMinor : r.amountMinor), 0) / 100;
  const group = (key: (r: SearchRow) => string) => {
    const m = new Map<string, SearchRow[]>();
    for (const r of found) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
    return [...m].sort((a, b) => b[1].length - a[1].length);
  };
  return {
    count: found.length,
    netSpentDollars: Math.round(total(found) * 100) / 100,
    /** The different names these go by: how Pock spots "MAGNA ELECTRONICS CAFE" vs "MAGNA PAYROLL". */
    names: group((r) => r.name).slice(0, 15).map(([name, xs]) => ({ name, count: xs.length, dollars: Math.round(total(xs) * 100) / 100 })),
    categories: group((r) => r.categoryName ?? 'no category').map(([name, xs]) => ({ name, count: xs.length })),
    amountRange: found.length ? { smallest: Math.min(...found.map((r) => r.amountMinor)) / 100, largest: Math.max(...found.map((r) => r.amountMinor)) / 100 } : null,
    dateRange: found.length ? { first: found.reduce((m, r) => (r.date < m ? r.date : m), found[0]!.date), last: found.reduce((m, r) => (r.date > m ? r.date : m), found[0]!.date) } : null,
    examples: found.slice(0, limit).map((r) => ({ date: r.date, name: r.name, bankText: r.bankText !== r.name ? r.bankText : undefined, dollars: (r.incoming ? 1 : -1) * r.amountMinor / 100, category: r.categoryName ?? 'none', account: r.accountName })),
  };
}
