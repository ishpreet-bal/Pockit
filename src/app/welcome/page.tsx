import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth/session';
import { PockMark } from '@/components/brand/pock-mark';
import { LivePhone } from './live-phone';
import { TabTour } from './tab-tour';

export const metadata: Metadata = {
  title: 'Pockit: budgeting app',
  description: 'Pockit is a budgeting app that tracks your bills, subscriptions, goals and shared expenses, and shows what you have left to spend this month.',
};
export const dynamic = 'force-dynamic';

/** The website for anyone not signed in: what Pockit does, the real app to try, and the details people check before signing up. */
export default async function WelcomePage() {
  let user: Awaited<ReturnType<typeof getSessionUser>>;
  try {
    user = await getSessionUser();
  } catch {
    redirect('/setup');
  }
  // Someone signed in goes to their money. A guest looking around may come back to
  // the website, and the website offers them the way back into the sample money.
  if (user && !user.isGuest) redirect('/overview');
  const guest = Boolean(user?.isGuest);

  return (
    <div className="min-h-[100svh] overflow-x-hidden">
      <Nav guest={guest} />
      <Hero guest={guest} />
      <Screens />
      <Features />
      <Security />
      <Faq />
      <Footer />
    </div>
  );
}

const wrap = 'mx-auto w-full max-w-6xl px-4 sm:px-6';
const primary = 'pk-press inline-flex h-11 items-center justify-center rounded-[12px] bg-[var(--accent-fill)] px-5 text-[15px] font-semibold text-[var(--accent-fill-fg)] transition-opacity hover:opacity-90';
const secondary = 'pk-press inline-flex h-11 items-center justify-center rounded-[12px] border border-[var(--border-strong)] bg-[var(--surface)] px-5 text-[15px] font-semibold text-[var(--text)] transition-colors hover:bg-[var(--surface-2)]';
const h2 = 'text-[1.75rem] font-bold leading-tight tracking-[-0.02em] sm:text-[2rem]';

