import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth/session';
import { canUseWebApp, webAppOpen } from '@/lib/auth/web-access';
import { PockMark } from '@/components/brand/pock-mark';
import { LivePhone } from './live-phone';
import { TabTour } from './tab-tour';
import { Aurora, Drift, Glow, NavLinks, ReadingLine } from './chrome';
import { HowItWorks } from './how';
import { FeatureTabs, Goals, Insights, More, Spending, Transactions } from './features';
import { Together } from './together';
import { Security } from './security';
import { Closing, Questions } from './closing';
import { Lines, Quiet, Rise, Stage } from './scroll';
import { Ribbons } from './ribbons';

export const metadata: Metadata = {
  title: 'Pockit: budgeting app',
  description: 'Pockit is a budgeting app that tracks your bills, subscriptions, goals and shared expenses, and shows what you have left to spend this month.',
};
export const dynamic = 'force-dynamic';

/**
 * The website for anyone not signed in. Each section has its own layout and its
 * own scroll-driven animation (see ./scroll.tsx): nothing is timed, so you can
 * scroll at any speed, in either direction, and every section is complete when
 * you land on it.
 */
export default async function WelcomePage() {
  let user: Awaited<ReturnType<typeof getSessionUser>>;
  try {
    user = await getSessionUser();
  } catch {
    redirect('/setup');
  }
  // Someone signed in goes to their money. A guest looking around may come back to
  // the website, and the website offers them the way back into the sample money.
  if (user && !user.isGuest && canUseWebApp(user)) redirect('/overview');
  const guest = Boolean(user?.isGuest);
  // While the web app is in private testing, every way in leads to the sample-data
  // demo (the phone app in a phone frame) instead of signing up. WEB_APP_ACCESS=open
  // puts the original buttons back.
  const open = webAppOpen();

  return (
    // overflow-x: clip (not hidden) keeps wide colour from scrolling sideways
    // without turning this into a scroll box, which would stop sticky working.
    <div className="relative isolate min-h-[100svh] overflow-x-clip">
      {/* Without JavaScript, everything is simply shown. */}
      <noscript><style>{'.pk-site [style*="opacity"],.pk-site .pk-quiet{opacity:1!important;transform:none!important}'}</style></noscript>
      <Aurora />
      <Nav guest={guest} open={open} />
      <main className="pk-site">
        <Hero guest={guest} open={open} />
        <HowSection />
        <WorksWithSection />
        <AppSection />
        <FeaturesSection />
        <TogetherSection />
        <SecuritySection />
        <FaqSection />
        <FinalCall open={open} />
      </main>
      <Footer open={open} />
    </div>
  );
}

const wrap = 'mx-auto w-full max-w-6xl px-4 sm:px-6';
const primary = 'pk-press inline-flex h-12 items-center justify-center rounded-[14px] bg-[var(--accent-fill)] px-6 text-base font-semibold text-[var(--accent-fill-fg)] shadow-[0_10px_30px_-12px_var(--accent-fill)] transition-opacity hover:opacity-95';
const secondary = 'pk-press inline-flex h-12 items-center justify-center rounded-[14px] border border-[var(--border-strong)] bg-[var(--surface)] px-6 text-base font-semibold text-[var(--text)] transition-colors hover:bg-[var(--surface-2)]';
const h2 = 'text-[2.1rem] font-extrabold leading-[1.06] tracking-[-0.03em] sm:text-[3rem]';
const eyebrow = 'text-sm font-semibold text-[var(--accent)]';

function Nav({ guest, open }: { guest: boolean; open: boolean }) {
  return (
    <header className="sticky top-0 z-30 border-b border-[color-mix(in_srgb,var(--border)_70%,transparent)] bg-[color-mix(in_srgb,var(--bg)_82%,transparent)] backdrop-blur-xl">
      <div className={`${wrap} flex h-16 items-center gap-4`}>
        <Link href="/welcome" className="flex items-center gap-2" aria-label="Pockit home">
          <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-[var(--accent-soft)] text-[var(--accent)]"><PockMark className="h-5 w-5" /></span>
          <span className="text-lg font-bold">Pockit</span>
        </Link>
        <NavLinks />
        <div className="ml-auto flex items-center gap-3 lg:ml-2">
          {!open ? (
            <a href="/preview" className="inline-flex h-9 items-center rounded-[10px] bg-[var(--accent-fill)] px-4 text-sm font-semibold text-[var(--accent-fill-fg)] hover:opacity-90">Try the demo</a>
          ) : guest ? (
            <Link href="/overview" className="inline-flex h-9 items-center rounded-[10px] bg-[var(--accent-fill)] px-4 text-sm font-semibold text-[var(--accent-fill-fg)] hover:opacity-90">Back to the demo</Link>
          ) : (
            <>
              <Link href="/sign-in" className="text-sm font-semibold text-[var(--text)] hover:text-[var(--accent)]">Sign in</Link>
              <Link href="/sign-up" className="inline-flex h-9 items-center rounded-[10px] bg-[var(--accent-fill)] px-4 text-sm font-semibold text-[var(--accent-fill-fg)] hover:opacity-90">Get started</Link>
            </>
          )}
        </div>
      </div>
      <ReadingLine />
    </header>
  );
}

