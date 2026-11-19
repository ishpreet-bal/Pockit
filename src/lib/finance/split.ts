/**
 * Splitting a shared space's spending evenly: who paid what, each person's fair
 * share, and the fewest payments that square everyone up.
 */
export interface Member { id: string; name: string }
export interface SplitResult {
  totalMinor: number;
  shareMinor: number;
  people: { id: string; name: string; paidMinor: number; balanceMinor: number }[]; // + = is owed money
  settle: { from: string; to: string; amountMinor: number }[];
}

export function splitEvenly(members: Member[], paid: Map<string, number>): SplitResult {
  const total = members.reduce((s, m) => s + (paid.get(m.id) ?? 0), 0);
  const n = Math.max(1, members.length);
  const share = Math.round(total / n);
  const people = members.map((m) => ({ id: m.id, name: m.name, paidMinor: paid.get(m.id) ?? 0, balanceMinor: (paid.get(m.id) ?? 0) - share }));

  // Largest debtor pays largest creditor until everyone's within a dollar.
  const owe = people.filter((p) => p.balanceMinor < -50).map((p) => ({ name: p.name, left: -p.balanceMinor })).sort((a, b) => b.left - a.left);
  const owed = people.filter((p) => p.balanceMinor > 50).map((p) => ({ name: p.name, left: p.balanceMinor })).sort((a, b) => b.left - a.left);
  const settle: SplitResult['settle'] = [];
  let i = 0, j = 0;
  while (i < owe.length && j < owed.length) {
    const amt = Math.min(owe[i]!.left, owed[j]!.left);
    if (amt >= 50) settle.push({ from: owe[i]!.name, to: owed[j]!.name, amountMinor: amt });
    owe[i]!.left -= amt; owed[j]!.left -= amt;
    if (owe[i]!.left < 50) i++;
    if (owed[j]!.left < 50) j++;
  }
  return { totalMinor: total, shareMinor: share, people, settle };
}

/**
 * A shared space's balances: who has paid what, each person's share (equal, or
 * the split the space set, e.g. 60/40), settlements recorded between them, and the
 * fewest payments that square everyone up.
 *
 * A settlement from A to B means A paid B back: A owes that much less, B is owed
 * that much less. It's a record of money that moved between them outside Pockit,
 * never spending, and never a payment Pockit makes.
 */
export interface Balances {
  totalMinor: number;
  people: { id: string; name: string; paidMinor: number; shareMinor: number; sharePct: number; settledMinor: number; balanceMinor: number }[];
  settle: { fromId: string; from: string; toId: string; to: string; amountMinor: number }[];
}

export function balances(
  members: (Member & { weightBps?: number | null })[],
  paid: ReadonlyMap<string, number>,
  settlements: readonly { from: string; to: string; amountMinor: number }[] = [],
): Balances {
  const total = members.reduce((s, m) => s + (paid.get(m.id) ?? 0), 0);
  const custom = members.some((m) => m.weightBps !== null && m.weightBps !== undefined);
  const weights = members.map((m) => (custom ? Math.max(0, m.weightBps ?? 0) : 1));
  const sumW = weights.reduce((a, b) => a + b, 0) || 1;
  // Shares rounded to the cent, with the rounding left on the first person so they add up exactly.
  const shares = weights.map((w) => Math.floor((total * w) / sumW));
  if (members.length) shares[0]! += total - shares.reduce((a, b) => a + b, 0);
  const net = new Map<string, number>();
  for (const s of settlements) {
    net.set(s.from, (net.get(s.from) ?? 0) + s.amountMinor);
    net.set(s.to, (net.get(s.to) ?? 0) - s.amountMinor);
  }
  const people = members.map((m, i) => {
    const p = paid.get(m.id) ?? 0;
    const settled = net.get(m.id) ?? 0;
    return { id: m.id, name: m.name, paidMinor: p, shareMinor: shares[i]!, sharePct: Math.round((weights[i]! / sumW) * 1000) / 10, settledMinor: settled, balanceMinor: p - shares[i]! + settled };
  });
  const owe = people.filter((p) => p.balanceMinor < -50).map((p) => ({ id: p.id, name: p.name, left: -p.balanceMinor })).sort((a, b) => b.left - a.left);
  const owed = people.filter((p) => p.balanceMinor > 50).map((p) => ({ id: p.id, name: p.name, left: p.balanceMinor })).sort((a, b) => b.left - a.left);
  const settle: Balances['settle'] = [];
  let i = 0, j = 0;
  while (i < owe.length && j < owed.length) {
    const amt = Math.min(owe[i]!.left, owed[j]!.left);
    if (amt >= 50) settle.push({ fromId: owe[i]!.id, from: owe[i]!.name, toId: owed[j]!.id, to: owed[j]!.name, amountMinor: amt });
    owe[i]!.left -= amt; owed[j]!.left -= amt;
    if (owe[i]!.left < 50) i++;
    if (owed[j]!.left < 50) j++;
  }
  return { totalMinor: total, people, settle };
}
