import 'server-only';
import { env } from '@/lib/env';
import { isAdminEmail } from '@/lib/billing/plan';

/**
 * Whether the web app is open to everyone, or (while it's being finished) only to
 * the people who run Pockit.
 *
 * What this gates: the signed-in web pages, signing in or up on the website, the
 * website's "/demo" entry into the web app, and signing in or up from the phone app
 * running in a browser (`/app`). What it never touches: the website itself, the
 * sample-data live phone on it, the iPhone app, and every API the iPhone app uses.
 *
 * Reopen with WEB_APP_ACCESS=open. Nothing else changes, so nothing is rebuilt.
 */
export function webAppOpen(): boolean {
  if (env.WEB_APP_ACCESS) return env.WEB_APP_ACCESS === 'open';
  return env.NODE_ENV !== 'production';
}

/** May this person use the web app? Internal accounts (ADMIN_EMAILS) always may. */
export function canUseWebApp(user: { email: string | null; isGuest?: boolean } | null | undefined): boolean {
  if (webAppOpen()) return true;
  if (!user || user.isGuest) return false;
  return isAdminEmail(user.email);
}

/**
 * A browser asking, rather than the iPhone app. Browsers send Origin on every
 * POST (same-site included); the native app's networking never does. This is a
 * soft gate for a product that isn't finished, not a security boundary: the APIs
 * behind it are the same ones the iPhone app uses, protected by sign-in as always.
 */
export function fromBrowser(request: Request): boolean {
  return Boolean(request.headers.get('origin'));
}

export const WEB_CLOSED_MESSAGE =
  'Pockit on the web is in private testing for now. Use the iPhone app, or look around the demo with sample money.';
