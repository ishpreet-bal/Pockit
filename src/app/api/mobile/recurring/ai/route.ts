import { NextResponse } from 'next/server';
import { requireAuthApi } from '@/lib/auth/api';
import { WorkspaceRepo } from '@/lib/data/repository';
import { buildRecurringView } from '@/lib/finance/view/recurring-view';
import { aiConfigured } from '@/lib/ai/service';
import { checkRecurring } from '@/lib/ai/recurring-check';
import { consentNeeded } from '@/lib/ai/consent';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Ask Claude about the repeating lines Pockit found: is each really recurring, and
 * what is it? On request only (a button in Bills), so nothing is sent unless the
 * person asks. Each answer is a note beside its line; nothing is changed by it.
 */
export async function POST() {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  if (!aiConfigured()) return NextResponse.json({ available: false, verdicts: [] });
  const repo = new WorkspaceRepo(ctx.user.id, ctx.workspace.id, ctx.workspace.baseCurrency);
  const view = await buildRecurringView(repo, ctx.user.id, ctx.workspace.id, ctx.user.timezone);
  const items = [...view.found, ...view.moves].map((f) => ({
    key: f.key, name: f.name,
    charges: (f.charges ?? []).map((x) => ({ date: x.date, amount: x.amountMinor / 100, bankText: x.bankText })),
  }));
  if (!items.length) return NextResponse.json({ available: true, verdicts: [] });
  const r = await checkRecurring({ userId: ctx.user.id }, items);
  if (!r.ok) {
    if (r.reason === 'no-consent') return NextResponse.json(consentNeeded(), { status: 403 });
    return NextResponse.json({ available: true, verdicts: [], error: r.message }, { status: r.reason === 'limit' ? 429 : 200 });
  }
  const known = new Set(items.map((i) => i.key));
  return NextResponse.json({ available: true, verdicts: r.data.verdicts.filter((v) => known.has(v.key)) });
}
