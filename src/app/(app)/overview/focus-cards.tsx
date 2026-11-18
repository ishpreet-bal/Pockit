import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { eq } from 'drizzle-orm';
import { withoutUser } from '@/lib/db/client';
import { userProfiles } from '@/lib/db/schema';
import { parseAnswers } from '@/lib/onboarding/state';
import { monthlyEquivalent } from '@/lib/finance/recurring';
import type { buildOverview } from '@/lib/finance/view/overview';
import { Card, CardBody, ProgressBar } from '@/components/ui/primitives';
import { formatMoney } from '@/lib/money';

type Overview = Awaited<ReturnType<typeof buildOverview>>;

/**
 * What they told setup they came for, first on Home: the same rules as the app,
 * so what Pock promised during setup is true on the website too.
 * - "it weighs on me" or a first budget: a plain explanation of the main number
 * - saving, a cushion, something big, or "more left over": their goals
 * - keeping spending on track, a budget that hasn't stuck, or "spending gets
 *   away from me": the budgets closest to running out
 * - paying down debt: the debt payments in the plan
 */
export async function FocusCards({ userId, d }: { userId: string; d: Overview }) {
  const rows = await withoutUser((tx) =>
    tx.select({ answers: userProfiles.onboardingAnswers }).from(userProfiles).where(eq(userProfiles.userId, userId)).limit(1),
  );
  const a = parseAnswers(rows[0]?.answers ?? {});
  const focus = a.intents ?? [];
  const cur = d.currency;
  const money = (m: bigint | number) => formatMoney(BigInt(Math.round(Number(m))), cur);
  const cards: React.ReactNode[] = [];

  const head = (title: string, href: string, link: string) => (
    <div className="mb-2.5 flex items-baseline justify-between gap-2">
      <h2 className="text-base font-semibold">{title}</h2>
      <Link href={href} className="inline-flex items-center gap-0.5 text-xs font-medium text-[var(--accent)] hover:underline">{link} <ArrowRight className="h-3 w-3" /></Link>
    </div>
  );

  if (a.comfort === 'stressful' || a.experience === 'new') {
    cards.push(
      <Card key="explain" className="bg-[var(--accent-soft)]">
        <CardBody className="pt-5 text-sm leading-relaxed">
          <p className="font-semibold">What “Safe to spend” means</p>
          <p className="mt-1">It’s the money in your accounts minus what’s already spoken for: card balances, bills before payday, the savings you planned, and what’s left in your budgets. Spend up to this and the rest is covered.</p>
        </CardBody>
      </Card>,
    );
  }

  if (focus.some((f) => f === 'save' || f === 'emergency' || f === 'purchase') || a.comfort === 'better_saving') {
    const active = d.allGoals.filter(({ goal }) => goal.currentMinor < goal.targetMinor).slice(0, 3);
    cards.push(
      <section key="goals" aria-label="Your savings">
        {head('Your savings', '/goals', active.length ? 'Goals' : 'Add a goal')}
        <Card><CardBody className="space-y-3 pt-4">
          {active.length ? active.map(({ goal }) => (
            <div key={goal.id}>
              <div className="flex justify-between gap-3 text-sm"><span className="truncate">{goal.name}</span><span className="tabular-nums text-[var(--text-muted)]">{money(goal.currentMinor)} of {money(goal.targetMinor)}</span></div>
              <ProgressBar className="mt-1.5" fraction={Number(goal.targetMinor) ? Number(goal.currentMinor) / Number(goal.targetMinor) : 0} tone="accent" />
            </div>
          )) : <p className="text-sm text-[var(--text-muted)]">Start with an amount and a date. Pockit works out how much a month.</p>}
        </CardBody></Card>
      </section>,
    );
  }

  if (focus.includes('spending') || a.experience === 'struggle' || a.comfort === 'struggle_spending') {
    const tight = (d.budgetStatus?.lines ?? []).filter((l) => l.targetMinor > 0n).sort((x, y) => y.consumedFraction - x.consumedFraction).slice(0, 3);
    cards.push(
      <section key="budgets" aria-label="Budgets to watch">
        {head('Budgets to watch', '/budget', tight.length ? 'Budget' : 'Set budgets')}
        <Card><CardBody className="space-y-3 pt-4">
          {tight.length ? tight.map((l) => (
            <div key={l.key}>
              <div className="flex justify-between gap-3 text-sm">
                <span className="truncate">{l.label}</span>
                <span className={`tabular-nums ${l.remainingMinor < 0n ? 'text-[var(--negative)]' : 'text-[var(--text-muted)]'}`}>{l.remainingMinor < 0n ? `${money(-l.remainingMinor)} over` : `${money(l.remainingMinor)} left`}</span>
              </div>
              <ProgressBar className="mt-1.5" fraction={Math.min(1, l.consumedFraction)} tone={l.consumedFraction > 1 ? 'negative' : l.consumedFraction > 0.85 ? 'warning' : 'accent'} />
            </div>
          )) : <p className="text-sm text-[var(--text-muted)]">Give a few categories a monthly amount and Pockit shows which are closest to running out.</p>}
        </CardBody></Card>
      </section>,
    );
  }

  if (focus.includes('debt')) {
    const debts = d.series.filter((x) => x.type === 'debt_payment');
    cards.push(
      <section key="debt" aria-label="Debt payments">
        {head('Debt payments', '/recurring', 'Bills')}
        <Card><CardBody className="space-y-1.5 pt-4 text-sm">
          {debts.length ? debts.map((x, i) => (
            <div key={`${x.name}${i}`} className="flex justify-between gap-3"><span className="truncate">{x.name}</span><span className="tabular-nums text-[var(--text-muted)]">{money(monthlyEquivalent(x.amountMinor < 0n ? -x.amountMinor : x.amountMinor, x.cadence, x.intervalDays))}/mo</span></div>
          )) : <p className="text-[var(--text-muted)]">Add your loan payments so they’re counted in your plan.</p>}
        </CardBody></Card>
      </section>,
    );
  }

  return cards.length ? <div className="space-y-7">{cards}</div> : null;
}
