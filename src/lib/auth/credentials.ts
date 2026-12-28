import 'server-only';
import { eq, sql } from 'drizzle-orm';
import { withoutUser } from '@/lib/db/client';
import { users } from '@/lib/db/schema';
import { findUserByEmail } from '@/lib/data/bootstrap';
import { verifyPassword } from './password';
import { audit } from './session';

const MAX_FAILED = 8;
const LOCK_MINUTES = 15;

export type CredentialCheck = { ok: true; userId: string } | { ok: false; error: string };

/** One answer for every failure: which part was wrong, and whether the account is locked, is never said. */
const REFUSED = `Email or password is incorrect. After several wrong tries, sign-in pauses for ${LOCK_MINUTES} minutes.`;

/**
 * Email and password, checked once, for both the website and the iPhone app.
 *
 * Always runs a hash comparison so a missing account and a wrong password take the
 * same time; counts failures and locks the account after several. While locked, the
 * right password gets the same answer as a wrong one: saying "locked" only for the
 * right one let someone keep guessing through the lock and be told when they hit it.
 */
export async function checkCredentials(email: string, password: string): Promise<CredentialCheck> {
  const user = await findUserByEmail(email);
  const stored = user?.passwordHash ?? '$scrypt$65536$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAA';
  const valid = await verifyPassword(password, stored);
  const now = new Date();
  const locked = Boolean(user?.lockedUntil && user.lockedUntil > now);

  if (!user || !valid || user.deletedAt || locked) {
    if (user) {
      // Counted in the database, so guesses sent at the same moment all count. A lock
      // that has run out starts the count again; tries during one don't extend it.
      if (!locked) {
        const failed = sql`(CASE WHEN ${users.lockedUntil} <= now() THEN 1 ELSE ${users.failedLoginCount} + 1 END)`;
        await withoutUser((tx) =>
          tx.update(users).set({
            failedLoginCount: failed,
            lockedUntil: sql`CASE WHEN ${failed} >= ${MAX_FAILED} THEN now() + make_interval(mins => ${LOCK_MINUTES}) ELSE NULL END`,
          }).where(eq(users.id, user.id)),
        );
      }
      await audit({ actorUserId: user.id, action: 'auth.sign_in_failed', entity: 'user', entityId: user.id });
    }
    return { ok: false, error: REFUSED };
  }

  await withoutUser((tx) =>
    tx.update(users).set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: now })
      .where(eq(users.id, user.id)),
  );
  return { ok: true, userId: user.id };
}
