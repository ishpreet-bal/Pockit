import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthApi } from '@/lib/auth/api';
import { audit } from '@/lib/auth/session';
import { checkRateLimit } from '@/lib/auth/rate-limit';
import { GUEST_BLOCKED_MESSAGE } from '@/lib/auth/guest';
import { realDate } from '@/lib/http/ids';
import { emailConfigured, sendEmail } from '@/lib/email';
import { todayIn } from '@/lib/finance/period';
import { INVITE_DAYS, createInvite, deleteSettlement, recordSettlement, removeMember, revokeInvite, setSplit, sharedSpace, spaceDetail } from '@/lib/data/together';

export const dynamic = 'force-dynamic';

/**
 * One shared space: members and pending invites, the shared budget, who paid what
 * this month, the split (equal or custom), balances (who owes whom), and the
 * settlements recorded. 404 unless you're in it.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const d = await spaceDetail(ctx.user.id, id, ctx.user.timezone, ctx.user.locale);
  if (!d) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(d);
}

const body = z.discriminatedUnion('action', [
  /** Invite by email (sent when email is set up), or a link to share. Both expire in a week. */
  z.object({ action: z.literal('invite'), email: z.string().trim().email().max(200).nullable().optional() }),
  z.object({ action: z.literal('revoke'), code: z.string().trim().min(4).max(12) }),
  z.object({ action: z.literal('remove'), userId: z.string().uuid() }),
  /** Equal, or each member's percentage (whole or one decimal), adding up to 100. */
  z.object({ action: z.literal('split'), mode: z.enum(['equal', 'custom']), shares: z.array(z.object({ userId: z.string().uuid(), percent: z.number().min(0).max(100) })).max(20).optional() }),
  /** "I paid you back" (or they paid you): a record, not a payment. */
  z.object({ action: z.literal('settle'), fromUserId: z.string().uuid(), toUserId: z.string().uuid(), amount: z.number().positive().max(1_000_000), date: realDate.optional(), note: z.string().trim().max(120).optional() }),
  z.object({ action: z.literal('unsettle'), id: z.string().uuid() }),
]);

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  if (ctx.user.isGuest) return NextResponse.json({ error: GUEST_BLOCKED_MESSAGE, guest: true }, { status: 403 });
  const { id } = await params;
  const space = z.string().uuid().safeParse(id).success ? await sharedSpace(ctx.user.id, id) : null;
  if (!space) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Something was missing.' }, { status: 400 });
  const input = parsed.data;
  const ownerOnly = () => NextResponse.json({ error: 'Only the person who started this space can do that.' }, { status: 403 });
  const log = (action: string) => audit({ actorUserId: ctx.user.id, workspaceId: id, action: `space.${action}`, entity: 'workspace', entityId: id });

  switch (input.action) {
    case 'invite': {
      const limit = await checkRateLimit(`space-invite:${ctx.user.id}`, 20, 60 * 60);
      if (!limit.allowed) return NextResponse.json({ error: 'That’s a lot of invites. Try again in a while.' }, { status: 429 });
      const email = input.email ?? null;
      const { code, token } = await createInvite(ctx.user.id, id, email);
      const link = `${new URL(request.url).origin}/join/${token}`;
      let emailed = false;
      if (email && emailConfigured()) {
        const who = ctx.user.displayName?.trim() || 'Someone';
        emailed = await sendEmail({
          to: email,
          subject: `${who} invited you to “${space.name}” on Pockit`,
          text: `${who} invited you to share “${space.name}” on Pockit: a shared budget and who owes whom.\n\nJoin: ${link}\nOr enter the code ${code} in Pockit under Together.\n\nThe invite works once and expires in ${INVITE_DAYS} days. If you weren’t expecting it, ignore this email.`,
          html: `<p>${escape(who)} invited you to share <strong>${escape(space.name)}</strong> on Pockit: a shared budget and who owes whom.</p><p><a href="${link}">Join ${escape(space.name)}</a></p><p>Or enter the code <strong>${code}</strong> in Pockit under Together.</p><p style="color:#666">The invite works once and expires in ${INVITE_DAYS} days. If you weren’t expecting it, ignore this email.</p>`,
        });
      }
      await log('invite');
      return NextResponse.json({ code, link, email, emailed, emailSetUp: emailConfigured(), expiresInDays: INVITE_DAYS });
    }
    case 'revoke': {
      const done = await revokeInvite(ctx.user.id, id, input.code.toUpperCase());
      if (!done) return NextResponse.json({ error: 'That invite was already used or isn’t here.' }, { status: 404 });
      await log('invite.revoke');
      return NextResponse.json({ ok: true });
    }
    case 'remove': {
      if (space.role !== 'owner') return ownerOnly();
      if (input.userId === ctx.user.id) return NextResponse.json({ error: 'You started this space, so you stay in it.' }, { status: 400 });
      const done = await removeMember(ctx.user.id, id, input.userId);
      if (!done) return NextResponse.json({ error: 'They’re not in this space.' }, { status: 404 });
      await log('member.remove');
      return NextResponse.json({ ok: true });
    }
    case 'split': {
      if (space.role !== 'owner') return ownerOnly();
      if (input.mode === 'equal') { await setSplit(ctx.user.id, id, null); await log('split.equal'); return NextResponse.json({ ok: true }); }
      const detail = await spaceDetail(ctx.user.id, id, ctx.user.timezone, ctx.user.locale);
      const members = new Set(detail!.members.map((m) => m.userId));
      const shares = input.shares ?? [];
      const total = Math.round(shares.reduce((t, s) => t + s.percent * 100, 0));
      if (shares.length !== members.size || shares.some((s) => !members.has(s.userId)) || new Set(shares.map((s) => s.userId)).size !== shares.length) {
        return NextResponse.json({ error: 'Give everyone in the space a share.' }, { status: 400 });
      }
      if (total !== 10_000) return NextResponse.json({ error: `The shares add up to ${total / 100}%. They need to add up to 100%.` }, { status: 400 });
      await setSplit(ctx.user.id, id, shares.map((s) => ({ userId: s.userId, bps: Math.round(s.percent * 100) })));
      await log('split.custom');
      return NextResponse.json({ ok: true });
    }
    case 'settle': {
      if (input.fromUserId === input.toUserId) return NextResponse.json({ error: 'Pick two different people.' }, { status: 400 });
      if (input.fromUserId !== ctx.user.id && input.toUserId !== ctx.user.id) return NextResponse.json({ error: 'You can record money you paid or money you got back.' }, { status: 403 });
      const detail = await spaceDetail(ctx.user.id, id, ctx.user.timezone, ctx.user.locale);
      const members = new Set(detail!.members.map((m) => m.userId));
      if (!members.has(input.fromUserId) || !members.has(input.toUserId)) return NextResponse.json({ error: 'Both people need to be in this space.' }, { status: 400 });
      const sid = await recordSettlement(ctx.user.id, id, { from: input.fromUserId, to: input.toUserId, amountMinor: BigInt(Math.round(input.amount * 100)), date: input.date ?? todayIn(ctx.user.timezone), note: input.note ?? null });
      await log('settle');
      return NextResponse.json({ ok: true, id: sid });
    }
    case 'unsettle': {
      const done = await deleteSettlement(ctx.user.id, id, input.id);
      if (!done) return NextResponse.json({ error: 'Only the person who recorded it can remove it.' }, { status: 404 });
      await log('unsettle');
      return NextResponse.json({ ok: true });
    }
  }
}

function escape(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
