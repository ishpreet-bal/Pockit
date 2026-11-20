import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getSessionUser, setActiveWorkspace } from '@/lib/auth/session';
import { redeemInvite } from '@/lib/data/together';
import { env } from '@/lib/env';
import { canUseWebApp, webAppOpen } from '@/lib/auth/web-access';

export const dynamic = 'force-dynamic';

/** Remembered while someone signs in or creates an account, then used once. */
export const JOIN_COOKIE = 'pockit-join';

/**
 * An invite link: /join/<token>. Signed in, it joins the space (the database checks
 * the invite) and opens it. Signed out, it remembers the invite for a day and asks
 * them to sign in or create an account; the app finishes joining after that.
 */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const to = (path: string) => NextResponse.redirect(new URL(path, request.url), 303);
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return to('/join/problem?why=invalid');

  const jar = await cookies();
  const user = await getSessionUser();
  // The web app is in private testing: joining happens in the iPhone app instead.
  if (!webAppOpen() && !canUseWebApp(user)) return to('/join/problem?why=web');
  if (!user || user.isGuest) {
    jar.set(JOIN_COOKIE, token, { httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 86_400 });
    return to('/sign-up?invite=1');
  }
  jar.delete(JOIN_COOKIE);
  const joined = await redeemInvite(user.id, { token });
  if ('error' in joined) return to(`/join/problem?why=${joined.error}`);
  await setActiveWorkspace(joined.id);
  return to('/overview?joined=1');
}
