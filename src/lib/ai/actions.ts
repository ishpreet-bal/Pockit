import 'server-only';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AssistantToolDefinition } from './types';
import { describeFilter, searchTransactions, summarizeSearch, type SearchFilter, type SearchRow } from './ledger-search';

/**
 * Things Pock can do for you, not just tell you.
 *
 * Pock never changes anything itself. Each tool here checks what the model asked
 * for, resolves names to the real category or card, and returns a PROPOSAL: a card
 * in the chat with "Do it" and "Not now". Only the person's tap runs it, through
 * POST /api/pock/act, which goes through the same endpoints as doing it by hand.
 * So a confused or manipulated model can, at worst, suggest something you decline.
 */

export const SCREENS = {
  home: { path: '/', label: 'Home' },
  spending: { path: '/transactions', label: 'Spending' },
  budget: { path: '/budget', label: 'Budget' },
  bills: { path: '/bills', label: 'Bills & income' },
  goals: { path: '/goals', label: 'Goals' },
  accounts: { path: '/accounts', label: 'Accounts' },
  together: { path: '/together', label: 'Together' },
  trends: { path: '/trends', label: 'Trends' },
  trip: { path: '/trip', label: 'Plan a trip' },
  settings: { path: '/settings', label: 'Settings' },
} as const;
export type Screen = keyof typeof SCREENS;

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const money = z.number().positive().max(1_000_000);

/** What each action needs, in the form the act endpoint re-checks. Never trusted from the model alone. */
export const ACTION_PARAMS = {
  add_purchase: z.object({ amount: money, description: z.string().trim().min(1).max(120), date: iso, categoryId: z.string().uuid().nullable(), accountId: z.string().uuid(), income: z.boolean().default(false) }),
  add_bill: z.object({ name: z.string().trim().min(1).max(80), amount: money, dayOfMonth: z.number().int().min(1).max(31), categoryId: z.string().uuid().nullable() }),
  create_goal: z.object({ name: z.string().trim().min(1).max(80), target: money, targetDate: iso.nullable(), monthly: money.optional(), /** Start saving in a later month. */ startsOn: iso.nullable().optional() }),
  /** The plan's monthly savings target, and optionally when it starts. Sets a number in the plan; moves no money. */
  set_savings_target: z.object({ amount: z.number().min(0).max(1_000_000), startsOn: iso.nullable().optional() }),
  set_budget: z.object({ categoryId: z.string().uuid(), categoryName: z.string().max(80), amount: z.number().min(0).max(1_000_000) }),
  set_card_due_day: z.object({ accountId: z.string().uuid(), day: z.number().int().min(1).max(31) }),
  open_screen: z.object({ screen: z.enum(Object.keys(SCREENS) as [Screen, ...Screen[]]) }),
  /** Put these transactions in one category; optionally remember it for that merchant from now on. */
  recategorize: z.object({
    transactionIds: z.array(z.string().uuid()).min(1).max(2000),
    categoryId: z.string().uuid(),
    categoryName: z.string().max(80),
    /** Only when the request was "everything from this shop": a rule can't express "under $5". */
    rulePattern: z.string().trim().min(3).max(80).nullable(),
  }),
} as const;
export type ActionKind = keyof typeof ACTION_PARAMS;

export interface Proposal {
  id: string;
  kind: ActionKind;
  /** What the card says, in plain words: "Add $14.50 at Tim Hortons". */
  title: string;
  detail: string | null;
  /** The button: "Add it", "Open Bills". */
  confirm: string;
  params: Record<string, unknown>;
}

interface Ctx {
  today: string;
  currency: string;
  categories: { id: string; name: string; kind: string; parentId?: string | null }[];
  accounts: { id: string; name: string; type: string }[];
  /** The person's transactions (two years), for finding and re-sorting them. */
  ledger?: SearchRow[];
}

