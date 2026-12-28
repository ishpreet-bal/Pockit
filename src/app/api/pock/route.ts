import { NextResponse } from 'next/server';
import { z } from 'zod';
import { and, asc, desc, eq, gte, isNull } from 'drizzle-orm';
import { requireAuthApi } from '@/lib/auth/api';
import { withUser } from '@/lib/db/client';
import { pockThreads, pockMessages, transactions, categories as categoriesTable, accounts as accountsTable } from '@/lib/db/schema';
import { displayAccountName } from '@/lib/bank/names';
import { addDays } from '@/lib/finance/period';
import { getAiProvider } from '@/lib/ai';
import { AiUnavailableError } from '@/lib/ai/types';
import { describeProviderError } from '@/lib/ai/errors';
import { checkRateLimit } from '@/lib/auth/rate-limit';
import { POCK_BRIEF, LEARN_BRIEF, composeTurn } from '@/lib/pock/brief';
import { relevantTo, renderHelp } from '@/lib/pock/knowledge';
import { replayTurns } from '@/lib/pock/history';
import { isUuid } from '@/lib/http/ids';
import { buildUserContext } from '@/lib/pock/context';
import { buildContext as buildMarketContext } from '@/lib/investing/pock';
import { todayIn } from '@/lib/finance/period';
import { getPlan, FREE_POCK_QUESTIONS_PER_MONTH } from '@/lib/billing/plan';
import { GUEST_AI_LIMIT_MESSAGE, guestAiAllowed } from '@/lib/auth/guest';
import { aiConsentMissing, consentNeeded } from '@/lib/ai/consent';
import { WorkspaceRepo } from '@/lib/data/repository';
import { buildOverview } from '@/lib/finance/view/overview';
import { loadGuidance } from '@/lib/finance/view/guidance-view';
import { guidanceForPock, quickAnswer } from '@/lib/finance/guidance';
import { buildActionTools, ACTIONS_BRIEF, type Proposal } from '@/lib/ai/actions';
import type { AssistantToolDefinition } from '@/lib/ai/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** How many earlier turns are replayed. Enough to follow a thread, bounded for cost. */
const HISTORY_TURNS = 12;

/** Past conversations, newest first — or one thread in full. */
export async function GET(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;

  const threadId = new URL(request.url).searchParams.get('thread')?.trim() ?? '';

  if (threadId === '') {
    const threads = await withUser(ctx.user.id, (tx) =>
      tx.select({
        id: pockThreads.id, title: pockThreads.title,
        symbol: pockThreads.symbol, updatedAt: pockThreads.updatedAt,
      })
        .from(pockThreads)
        .where(eq(pockThreads.workspaceId, ctx.workspace.id))
        .orderBy(desc(pockThreads.updatedAt))
        .limit(25),
    );
    return NextResponse.json({ threads });
  }

  if (!isUuid(threadId)) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });

  const messages = await withUser(ctx.user.id, (tx) =>
    tx.select({ id: pockMessages.id, role: pockMessages.role, body: pockMessages.body, createdAt: pockMessages.createdAt })
      .from(pockMessages)
      .where(and(eq(pockMessages.threadId, threadId), eq(pockMessages.workspaceId, ctx.workspace.id)))
      .orderBy(asc(pockMessages.createdAt)),
  );
  return NextResponse.json({ messages });
}

const askSchema = z.object({
  question: z.string().trim().min(2, 'Ask a question.').max(2000),
  threadId: z.string().uuid().optional(),
  /** Set when asking from an asset page, so "is this expensive?" has a subject. */
  symbol: z.string().trim().max(12).optional(),
  /**
   * What the person was looking at when they asked.
   *
   * This is what makes "Ask Pock about this goal" work without them re-explaining
   * which goal. It is a subject, not an instruction — the anchor widens which data
   * is fetched, and never tells the model what to conclude.
   */
  /** 'learn' = the investing tutor on the app's Learn screen: finance-only, educational. */
  mode: z.enum(['assistant', 'learn']).optional(),
  anchor: z.object({
    kind: z.enum(['goal', 'symbol', 'budget', 'spending']),
    id: z.string().max(64).optional(),
    label: z.string().max(120).optional(),
  }).optional(),
});

/**
 * Ask Pock something.
 *
 * The answer is grounded in a fact sheet built from this workspace's real position
 * plus any market figures fetched for the question — see lib/investing/pock.ts.
 * Both the answer and the facts it was given are stored, so a claim made months ago
 * can still be checked against what was actually known at the time.
 */
