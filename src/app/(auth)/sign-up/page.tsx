import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm } from '../auth-form';
import { signUpAction } from '@/lib/auth/actions';
import { getSessionUser } from '@/lib/auth/session';
import { webAppOpen } from '@/lib/auth/web-access';
import { PrivateTesting } from '../private-testing';

export const metadata: Metadata = { title: 'Create account' };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const current = await getSessionUser();
  // A guest looking around may sign up or in; anyone else is already in.
  if (current && !current.isGuest) redirect('/overview');
  const { invite } = await searchParams;
  if (!webAppOpen()) return <PrivateTesting />;
  return (
    <>
      {invite ? (
        <p role="status" className="mx-auto mb-4 max-w-sm rounded-xl bg-[var(--accent-soft)] px-4 py-3 text-sm">
          You’ve been invited to a shared space. Create an account, or <a href="/sign-in" className="font-semibold text-[var(--accent)] underline">sign in</a>, and you’ll join it.
        </p>
      ) : null}
      <AuthForm mode="sign-up" action={signUpAction} />
    </>
  );
}
