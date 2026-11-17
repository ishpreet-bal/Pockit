import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth/session';
import { PockMark } from '@/components/brand/pock-mark';
import { LivePhone } from './live-phone';
import { Reveal } from './motion';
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
      <HowItWorks />
      <Screens />
      <Features />
      <Security />
      <Faq />
      <FinalCall />
      <Footer />
    </div>
  );
}

const wrap = 'mx-auto w-full max-w-6xl px-4 sm:px-6';
const primary = 'pk-press inline-flex h-12 items-center justify-center rounded-[14px] bg-[var(--accent-fill)] px-6 text-base font-semibold text-[var(--accent-fill-fg)] shadow-[0_10px_30px_-12px_var(--accent-fill)] transition-opacity hover:opacity-95';
const secondary = 'pk-press inline-flex h-12 items-center justify-center rounded-[14px] border border-[var(--border-strong)] bg-[var(--surface)] px-6 text-base font-semibold text-[var(--text)] transition-colors hover:bg-[var(--surface-2)]';
const h2 = 'text-[2rem] font-extrabold leading-[1.1] tracking-[-0.025em] sm:text-[2.6rem]';

function Nav({ guest }: { guest: boolean }) {
  return (
    <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--bg)_90%,transparent)] backdrop-blur">
      <div className={`${wrap} flex h-16 items-center gap-6`}>
        <Link href="/welcome" className="flex items-center gap-2" aria-label="Pockit home">
          <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-[var(--accent-soft)] text-[var(--accent)]"><PockMark className="h-5 w-5" /></span>
          <span className="text-lg font-bold">Pockit</span>
        </Link>
        <nav className="ml-auto hidden items-center gap-6 text-sm text-[var(--text-muted)] md:flex">
          <a href="#how" className="hover:text-[var(--text)]">How it works</a>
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
    <section className="relative isolate overflow-hidden">
      {/* Soft colour behind the hero, drifting slowly. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="pk-orb left-[-12%] top-[-20%] h-[42rem] w-[42rem] bg-[var(--accent-fill)] opacity-[0.16]" />
        <div className="pk-orb right-[-10%] top-[10%] h-[34rem] w-[34rem] bg-[var(--hue-sky)] opacity-[0.14]" style={{ animationDelay: '-6s' }} />
        <div className="pk-orb bottom-[-30%] left-[30%] h-[30rem] w-[30rem] bg-[var(--hue-violet)] opacity-[0.12]" style={{ animationDelay: '-11s' }} />
      </div>
      <div className={`${wrap} grid items-center gap-14 pb-20 pt-14 md:grid-cols-[1.05fr_1fr] md:pt-20`}>
        <div className="pk-assemble flex flex-col">
          <span className="inline-flex w-fit items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-[13px] font-semibold text-[var(--text-muted)] shadow-[var(--shadow-sm)]">
            <span className="h-2 w-2 rounded-full bg-[var(--positive)]" /> Budgeting app for iPhone and web
          </span>
          <h1 className="mt-5 text-[2.75rem] font-extrabold leading-[1.04] tracking-[-0.035em] sm:text-[4rem]">
            Know what you can <span className="bg-gradient-to-r from-[var(--accent)] to-[var(--hue-violet)] bg-clip-text text-transparent">spend</span> this month.
          </h1>
          <p className="mt-5 max-w-lg text-lg text-[var(--text-muted)] sm:text-xl">
            Bills, card payments, savings goals and budgets in one place, with what&rsquo;s left to spend worked out for you.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href="/sign-up" className={primary}>Get started free</Link>
            <Link href={guest ? '/overview' : '/demo'} className={secondary}>{guest ? 'Back to the demo' : 'Try the demo'}</Link>
          </div>
          <ul className="mt-7 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[var(--text-muted)]">
            {['Free to use', 'Read-only bank access', 'Canada and US banks'].map((t) => (
              <li key={t} className="flex items-center gap-2"><Check /> {t}</li>
            ))}
          </ul>
          <Link href="/sign-in" className="mt-6 w-fit text-sm font-semibold text-[var(--accent)] hover:underline">I already have an account</Link>
        </div>
        <div className="relative flex justify-center md:justify-end">
          <FloatCard className="left-[-4%] top-[14%] hidden lg:flex" delay="0s">
            <Dot hue="coral" /><div><p className="text-xs text-[var(--text-muted)]">Due Friday</p><p className="text-sm font-semibold">Netflix · $20.99</p></div>
          </FloatCard>
          <FloatCard className="left-[-10%] top-[45%] hidden lg:flex" delay="-2s">
            <Ring value={0.83} /><div><p className="text-xs text-[var(--text-muted)]">Emergency fund</p><p className="text-sm font-semibold">$12,400 of $15,000</p></div>
          </FloatCard>
          <FloatCard className="bottom-[10%] left-[-2%] hidden lg:flex" delay="-4s">
            <Dot hue="leaf" /><div><p className="text-xs text-[var(--text-muted)]">Priya paid you back</p><p className="text-sm font-semibold text-[var(--positive)]">+$45.00</p></div>
          </FloatCard>
          <div className="pk-float"><LivePhone /></div>
        </div>
      </div>
    </section>
  );
}

function FloatCard({ children, className, delay }: { children: React.ReactNode; className: string; delay: string }) {
  return (
    <div aria-hidden className={`pk-float absolute z-10 items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 shadow-[var(--shadow-md)] ${className}`} style={{ animationDelay: delay, animationDuration: '7s' }}>
      {children}
    </div>
  );
}
function Dot({ hue }: { hue: 'coral' | 'leaf' | 'sky' | 'violet' | 'gold' }) {
  return <span className={`pk-hue-${hue} grid h-9 w-9 place-items-center rounded-xl`} style={{ background: 'var(--hue-soft)' }}><span className="h-3 w-3 rounded-full" style={{ background: 'var(--hue)' }} /></span>;
}
function Ring({ value, size = 36, hue = 'var(--accent)' }: { value: number; size?: number; hue?: string }) {
  const r = size / 2 - 4, c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth="5" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={hue} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${c * value} ${c}`} />
    </svg>
  );
}
function Check() {
  return <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="text-[var(--positive)]"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

/** The headline number, built up the way the app builds it. */
function HowItWorks() {
  const steps: { label: string; amount: string; share: number; color: string }[] = [
    { label: 'Card balances', amount: '−$1,868', share: 17, color: 'var(--hue-coral)' },
    { label: 'Bills before payday', amount: '−$1,192', share: 11, color: 'var(--hue-gold)' },
    { label: 'Savings to set aside', amount: '−$550', share: 5, color: 'var(--hue-violet)' },
    { label: 'Budgets not spent yet', amount: '−$1,532', share: 14, color: 'var(--hue-sky)' },
  ];
  return (
    <section id="how" className={`${wrap} scroll-mt-20 py-20`}>
      <div className="grid items-center gap-12 lg:grid-cols-[1fr_1.15fr]">
        <Reveal>
          <p className="text-sm font-semibold text-[var(--accent)]">How it works</p>
          <h2 className={`mt-2 ${h2}`}>Your balance isn&rsquo;t what you can spend.</h2>
          <p className="mt-4 max-w-md text-[var(--text-muted)]">
            Pockit takes what&rsquo;s in your accounts and subtracts what&rsquo;s already spoken for. Tap any line in the app to see what&rsquo;s in it and change it.
          </p>
        </Reveal>
        <Reveal delay={120} className="rounded-[28px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-md)] sm:p-8">
          <div className="flex items-baseline justify-between">
            <span className="text-[var(--text-muted)]">In your accounts</span>
            <span className="text-xl font-bold tabular-nums">$10,880</span>
          </div>
          <div className="mt-4 flex h-4 overflow-hidden rounded-full bg-[var(--surface-2)]" aria-hidden>
            {steps.map((s) => <span key={s.label} style={{ width: `${s.share}%`, background: s.color }} className="border-r-2 border-[var(--surface)]" />)}
            <span className="flex-1 bg-[var(--positive)]" />
          </div>
          <ul className="mt-5 space-y-3">
            {steps.map((s) => (
              <li key={s.label} className="flex items-center gap-3">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                <span className="flex-1 text-[15px]">{s.label}</span>
                <span className="tabular-nums text-[var(--text-muted)]">{s.amount}</span>
              </li>
            ))}
          </ul>
          <div className="mt-5 flex items-baseline justify-between border-t border-[var(--border)] pt-5">
            <span className="font-semibold">Available to spend</span>
            <span className="text-3xl font-extrabold tabular-nums text-[var(--positive)]">$5,738</span>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function Screens() {
  return (
    <section id="app" className="scroll-mt-20 border-y border-[var(--border)] bg-[var(--surface)]">
      <div className={`${wrap} py-20`}>
        <p className="text-sm font-semibold text-[var(--accent)]">The app</p>
        <h2 className={`mt-2 ${h2}`}>Three tabs. Everything in reach.</h2>
        <p className="mt-3 max-w-xl text-[var(--text-muted)]">Home has your overview, spending and activity. Goals and Together are one tap away.</p>
        <div className="mt-12"><TabTour /></div>
      </div>
    </section>
  );
}

function Features() {
  return (
    <section id="features" className={`${wrap} scroll-mt-20 py-20`}>
      <p className="text-sm font-semibold text-[var(--accent)]">Features</p>
      <h2 className={`mt-2 max-w-2xl ${h2}`}>Everything your money needs, in one app.</h2>
      <Reveal className="mt-10 grid gap-4 md:grid-cols-6">
        <Tile hue="coral" span="md:col-span-3" title="Bills and subscriptions" body="Found from your bank or added yourself, with what's due in the next 30 days.">
          <div className="space-y-2">
            {[['NOV', '18', 'Phone bill', '$95'], ['NOV', '22', 'Netflix', '$20.99'], ['NOV', '29', 'Visa payment', '$642']].map(([m, d, n, a]) => (
              <div key={n} className="flex items-center gap-3 rounded-xl bg-[var(--bg)] px-3 py-2">
                <span className="w-9 text-center leading-none"><span className="block text-[10px] text-[var(--text-muted)]">{m}</span><span className="text-sm font-bold">{d}</span></span>
                <span className="flex-1 text-sm">{n}</span><span className="text-sm tabular-nums">{a}</span>
              </div>
            ))}
          </div>
        </Tile>
        <Tile hue="violet" span="md:col-span-3" title="Savings goals" body="Give each goal a monthly amount and see when you'll get there.">
          <div className="space-y-4">
            {[['Emergency fund', 0.83, 'var(--hue-sky)'], ['Japan trip', 0.26, 'var(--hue-leaf)'], ['New car', 0.13, 'var(--hue-violet)']].map(([n, v, c]) => (
              <div key={n as string}>
                <div className="flex justify-between text-sm"><span>{n as string}</span><span className="font-semibold">{Math.round((v as number) * 100)}%</span></div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--bg)]"><div className="h-full rounded-full" style={{ width: `${(v as number) * 100}%`, background: c as string }} /></div>
              </div>
            ))}
          </div>
        </Tile>
        <Tile hue="sky" span="md:col-span-2" title="Budgets" body="A monthly amount per category, tracked as you spend.">
          <div className="flex items-end gap-2 pt-2" aria-hidden>
            {[0.55, 0.8, 0.4, 0.95, 0.65, 0.3].map((h, i) => <span key={i} className="flex-1 rounded-t-md" style={{ height: `${h * 72}px`, background: i === 3 ? 'var(--hue-coral)' : 'var(--hue)', opacity: i === 3 ? 1 : 0.35 + h * 0.5 }} />)}
          </div>
        </Tile>
        <Tile hue="leaf" span="md:col-span-2" title="Split with friends" body="Split a purchase and keep track of who owes who.">
          <div className="flex items-center justify-between">
            <div className="flex -space-x-2" aria-hidden>
              {[['Y', 'var(--accent-fill)'], ['P', 'var(--hue-coral)'], ['S', 'var(--hue-gold)']].map(([l, c]) => <span key={l} className="grid h-9 w-9 place-items-center rounded-full border-2 border-[var(--surface)] text-sm font-bold text-white" style={{ background: c }}>{l}</span>)}
            </div>
            <span className="rounded-full bg-[var(--positive-soft)] px-3 py-1 text-sm font-semibold text-[var(--positive)]">+$64 owed to you</span>
          </div>
        </Tile>
        <Tile hue="gold" span="md:col-span-2" title="Trip costs" body="Gas for a drive or commute, with tolls or without.">
          <svg viewBox="0 0 200 60" className="h-14 w-full" aria-hidden>
            <path d="M8 48 C 50 10, 90 58, 130 26 S 180 18, 192 12" fill="none" stroke="var(--hue)" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 7" />
            <circle cx="8" cy="48" r="5" fill="var(--hue)" /><circle cx="192" cy="12" r="5" fill="var(--accent)" />
          </svg>
          <p className="text-sm tabular-nums text-[var(--text-muted)]">450 km · 4 h 20 min · <span className="font-semibold text-[var(--text)]">$58 in gas</span></p>
        </Tile>
        <Tile hue="violet" span="md:col-span-3" title="Next month, planned" body="Card purchases that land on next month's statement are planned for next month, so this month stays accurate.">
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-xl bg-[var(--bg)] p-3"><p className="text-[var(--text-muted)]">This statement</p><p className="mt-1 text-lg font-bold tabular-nums">$642</p></div>
            <div className="rounded-xl bg-[var(--bg)] p-3"><p className="text-[var(--text-muted)]">Next month</p><p className="mt-1 text-lg font-bold tabular-nums">$218</p></div>
          </div>
        </Tile>
        <Tile hue="sky" span="md:col-span-3" title="Pock, your money assistant" body="Ask about your own numbers, or tell it what you spent. Nothing changes until you confirm.">
          <div className="flex items-center gap-3 rounded-xl bg-[var(--bg)] p-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]"><PockMark className="h-5 w-5" /></span>
            <div className="flex-1 text-sm"><p className="font-semibold">Add purchase</p><p className="text-[var(--text-muted)]">Coffee · $4.75 · Today</p></div>
            <span className="rounded-lg bg-[var(--accent-fill)] px-3 py-1.5 text-sm font-semibold text-[var(--accent-fill-fg)]">Confirm</span>
          </div>
        </Tile>
      </Reveal>
    </section>
  );
}

function Tile({ hue, span, title, body, children }: { hue: 'coral' | 'leaf' | 'sky' | 'violet' | 'gold'; span: string; title: string; body: string; children: React.ReactNode }) {
  return (
    <article data-stagger className={`pk-lift pk-hue-${hue} flex flex-col justify-between gap-6 overflow-hidden rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-6 ${span}`}>
      <div>
        <span className="mb-3 block h-1 w-10 rounded-full" style={{ background: 'var(--hue)' }} />
        <h3 className="text-lg font-bold">{title}</h3>
        <p className="mt-1.5 text-[15px] text-[var(--text-muted)]">{body}</p>
      </div>
      <div>{children}</div>
    </article>
  );
}

function Security() {
  const points: [string, string][] = [
    ['Read-only bank access', 'Connected through Plaid. Pockit can’t move money and never sees your bank password.'],
    ['Your data stays yours', 'Each account is walled off in the database, and bank access is encrypted.'],
    ['AI only if you say so', 'Pock and receipt scanning stay off until you turn them on.'],
    ['Delete any time', 'Removing your account deletes your data and disconnects your banks.'],
  ];
  return (
    <section id="security" className="scroll-mt-20 bg-[#14152a] text-white">
      <div className={`${wrap} py-20`}>
        <div className="grid gap-12 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/10">
              <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" fill="none" stroke="#a5a7ff" strokeWidth="1.8" strokeLinejoin="round" /><path d="M9 12l2 2 4-4" fill="none" stroke="#a5a7ff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </span>
            <h2 className={`mt-5 ${h2}`}>Security you don&rsquo;t have to think about.</h2>
            <p className="mt-4 max-w-md text-white/70">We don&rsquo;t sell your data or show you ads. The privacy policy lists every company that handles it and why.</p>
            <Link href="/privacy" className="mt-6 inline-block text-sm font-semibold text-[#a5a7ff] hover:underline">Read the privacy policy</Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {points.map(([t, b]) => (
              <div key={t} className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
                <h3 className="font-semibold">{t}</h3>
                <p className="mt-1.5 text-[15px] text-white/65">{b}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Faq() {
  const qs: [string, string][] = [
    ['How much does it cost?', 'Pockit is free to use. You can try the demo without an account.'],
    ['Do I have to connect my bank?', 'No. You can add transactions yourself, scan receipts or import a statement.'],
    ['Which banks are supported?', 'Most banks and credit unions in Canada and the US, through Plaid.'],
    ['How is “available to spend” worked out?', 'Money in your spending accounts, minus card balances, bills due before payday, savings you still plan to set aside this month, and the unspent part of your budgets.'],
    ['Can I use it with a partner or roommates?', 'Yes. Create a shared space for shared money. Your personal space stays private.'],
    ['Is this financial advice?', 'No. Pockit shows your own numbers. Decisions are yours.'],
  ];
  return (
    <section id="faq" className={`${wrap} scroll-mt-20 grid gap-10 py-20 md:grid-cols-[0.8fr_1.2fr]`}>
      <div>
        <p className="text-sm font-semibold text-[var(--accent)]">FAQ</p>
        <h2 className={`mt-2 ${h2}`}>Questions</h2>
      </div>
      <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
        {qs.map(([q, a]) => (
          <details key={q} className="group py-5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[17px] font-semibold">
              {q}
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--surface-2)] text-[var(--text-muted)] transition-transform group-open:rotate-45" aria-hidden>+</span>
            </summary>
            <p className="mt-3 text-[15px] text-[var(--text-muted)]">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function FinalCall() {
  return (
    <section className={`${wrap} pb-20`}>
      <div className="relative overflow-hidden rounded-[32px] bg-gradient-to-br from-[#4f4fd6] via-[#5b4fe0] to-[#7445d4] px-6 py-16 text-center text-white sm:px-12">
        <div aria-hidden className="pk-orb right-[-10%] top-[-40%] h-80 w-80 bg-white opacity-[0.15]" />
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-white/15"><PockMark className="h-8 w-8" /></span>
        <h2 className="mx-auto mt-5 max-w-xl text-[2rem] font-extrabold leading-tight tracking-[-0.02em] sm:text-[2.5rem]">See your month clearly.</h2>
        <p className="mx-auto mt-3 max-w-md text-white/80">Set up takes a few minutes. Try the demo first if you like.</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Link href="/sign-up" className="pk-press inline-flex h-12 items-center justify-center rounded-[14px] bg-white px-6 font-semibold text-[#3d3db8] hover:opacity-95">Get started free</Link>
          <Link href="/demo" className="pk-press inline-flex h-12 items-center justify-center rounded-[14px] border border-white/30 px-6 font-semibold text-white hover:bg-white/10">Try the demo</Link>
        </div>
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