export async function POST(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  if (!(await guestAiAllowed(ctx.user))) return NextResponse.json({ error: GUEST_AI_LIMIT_MESSAGE, guest: true }, { status: 429 });
  // Nothing goes to the AI company without the person's yes (App Store 5.1.2(i)).
  if (await aiConsentMissing(ctx.user.id)) return NextResponse.json(consentNeeded(), { status: 403 });

  const limit = await checkRateLimit(`pock:${ctx.user.id}`, 40, 60 * 60);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'That is a lot of questions in one hour. Try again a little later.' },
      { status: 429 },
    );
  }

  const parsed = askSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Ask a question.' }, { status: 400 });
  }
  const { question, symbol, anchor, mode } = parsed.data;

  // Free accounts get a few answers a month; Plus is unlimited. Checked before any
  // thread is created or any model is called, so a refused question costs nothing.
  const plan = await getPlan(ctx.user);
  if (plan.pockLeftThisMonth === 0) {
    return NextResponse.json({
      error: `You’ve used your ${FREE_POCK_QUESTIONS_PER_MONTH} free questions this month. Pockit Plus gives you unlimited answers — or they reset on the 1st.`,
      upgrade: true,
    }, { status: 402 });
  }

  const provider = getAiProvider();

  // The verified picture and the insight cards (guidance.ts): Pock explains these
  // figures rather than working out its own. Learning questions don't need them.
  const guidance = mode === 'learn' ? null : await (async () => {
    try {
      const repo = new WorkspaceRepo(ctx.user.id, ctx.workspace.id, ctx.workspace.baseCurrency);
      const d = await buildOverview(repo, ctx.user.timezone, ctx.user.locale);
      return await loadGuidance(ctx.user.id, ctx.workspace.id, d);
    } catch { return null; }
  })();
  const guidanceText = guidance ? guidanceForPock(guidance.picture, guidance.visible) : '';

  const prepared = await withUser(ctx.user.id, async (tx) => {
    let threadId = parsed.data.threadId ?? null;

    if (threadId) {
      const owned = await tx.select({ id: pockThreads.id }).from(pockThreads)
        .where(and(eq(pockThreads.id, threadId), eq(pockThreads.workspaceId, ctx.workspace.id))).limit(1);
      if (owned.length === 0) threadId = null;
    }

    if (!threadId) {
      const created = await tx.insert(pockThreads).values({
        workspaceId: ctx.workspace.id,
        userId: ctx.user.id,
        // The first question is the title. It is what the person will recognise the
        // conversation by, which a generated summary rarely is.
        title: question.slice(0, 80),
        symbol: (symbol ?? (anchor?.kind === 'symbol' ? anchor.id : null))?.toUpperCase() ?? null,
      }).returning({ id: pockThreads.id });
      threadId = created[0]!.id;
    }

    const history = await tx.select({ role: pockMessages.role, body: pockMessages.body })
      .from(pockMessages)
      .where(eq(pockMessages.threadId, threadId))
      .orderBy(desc(pockMessages.createdAt))
      .limit(HISTORY_TURNS);

    // Three separate retrievals, assembled rather than concatenated blindly:
    // how the app works, what this person's figures are, and — only when an
    // instrument is involved — live market data.
    const help = renderHelp(relevantTo(question));
    const user = await buildUserContext(tx, {
      userId: ctx.user.id,
      workspaceId: ctx.workspace.id,
      currency: ctx.workspace.baseCurrency,
      timezone: ctx.user.timezone,
      today: todayIn(ctx.user.timezone),
      question,
      anchor: anchor ?? (symbol ? { kind: 'symbol' as const, id: symbol } : null),
    });

    const wantsMarket = user.slices.includes('investments') || Boolean(symbol);
    const market = wantsMarket
      ? await buildMarketContext(tx, ctx.workspace.id, question, symbol ?? anchor?.id ?? null)
      : null;

    const context = {
      factSheet: composeTurn({
        help,
        userContext: [guidanceText, user.text, market?.factSheet ?? ''].filter(Boolean).join('\n\n'),
        question,
      }),
      facts: { ...user.facts, ...(market?.facts ?? {}), slices: user.slices, helpUsed: relevantTo(question).map((h) => h.id) },
      symbols: market?.symbols ?? [],
    };

    await tx.insert(pockMessages).values({
      threadId, workspaceId: ctx.workspace.id, role: 'user', body: question,
    });

    return { threadId, history: replayTurns(history), context };
  });

  // The facts go in with the CURRENT question rather than in the system brief, so
  // that a figure fetched three turns ago cannot be mistaken for a figure fetched
  // now. Each turn carries the data it was actually answered from.
  const messages: { role: 'user' | 'assistant'; content: string }[] = [
    ...prepared.history.map((m) => ({
      role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      content: m.body,
    })),
    { role: 'user', content: prepared.context.factSheet },
  ];

  // Pock can offer to do things (add a purchase, a bill, a goal, a budget; open a
  // screen). Offers only: each comes back as a card the person taps to confirm.
  let proposals: Proposal[] = [];
  let tools: AssistantToolDefinition[] | undefined;
  if (mode !== 'learn' && provider.capabilities.tools) {
    const repo = new WorkspaceRepo(ctx.user.id, ctx.workspace.id, ctx.workspace.baseCurrency);
    const today = todayIn(ctx.user.timezone);
    // Two years of their transactions, so Pock can find and re-sort them (lib/ai/ledger-search.ts).
    const [cats, accts, rows] = await Promise.all([repo.listCategories(), repo.listAccounts(),
      withUser(ctx.user.id, (tx) => tx.select({
        id: transactions.id, date: transactions.postedDate, merchantName: transactions.merchantName, description: transactions.description,
        original: transactions.originalDescription, amountMinor: transactions.baseAmountMinor, type: transactions.type, categoryId: transactions.categoryId,
        categoryName: categoriesTable.name, accountName: accountsTable.name, institution: accountsTable.institution, mask: accountsTable.mask,
      }).from(transactions)
        .leftJoin(categoriesTable, eq(categoriesTable.id, transactions.categoryId))
        .leftJoin(accountsTable, eq(accountsTable.id, transactions.accountId))
        .where(and(eq(transactions.workspaceId, ctx.workspace.id), isNull(transactions.deletedAt), gte(transactions.postedDate, addDays(today, -730))))
        .orderBy(desc(transactions.postedDate)).limit(20000)),
    ]);
    const built = buildActionTools({
      today, currency: ctx.workspace.baseCurrency,
      categories: cats.filter((c) => !(c as { isArchived?: boolean }).isArchived).map((c) => ({ id: c.id, name: c.name, kind: c.kind, parentId: c.parentId })),
      accounts: accts.filter((a) => a.isActive).map((a) => ({ id: a.id, name: a.name, type: a.type })),
      ledger: rows.map((r) => {
        const minor = Number(r.amountMinor);
        return {
          id: r.id, date: r.date, name: r.merchantName ?? r.description, bankText: r.original ?? null, amountMinor: Math.abs(minor),
          incoming: r.type === 'income' || r.type === 'refund', type: r.type, categoryId: r.categoryId, categoryName: r.categoryName,
          accountName: r.accountName ? displayAccountName(r.accountName, r.institution, r.mask) : null,
        };
      }),
    });
    proposals = built.proposals; tools = built.tools;
  }

  let answer: string;
  let model: string | null = null;
  try {
    const first = ctx.user.displayName?.trim().split(/\s+/)[0] ?? null;
    const who = first && !ctx.user.isGuest ? `\nThe person's first name is ${first}. Use it now and then, naturally, never in every reply.` : '';
    const response = await provider.converse({ brief: mode === 'learn' ? LEARN_BRIEF : `${POCK_BRIEF}\n${ACTIONS_BRIEF}${who}`, messages, maxTokens: 4000, tools });
    answer = response.data.trim();
    model = response.usage?.model ?? null;
  } catch (error) {
    // No AI switched on: everyday questions are still answered, from the app's own figures.
    const quick = error instanceof AiUnavailableError && guidance ? quickAnswer(question, guidance.picture, guidance.visible) : null;
    if (quick) {
      answer = quick;
      model = 'pockit';
    } else if (error instanceof AiUnavailableError) {
      return NextResponse.json({
        error: 'Pock can’t answer questions yet — the AI isn’t switched on for this Pockit. ' +
          'Everything else works without it.',
        threadId: prepared.threadId,
        configured: false,
      }, { status: 503 });
    } else {
      const problem = describeProviderError(error);
      console.error('[pock] provider error:', problem.detail);
      return NextResponse.json({ error: problem.message, threadId: prepared.threadId }, { status: problem.status });
    }
  }

  if (answer === '' && proposals.length) answer = 'Here you go. Tap the button to do it.';
  if (answer === '') {
    return NextResponse.json({ error: 'Pock had nothing to say. Try asking it differently.' }, { status: 502 });
  }

  await withUser(ctx.user.id, async (tx) => {
    await tx.insert(pockMessages).values({
      threadId: prepared.threadId,
      workspaceId: ctx.workspace.id,
      role: 'assistant',
      body: answer,
      facts: prepared.context.facts,
      model,
    });
    await tx.update(pockThreads).set({ updatedAt: new Date() }).where(eq(pockThreads.id, prepared.threadId));
  });

  return NextResponse.json({
    threadId: prepared.threadId,
    answer,
    symbols: prepared.context.symbols,
    /** Things Pock offers to do: each shown as a card; nothing has happened until it's tapped. */
    actions: proposals,
  });
}

/** Forget a conversation. Messages go with it, by cascade. */
export async function DELETE(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;

  const id = new URL(request.url).searchParams.get('thread')?.trim() ?? '';
  if (id === '') return NextResponse.json({ error: 'Pass a thread id.' }, { status: 400 });
  if (!isUuid(id)) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });

  await withUser(ctx.user.id, (tx) =>
    tx.delete(pockThreads).where(and(eq(pockThreads.id, id), eq(pockThreads.workspaceId, ctx.workspace.id))),
  );
  return NextResponse.json({ ok: true });
}
