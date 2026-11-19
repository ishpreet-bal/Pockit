import { useCallback, useEffect, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Button, FormError } from '@/components/form';
import { Card, ProgressBar, SectionHeader, formatMoney, useAccent } from '@/components/ui';
import { api } from '@/lib/api';
import { PREVIEW } from '@/lib/session';
import { font, space, type, useColors, fs } from '@/theme/tokens';

interface Person { userId: string; name: string; role?: string; you?: boolean }
interface Detail {
  id: string; name: string; you: string; owner: boolean;
  members: (Person & { role: string; you: boolean })[];
  invites: { code: string; email: string | null; expiresAt: string; kind: 'email' | 'link' | 'code' }[];
  split: { mode: 'equal' | 'custom'; people: { userId: string; name: string; pct: number }[] };
  budget: { totalMinor: number; spentMinor: number; remainingMinor: number } | null;
  thisMonth: { spentMinor: number; contributions: { userId: string; name: string; paidMinor: number; pct: number }[] };
  balances: { totalMinor: number; people: { id: string; name: string; paidMinor: number; shareMinor: number; balanceMinor: number }[]; settle: { fromId: string; from: string; toId: string; to: string; amountMinor: number }[] };
  settlements: { id: string; from: string; to: string; amountMinor: number; date: string; note: string | null; yours: boolean }[];
  recent?: { id: string; name: string; date: string; amountMinor: number; by: string | null }[];
  upcoming?: { name: string; date: string; amountMinor: number }[];
}