const fmt = (n: number) => `$${n.toLocaleString('en-CA', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function findByName<T extends { name: string }>(list: T[], wanted: string | null | undefined): T | null {
  if (!wanted) return null;
  const w = norm(wanted);
  if (!w) return null;
  return list.find((x) => norm(x.name) === w)
    ?? list.find((x) => norm(x.name).startsWith(w) || w.startsWith(norm(x.name)))
    ?? list.find((x) => norm(x.name).includes(w))
    ?? null;
}

const NOT_DONE = 'Shown to the person as a card with a button. NOTHING HAS CHANGED YET: it happens only if they tap it. In your reply, say in one short line what the card will do; never say it is done.';

/**
 * The action tools, plus the list they fill. Call once per question; read
 * `proposals` after the model finishes.
 */
export function buildActionTools(ctx: Ctx): { tools: AssistantToolDefinition[]; proposals: Proposal[] } {
  const proposals: Proposal[] = [];
  const expenseCats = ctx.categories.filter((c) => c.kind === 'expense');
  const incomeCats = ctx.categories.filter((c) => c.kind === 'income');
  const everyday = ctx.accounts.find((a) => a.type === 'chequing') ?? ctx.accounts.find((a) => a.type !== 'credit_card') ?? ctx.accounts[0];
  const cards = ctx.accounts.filter((a) => a.type === 'credit_card');

  const propose = (p: Omit<Proposal, 'id'>) => {
    const parsed = ACTION_PARAMS[p.kind].safeParse(p.params);
    if (!parsed.success) return { error: `Could not set that up: ${parsed.error.issues[0]?.message ?? 'invalid'}` };
    // One card per kind of thing: a repeat call replaces the earlier proposal.
    const same = proposals.findIndex((x) => x.kind === p.kind && JSON.stringify(x.params) === JSON.stringify(parsed.data));
    if (same === -1) proposals.push({ ...p, params: parsed.data, id: randomUUID() });
    return { proposed: true, card: p.title, note: NOT_DONE };
  };

  // Finding transactions: the same words always find the same rows, so what Pock
  // proposes to change is exactly what it read back and described.
  const scopeOf = (name: string): Set<string> | null => {
    const c = findByName(ctx.categories, name);
    if (!c) return null;
    const out = new Set([c.id]);
    let grew = true;
    while (grew) { grew = false; for (const x of ctx.categories) if (x.parentId && out.has(x.parentId) && !out.has(x.id)) { out.add(x.id); grew = true; } }
    return out;
  };
  const filterProps = {
    text: { type: 'string', description: 'Words that must all appear in the merchant name or the bank\'s wording, in any order; partial words match ("magna electron"). Leave out to match any merchant.' },
    amountUnder: { type: 'number', description: 'Only amounts strictly below this many dollars ("under $5" = 5).' },
    amountOver: { type: 'number', description: 'Only amounts strictly above this many dollars.' },
    amountAtMost: { type: 'number', description: 'Only amounts of this many dollars or less.' },
    amountAtLeast: { type: 'number', description: 'Only amounts of this many dollars or more.' },
    from: { type: 'string', description: 'YYYY-MM-DD, first day to include.' },
    to: { type: 'string', description: 'YYYY-MM-DD, last day to include.' },
    category: { type: 'string', description: `Only this category (and its sub-categories), or "none" for uncategorised. One of: ${ctx.categories.map((c) => c.name).join(', ')}` },
    account: { type: 'string', description: `Only this account. One of: ${ctx.accounts.map((a) => a.name).join(', ') || 'none'}` },
    kind: { type: 'string', enum: ['spending', 'income', 'any'], description: 'spending (default): purchases and refunds. income: money received. any: everything, transfers too.' },
  } as const;
  const readFilter = (input: Record<string, unknown>): SearchFilter => {
    const num = (k: string) => (typeof input[k] === 'number' && Number.isFinite(input[k]) ? (input[k] as number) : undefined);
    const str = (k: string) => (typeof input[k] === 'string' && (input[k] as string).trim() ? (input[k] as string).trim() : undefined);
    const day = (k: string) => { const v = str(k); return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined; };
    const kind = str('kind');
    return {
      text: str('text'), amountUnder: num('amountUnder'), amountOver: num('amountOver'), amountAtMost: num('amountAtMost'), amountAtLeast: num('amountAtLeast'),
      from: day('from'), to: day('to'), category: str('category'), account: str('account'),
      kind: kind === 'income' || kind === 'any' ? kind : 'spending',
    };
  };

  const tools: AssistantToolDefinition[] = [
    {
      name: 'find_transactions',
      description: 'Look through the person\'s transactions (the last two years). Use it before answering anything about specific purchases, and ALWAYS before proposing to change them. Returns how many match, the different merchant names they go by, their categories, the amount and date range, and examples. Changes nothing.',
      inputSchema: { type: 'object', additionalProperties: false, properties: filterProps },
      run: async (input) => {
        if (!ctx.ledger) return { error: 'Transactions are not available right now.' };
        const f = readFilter(input);
        const r = searchTransactions(ctx.ledger, f, scopeOf);
        if (r.error) return { error: `${r.error} Categories: ${ctx.categories.map((c) => c.name).join(', ')}` };
        return { filter: describeFilter(f) || 'everything', ...summarizeSearch(r.rows) };
      },
    },
    {
      name: 'propose_recategorize',
      description: 'Offer to move a set of transactions into one category, e.g. "put my Magna Electronics purchases under $5 in Food". Use the same filters you checked with find_transactions, so the card covers exactly what you described. Shown as a card; nothing changes until they tap it.',
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['toCategory'],
        properties: {
          ...filterProps,
          toCategory: { type: 'string', description: `The category to move them to. One of: ${ctx.categories.filter((c) => c.kind === 'expense' || c.kind === 'income').map((c) => c.name).join(', ')}` },
          rememberForMerchant: { type: 'boolean', description: 'Also file future purchases from this merchant there. Only when they asked for all of a merchant\'s purchases, with no amount or date limits, and "text" names one merchant.' },
        },
      },
      run: async (input) => {
        if (!ctx.ledger) return { error: 'Transactions are not available right now.' };
        const f = readFilter(input);
        if (!f.text && !f.category && !f.account) return { error: 'Too broad: say which merchant, category or account. Ask the person if unsure.' };
        const to = findByName(ctx.categories.filter((c) => c.kind === 'expense' || c.kind === 'income'), input.toCategory as string);
        if (!to) return { error: `There's no category called "${input.toCategory}". Ask which of these they mean: ${ctx.categories.filter((c) => c.kind === 'expense').map((c) => c.name).join(', ')}` };
        const r = searchTransactions(ctx.ledger, f, scopeOf);
        if (r.error) return { error: r.error };
        const moving = r.rows.filter((x) => x.categoryId !== to.id);
        if (!r.rows.length) return { error: 'Nothing matches. Check the merchant name with find_transactions, or ask the person.' };
        if (!moving.length) return { nothingToDo: true, note: `All ${r.rows.length} are already in ${to.name}.` };
        if (moving.length > 2000) return { error: `That's ${moving.length} transactions, too many at once. Narrow it by date.` };
        const onlyMerchant = Boolean(f.text) && f.amountUnder === undefined && f.amountOver === undefined && f.amountAtMost === undefined && f.amountAtLeast === undefined && !f.from && !f.to;
        const remember = Boolean(input.rememberForMerchant) && onlyMerchant;
        const dollars = moving.reduce((t, x) => t + x.amountMinor, 0) / 100;
        return propose({
          kind: 'recategorize',
          title: `Move ${moving.length} to ${to.name}`,
          detail: [describeFilter(f), fmt(dollars), remember ? 'future ones too' : null].filter(Boolean).join(' · '),
          confirm: 'Move them',
          params: { transactionIds: moving.map((x) => x.id), categoryId: to.id, categoryName: to.name, rulePattern: remember ? f.text!.toLowerCase() : null },
        });
      },
    },
    {
      name: 'propose_add_purchase',
      description: 'Offer to record a purchase (or money received) the person tells you about, e.g. "I spent $14 at Tim Hortons". Use only when they clearly want it recorded.',
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['amount', 'description'],
        properties: {
          amount: { type: 'number', description: 'Dollars, positive.' },
          description: { type: 'string', description: 'Where or what, e.g. "Tim Hortons".' },
          date: { type: 'string', description: 'YYYY-MM-DD. Leave out for today.' },
          category: { type: 'string', description: `One of: ${expenseCats.map((c) => c.name).join(', ')}` },
          account: { type: 'string', description: `Which account paid. One of: ${ctx.accounts.map((a) => a.name).join(', ') || 'none yet'}. Leave out for the everyday account.` },
          income: { type: 'boolean', description: 'True if this is money coming in rather than a purchase.' },
        },
      },
      run: async (input) => {
        const account = findByName(ctx.accounts, input.account as string) ?? everyday;
        if (!account) return { error: 'There is no account to record it in yet. Suggest they add their everyday balance in Accounts first.' };
        const income = Boolean(input.income);
        const cat = findByName(income ? incomeCats : expenseCats, input.category as string);
        const amount = Number(input.amount);
        const date = typeof input.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.date) && input.date <= ctx.today ? input.date : ctx.today;
        return propose({
          kind: 'add_purchase',
          title: income ? `Add ${fmt(amount)} coming in from ${input.description}` : `Add ${fmt(amount)} at ${input.description}`,
          detail: [cat?.name ?? 'No category yet', account.name, date === ctx.today ? 'today' : date].join(' · '),
          confirm: 'Add it',
          params: { amount, description: String(input.description ?? ''), date, categoryId: cat?.id ?? null, accountId: account.id, income },
        });
      },
    },
    {
      name: 'propose_add_bill',
      description: 'Offer to add a monthly bill so it shows before payday and in reminders, e.g. "my phone bill is $65 on the 12th".',
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['name', 'amount', 'dayOfMonth'],
        properties: {
          name: { type: 'string' }, amount: { type: 'number', description: 'Dollars.' },
          dayOfMonth: { type: 'integer', minimum: 1, maximum: 31 },
          category: { type: 'string', description: `One of: ${expenseCats.map((c) => c.name).join(', ')}` },
        },
      },
      run: async (input) => {
        const cat = findByName(expenseCats, input.category as string);
        const amount = Number(input.amount); const day = Number(input.dayOfMonth);
        return propose({
          kind: 'add_bill', title: `Add ${input.name}: ${fmt(amount)} a month`, detail: `On the ${day}${['th', 'st', 'nd', 'rd'][day % 10 > 3 || [11, 12, 13].includes(day % 100) ? 0 : day % 10]} · ${cat?.name ?? 'Bills'}`,
          confirm: 'Add bill', params: { name: String(input.name ?? ''), amount, dayOfMonth: day, categoryId: cat?.id ?? null },
        });
      },
    },
    {
      name: 'propose_create_goal',
      description: 'Offer to start a savings goal, e.g. "I want to save $3,000 for Japan by next summer".',
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['name', 'target'],
        properties: {
          name: { type: 'string' }, target: { type: 'number', description: 'Dollars.' }, targetDate: { type: 'string', description: 'YYYY-MM-DD, if they gave one.' },
          startsOn: { type: 'string', description: 'YYYY-MM-DD in the month saving should start, if they want to start later (e.g. "from next month").' },
        },
      },
      run: async (input) => {
        const target = Number(input.target);
        const date = typeof input.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.targetDate) && input.targetDate > ctx.today ? input.targetDate : null;
        const starts = typeof input.startsOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.startsOn) && input.startsOn.slice(0, 7) > ctx.today.slice(0, 7) ? `${input.startsOn.slice(0, 7)}-01` : null;
        return propose({
          kind: 'create_goal', title: `Start a goal: ${input.name}`, detail: `${fmt(target)}${date ? ` by ${date}` : ''}${starts ? `, saving from ${starts.slice(0, 7)}` : ''}`,
          confirm: 'Start goal', params: { name: String(input.name ?? ''), target, targetDate: date, ...(starts ? { startsOn: starts } : {}) },
        });
      },
    },
    {
      name: 'propose_set_budget',
      description: 'Offer to set the monthly budget for one category, e.g. "keep eating out under $200".',
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['category', 'amount'],
        properties: { category: { type: 'string', description: `One of: ${expenseCats.map((c) => c.name).join(', ')}` }, amount: { type: 'number', description: 'Dollars per month.' } },
      },
      run: async (input) => {
        const cat = findByName(expenseCats, input.category as string);
        if (!cat) return { error: `No category called "${input.category}". Pick one from the list.` };
        const amount = Number(input.amount);
        return propose({
          kind: 'set_budget', title: `Budget ${fmt(amount)} a month for ${cat.name}`, detail: 'Pockit warns you at 80% and if it goes over.',
          confirm: 'Set budget', params: { categoryId: cat.id, categoryName: cat.name, amount },
        });
      },
    },
    {
      name: 'propose_set_card_due_day',
      description: 'Offer to save the day of the month a credit card payment is due, so Pockit reminds them.',
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['card', 'day'],
        properties: { card: { type: 'string', description: `One of: ${cards.map((c) => c.name).join(', ') || 'no cards yet'}` }, day: { type: 'integer', minimum: 1, maximum: 31 } },
      },
      run: async (input) => {
        const card = findByName(cards, input.card as string) ?? (cards.length === 1 ? cards[0]! : null);
        if (!card) return { error: cards.length ? 'Ask which card.' : 'They have no credit card in Pockit yet.' };
        const day = Number(input.day);
        return propose({
          kind: 'set_card_due_day', title: `${card.name}: due on day ${day}`, detail: 'A reminder 3 days before and on the day.',
          confirm: 'Save', params: { accountId: card.id, day },
        });
      },
    },
    {
      name: 'open_screen',
      description: 'Offer a button that takes them to a screen in the app, when showing them is more useful than describing it.',
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['screen'],
        properties: { screen: { type: 'string', enum: Object.keys(SCREENS) } },
      },
      run: async (input) => {
        const s = SCREENS[input.screen as Screen];
        if (!s) return { error: 'Unknown screen.' };
        return propose({ kind: 'open_screen', title: s.label, detail: null, confirm: `Open ${s.label}`, params: { screen: input.screen } });
      },
    },
  ];
  return { tools, proposals };
}

export const ACTIONS_BRIEF = `
SORTING THEIR TRANSACTIONS
- To answer about specific purchases, or to change their categories, call find_transactions first. Read the names it returns: if more than one merchant matches the words (e.g. "MAGNA ELECTRONICS CAFE" and "MAGNA PAYROLL"), or the amount rule is unclear ("under $5" vs "$5 or less"), ask one short question before proposing.
- Then call propose_recategorize with the same filters. Say what you found in one line: "37 Magna Electronics purchases under $5, $142.30 in all. Tap Move them to put them in Food."
- If the category they name isn't in their list, ask which one they mean, offering the closest two or three.

You can also DO things in Pockit for the person, through the propose_* tools and open_screen. Each one only shows them a card with a button; nothing changes unless they tap it.
- Use one when they tell you about money they spent or will pay, ask you to set something up, or say "add", "set", "remind me", "track", "budget", "save for".
- Fill in what they said; leave out what they didn't (never invent an amount or a date).
- Then reply in one or two sentences, e.g. "Here it is, tap Add it to save it." Never claim it's saved.
- If something is missing (which card, how much), ask instead of guessing.
- open_screen is for "show me", "where do I", or when a screen answers better than words.`;
