import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthApi } from '@/lib/auth/api';
import { isUuid } from '@/lib/http/ids';
import { disconnect } from '../../disconnect';

export const dynamic = 'force-dynamic';

const body = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('keep') }),
  z.object({ mode: z.literal('remove') }),
  z.object({ mode: z.literal('select'), keepIds: z.array(z.string().uuid()).max(10_000) }),
]);

/**
 * Disconnect a bank, and say what happens to its transactions:
 *   keep    all stay in Pockit (the default, and what the old endpoint does)
 *   remove  all leave your records (hidden, recoverable; nothing is erased)
 *   select  keep the ones listed, remove the rest
 * In every case its accounts stop counting as money you have.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Which bank?' }, { status: 400 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Choose what happens to its transactions.' }, { status: 400 });
  return disconnect(ctx, id, parsed.data);
}
