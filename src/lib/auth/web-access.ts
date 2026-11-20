import 'server-only';
import { env } from '@/lib/env';
import { isAdminEmail } from '@/lib/billing/plan';

/**
 * Whether the web app is open to everyone, or (while it's being finished) only to
 * the people who run Pockit.
 *
 * What this gates: the website's own signed-in pages, signing in or up on them, and
 * the website's "/demo" entry into them. What it never touches: the website itself,
 * the Pockit app (on a phone, or in a browser at /app and in the website's live
 * phone, with its Get started, Look around and Sign in), and every API the app uses.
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

export const WEB_CLOSED_MESSAGE =
  'Pockit on the web is in private testing for now. Use the iPhone app, or look around the demo with sample money.';
