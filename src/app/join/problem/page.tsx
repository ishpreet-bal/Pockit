import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Invite' };

/** An invite link that didn't work, and why, in plain words. */
export default async function JoinProblem({ searchParams }: { searchParams: Promise<{ why?: string }> }) {
  const { why } = await searchParams;
  const text = why === 'web'
    ? 'Pockit on the web is in private testing, so invites are joined in the iPhone app for now. Ask the person who invited you for the invite code, then enter it under Together in the app.'
    : why === 'someone-else'
    ? 'This invite was sent to a different email address. Ask the person who invited you to send one to the email you use for Pockit.'
    : 'This invite didn’t work. It may have been used already, cancelled, or it expired (invites last a week). Ask for a new one.';
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center gap-4 px-6">
      <h1 className="text-2xl font-semibold">That invite can’t be used</h1>
      <p className="text-[var(--text-muted)]">{text}</p>
      <Link href="/overview" className="font-semibold text-[var(--accent)] hover:underline">Go to Pockit</Link>
    </main>
  );
}
