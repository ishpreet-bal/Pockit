import { NextResponse } from 'next/server';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { requireAuthApi } from '@/lib/auth/api';
import { withUser } from '@/lib/db/client';
import { budgets, budgetAllocations } from '@/lib/db/schema';
import { WorkspaceRepo } from '@/lib/data/repository';
import { buildOverview, savingsTarget } from '@/lib/finance/view/overview';
import { readSavingsPlan } from '@/lib/finance/savings-plan';
import { realDate } from '@/lib/http/ids';
import { cardsFrom, loadPlanInputs, planView } from '@/lib/finance/view/plan-view';
import { planBudget } from '@/lib/finance/adaptive-budget';
import { startOfMonth, todayIn } from '@/lib/finance/period';

export const dynamic = 'force-dynamic';

/**
 * The app's budget: a monthly amount per category, next to what has gone out so far.
 *
 * Read from the same overview the website uses, so "spent" here matches Spending.
 */
/** The pay schedule a "resets on payday" budget follows: the first active income. */
async function paySchedule(repo: WorkspaceRepo, timezone: string) {
  const pay = (await repo.listManualSchedules()).find((m) => m.direction === 'inflow' && m.isActive && m.cadence !== 'custom' && m.cadence !== 'quarterly' && m.cadence !== 'annual');
  if (!pay) return null;
  const period = pay.cadence === 'weekly' ? 'weekly' : pay.cadence === 'biweekly' ? 'biweekly' : pay.cadence === 'semimonthly' ? 'semimonthly' : 'monthly';
  // Anchor on the most recent payday, so the current period has already begun.
  const today = todayIn(timezone);
  let start = new Date(`${pay.startDate}T12:00:00Z`);
  const step = (d: Date, dir: 1 | -1) => period === 'monthly' ? new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + dir, d.getUTCDate(), 12))
    : new Date(d.getTime() + dir * (period === 'weekly' ? 7 : period === 'biweekly' ? 14 : 15) * 86_400_000);
  while (start.toISOString().slice(0, 10) > today) start = step(start, -1);
  return { period, periodStart: start.toISOString().slice(0, 10), name: pay.name } as const;
}

export async function GET(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const repo = new WorkspaceRepo(ctx.user.id, ctx.workspace.id, ctx.workspace.baseCurrency);
  const [d, active, pay] = await Promise.all([buildOverview(repo, ctx.user.timezone, ctx.user.locale), repo.getActiveBudget(), paySchedule(repo, ctx.user.timezone)]);
  const inputs = await loadPlanInputs(ctx.user.id, ctx.workspace.id, startOfMonth(d.today));
  const { plan } = planView(d, inputs.contribRows, inputs.cardRows, cardsFrom(inputs.cardRows, d.today));
  const status = d.budgetStatus;
  const lines = new Map((status?.lines ?? []).filter((l) => l.categoryId).map((l) => [l.categoryId!, l]));
  const calendar = !active || (active.budget.period === 'monthly' && active.budget.periodStart.slice(8, 10) === '01');

  // "What if I saved $X?" — a preview of another target, without saving it.
  const asked = new URL(request.url).searchParams.get('target');
  const previewTarget = asked !== null && /^\d{1,9}$/.test(asked) ? Number(asked) : undefined;
  const target = previewTarget !== undefined ? previewTarget : d.savingsTargetMinor;
  const committed = plan.goals.reduce((t, g) => t + g.monthlyMinor, 0) + plan.bills.filter((b) => b.kind === 'saving').reduce((t, b) => t + b.monthlyMinor, 0);
  const flex = d.expenseCategories.filter((c) => c.flexible);
  const adaptive = planBudget({
    incomeMinor: plan.incomeMinor, billsMinor: plan.billsMinor, debtMinor: plan.debtMinor,
    goalsMinor: committed, savingsTargetMinor: target,
    categories: flex.map((c) => ({ id: c.id, name: c.name, slug: c.slug, historyMinor: c.averageMinor })),
  });
  const suggested = new Map(adaptive.suggestions.map((x) => [x.categoryId, x.amountMinor]));

  return NextResponse.json({
    currency: d.currency,
    hasPlan: lines.size > 0,
    rollover: Boolean(active?.budget.rollover),
    resetsOn: calendar ? 'month' : 'payday',
    /** The usual monthly savings amount, what applies this month, and when (start date, one-month change, paused). */
    savings: { usualMinor: d.savingsBaseMinor, thisMonthMinor: d.savingsTargetMinor, plan: d.savingsPlan },
    payday: pay ? { name: pay.name, period: pay.period } : null,
    period: status ? status.period : { start: d.period.start, end: d.period.end },
    // How the month adds up: what's left for everyday spending, and why.
    plan: {
      ...adaptive,
      incomeKnown: plan.incomeMinor > 0,
      income: plan.income,
      bills: plan.bills.filter((b) => b.kind !== 'saving'),
      goals: plan.goals.filter((g) => g.monthlyMinor > 0),
      preview: previewTarget !== undefined,
    },
    categories: d.expenseCategories
      .map((c) => {
        const l = lines.get(c.id);
        return {
          id: c.id, name: c.name, icon: c.icon, flexible: c.flexible,
          // On a payday budget, spent is counted over the budget's own dates.
          spentMinor: l ? Number(l.spentMinor) : calendar ? Number(c.amountMinor) : 0,
          planMinor: l ? Number(l.targetMinor - l.carriedMinor) : null,
          carriedMinor: l ? Number(l.carriedMinor) : 0,
          averageMinor: c.averageMinor,
          suggestedMinor: suggested.get(c.id) ?? null,
        };
      })
      .sort((a, b) => Number(b.flexible) - Number(a.flexible) || Number(b.planMinor !== null) - Number(a.planMinor !== null) || (b.planMinor ?? b.suggestedMinor ?? 0) - (a.planMinor ?? a.suggestedMinor ?? 0)),
  });
}

