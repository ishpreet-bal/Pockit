/**
 * Guidance: what's happening with your money, why it matters, and what to do next.
 *
 * Pockit is the calculator; Pock is the explainer. Every figure here comes from the
 * verified picture handed in (balances, bills, card statements, income, spending
 * history), worked out by the app's own tested code. Nothing is estimated by a model,
 * and when a figure is missing the insight says so rather than guessing.
 *
 * Each insight is a short card: a title (what), why it matters, a recommendation, at
 * most four practical steps, a link to where to act, the records it rests on (each
 * marked confirmed, estimated, pending, missing or assumed), and why it was generated.
 * An action, when offered, carries a preview of its effect and only ever proposes:
 * nothing moves money, and nothing is saved until the person confirms.
 *
 * Pure and tested: same picture in, same cards out.
 */
import { formatMoney } from '@/lib/money';
import { addMonths, diffDays, endOfMonth, startOfMonth } from './period';
import type { IsoDate } from './types';

export type Confidence = 'confirmed' | 'estimated' | 'pending' | 'missing' | 'assumed';
export type Screen = 'home' | 'plan' | 'budget' | 'bills' | 'goals' | 'accounts' | 'spending';
export type Tone = 'act' | 'watch' | 'idea' | 'good' | 'info';
export type Group = 'this-month' | 'cards' | 'savings' | 'subscriptions' | 'accounts' | 'getting-started';

export interface Evidence { label: string; minor?: number; text?: string; confidence: Confidence; link?: { screen: Screen; id?: string } }
export interface Preview { label: string; beforeMinor: number; afterMinor: number }
export interface GuidanceAction {
  kind: 'set_savings_target' | 'create_goal';
  /** The button: "Save $150 a month". */
  label: string;
  params: Record<string, unknown>;
  /** What changes if it's confirmed, before and after. */
  preview: Preview[];
  note: string;
}
export interface Insight {
  id: string;
  kind: string;
  tone: Tone;
  group: Group;
  title: string;
  why: string;
  recommendation: string;
  steps: string[];
  next: { label: string; screen: Screen; id?: string };
  evidence: Evidence[];
  /** Why this card exists right now. */
  because: string;
  action?: GuidanceAction;
  /** The figures it rests on, rounded: a dismissed card comes back only when these change. */
  fingerprint: string;
}

export interface Picture {
  today: IsoDate;
  currency: string;
  accounts: { id: string; name: string; role: 'spending' | 'saving' | 'card' | 'other'; minor: number; fromBank: boolean }[];
  /** Full months before this one that have any income or spending, oldest first. */
  history: { month: string; incomeMinor: number; spentMinor: number }[];
  firstActivity: IsoDate | null;
  /** What's free to spend now: the app's figure (balances less bills before payday). */
  availableMinor: number;
  nextPay: { date: IsoDate; amountMinor: number; confidence: Confidence } | null;
  /** Monthly income: from pay set up (confirmed) or seen in the bank (estimated). */
  income: { monthlyMinor: number; confidence: Confidence } | null;
  billsBeforePay: { name: string; date: IsoDate; amountMinor: number; confidence: Confidence }[];
  cards: { id: string; name: string; owedMinor: number; stillDueMinor: number | null; minimumMinor: number | null; dueDate: IsoDate | null; onItsWayMinor: number }[];
  cardPaymentsNeedingMatch: number;
  spentThisMonthMinor: number;
  incomeThisMonthMinor: number;
  categories: { id: string; name: string; flexible: boolean; spentMinor: number; averageMinor: number; budgetMinor: number | null }[];
  /** Bills and subscriptions per month, from everything recurring. */
  billsMonthlyMinor: number;
  recurringCount: number;
  subscriptionChanges: { name: string; change: 'new' | 'up' | 'down'; amountMinor: number; fromMinor?: number }[];
  goals: { id: string; name: string; targetMinor: number; currentMinor: number; monthlyMinor: number | null; targetDate: IsoDate | null; paused: boolean; /** Set when saving for it starts in a later month. */ startsOn?: IsoDate | null }[];
  /** This month's savings target after the plan's timing (0 when paused or not started). */
  savingsTargetMinor: number | null;
  /** Money moved between your own accounts this month: never spending, never income. */
  transfersThisMonthMinor: number;
  /** Every bill and subscription, for "which subscriptions do I have". */
  recurring?: { name: string; monthlyMinor: number; subscription: boolean; confidence: Confidence }[];
}

const TONE_ORDER: Record<Tone, number> = { act: 0, watch: 1, idea: 2, good: 3, info: 4 };
const MAX_CARDS = 6;
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2); };
/** Round to $25, down: an amount someone can actually commit to. */
const down25 = (m: number) => Math.max(0, Math.floor(m / 2500) * 2500);
const bucket = (m: number, step = 5000) => Math.round(m / step);