/* ---------- Hero: first impression, real app, depth as you scroll away ---------- */
function Hero({ guest, open }: { guest: boolean; open: boolean }) {
  return (
    // On tablets and up it fills the window under the nav, content centred, so the
    // next section starts exactly at the fold on any screen (a tall desktop or an
    // ultrawide no longer shows the top of How it works peeking in underneath).
    <section className="relative md:flex md:min-h-[calc(100svh-4rem)] md:items-center">
      <div className={`${wrap} grid items-center gap-14 pb-16 pt-12 md:grid-cols-[1.05fr_1fr] md:py-16 lg:py-20 2xl:max-w-7xl`}>
        <Drift y={70} fade>
          <div className="pk-assemble flex flex-col">
            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-[var(--border)] bg-[color-mix(in_srgb,var(--surface)_80%,transparent)] px-3 py-1 text-[13px] font-semibold text-[var(--text-muted)] shadow-[var(--shadow-sm)] backdrop-blur">
              <span className="h-2 w-2 rounded-full bg-[var(--positive)]" /> Budgeting app for iPhone and web
            </span>
            <h1 className="mt-5 text-[2.75rem] font-extrabold leading-[1.03] tracking-[-0.04em] sm:text-[4.1rem]">
              Know what you can <span className="bg-gradient-to-r from-[var(--accent)] to-[var(--hue-violet)] bg-clip-text pb-[0.1em] text-transparent">spend</span> this month.
            </h1>
            <p className="mt-5 max-w-lg text-lg leading-relaxed text-[var(--text-muted)] sm:text-xl">
              Bills, card payments, savings goals and budgets in one place, with what&rsquo;s left to spend worked out for you.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              {open ? (
                <>
                  <Link href="/sign-up" className={primary}>Get started free</Link>
                  <Link href={guest ? '/overview' : '/demo'} className={secondary}>{guest ? 'Back to the demo' : 'Try the demo'}</Link>
                </>
              ) : <a href="/preview" className={primary}>Try the demo</a>}
            </div>
            <ul className="mt-7 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[var(--text-muted)]">
              {['Free to use', 'Read-only bank access', 'Canada and US banks'].map((t) => (
                <li key={t} className="flex items-center gap-2"><Check /> {t}</li>
              ))}
            </ul>
            {open ? <Link href="/sign-in" className="mt-6 w-fit text-sm font-semibold text-[var(--accent)] hover:underline">I already have an account</Link> : null}
          </div>
        </Drift>
        <div className="relative flex justify-center md:justify-end">
          <FloatCard className="left-[-4%] top-[12%]" y={-90} x={-30} delay="0s">
            <Dot hue="coral" /><div><p className="text-xs text-[var(--text-muted)]">Due Friday</p><p className="text-sm font-semibold">Netflix · $20.99</p></div>
          </FloatCard>
          <FloatCard className="left-[-12%] top-[44%]" y={-40} x={-60} delay="-2s">
            <Ring value={0.43} /><div><p className="text-xs text-[var(--text-muted)]">Rainy-day fund</p><p className="text-sm font-semibold">$860 of $2,000</p></div>
          </FloatCard>
          <FloatCard className="bottom-[12%] left-[-2%]" y={-140} x={-20} delay="-4s">
            <Dot hue="leaf" /><div><p className="text-xs text-[var(--text-muted)]">Priya paid you back</p><p className="text-sm font-semibold text-[var(--positive)]">+$45.00</p></div>
          </FloatCard>
          <Drift y={-50}><div className="pk-float"><LivePhone /></div></Drift>
        </div>
      </div>
    </section>
  );
}

