import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PockTile } from '@/components/brand/pock-mark';
import { getSessionUser } from '@/lib/auth/session';
import { signOutAction } from '@/lib/auth/actions';
import { canUseWebApp } from '@/lib/auth/web-access';

export const metadata: Metadata = { title: 'Pockit on the web' };
export const dynamic = 'force-dynamic';

/**
 * Where the web app sends anyone it isn't open to yet. Says what's going on, offers
 * the sample-data demo and the website, and (if they're signed in) a way out.
 */
export default async function EarlyAccessPage() {
  let user: Awaited<ReturnType<typeof getSessionUser>> = null;
  try { user = await getSessionUser(); } catch { /* no database: the notice still makes sense */ }
  if (user && canUseWebApp(user)) redirect('/overview');
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="pk-assemble w-full max-w-sm">
        <Link href="/welcome" className="mb-6 flex items-center gap-2.5" aria-label="Back to the website">
          <PockTile size="sm" />
          <span className="pk-display text-xl">Pockit</span>
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">Pockit on the web is coming soon</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[var(--text-muted)]">
          We&rsquo;re still finishing the web version, so it&rsquo;s open to the Pockit team for now. The iPhone app works as usual, and you can look around with sample money any time.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <a href="/preview" className="pk-press inline-flex h-12 items-center justify-center rounded-[14px] bg-[var(--accent-fill)] px-6 font-semibold text-[var(--accent-fill-fg)]">Try the demo</a>
          <Link href="/welcome" className="pk-press inline-flex h-12 items-center justify-center rounded-[14px] border border-[var(--border-strong)] bg-[var(--surface)] px-6 font-semibold">Back to the website</Link>
        </div>
        {user && !user.isGuest ? (
          <form action={signOutAction} className="mt-6">
            <button type="submit" className="text-sm font-semibold text-[var(--accent)] hover:underline">Sign out of {user.email}</button>
          </form>
        ) : null}
      </div>
    </div>
  );
}
