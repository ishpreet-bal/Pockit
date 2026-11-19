'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardBody } from '@/components/ui/primitives';

export interface CardPaymentRow { transactionId: string; amountMinor: number; date: string; state: 'on-its-way' | 'needs-match'; from: string; card: string | null }

const short = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/**
 * Card payments between your own accounts that need attention (see
 * src/lib/finance/reconcile.ts): on their way to the card, or needing a match.
 * Matching uses the same endpoint as the app.
 */
export function CardPayments({ items, cards, currency }: { items: CardPaymentRow[]; cards: { id: string; name: string }[]; currency: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!items.length) return null;
  const money = (m: number) => new Intl.NumberFormat('en-CA', { style: 'currency', currency }).format(m / 100);
  async function answer(id: string, body: Record<string, unknown>) {
    setBusy(id); setError(null);
    try {
      const res = await fetch(`/api/transactions/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'That didn’t save.');
      router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'That didn’t save.'); }
    finally { setBusy(null); }
  }
  return (
    <section aria-label="Card payments">
      <h2 className="mb-2.5 text-base font-semibold">Card payments</h2>
      <Card><CardBody className="space-y-4 pt-4">
        {items.map((p) => (
          <div key={p.transactionId} className="space-y-2">
            <div className="flex justify-between gap-3">
              <div>
                <p className="text-sm font-medium">{p.state === 'on-its-way' ? `On its way to ${p.card}` : p.card ? `Not on ${p.card} yet` : 'Which card did this pay?'}</p>
                <p className="text-sm text-[var(--text-muted)]">
                  {p.state === 'on-its-way'
                    ? `Left ${p.from} ${short(p.date)}. The card shows it once its bank posts it, usually in 1 to 3 business days. It isn’t taken off what you can spend twice.`
                    : p.card ? `Left ${p.from} ${short(p.date)}, and the card still hasn’t shown it. Check the card’s bank, or say it wasn’t a card payment.`
                      : `Left ${p.from} ${short(p.date)}. Pick the card so both balances are right.`}
                </p>
              </div>
              <span className="shrink-0 font-semibold tabular-nums">{money(p.amountMinor)}</span>
            </div>
            {p.state === 'needs-match' ? (
              <div className="flex flex-wrap gap-2">
                {cards.map((c) => (
                  <button key={c.id} type="button" disabled={busy !== null} onClick={() => void answer(p.transactionId, { paysAccountId: c.id })}
                    className="rounded-full bg-[var(--accent-soft)] px-3 py-1.5 text-sm font-medium text-[var(--accent)] disabled:opacity-50">{c.name}</button>
                ))}
                <button type="button" disabled={busy !== null} onClick={() => void answer(p.transactionId, { notCardPayment: true })}
                  className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--text-muted)] disabled:opacity-50">Not a card payment</button>
              </div>
            ) : null}
          </div>
        ))}
        {error ? <p role="alert" className="text-sm text-[var(--negative)]">{error}</p> : null}
      </CardBody></Card>
    </section>
  );
}