export function buildGuidance(p: Picture): Insight[] {
  // Cents only where they matter (under $100); whole dollars read faster in advice.
  const $ = (m: number) => formatMoney(BigInt(Math.round(m)), p.currency, { cents: Math.abs(m) < 10_000 ? 'auto' : 'never' });
  const month = p.today.slice(0, 7);
  const monthEnd = endOfMonth(p.today);
  const daysInMonth = diffDays(startOfMonth(p.today), monthEnd) + 1;
  const dayOfMonth = diffDays(startOfMonth(p.today), p.today) + 1;
  const payDate = p.nextPay?.date ?? null;
  const daysToPay = payDate ? Math.max(0, diffDays(p.today, payDate)) : null;
  const until = payDate ? `payday (${short(payDate)})` : `the end of the month`;
  const daysLeft = daysToPay ?? Math.max(0, diffDays(p.today, monthEnd));

  const spending = p.accounts.filter((a) => a.role === 'spending');
  const saving = p.accounts.filter((a) => a.role === 'saving');
  const savingsMinor = saving.reduce((t, a) => t + Math.max(0, a.minor), 0);
  const cashMinor = spending.reduce((t, a) => t + a.minor, 0);
  const typicalSpend = median(p.history.map((h) => h.spentMinor).filter((x) => x > 0));
  const typicalIncome = p.income?.monthlyMinor ?? median(p.history.map((h) => h.incomeMinor).filter((x) => x > 0));
  const incomeConfidence: Confidence = p.income?.confidence ?? (typicalIncome ? 'estimated' : 'missing');
  const flex = p.categories.filter((c) => c.flexible);
  const dailyFlex = flex.reduce((t, c) => t + c.averageMinor, 0) / 30;
  const goalsMonthly = p.goals.filter((g) => !g.paused).reduce((t, g) => t + (g.monthlyMinor ?? 0), 0);

  const out: Insight[] = [];
  const ev = {
    available: (): Evidence => ({ label: 'Free to spend now', minor: p.availableMinor, confidence: 'confirmed', link: { screen: 'home' } }),
    pay: (): Evidence => p.nextPay
      ? { label: `Next pay, ${short(p.nextPay.date)}`, minor: p.nextPay.amountMinor, confidence: p.nextPay.confidence, link: { screen: 'bills' } }
      : { label: 'Next pay', text: 'Not set up yet', confidence: 'missing', link: { screen: 'bills' } },
    income: (): Evidence => typicalIncome
      ? { label: 'Income a month', minor: typicalIncome, confidence: incomeConfidence, link: { screen: 'plan' } }
      : { label: 'Income a month', text: 'Not known yet', confidence: 'missing', link: { screen: 'bills' } },
    spend: (): Evidence => typicalSpend
      ? { label: `Typical month’s spending (${p.history.length} month${p.history.length === 1 ? '' : 's'})`, minor: typicalSpend, confidence: 'confirmed', link: { screen: 'spending' } }
      : { label: 'Typical month’s spending', text: 'Needs a full month of history', confidence: 'missing' },
  };

  /* ---- Getting started: say what's missing instead of guessing ---- */
  const missing: string[] = [];
  if (!p.accounts.length) missing.push('an account and its balance');
  if (!typicalIncome && !p.nextPay) missing.push('your pay (how much, how often)');
  if (!p.recurringCount) missing.push('your regular bills');
  if (missing.length) {
    out.push({
      id: `setup:${missing.length}`, kind: 'setup', tone: 'info', group: 'getting-started',
      title: 'A few things would make this more accurate',
      why: 'Pockit only works from what it knows. Without these, some answers would be guesses, so it leaves them out.',
      recommendation: `Add ${list(missing)}.`,
      steps: [],
      next: { label: !p.accounts.length ? 'Add an account' : 'Add pay and bills', screen: !p.accounts.length ? 'accounts' : 'bills' },
      evidence: [
        p.accounts.length ? { label: 'Accounts', text: `${p.accounts.length}`, confidence: 'confirmed', link: { screen: 'accounts' } } : { label: 'Accounts', text: 'None yet', confidence: 'missing', link: { screen: 'accounts' } },
        ev.income(),
        p.recurringCount ? { label: 'Regular bills', text: `${p.recurringCount}`, confidence: 'confirmed', link: { screen: 'bills' } } : { label: 'Regular bills', text: 'None yet', confidence: 'missing', link: { screen: 'bills' } },
      ],
      because: `Missing: ${list(missing)}.`,
      fingerprint: missing.join('|'),
    });
    if (!p.accounts.length) return out;
  }

  /* ---- Short before payday: a recovery plan from real figures ---- */
  if (p.availableMinor < 0) {
    const short_ = -p.availableMinor;
    const steps: string[] = [];
    let covered = 0;
    // 1. Card statements due before payday: the minimum avoids a fee; the rest can wait.
    for (const c of p.cards) {
      if (!c.dueDate || !c.stillDueMinor || !c.minimumMinor) continue;
      if (payDate && c.dueDate > payDate) continue;
      if (c.minimumMinor < c.stillDueMinor) {
        steps.push(`Pay at least the ${$(c.minimumMinor)} minimum on ${c.name} by ${short(c.dueDate)}, and the rest after payday. Interest is usually charged on what’s left.`);
        break;
      }
    }
    // 2. Everyday spending until payday, from your own averages.
    const flexUntil = Math.round(dailyFlex * daysLeft);
    if (flexUntil > 0) {
      const top = [...flex].sort((a, b) => b.averageMinor - a.averageMinor).slice(0, 2).filter((c) => c.averageMinor > 0);
      const half = Math.round(flexUntil / 2);
      covered += half;
      steps.push(`Everyday spending usually comes to about ${$(flexUntil)} over ${daysLeft} days${top.length ? `, mostly ${list(top.map((c) => c.name.toLowerCase()))}` : ''}. Halving it until ${until} keeps about ${$(half)}.`);
    }
    // 3. Goal money set aside this month that could wait.
    let goalLink: Evidence | null = null;
    const pausable = p.goals.filter((g) => !g.paused && (g.monthlyMinor ?? 0) > 0).sort((a, b) => (b.monthlyMinor ?? 0) - (a.monthlyMinor ?? 0))[0];
    if (pausable && covered < short_) {
      covered += pausable.monthlyMinor!;
      steps.push(`Skip this month’s ${$(pausable.monthlyMinor!)} for ${pausable.name}. You can catch up after payday.`);
      goalLink = { label: `${pausable.name}: this month`, minor: pausable.monthlyMinor!, confidence: 'confirmed', link: { screen: 'goals', id: pausable.id } };
    }
    // 4. Savings you already have: you move it, in your bank.
    if (savingsMinor > 0 && covered < short_) {
      const need = Math.min(savingsMinor, short_ - covered);
      steps.push(`Move ${$(need)} from ${saving[0]!.name}${saving.length > 1 ? ' or another savings account' : ''} to chequing, in your bank’s app. Pockit never moves money.`);
      covered += need;
    }
    const gap = Math.max(0, short_ - covered);
    out.push({
      id: `short:${month}`, kind: 'short-before-payday', tone: 'act', group: 'this-month',
      title: `You’re ${$(short_)} short before ${until}`,
      why: `The bills due before then add up to more than the money in your spending accounts. Left alone, a payment could bounce or go on a card.`,
      recommendation: gap > 0
        ? `These steps cover about ${$(covered)} of it. For the last ${$(gap)}, call the biller before the due date and ask to move it, or plan for it to go on a card.`
        : 'These steps cover it, from your own numbers.',
      steps: steps.slice(0, 4),
      next: { label: 'See what’s due', screen: 'bills' },
      evidence: [
        ev.available(),
        ...p.billsBeforePay.slice(0, 4).map((b): Evidence => ({ label: `${b.name}, ${short(b.date)}`, minor: b.amountMinor, confidence: b.confidence, link: { screen: 'bills' } })),
        ev.pay(),
        ...(goalLink ? [goalLink] : []),
      ],
      because: `What’s free to spend is ${$(p.availableMinor)} with ${daysLeft} day${daysLeft === 1 ? '' : 's'} to ${payDate ? 'payday' : 'the end of the month'}.`,
      fingerprint: `${bucket(short_)}:${payDate}`,
    });
  }

  /* ---- Spending faster than usual (not short yet) ---- */
  if (p.availableMinor >= 0 && typicalSpend && dayOfMonth >= 7) {
    const projected = Math.round((p.spentThisMonthMinor / dayOfMonth) * daysInMonth);
    const ceiling = typicalIncome ? Math.min(typicalIncome, typicalSpend * 1.15) : typicalSpend * 1.15;
    if (projected > ceiling) {
      const over = flex
        .map((c) => ({ c, pace: Math.round((c.spentMinor / dayOfMonth) * daysInMonth) }))
        .filter((x) => x.c.averageMinor > 0 && x.pace > x.c.averageMinor * 1.2)
        .sort((a, b) => (b.pace - b.c.averageMinor) - (a.pace - a.c.averageMinor))
        .slice(0, 3);
      const daily = daysLeft > 0 ? Math.max(0, Math.round(p.availableMinor / daysLeft)) : 0;
      out.push({
        id: `pace:${month}`, kind: 'spending-pace', tone: 'watch', group: 'this-month',
        title: `On pace to spend ${$(projected)} this month`,
        why: typicalIncome && projected > typicalIncome
          ? `That’s more than your usual ${$(typicalIncome)} coming in, so it would come out of savings or go on a card.`
          : `That’s well above your typical ${$(typicalSpend)}.`,
        recommendation: daysLeft > 0 ? `Keeping to about ${$(daily)} a day until ${until} keeps you covered.` : 'This month is nearly done; next month’s plan is the place to adjust.',
        steps: over.map((x) => `${x.c.name}: ${$(x.c.spentMinor)} so far, usually ${$(x.c.averageMinor)} a month.`),
        next: over[0] ? { label: `See ${over[0].c.name}`, screen: 'budget', id: over[0].c.id } : { label: 'See spending', screen: 'spending' },
        evidence: [{ label: 'Spent this month', minor: p.spentThisMonthMinor, confidence: 'confirmed', link: { screen: 'spending' } }, ev.spend(), ev.income(), ev.available()],
        because: `${dayOfMonth} days in, spending is running ahead of a typical month.`,
        fingerprint: `${bucket(projected, 10_000)}`,
      });
    }
  }

  /* ---- Card statements due soon ---- */
  for (const c of p.cards) {
    if (!c.dueDate || !c.stillDueMinor || c.stillDueMinor <= 0) continue;
    const days = diffDays(p.today, c.dueDate);
    if (days < 0 || days > 10) continue;
    const covered = cashMinor >= c.stillDueMinor;
    out.push({
      id: `card:${c.id}:${c.dueDate}`, kind: 'card-due', tone: covered ? 'watch' : 'act', group: 'cards',
      title: `${c.name}: ${$(c.stillDueMinor)} due ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}`,
      why: 'Paying the statement in full by the due date avoids interest on your purchases. Missing even the minimum adds a fee and can affect your credit.',
      recommendation: covered
        ? `Your spending accounts have enough. Pay ${$(c.stillDueMinor)} by ${short(c.dueDate)}.`
        : c.minimumMinor ? `Your spending accounts don’t cover it all. Pay at least the ${$(c.minimumMinor)} minimum by ${short(c.dueDate)}, then the rest as soon as you can.` : `Your spending accounts don’t cover it all. Pay what you can by ${short(c.dueDate)}.`,
      steps: [],
      next: { label: 'See the card', screen: 'accounts', id: c.id },
      evidence: [
        { label: 'Still due on the statement', minor: c.stillDueMinor, confidence: 'confirmed', link: { screen: 'accounts', id: c.id } },
        ...(c.minimumMinor ? [{ label: 'Minimum payment', minor: c.minimumMinor, confidence: 'confirmed' as const }] : []),
        ...(c.onItsWayMinor ? [{ label: 'Payment on its way', minor: c.onItsWayMinor, confidence: 'pending' as const }] : []),
        { label: 'In your spending accounts', minor: cashMinor, confidence: 'confirmed', link: { screen: 'accounts' } },
      ],
      because: `The statement is due ${short(c.dueDate)} and isn’t paid yet.`,
      fingerprint: `${c.stillDueMinor}`,
    });
  }
  if (p.cardPaymentsNeedingMatch) {
    out.push({
      id: 'card-match', kind: 'card-match', tone: 'watch', group: 'cards',
      title: `${p.cardPaymentsNeedingMatch} card payment${p.cardPaymentsNeedingMatch === 1 ? '' : 's'} to match`,
      why: 'Until Pockit knows which card a payment went to, that card may look like it still owes the money.',
      recommendation: 'Pick the card it paid, or say it wasn’t a card payment.',
      steps: [], next: { label: 'Match it', screen: 'home' },
      evidence: [{ label: 'Payments from chequing with no card side yet', text: `${p.cardPaymentsNeedingMatch}`, confidence: 'pending', link: { screen: 'home' } }],
      because: 'A payment left chequing and no matching payment arrived on a card.',
      fingerprint: `${p.cardPaymentsNeedingMatch}`,
    });
  }

  /* ---- First month: what happened, and a realistic plan for next month ---- */
  const firstMonth = p.history.length === 0 && Boolean(p.firstActivity);
  if (firstMonth) {
    const top = [...p.categories].filter((c) => c.spentMinor > 0).sort((a, b) => b.spentMinor - a.spentMinor).slice(0, 3);
    const overBudget = p.categories.filter((c) => c.budgetMinor !== null && c.spentMinor > c.budgetMinor!);
    const billsLeft = p.billsBeforePay.reduce((t, b) => t + b.amountMinor, 0);
    const paceSpend = dayOfMonth >= 7 ? Math.round((p.spentThisMonthMinor / dayOfMonth) * daysInMonth) : null;
    const nextIncome = typicalIncome;
    const everyday = paceSpend !== null ? Math.max(0, paceSpend - p.billsMonthlyMinor) : null;
    const room = nextIncome && everyday !== null ? nextIncome - p.billsMonthlyMinor - everyday - goalsMonthly : null;
    const save = room !== null && room > 0 ? down25(room * 0.5) : 0;
    const nextMonthStart = startOfMonth(addMonths(p.today, 1));
    const steps = [
      `In so far: ${$(p.incomeThisMonthMinor)}. Spent: ${$(p.spentThisMonthMinor)}${top.length ? `, most on ${list(top.map((c) => `${c.name.toLowerCase()} (${$(c.spentMinor)})`))}` : ''}.`,
      p.recurringCount ? `${p.recurringCount} regular bill${p.recurringCount === 1 ? '' : 's'} and subscriptions, about ${$(p.billsMonthlyMinor)} a month${billsLeft ? `; ${$(billsLeft)} still due before ${until}` : ''}.` : 'No regular bills found yet.',
      overBudget.length ? `Over budget: ${list(overBudget.map((c) => c.name.toLowerCase()))}.` : p.categories.some((c) => c.budgetMinor !== null) ? 'Within your budget so far.' : 'No budget set yet.',
      room === null
        ? 'To suggest a savings amount, Pockit needs your pay and a week or more of spending.'
        : save > 0 ? `Next month: about ${$(nextIncome!)} in, ${$(p.billsMonthlyMinor)} in bills, about ${$(everyday!)} everyday spending at this month’s pace. Saving ${$(save)} leaves room to spare.` : `Next month, at this month’s pace, there isn’t room to save yet. Start by spending a little less on ${top[0]?.name.toLowerCase() ?? 'everyday things'}.`,
    ];
    out.push({
      id: `first-month:${month}`, kind: 'first-month', tone: 'info', group: 'getting-started',
      title: 'Your first month so far',
      why: 'A first month shows what your money actually does, which beats any rule of thumb for planning the next one.',
      recommendation: save > 0 ? `Save ${$(save)} a month starting ${short(nextMonthStart)}. You can change the amount or the start date, or set your own.` : 'Keep going this month; the plan for next month gets more accurate with every week.',
      steps,
      next: { label: 'See next month’s plan', screen: 'plan' },
      evidence: [
        { label: 'Received this month', minor: p.incomeThisMonthMinor, confidence: 'confirmed', link: { screen: 'spending' } },
        { label: 'Spent this month', minor: p.spentThisMonthMinor, confidence: 'confirmed', link: { screen: 'spending' } },
        ev.income(),
        paceSpend !== null ? { label: 'This month at the current pace', minor: paceSpend, confidence: 'estimated' } : { label: 'This month at the current pace', text: 'Needs a week of spending', confidence: 'missing' },
      ],
      because: 'There isn’t a full month of history yet.',
      action: save > 0 ? {
        kind: 'set_savings_target', label: `Save ${$(save)} a month from ${short(nextMonthStart)}`,
        params: { amount: save / 100, startsOn: nextMonthStart },
        preview: [{ label: 'Left over next month', beforeMinor: room!, afterMinor: room! - save }],
        note: 'Sets your savings target in the plan. It doesn’t move money; you move it, or set up an automatic transfer in your bank.',
      } : undefined,
      fingerprint: `${bucket(p.spentThisMonthMinor, 10_000)}:${save}`,
    });
  }

  /* ---- High income, little saved: what's unallocated, and a realistic amount ---- */
  if (!firstMonth && typicalIncome && typicalSpend && p.availableMinor >= 0) {
    const committedSaving = goalsMonthly + (p.savingsTargetMinor ?? 0);
    const unallocated = typicalIncome - typicalSpend - committedSaving;
    if (unallocated >= Math.max(20_000, typicalIncome * 0.1)) {
      const save = down25(unallocated * 0.5);
      const months = typicalSpend > 0 ? savingsMinor / typicalSpend : 0;
      const fundTarget = typicalSpend * 3;
      const fundLine = months >= 3
        ? `Your savings (${$(savingsMinor)}) already cover about ${months.toFixed(1)} months of spending: a full emergency fund.`
        : `Your savings (${$(savingsMinor)}) cover about ${months.toFixed(1)} months of spending. Three months (${$(fundTarget)}) is a common emergency-fund target.`;
      const goalAction = months < 3 && !p.goals.some((g) => /emergency/i.test(g.name));
      out.push({
        id: `save-more:${month}`, kind: 'save-more', tone: 'idea', group: 'savings',
        title: `About ${$(unallocated)} a month isn’t going anywhere`,
        why: `In a typical month ${$(typicalIncome)} comes in and ${$(typicalSpend)} goes out${committedSaving ? `, with ${$(committedSaving)} already set aside` : ''}. Money with no job tends to get spent.`,
        recommendation: `Save ${$(save)} a month. That’s half of what’s left over, so there’s still room for a surprise.`,
        steps: [
          fundLine,
          `${$(save)} a month is ${$(save * 6)} in 6 months and ${$(save * 12)} in a year, before any interest.`,
          'Set up an automatic transfer in your bank for the day after payday, so it happens before it gets spent.',
        ],
        next: { label: goalAction ? 'See goals' : 'See the plan', screen: goalAction ? 'goals' : 'plan' },
        evidence: [ev.income(), ev.spend(), { label: 'Savings accounts', minor: savingsMinor, confidence: 'confirmed', link: { screen: 'accounts' } }, ...(committedSaving ? [{ label: 'Already set aside each month', minor: committedSaving, confidence: 'confirmed' as const, link: { screen: 'goals' as const } }] : [])],
        because: `Income has been above spending by ${$(typicalIncome - typicalSpend)} in a typical month, and less than that is set aside.`,
        action: goalAction ? {
          kind: 'create_goal', label: `Start an emergency fund: ${$(save)} a month`,
          params: { name: 'Emergency fund', target: fundTarget / 100, monthly: save / 100, targetDate: null },
          preview: [{ label: 'Unallocated each month', beforeMinor: unallocated, afterMinor: unallocated - save }, { label: 'Emergency fund goal', beforeMinor: 0, afterMinor: fundTarget }],
          note: 'Creates a goal of three months’ spending with a monthly amount. It doesn’t move money.',
        } : {
          kind: 'set_savings_target', label: `Save ${$(save)} a month`,
          params: { amount: (save + (p.savingsTargetMinor ?? 0)) / 100 },
          preview: [{ label: 'Unallocated each month', beforeMinor: unallocated, afterMinor: unallocated - save }],
          note: 'Sets your savings target in the plan. It doesn’t move money.',
        },
        fingerprint: `${bucket(unallocated, 10_000)}`,
      });
    }
  }

  /* ---- Money sitting in chequing beyond what's needed before payday ---- */
  if (!firstMonth && typicalSpend && p.availableMinor > 0) {
    const need = p.billsBeforePay.reduce((t, b) => t + b.amountMinor, 0) + Math.round(dailyFlex * daysLeft) + Math.round(typicalSpend * 0.25);
    const idle = cashMinor - need;
    if (idle >= Math.max(50_000, typicalSpend * 0.25)) {
      const amount = down25(idle);
      out.push({
        id: `idle:${month}`, kind: 'idle-cash', tone: 'idea', group: 'savings',
        title: `${$(amount)} in your spending accounts isn’t needed before ${until}`,
        why: 'Money in a chequing account usually earns little or nothing. In savings, it’s also out of easy reach for everyday spending.',
        recommendation: savingsMinor > 0 ? `Move ${$(amount)} to ${saving[0]!.name}, or give it a goal.` : `Move ${$(amount)} to a savings account, or give it a goal.`,
        steps: [`Kept back: ${$(need)} for bills before ${until}, usual everyday spending, and a cushion of a quarter of a typical month.`, 'Pockit never moves money: make the transfer in your bank’s app.'],
        next: { label: 'See goals', screen: 'goals' },
        evidence: [
          { label: 'In your spending accounts', minor: cashMinor, confidence: 'confirmed', link: { screen: 'accounts' } },
          { label: `Bills before ${payDate ? 'payday' : 'month end'}`, minor: p.billsBeforePay.reduce((t, b) => t + b.amountMinor, 0), confidence: p.billsBeforePay.some((b) => b.confidence === 'estimated') ? 'estimated' : 'confirmed', link: { screen: 'bills' } },
          ev.spend(),
        ],
        because: `Your spending accounts hold ${$(cashMinor)}, well above what’s needed until ${until}.`,
        fingerprint: `${bucket(amount, 25_000)}`,
      });
    }
  }

  /* ---- Subscriptions that are new or changed price ---- */
  if (p.subscriptionChanges.length) {
    const lines = p.subscriptionChanges.slice(0, 4).map((s) => s.change === 'new'
      ? `${s.name}: new, ${$(s.amountMinor)}`
      : `${s.name}: went ${s.change} from ${$(s.fromMinor ?? 0)} to ${$(s.amountMinor)}`);
    out.push({
      id: `subs:${month}`, kind: 'subscriptions', tone: 'watch', group: 'subscriptions',
      title: p.subscriptionChanges.length === 1 ? `${p.subscriptionChanges[0]!.name}: ${p.subscriptionChanges[0]!.change === 'new' ? 'a new subscription' : 'price changed'}` : `${p.subscriptionChanges.length} subscription changes`,
      why: 'Small repeating charges add up, and price rises often arrive without a reminder.',
      recommendation: 'Confirm the ones you want and cancel any you don’t use. Cancelling is done with the company; then mark it ended in Pockit.',
      steps: lines,
      next: { label: 'See bills & subscriptions', screen: 'bills' },
      evidence: p.subscriptionChanges.slice(0, 4).map((s) => ({ label: s.name, minor: s.amountMinor, confidence: s.change === 'new' ? 'estimated' as const : 'confirmed' as const, link: { screen: 'bills' as const } })),
      because: 'Found in your accounts in the last two months.',
      fingerprint: p.subscriptionChanges.map((s) => `${s.name}:${s.amountMinor}`).join('|'),
    });
  }

  /* ---- Balanced: say so, and what's working. No problems invented. ---- */
  if (p.availableMinor >= 0 && !out.some((i) => i.tone === 'act' || i.kind === 'spending-pace') && (typicalIncome || p.nextPay)) {
    const working: string[] = [];
    const billsTotal = p.billsBeforePay.reduce((t, b) => t + b.amountMinor, 0);
    if (billsTotal) working.push(`Bills before ${until} (${$(billsTotal)}) are covered.`);
    const daily = daysLeft > 0 ? Math.round(p.availableMinor / daysLeft) : null;
    if (daily !== null) working.push(`${$(p.availableMinor)} free until ${until}: about ${$(daily)} a day.`);
    const under = flex.filter((c) => c.averageMinor > 0 && dayOfMonth >= 10 && (c.spentMinor / dayOfMonth) * daysInMonth < c.averageMinor * 0.85).slice(0, 2);
    if (under.length) working.push(`Spending less than usual on ${list(under.map((c) => c.name.toLowerCase()))}.`);
    if (goalsMonthly || p.savingsTargetMinor) working.push(`${$(goalsMonthly + (p.savingsTargetMinor ?? 0))} a month going to savings and goals.`);
    out.push({
      id: `on-track:${month}`, kind: 'on-track', tone: 'good', group: 'this-month',
      title: 'You’re on track this month',
      why: 'Your bills are covered and spending is in line with what comes in.',
      recommendation: out.some((i) => i.tone === 'idea') ? 'Nothing needs fixing. The ideas here are optional extras.' : 'Nothing needs changing.',
      steps: working.slice(0, 4),
      next: { label: 'See the plan', screen: 'plan' },
      evidence: [ev.available(), ev.pay(), ...(typicalSpend ? [ev.spend()] : [])],
      because: 'Nothing is short or running ahead of a typical month.',
      fingerprint: `${bucket(p.availableMinor, 25_000)}`,
    });
  }

  /* ---- Several accounts, one picture (transfers counted once) ---- */
  // Accounts that hold something (an empty one made by hand isn't part of the picture).
  const real = p.accounts.filter((a) => a.minor !== 0 || a.fromBank);
  const nonCard = real.filter((a) => a.role !== 'card');
  // Background information: not while something needs doing.
  if (!out.some((i) => i.tone === 'act') && nonCard.length >= 2 && (real.length >= 3 || p.transfersThisMonthMinor > 0)) {
    const owed = p.cards.reduce((t, c) => t + c.owedMinor, 0);
    out.push({
      id: `accounts:${month}`, kind: 'accounts-together', tone: 'info', group: 'accounts',
      title: `${real.length} accounts, one picture`,
      why: 'Each bank shows its own slice. Together they show what you actually have.',
      recommendation: p.transfersThisMonthMinor > 0 ? `${$(p.transfersThisMonthMinor)} moved between your own accounts this month. It’s counted once, as a move: not spending, not income.` : 'Moves between your own accounts are counted once, as a move.',
      steps: [
        `Spending accounts: ${$(cashMinor)}.`,
        ...(saving.length ? [`Savings: ${$(savingsMinor)}.`] : []),
        ...(owed ? [`Owed on cards: ${$(owed)}.`] : []),
        `All together: ${$(cashMinor + savingsMinor - owed)}.`,
      ],
      next: { label: 'See accounts', screen: 'accounts' },
      evidence: real.slice(0, 5).map((a) => ({ label: a.name, minor: a.role === 'card' ? -Math.abs(a.minor) : a.minor, confidence: 'confirmed' as const, text: a.fromBank ? 'from your bank' : 'entered by you', link: { screen: 'accounts' as const, id: a.id } })),
      because: `You have ${real.length} accounts${p.transfersThisMonthMinor ? ' and moved money between them' : ''}.`,
      fingerprint: `${real.length}:${bucket(cashMinor + savingsMinor - owed, 50_000)}`,
    });
  }

  return out.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]).slice(0, MAX_CARDS);
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function short(iso: IsoDate) { return `${MON[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`; }
function list(xs: string[]) { return xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`; }

/** For Pock: the picture and the cards as plain text, so answers start from the same figures. */
export function guidanceForPock(p: Picture, insights: Insight[]): string {
  const $ = (m: number) => formatMoney(BigInt(Math.round(m)), p.currency);
  const lines = [
    'VERIFIED PICTURE (worked out by Pockit from balances, bills and history; use these figures, never others)',
    `Today: ${p.today}. Free to spend now: ${$(p.availableMinor)}.`,
    p.nextPay ? `Next pay: ${p.nextPay.date}, ${$(p.nextPay.amountMinor)} (${p.nextPay.confidence}).` : 'Next pay: not known (missing).',
    p.income ? `Income a month: ${$(p.income.monthlyMinor)} (${p.income.confidence}).` : 'Income a month: not known (missing).',
    `Spent this month: ${$(p.spentThisMonthMinor)}. Received this month: ${$(p.incomeThisMonthMinor)}.`,
    p.history.length ? `Past months (income / spent): ${p.history.map((h) => `${h.month} ${$(h.incomeMinor)} / ${$(h.spentMinor)}`).join('; ')}.` : 'No full past month yet.',
    `Bills before ${p.nextPay ? 'payday' : 'month end'}: ${p.billsBeforePay.length ? p.billsBeforePay.map((b) => `${b.name} ${b.date} ${$(b.amountMinor)} (${b.confidence})`).join('; ') : 'none'}.`,
    `Bills and subscriptions a month: ${$(p.billsMonthlyMinor)}.`,
    `Accounts: ${p.accounts.map((a) => `${a.name} (${a.role}) ${$(a.minor)}`).join('; ') || 'none'}.`,
    p.cards.length ? `Cards: ${p.cards.map((c) => `${c.name} owes ${$(c.owedMinor)}${c.stillDueMinor !== null ? `, ${$(c.stillDueMinor)} still due${c.dueDate ? ` by ${c.dueDate}` : ''}` : ''}${c.onItsWayMinor ? `, ${$(c.onItsWayMinor)} payment on its way` : ''}`).join('; ')}.` : '',
    p.goals.length ? `Goals: ${p.goals.map((g) => `${g.name} ${$(g.currentMinor)} of ${$(g.targetMinor)}${g.monthlyMinor ? `, ${$(g.monthlyMinor)}/month` : ''}${g.targetDate ? ` by ${g.targetDate}` : ''}${g.paused ? ' (paused)' : ''}${g.startsOn ? ` (starts ${g.startsOn.slice(0, 7)})` : ''}`).join('; ')}.` : 'Goals: none.',
    `Savings target this month: ${p.savingsTargetMinor === null ? 'not set' : $(p.savingsTargetMinor)}.`,
    `Moved between own accounts this month (not spending): ${$(p.transfersThisMonthMinor)}.`,
    `Everyday categories this month (spent / usual a month): ${p.categories.filter((c) => c.flexible && (c.spentMinor || c.averageMinor)).map((c) => `${c.name} ${$(c.spentMinor)} / ${$(c.averageMinor)}`).join('; ') || 'none yet'}.`,
    '',
    'INSIGHTS POCKIT HAS ALREADY WORKED OUT (explain these; do not recompute them differently)',
    ...insights.map((i) => `- ${i.title}. Why: ${i.why} Recommendation: ${i.recommendation}${i.steps.length ? ` Steps: ${i.steps.join(' ')}` : ''}`),
  ];
  return lines.filter((l) => l !== '').join('\n');
}


/**
 * Straight answers to everyday questions, from the picture alone. Used when no AI
 * model is switched on, and as the check on what the model says: the numbers are the
 * app's, never the model's. Returns null when the question isn't one of these.
 */
export function quickAnswer(question: string, p: Picture, insights: Insight[]): string | null {
  const q = question.toLowerCase();
  const $ = (m: number) => formatMoney(BigInt(Math.round(m)), p.currency, { cents: Math.abs(m) < 10_000 ? 'auto' : 'never' });
  const payDate = p.nextPay?.date ?? null;
  const monthEnd = endOfMonth(p.today);
  const daysLeft = Math.max(0, diffDays(p.today, payDate ?? monthEnd));
  const until = payDate ? `payday (${short(payDate)})` : 'the end of the month';
  const typicalSpend = median(p.history.map((h) => h.spentMinor).filter((x) => x > 0));
  const income = p.income?.monthlyMinor ?? median(p.history.map((h) => h.incomeMinor).filter((x) => x > 0));
  const goalsMonthly = p.goals.filter((g) => !g.paused).reduce((t, g) => t + (g.monthlyMinor ?? 0), 0);
  const committed = goalsMonthly + (p.savingsTargetMinor ?? 0);
  const find = (kind: string) => insights.find((i) => i.kind === kind);
  const cardText = (i: Insight) => [i.title + '.', i.why, i.recommendation, ...i.steps].join(' ');
  const cash = p.accounts.filter((a) => a.role === 'spending').reduce((t, a) => t + a.minor, 0);
  const missing = (what: string) => `Pockit doesn’t know ${what} yet, so it can’t say without guessing. Add it under Bills and this gets answered from your own numbers.`;

  const save = q.match(/save\s+\$?\s?([\d,]+(?:\.\d{1,2})?)/);
  if (save) {
    const want = Math.round(Number(save[1]!.replace(/,/g, '')) * 100);
    if (!income || !typicalSpend) return missing(!income ? 'your income' : 'what a typical month costs you (it needs a full month of history)');
    const room = income - typicalSpend - committed;
    if (room >= want) return `Yes. In a typical month ${$(income)} comes in and ${$(typicalSpend)} goes out${committed ? `, with ${$(committed)} already set aside` : ''}, leaving about ${$(room)}. Saving ${$(want)} a month leaves ${$(room - want)}.`;
    const gap = want - Math.max(0, room);
    return `Not without changing something. A typical month leaves about ${$(Math.max(0, room))} after spending${committed ? ` and the ${$(committed)} already set aside` : ''}, so ${$(want)} a month is ${$(gap)} more than that. Spending ${$(gap)} less a month, or saving ${$(Math.max(0, room))} for now, would work.`;
  }
  if (/until pay ?day|before pay ?day|till pay ?day|left to spend|how much (do i have|can i spend)/.test(q)) {
    const bills = p.billsBeforePay.reduce((t, b) => t + b.amountMinor, 0);
    if (p.availableMinor < 0) { const c = find('short-before-payday'); return c ? cardText(c) : `You’re ${$(-p.availableMinor)} short before ${until}.`; }
    return `${$(p.availableMinor)} until ${until}: about ${$(daysLeft ? p.availableMinor / daysLeft : p.availableMinor)} a day over ${daysLeft} day${daysLeft === 1 ? '' : 's'}. That’s after ${$(bills)} of bills due before then.${p.nextPay ? '' : ' Pockit doesn’t know your payday, so this runs to the end of the month.'}`;
  }
  if (/enough .*bills|cover .*bills|money for (my )?bills|afford .*bills/.test(q)) {
    const bills = p.billsBeforePay.reduce((t, b) => t + b.amountMinor, 0);
    const list_ = p.billsBeforePay.slice(0, 5).map((b) => `${b.name} ${$(b.amountMinor)} on ${short(b.date)}${b.confidence === 'estimated' ? ' (estimated)' : ''}`).join(', ');
    if (!bills) return `No bills are due before ${until}.`;
    return cash >= bills
      ? `Yes. ${$(bills)} is due before ${until} (${list_}), and your spending accounts hold ${$(cash)}.`
      : `Not quite. ${$(bills)} is due before ${until} (${list_}), and your spending accounts hold ${$(cash)}: ${$(bills - cash)} short.`;
  }
  if (/subscription/.test(q)) {
    const subs = (p.recurring ?? []).filter((r) => r.subscription);
    if (!subs.length) return p.recurringCount ? 'None of your regular bills look like subscriptions. Bills & recurring lists everything that repeats.' : 'No subscriptions found yet. Once a charge repeats, Pockit lists it under Bills & recurring.';
    const total = subs.reduce((t, s) => t + s.monthlyMinor, 0);
    return `${subs.length} subscription${subs.length === 1 ? '' : 's'}, about ${$(total)} a month (${$(total * 12)} a year): ${subs.slice(0, 8).map((s) => `${s.name} ${$(s.monthlyMinor)}`).join(', ')}.`;
  }
  if (/spend(ing)? too much|overspend|spending a lot/.test(q)) {
    const card = find('short-before-payday') ?? find('spending-pace') ?? find('on-track');
    if (card) return cardText(card);
    return typicalSpend ? `This month so far: ${$(p.spentThisMonthMinor)}. A typical month: ${$(typicalSpend)}.` : missing('a full month of your spending');
  }
  if (/where .*cut|cut back|spend less|reduce/.test(q)) {
    const flex = p.categories.filter((c) => c.flexible && (c.averageMinor > 0 || c.spentMinor > 0)).sort((a, b) => b.averageMinor - a.averageMinor || b.spentMinor - a.spentMinor).slice(0, 3);
    if (!flex.length) return missing('enough of your spending to compare');
    return `Your biggest everyday categories: ${flex.map((c) => `${c.name} (${$(c.spentMinor)} this month${c.averageMinor ? `, usually ${$(c.averageMinor)}` : ''})`).join('; ')}. Bills and rent are harder to change quickly; these are where a cut shows up this month.`;
  }
  if (/on track|vacation|holiday|trip|goal/.test(q)) {
    const goals = p.goals.filter((g) => !g.paused && g.currentMinor < g.targetMinor);
    if (!goals.length) return 'You don’t have a goal set up yet. Add one under Goals and Pockit can say whether you’re on track.';
    return goals.slice(0, 3).map((g) => {
      const left = g.targetMinor - g.currentMinor;
      if (!g.targetDate) return `${g.name}: ${$(g.currentMinor)} of ${$(g.targetMinor)}, ${$(left)} to go${g.monthlyMinor ? `, ${$(g.monthlyMinor)} a month (about ${Math.ceil(left / g.monthlyMinor)} months)` : ''}.`;
      const months = Math.max(1, Math.round(diffDays(p.today, g.targetDate) / 30.44));
      // Rounded up to whole dollars: enough to actually get there.
      const need = Math.ceil(left / months / 100) * 100;
      const pace = g.monthlyMinor ?? 0;
      return `${g.name}: ${$(left)} to go by ${short(g.targetDate)}, so ${$(need)} a month. ${pace >= need ? `You’re putting in ${$(pace)}: on track.` : pace ? `You’re putting in ${$(pace)}: ${$(need - pace)} a month short.` : 'No monthly amount is set for it yet.'}`;
    }).join(' ');
  }
  if (/idle|spare money|extra money|sitting|what (should|do) i do with/.test(q)) {
    const card = find('idle-cash') ?? find('save-more');
    if (card) return cardText(card);
    const short_ = find('short-before-payday');
    return p.availableMinor < 0 && short_ ? cardText(short_) : `Nothing looks idle right now: what’s in your spending accounts (${$(cash)}) is about what you need until ${until}.`;
  }
  return null;
}