function Nav({ guest }: { guest: boolean }) {
  return (
    <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--bg)_90%,transparent)] backdrop-blur">
      <div className={`${wrap} flex h-16 items-center gap-6`}>
        <Link href="/welcome" className="flex items-center gap-2" aria-label="Pockit home">
          <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-[var(--accent-soft)] text-[var(--accent)]"><PockMark className="h-5 w-5" /></span>
          <span className="text-lg font-bold">Pockit</span>
        </Link>
        <nav className="ml-auto hidden items-center gap-6 text-sm text-[var(--text-muted)] md:flex">
          <a href="#app" className="hover:text-[var(--text)]">App</a>
          <a href="#features" className="hover:text-[var(--text)]">Features</a>
          <a href="#security" className="hover:text-[var(--text)]">Security</a>
          <a href="#faq" className="hover:text-[var(--text)]">FAQ</a>
        </nav>
        <div className="ml-auto flex items-center gap-3 md:ml-0">
          {guest ? (
            <Link href="/overview" className="inline-flex h-9 items-center rounded-[10px] bg-[var(--accent-fill)] px-4 text-sm font-semibold text-[var(--accent-fill-fg)] hover:opacity-90">Back to the demo</Link>
          ) : (
            <>
              <Link href="/sign-in" className="text-sm font-semibold text-[var(--text)] hover:text-[var(--accent)]">Sign in</Link>
              <Link href="/sign-up" className="inline-flex h-9 items-center rounded-[10px] bg-[var(--accent-fill)] px-4 text-sm font-semibold text-[var(--accent-fill-fg)] hover:opacity-90">Get started</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

function Hero({ guest }: { guest: boolean }) {
  return (
    <section className={`${wrap} grid items-center gap-12 pb-16 pt-12 md:grid-cols-[1.1fr_1fr] md:pt-16`}>
      <div className="flex flex-col">
        <h1 className="text-[2.5rem] font-bold leading-[1.08] tracking-[-0.03em] sm:text-[3.25rem]">
          Know what you can spend this month.
        </h1>
        <p className="mt-5 max-w-lg text-lg text-[var(--text-muted)]">
          Pockit tracks your bills, card payments, savings goals and budgets, and shows what&rsquo;s left to spend.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link href="/sign-up" className={primary}>Get started</Link>
          <Link href={guest ? '/overview' : '/demo'} className={secondary}>{guest ? 'Back to the demo' : 'Try the demo'}</Link>
        </div>
        <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-[var(--text-muted)]">
          <li>Free to use</li>
          <li>iPhone and web</li>
          <li>Banks in Canada and the US</li>
        </ul>
        <Link href="/sign-in" className="mt-6 w-fit text-sm font-semibold text-[var(--accent)] hover:underline">I already have an account</Link>
      </div>
      <div className="flex flex-col items-center md:items-end">
        <LivePhone />
      </div>
    </section>
  );
}

function Screens() {
  return (
    <section id="app" className="scroll-mt-20 border-y border-[var(--border)] bg-[var(--surface)]">
      <div className={`${wrap} py-16`}>
        <h2 className={h2}>The app</h2>
        <p className="mt-2 text-[var(--text-muted)]">Home (with Overview, Spending and Activity), Goals and Together.</p>
        <div className="mt-10"><TabTour /></div>
      </div>
    </section>
  );
}

const FEATURES: [string, string][] = [
  ['Available to spend', 'Your balance minus card payments, upcoming bills, savings and unspent budgets. Tap any line to see what\u2019s in it.'],
  ['Bills and subscriptions', 'Found from your bank or added yourself, with due dates for the next 30 days and credit card due dates.'],
  ['Budgets', 'A monthly amount per category, with this month\u2019s spending against it.'],
  ['Savings goals', 'Set a monthly amount for each goal and see when you\u2019ll reach it.'],
  ['Next month', 'Card purchases that land on next month\u2019s statement are planned for next month.'],
  ['Split expenses', 'Split a purchase with friends and keep track of who owes who.'],
  ['Shared budgets', 'A separate space for money you share with a partner or roommates.'],
  ['Trip costs', 'Gas cost for a drive or commute, using your car, the route and local fuel prices.'],
  ['Pock', 'Ask questions about your own money, or tell it what you spent. Nothing changes until you confirm.'],
];

function Features() {
  return (
    <section id="features" className={`${wrap} scroll-mt-20 py-16`}>
      <h2 className={h2}>Features</h2>
      <div className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(([title, body]) => (
          <div key={title}>
            <h3 className="font-semibold">{title}</h3>
            <p className="mt-1 text-[15px] text-[var(--text-muted)]">{body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function Security() {
  const points: [string, string][] = [
    ['Read-only bank access', 'Banks connect through Plaid. Pockit can read balances and transactions but can\u2019t move money, and never sees your bank password.'],
    ['Data kept separate', 'Each account\u2019s data is isolated in the database itself, and bank access tokens are encrypted.'],
    ['AI is opt-in', 'Pock and receipt scanning are off until you turn them on. Settings shows which AI provider is used.'],
    ['Delete any time', 'Deleting your account removes your data and disconnects your banks.'],
    ['No selling data', 'We don\u2019t sell or share your data with advertisers.'],
  ];
  return (
    <section id="security" className="scroll-mt-20 border-y border-[var(--border)] bg-[var(--surface)]">
      <div className={`${wrap} py-16`}>
        <h2 className={h2}>Security and privacy</h2>
        <dl className="mt-8 grid gap-x-10 gap-y-6 md:grid-cols-2">
          {points.map(([title, body]) => (
            <div key={title}>
              <dt className="font-semibold">{title}</dt>
              <dd className="mt-1 text-[15px] text-[var(--text-muted)]">{body}</dd>
            </div>
          ))}
        </dl>
        <Link href="/privacy" className="mt-8 inline-block text-sm font-semibold text-[var(--accent)] hover:underline">Privacy policy</Link>
      </div>
    </section>
  );
}

function Faq() {
  const qs: [string, string][] = [
    ['How much does it cost?', 'Pockit is free to use. You can try the demo without an account.'],
    ['Do I have to connect my bank?', 'No. You can add transactions yourself, scan receipts or import a statement.'],
    ['Which banks are supported?', 'Most banks and credit unions in Canada and the US, through Plaid.'],
    ['How is \u201cavailable to spend\u201d worked out?', 'Money in your spending accounts, minus what you owe on credit cards, bills due before payday, savings you still plan to set aside this month, and the unspent part of your budgets.'],
    ['Can I use it with a partner or roommates?', 'Yes. Create a shared space for shared money. Your personal space stays private.'],
    ['Is this financial advice?', 'No. Pockit shows your own numbers. Decisions are yours.'],
  ];
  return (
    <section id="faq" className={`${wrap} scroll-mt-20 py-16`}>
      <h2 className={h2}>FAQ</h2>
      <div className="mt-6 max-w-3xl divide-y divide-[var(--border)] border-y border-[var(--border)]">
        {qs.map(([q, a]) => (
          <details key={q} className="group py-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
              {q}
              <span className="text-[var(--text-muted)] transition-transform group-open:rotate-45" aria-hidden>+</span>
            </summary>
            <p className="mt-2 text-[15px] text-[var(--text-muted)]">{a}</p>
          </details>
        ))}
      </div>
      <div className="mt-10 flex flex-col gap-3 sm:flex-row">
        <Link href="/sign-up" className={primary}>Get started</Link>
        <Link href="/demo" className={secondary}>Try the demo</Link>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-[var(--border)]">
      <div className={`${wrap} flex flex-col gap-4 py-8 text-sm text-[var(--text-subtle)] sm:flex-row sm:items-center`}>
        <span className="flex items-center gap-2"><PockMark className="h-4 w-4 text-[var(--accent)]" /> Pockit · Canada</span>
        <nav className="flex gap-5 sm:ml-auto">
          <Link href="/privacy" className="hover:text-[var(--text)]">Privacy</Link>
          <Link href="/terms" className="hover:text-[var(--text)]">Terms</Link>
          <Link href="/sign-in" className="hover:text-[var(--text)]">Sign in</Link>
        </nav>
      </div>
    </footer>
  );
}