function FloatCard({ children, className, delay, x, y }: { children: React.ReactNode; className: string; delay: string; x: number; y: number }) {
  return (
    <Drift x={x} y={y} className={`absolute z-10 hidden lg:block ${className}`}>
      <div aria-hidden className="pk-float flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] px-4 py-3 shadow-[var(--shadow-md)] backdrop-blur" style={{ animationDelay: delay, animationDuration: '7s' }}>
        {children}
      </div>
    </Drift>
  );
}
function Dot({ hue }: { hue: 'coral' | 'leaf' | 'sky' | 'violet' | 'gold' }) {
  return <span className={`pk-hue-${hue} grid h-9 w-9 place-items-center rounded-xl`} style={{ background: 'var(--hue-soft)' }}><span className="h-3 w-3 rounded-full" style={{ background: 'var(--hue)' }} /></span>;
}
function Ring({ value, size = 36 }: { value: number; size?: number }) {
  const r = size / 2 - 4, c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth="5" />
      <circle className="pk-ring-in" cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--accent)" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${c * value} ${c}`} />
    </svg>
  );
}
function Check() {
  return <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="text-[var(--positive)]"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

/* ---------- How it works: a guided walk-through ---------- */
function HowSection() {
  return (
    <section id="how" className={`${wrap} scroll-mt-16 pb-12 pt-12 lg:pt-16`}>
      <Quiet><Stage offset={['start 0.9', 'start 0.4']} className="max-w-3xl">
        <Rise at={[0, 0.3]} y={14}><p className={eyebrow}>How it works</p></Rise>
        <Lines lines={['Your balance isn’t', 'what you can spend.']} at={[0.05, 0.55]} className={`mt-3 ${h2}`} />
        <Rise at={[0.35, 0.8]} y={16}><p className="mt-5 max-w-xl text-lg text-[var(--text-muted)]">Pockit starts with what&rsquo;s in your accounts and takes off what&rsquo;s already spoken for. Scroll through it, one step at a time.</p></Rise>
      </Stage></Quiet>
      <div className="mt-10 lg:mt-6"><HowItWorks /></div>
    </section>
  );
}

/* ---------- The app: a guided tour of the real screens ---------- */
/** Banks it connects to, and subscriptions it notices, with no claim of partnership. */
function WorksWithSection() {
  return (
    <section id="works-with" aria-labelledby="works-with-title" className="scroll-mt-16 py-16 lg:py-20">
      <div className={wrap}>
        <Quiet><Stage offset={['start 0.9', 'start 0.45']} className="mx-auto max-w-2xl text-center">
          <Rise at={[0, 0.3]} y={14}><p className={eyebrow}>Works with</p></Rise>
          <Lines lines={['Your bank in.', 'Your subscriptions found.']} at={[0.05, 0.55]} className={`mt-3 ${h2}`} id="works-with-title" />
          <Rise at={[0.35, 0.8]} y={16}>
            <p className="mx-auto mt-4 max-w-xl text-lg text-[var(--text-muted)]">
              Connect your bank accounts and bring your finances together in one place. Pockit then spots the subscriptions in your transactions, so you see what each one costs you a month.
            </p>
          </Rise>
        </Stage></Quiet>
      </div>
      <div className="mt-10"><Ribbons /></div>
      <p className={`${wrap} mt-6 text-center text-xs text-[var(--text-subtle)]`}>
        Names and logos belong to their owners. Pockit isn&rsquo;t affiliated with or endorsed by these companies; subscriptions are recognised from your own transactions.
      </p>
    </section>
  );
}

function AppSection() {
  return (
    <section id="app" className="relative scroll-mt-16 py-24 lg:py-28">
      {/* A lighter band that fades in and out rather than starting at a line. */}
      <div aria-hidden className="absolute inset-0 -z-10" style={{ background: 'linear-gradient(to bottom, transparent, var(--surface) 160px, var(--surface) calc(100% - 160px), transparent)' }} />
      <Glow className="left-1/2 top-1/2 h-[46rem] w-[60rem] -translate-x-1/2 -translate-y-1/2" color="var(--hue-violet)" strength={9} />
      <div className={wrap}>
        <Quiet><Stage offset={['start 0.9', 'start 0.45']} className="mx-auto max-w-2xl text-center">
          <Rise at={[0, 0.3]} y={14}><p className={eyebrow}>The app</p></Rise>
          <Lines lines={['Three tabs.', 'Everything in reach.']} at={[0.05, 0.55]} className={`mt-3 ${h2}`} />
          <Rise at={[0.35, 0.8]} y={16}><p className="mx-auto mt-4 max-w-lg text-lg text-[var(--text-muted)]">Home has your overview, spending and activity. Goals and Together are one tap away. Tap a tab to jump to it.</p></Rise>
        </Stage></Quiet>
        <div className="mt-14"><TabTour /></div>
      </div>
    </section>
  );
}

/* ---------- Features: each its own story ---------- */
function FeaturesSection() {
  return (
    <section id="features" className={`${wrap} scroll-mt-16 pt-12 lg:pt-16`}>
      <Quiet><Stage offset={['start 0.9', 'start 0.4']} className="mx-auto max-w-3xl text-center">
        <Rise at={[0, 0.3]} y={14}><p className={eyebrow}>Features</p></Rise>
        <Lines lines={['Everything your money needs,', <span key="l2">in <span className="bg-gradient-to-r from-[var(--accent)] to-[var(--hue-violet)] bg-clip-text text-transparent">one app</span>.</span>]} at={[0.05, 0.55]} className={`mt-3 ${h2}`} />
      </Stage></Quiet>
      {/* One feature at a time, side by side: tabs, arrows, or a swipe on a phone.
          Saving toward a goal keeps its animation, so it comes first; the rest are shown finished. */}
      <FeatureTabs items={[
        { key: 'goals', label: 'Goals', color: 'var(--hue-violet)', node: <Goals /> },
        { key: 'spending', label: 'Available to spend', color: 'var(--accent)', node: <Quiet><Spending /></Quiet> },
        { key: 'activity', label: 'Purchases', color: 'var(--hue-coral)', node: <Quiet><Transactions /></Quiet> },
        { key: 'insights', label: 'Insights', color: 'var(--hue-sky)', node: <Quiet><Insights /></Quiet> },
      ]} />
      <Quiet><More /></Quiet>
    </section>
  );
}

/* ---------- Together ---------- */
function TogetherSection() {
  return (
    <section id="together" className="relative scroll-mt-16 py-14 lg:py-20">
      <Glow className="right-[-10%] top-1/2 h-[44rem] w-[56rem] -translate-y-1/2" color="var(--accent-fill)" strength={13} />
      <Glow className="left-[-15%] top-[10%] h-[30rem] w-[40rem]" color="var(--hue-leaf)" strength={7} />
      <div className={wrap}><Together /></div>
    </section>
  );
}

/* ---------- Security: calm, on the page's own colours ---------- */
function SecuritySection() {
  return (
    <section id="security" className="relative scroll-mt-16 py-12 lg:py-16">
      <Quiet className={wrap}><Security /></Quiet>
    </section>
  );
}

function FaqSection() {
  const qs: [string, string][] = [
    ['How much does it cost?', 'Pockit is free to use. You can try the demo without an account.'],
    ['Do I have to connect my bank?', 'No. You can add transactions yourself, scan receipts or import a statement.'],
    ['Which banks are supported?', 'Most banks and credit unions in Canada and the US. You can also add accounts by hand.'],
    ['Is this financial advice?', 'No. Pockit shows your own numbers. Decisions are yours.'],
  ];
  return (
    <section id="faq" className={`${wrap} scroll-mt-16 pb-16 pt-12 lg:pb-20 lg:pt-16`}>
      <Quiet><Questions items={qs} /></Quiet>
    </section>
  );
}

function FinalCall({ open }: { open: boolean }) {
  return (
    <section className={`${wrap} pb-20`}>
      <Quiet><Closing actions={!open ? (
        <a href="/preview" className="pk-press inline-flex h-12 items-center justify-center rounded-[14px] bg-white px-6 font-semibold text-[#3d3db8] hover:opacity-95">Try the demo</a>
      ) : (
        <>
          <Link href="/sign-up" className="pk-press inline-flex h-12 items-center justify-center rounded-[14px] bg-white px-6 font-semibold text-[#3d3db8] hover:opacity-95">Get started free</Link>
          <Link href="/demo" className="pk-press inline-flex h-12 items-center justify-center rounded-[14px] border border-white/30 px-6 font-semibold text-white hover:bg-white/10">Try the demo</Link>
        </>
      )} /></Quiet>
    </section>
  );
}

function Footer({ open }: { open: boolean }) {
  return (
    <footer className="border-t border-[var(--border)]">
      <div className={`${wrap} flex flex-col gap-4 py-8 text-sm text-[var(--text-subtle)] sm:flex-row sm:items-center`}>
        <span className="flex items-center gap-2"><PockMark className="h-4 w-4 text-[var(--accent)]" /> Pockit · Canada</span>
        <nav className="flex gap-5 sm:ml-auto">
          <a href="#faq" className="hover:text-[var(--text)]">Questions</a>
          <Link href="/privacy" className="hover:text-[var(--text)]">Privacy</Link>
          <Link href="/terms" className="hover:text-[var(--text)]">Terms</Link>
          {open ? <Link href="/sign-in" className="hover:text-[var(--text)]">Sign in</Link> : null}
        </nav>
      </div>
    </footer>
  );
}
