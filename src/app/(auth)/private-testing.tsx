import Link from 'next/link';

/** The web version isn't open to everyone yet: say so, and point at what is. */
export function PrivateTesting({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <p role="status" className="mb-4 rounded-xl bg-[var(--accent-soft)] px-4 py-3 text-sm leading-relaxed">
        Pockit on the web is in private testing, so signing in here is for the Pockit team for now. <a href="/preview" className="font-semibold text-[var(--accent)] underline">Try the demo</a> instead.
      </p>
    );
  }
  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">Pockit on the web is coming soon</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-[var(--text-muted)]">
        We&rsquo;re still finishing the web version. Until it opens, you can look around with sample money.
      </p>
      <div className="mt-6 flex flex-col gap-3">
        <a href="/preview" className="pk-press inline-flex h-12 items-center justify-center rounded-[14px] bg-[var(--accent-fill)] px-6 font-semibold text-[var(--accent-fill-fg)]">Try the demo</a>
        <Link href="/welcome" className="pk-press inline-flex h-12 items-center justify-center rounded-[14px] border border-[var(--border-strong)] bg-[var(--surface)] px-6 font-semibold">Back to the website</Link>
      </div>
    </div>
  );
}