const schema = z.object({
  lines: z.array(z.object({ categoryId: z.string().uuid(), amount: z.number().nonnegative().max(1_000_000) })).max(60),
  /** Monthly savings target in dollars; null clears it, absent keeps it. */
  savingsTarget: z.number().nonnegative().max(1_000_000).nullable().optional(),
  rollover: z.boolean().optional(),
  resetsOn: z.enum(['month', 'payday']).optional(),
  /**
   * When saving happens: start on a date (now, next month, or chosen), a different
   * amount for one month, or paused. Each field is optional; absent keeps it.
   */
  savingsPlan: z.object({
    startsOn: realDate.nullable().optional(),
    oneMonth: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), amount: z.number().nonnegative().max(1_000_000) }).nullable().optional(),
    paused: z.boolean().optional(),
  }).optional(),
  /** Change only the savings target or its timing; the category lines stay as they are. */
  keepLines: z.boolean().optional(),
});

/** Replace the plan. Categories left at $0 are simply not budgeted. */
export async function POST(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Check the amounts and try again.' }, { status: 400 });
  const today = todayIn(ctx.user.timezone);
  const repo = new WorkspaceRepo(ctx.user.id, ctx.workspace.id, ctx.workspace.baseCurrency);
  const pay = parsed.data.resetsOn === 'payday' ? await paySchedule(repo, ctx.user.timezone) : null;
  if (parsed.data.resetsOn === 'payday' && !pay) return NextResponse.json({ error: 'Add your pay under Bills first, so Pockit knows when payday is.' }, { status: 400 });

  // The savings target lives with the budget; keep the current one unless a new one is sent.
  const current = await repo.getActiveBudget();
  const target = parsed.data.savingsTarget === undefined ? savingsTarget(current?.budget.setupAnswers) : parsed.data.savingsTarget === null ? null : Math.round(parsed.data.savingsTarget * 100);
  // The plan's timing is kept with the target, and changes only in the fields sent.
  const was = readSavingsPlan(current?.budget.setupAnswers);
  const sent = parsed.data.savingsPlan;
  const savingsPlan = {
    startsOn: sent?.startsOn !== undefined ? sent.startsOn : was.startsOn,
    oneMonth: sent?.oneMonth !== undefined ? (sent.oneMonth ? { month: sent.oneMonth.month, minor: Math.round(sent.oneMonth.amount * 100) } : null) : was.oneMonth,
    paused: sent?.paused ?? was.paused,
  };
  const keepPlan = savingsPlan.startsOn || savingsPlan.oneMonth || savingsPlan.paused;
  // Saving only the timing keeps the current lines exactly as they are.
  const keepLines = Boolean(current) && (parsed.data.keepLines === true || (parsed.data.lines.length === 0 && sent !== undefined && parsed.data.savingsTarget === undefined));
  const lines = keepLines ? (current?.allocations ?? []).filter((a) => a.categoryId && a.amountMinor !== null).map((a) => ({ categoryId: a.categoryId!, amount: Number(a.amountMinor) / 100 })) : parsed.data.lines.filter((l) => l.amount > 0);

  await withUser(ctx.user.id, async (tx) => {
    await tx.update(budgets).set({ isActive: false })
      .where(and(eq(budgets.workspaceId, ctx.workspace.id), eq(budgets.isActive, true)));
    if (lines.length === 0 && target === null && !keepPlan) return;
    const made = await tx.insert(budgets).values({
      workspaceId: ctx.workspace.id,
      name: 'Monthly budget',
      method: 'category',
      period: keepLines && current ? current.budget.period : pay?.period ?? 'monthly',
      periodStart: keepLines && current ? current.budget.periodStart : pay?.periodStart ?? startOfMonth(today),
      rollover: parsed.data.rollover ?? (keepLines ? current?.budget.rollover ?? false : false),
      setupAnswers: { createdFrom: 'app', ...(target !== null ? { savingsTargetMinor: target } : {}), ...(keepPlan ? { savingsPlan } : {}) },
      isActive: true,
    }).returning({ id: budgets.id });
    if (!lines.length) return;
    await tx.insert(budgetAllocations).values(lines.map((l, i) => ({
      workspaceId: ctx.workspace.id,
      budgetId: made[0]!.id,
      categoryId: l.categoryId,
      amountMinor: BigInt(Math.round(l.amount * 100)),
      sortOrder: i,
    })));
  });
  return NextResponse.json({ ok: true });
}
