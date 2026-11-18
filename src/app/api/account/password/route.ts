import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { requireAuthApi } from '@/lib/auth/api';
import { checkCredentials } from '@/lib/auth/credentials';
import { hashPassword } from '@/lib/auth/password';
import { audit, revokeOtherSessions } from '@/lib/auth/session';
import { checkRateLimit } from '@/lib/auth/rate-limit';
import { withoutUser } from '@/lib/db/client';
import { users } from '@/lib/db/schema';

export const dynamic = 'force-dynamic';

const body = z.object({
  current: z.string().min(1, 'Enter your current password.').max(200),
  next: z.string().min(10, 'Use at least 10 characters.').max(200),
});

/**
 * Change your password while signed in. The current password must be right (wrong
 * guesses count towards the same lockout as signing in); every other device is
 * signed out afterwards.
 */
export async function POST(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  if (ctx.user.isGuest) return NextResponse.json({ error: 'Make an account first.' }, { status: 400 });
  if (!(await checkRateLimit(`password:${ctx.user.id}`, 10, 60 * 60)).allowed) return NextResponse.json({ error: 'Too many tries. Wait a little and try again.' }, { status: 429 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details.', field: parsed.error.issues[0]?.path[0] }, { status: 400 });
  if (parsed.data.next === parsed.data.current) return NextResponse.json({ error: 'Choose a password you haven’t used here.', field: 'next' }, { status: 400 });
  const check = await checkCredentials(ctx.user.email, parsed.data.current);
  if (!check.ok || check.userId !== ctx.user.id) return NextResponse.json({ error: 'That isn’t your current password.', field: 'current' }, { status: 400 });
  const passwordHash = await hashPassword(parsed.data.next);
  await withoutUser((tx) => tx.update(users).set({ passwordHash, failedLoginCount: 0, lockedUntil: null, updatedAt: new Date() }).where(eq(users.id, ctx.user.id)));
  await revokeOtherSessions(ctx.user.id);
  await audit({ actorUserId: ctx.user.id, action: 'auth.password_changed', entity: 'user', entityId: ctx.user.id });
  return NextResponse.json({ ok: true });
}