const money = (m: number) => formatMoney(m);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => `${MON[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

/**
 * One shared space: its budget, who paid what this month, who owes whom (and
 * recording that someone paid back), how it splits, members and invitations.
 * Everything comes from /api/mobile/spaces/{id}; the database decides who can do what.
 */
export function SpaceDetail({ id, onLeave }: { id: string; onLeave: () => void }) {
  const c = useColors();
  const a = useAccent();
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ fromId: string; from: string; toId: string; to: string; amountMinor: number } | null>(null);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<{ link: string; code: string; email: string | null; emailed: boolean } | null>(null);
  const [editingSplit, setEditingSplit] = useState<Record<string, string> | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (PREVIEW) return;
    try { setD(await api<Detail>(`/api/mobile/spaces/${id}`)); setError(null); } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t load this space.'); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true); setError(null);
    try { const r = await api<Record<string, unknown>>(`/api/mobile/spaces/${id}`, { body }); void Haptics.selectionAsync(); await load(); return r; }
    catch (e) { setError(e instanceof Error ? e.message : 'That didn’t work.'); return null; }
    finally { setBusy(false); }
  };

  if (!d) return error ? <FormError message={error} /> : null;
  const who = (name: string) => (name === 'You' ? 'You' : name);
  const owes = (s: { from: string; to: string }) => s.from === 'You' ? `You owe ${s.to}` : `${s.from} owes ${s.to === 'You' ? 'you' : s.to}`;
  const splitTotal = editingSplit ? Object.values(editingSplit).reduce((t, v) => t + (Number(v) || 0), 0) : 100;
  const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, paddingVertical: 11 };
  const line = (last: boolean) => ({ borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderBottomColor: c.border });

  return (
    <View style={{ gap: space.sm }}>
      <SectionHeader title="Shared budget" />
      <Card style={{ paddingVertical: space.md, gap: 8 }}>
        {d.budget ? (
          <>
            <Text style={[type.title3, { color: c.text }]}>{money(d.budget.remainingMinor)} left</Text>
            <ProgressBar value={d.budget.totalMinor ? d.budget.spentMinor / d.budget.totalMinor : 0} />
            <Text style={[type.footnote, { color: c.textMuted }]}>{money(d.budget.spentMinor)} spent of {money(d.budget.totalMinor)} this month</Text>
          </>
        ) : <Text style={[type.body, { color: c.textMuted }]}>No shared budget yet. {money(d.thisMonth.spentMinor)} spent together this month.</Text>}
        <Pressable onPress={() => router.push('/budget')} accessibilityRole="link"><Text style={[type.label, { color: a.accent }]}>{d.budget ? 'Change the budget' : 'Set a shared budget'}</Text></Pressable>
      </Card>

      <SectionHeader title="Who paid this month" />
      <Card>
        {d.thisMonth.contributions.map((p, i) => (
          <View key={p.userId} style={[row, line(i === d.thisMonth.contributions.length - 1)]}>
            <Text style={[type.body, { color: c.text, flex: 1 }]}>{p.name}</Text>
            <Text style={[type.subhead, { color: c.textMuted }]}>{p.pct}%</Text>
            <Text style={[type.body, { color: c.text, fontVariant: ['tabular-nums'], minWidth: 80, textAlign: 'right' }]}>{money(p.paidMinor)}</Text>
          </View>
        ))}
      </Card>
      <Text style={[type.footnote, { color: c.textSubtle }]}>Whoever adds a purchase to the space counts as the one who paid.</Text>

      <SectionHeader title="Who owes whom" />
      {d.balances.settle.length ? d.balances.settle.map((s) => {
        const mine = s.fromId === d.you || s.toId === d.you;
        const open = confirm && confirm.fromId === s.fromId && confirm.toId === s.toId;
        return (
          <Card key={`${s.fromId}-${s.toId}`} style={{ paddingVertical: space.md, gap: 8 }}>
            <Text style={[type.bodyStrong, { color: c.text }]}>{owes(s)} {money(s.amountMinor)}</Text>
            {open ? (
              <View style={{ gap: 8 }}>
                <Text style={[type.footnote, { color: c.textMuted, lineHeight: 19 }]}>Record that {who(s.from) === 'You' ? 'you' : s.from} paid {s.to === 'You' ? 'you' : s.to} {money(s.amountMinor)}? This only records a payment made outside Pockit (e-Transfer, cash). Pockit doesn’t move money.</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}><Button label="Record it" loading={busy} onPress={() => void post({ action: 'settle', fromUserId: s.fromId, toUserId: s.toId, amount: s.amountMinor / 100 }).then(() => setConfirm(null))} /></View>
                  <View style={{ flex: 1 }}><Button label="Cancel" variant="secondary" onPress={() => setConfirm(null)} /></View>
                </View>
              </View>
            ) : mine ? (
              <Pressable onPress={() => setConfirm(s)} accessibilityRole="button"><Text style={[type.label, { color: a.accent }]}>{s.fromId === d.you ? 'I paid this back' : 'They paid me back'}</Text></Pressable>
            ) : null}
          </Card>
        );
      }) : <Text style={[type.subhead, { color: c.positive }]}>All square: nobody owes anything.</Text>}
      <Card>
        {d.balances.people.map((p, i) => (
          <View key={p.id} style={[row, line(i === d.balances.people.length - 1)]}>
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { color: c.text }]}>{p.name}</Text>
              <Text style={[type.footnote, { color: c.textMuted }]}>paid {money(p.paidMinor)} · share {money(p.shareMinor)}</Text>
            </View>
            <Text style={[type.subhead, { color: p.balanceMinor > 50 ? c.positive : p.balanceMinor < -50 ? c.negative : c.textMuted, fontVariant: ['tabular-nums'] }]}>
              {p.balanceMinor > 50 ? `is owed ${money(p.balanceMinor)}` : p.balanceMinor < -50 ? `owes ${money(-p.balanceMinor)}` : 'square'}
            </Text>
          </View>
        ))}
      </Card>
      {d.settlements.length ? (
        <Card>
          <Text style={[type.caption, { color: c.textMuted, paddingTop: 10 }]}>RECORDED PAYMENTS · records only, not payments Pockit made</Text>
          {d.settlements.map((s, i) => (
            <View key={s.id} style={[row, line(i === d.settlements.length - 1)]}>
              <Text style={[type.footnote, { color: c.text, flex: 1 }]}>{s.from} paid {s.to === 'You' ? 'you' : s.to} {money(s.amountMinor)} · {short(s.date)}</Text>
              {s.yours ? <Pressable onPress={() => void post({ action: 'unsettle', id: s.id })} hitSlop={8} accessibilityRole="button"><Text style={[type.label, { color: c.textMuted }]}>Remove</Text></Pressable> : null}
            </View>
          ))}
        </Card>
      ) : null}

      {d.recent?.length ? (
        <>
          <SectionHeader title="Recent shared purchases" />
          <Card>
            {d.recent.map((t, i, l) => (
              <View key={t.id} style={[row, line(i === l.length - 1)]}>
                <View style={{ flex: 1 }}>
                  <Text style={[type.body, { color: c.text }]} numberOfLines={1}>{t.name}</Text>
                  <Text style={[type.footnote, { color: c.textMuted }]}>{short(t.date)}{t.by ? ` · ${t.by}` : ''}</Text>
                </View>
                <Text style={[type.bodyStrong, { color: c.text, fontVariant: ['tabular-nums'] }]}>{money(t.amountMinor)}</Text>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {d.upcoming?.length ? (
        <>
          <SectionHeader title="Coming up" />
          <Card>
            {d.upcoming.map((u, i, l) => (
              <View key={`${u.name}-${u.date}-${i}`} style={[row, line(i === l.length - 1)]}>
                <View style={{ flex: 1 }}>
                  <Text style={[type.body, { color: c.text }]} numberOfLines={1}>{u.name}</Text>
                  <Text style={[type.footnote, { color: c.textMuted }]}>{short(u.date)}</Text>
                </View>
                <Text style={[type.bodyStrong, { color: c.text, fontVariant: ['tabular-nums'] }]}>{money(u.amountMinor)}</Text>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      <SectionHeader title="How it splits" action={d.owner && !editingSplit ? 'Change' : undefined} onAction={() => setEditingSplit(Object.fromEntries(d.split.people.map((p) => [p.userId, String(p.pct)])))} />
      <Card>
        {d.split.people.map((p, i) => (
          <View key={p.userId} style={[row, line(i === d.split.people.length - 1)]}>
            <Text style={[type.body, { color: c.text, flex: 1 }]}>{p.name}</Text>
            {editingSplit ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <TextInput value={editingSplit[p.userId]} onChangeText={(t) => setEditingSplit({ ...editingSplit, [p.userId]: t.replace(/[^\d.]/g, '') })} keyboardType="decimal-pad" accessibilityLabel={`${p.name}'s share`}
                  style={{ width: 64, height: 38, borderRadius: 10, borderWidth: 1, borderColor: c.border, textAlign: 'right', paddingHorizontal: 8, fontFamily: font.medium, color: c.text }} />
                <Text style={[type.body, { color: c.textMuted }]}>%</Text>
              </View>
            ) : <Text style={[type.body, { color: c.text }]}>{p.pct}%</Text>}
          </View>
        ))}
      </Card>
      {editingSplit ? (
        <View style={{ gap: 8 }}>
          <Text style={[type.footnote, { color: Math.abs(splitTotal - 100) < 0.01 ? c.textMuted : c.negative }]}>Adds up to {Math.round(splitTotal * 10) / 10}% {Math.abs(splitTotal - 100) < 0.01 ? '' : '(needs to be 100%)'}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}><Button label="Save split" loading={busy} disabled={Math.abs(splitTotal - 100) >= 0.01} onPress={() => void post({ action: 'split', mode: 'custom', shares: Object.entries(editingSplit).map(([userId, v]) => ({ userId, percent: Number(v) || 0 })) }).then((r) => { if (r) setEditingSplit(null); })} /></View>
            <View style={{ flex: 1 }}><Button label="Split equally" variant="secondary" onPress={() => void post({ action: 'split', mode: 'equal' }).then((r) => { if (r) setEditingSplit(null); })} /></View>
          </View>
        </View>
      ) : <Text style={[type.footnote, { color: c.textSubtle }]}>{d.split.mode === 'equal' ? 'Split equally.' : 'A custom split, set by the person who started the space.'}</Text>}

      <SectionHeader title="People" />
      <Card>
        {d.members.map((m, i) => (
          <View key={m.userId} style={[row, line(i === d.members.length - 1 && !d.invites.length)]}>
            <Text style={[type.body, { color: c.text, flex: 1 }]}>{m.name}{m.role === 'owner' ? ' · started this space' : ''}</Text>
            {d.owner && !m.you ? (
              removing === m.userId ? (
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <Pressable onPress={() => void post({ action: 'remove', userId: m.userId }).then(() => setRemoving(null))} hitSlop={8} accessibilityRole="button"><Text style={[type.label, { color: c.negative }]}>Remove</Text></Pressable>
                  <Pressable onPress={() => setRemoving(null)} hitSlop={8} accessibilityRole="button"><Text style={[type.label, { color: c.textMuted }]}>Keep</Text></Pressable>
                </View>
              ) : <Pressable onPress={() => setRemoving(m.userId)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${m.name}`}><Text style={[type.label, { color: c.textMuted }]}>Remove</Text></Pressable>
            ) : null}
          </View>
        ))}
        {d.invites.map((iv, i) => (
          <View key={iv.code} style={[row, line(i === d.invites.length - 1)]}>
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { color: c.textMuted }]}>{iv.email ?? (iv.kind === 'link' ? 'Invite link' : `Code ${iv.code}`)}</Text>
              <Text style={[type.footnote, { color: c.textSubtle }]}>Invited · expires {short(iv.expiresAt.slice(0, 10))}</Text>
            </View>
            <Pressable onPress={() => void post({ action: 'revoke', code: iv.code })} hitSlop={8} accessibilityRole="button"><Text style={[type.label, { color: c.textMuted }]}>Cancel invite</Text></Pressable>
          </View>
        ))}
      </Card>

      <SectionHeader title="Invite someone" />
      <Card style={{ paddingVertical: space.md, gap: 10 }}>
        <TextInput value={email} onChangeText={setEmail} placeholder="Their email" placeholderTextColor={c.textSubtle} keyboardType="email-address" autoCapitalize="none" autoComplete="email" accessibilityLabel="Email to invite"
          style={{ height: 46, borderRadius: 12, borderWidth: 1, borderColor: c.border, paddingHorizontal: 12, fontFamily: font.regular, fontSize: fs(16), color: c.text }} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}><Button label="Invite by email" loading={busy} disabled={!/^\S+@\S+\.\S+$/.test(email.trim())} onPress={() => void post({ action: 'invite', email: email.trim() }).then((r) => { if (r) { setSent(r as never); setEmail(''); } })} /></View>
          <View style={{ flex: 1 }}><Button label="Share a link" variant="secondary" onPress={() => void post({ action: 'invite' }).then((r) => { if (r) setSent(r as never); })} /></View>
        </View>
        {sent ? (
          <View style={{ gap: 6, padding: 12, borderRadius: 12, backgroundColor: c.surface2 }}>
            <Text style={[type.footnote, { color: c.text, lineHeight: 19 }]}>
              {sent.email ? (sent.emailed ? `Invite sent to ${sent.email}. ` : `Email isn’t set up on this Pockit yet, so nothing was sent to ${sent.email}. Share the link with them instead. `) : ''}
              The link works once, only {sent.email ? `for ${sent.email}` : 'for whoever uses it first'}, for 7 days. Or they can enter the code {sent.code}.
            </Text>
            <Pressable onPress={() => void Share.share({ message: `Join my “${d.name}” space on Pockit: ${sent.link}` })} accessibilityRole="button"><Text style={[type.label, { color: a.accent }]}>Share the link</Text></Pressable>
          </View>
        ) : null}
      </Card>

      {!d.owner ? <Button label="Leave this space" variant="secondary" onPress={onLeave} /> : null}
      <FormError message={error} />
    </View>
  );
}
