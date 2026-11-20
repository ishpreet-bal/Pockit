import { useCallback, useEffect, useRef, useState } from 'react';
import { ofEachMonth, scheduleLine } from '@/lib/words';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Button, Chip, ChipRow, Field, FormError, toMinor } from '@/components/form';
import { Card, formatMoney, Loading, Screen, SectionHeader, useAccent } from '@/components/ui';
import { CategoryIcon } from '@/components/CategoryIcon';
import { DatePicker, todayIso } from '@/components/DatePicker';
import { PickerSheet } from '@/components/PickerSheet';
import { Icon } from '@/components/Icon';
import { api, ApiError } from '@/lib/api';
import { AiConsentCard } from '@/components/AiConsent';
import { PREVIEW } from '@/lib/session';
import { useSummary } from '@/lib/summary';
import { useSession } from '@/lib/session';
import { font, space, type, useColors, fs } from '@/theme/tokens';

interface Yours { id: string; name: string; amountMinor: number; cadence: string; interval: number; dayOfMonth?: number | null; direction: 'inflow' | 'outflow'; type: string; next: string | null; paused?: boolean; category: string | null; categoryId?: string | null; account?: string | null; monthlyMinor: number }
interface Found {
  key: string; name: string; amountMinor: number; minMinor: number | null; maxMinor: number | null; cadence: string; next: string; kind: string; type: string; times: number;
  status: 'detected' | 'suggested'; isNew: boolean; category: string | null; categoryId: string | null; account: string | null; accountId: string | null; accounts: string[];
  priceChange: { date: string; fromMinor: number; toMinor: number } | null; monthlyMinor: number;
  /** The latest charges it was found in, with the bank's own wording. */
  charges?: { date: string; amountMinor: number; bankText: string; account: string | null }[];
}
interface Hint { key: string; name: string; amountMinor: number; date: string; nextIfMonthly: string; account: string | null; accountId: string; categoryId: string | null }
interface Overview { monthlyMinor: number; annualMinor: number; subscriptionsMonthlyMinor: number; subscriptionsAnnualMinor: number; next30Minor: number; next30Count: number; newCount: number; changedCount: number; estimatedCount: number; obligationsMonthlyMinor: number }
interface CardDue { id: string; name: string; dueDate: string; daysLeft: number; statementMinor: number | null; minimumMinor: number | null; paid: boolean; source: string }
interface Debt { id: string; name: string; balanceMinor: number; minPaymentMinor: number | null; paymentDay: number | null }
interface Verdict { key: string; kind: string; what: string; reason: string }
interface Data { aiCheck?: boolean; today: string; overview: Overview; yours: Yours[]; found: Found[]; moves: Found[]; hints: Hint[]; notRecurring: { name: string; endedOn: string | null }[]; cards: CardDue[]; debts: Debt[] }
const EMPTY: Overview = { monthlyMinor: 0, annualMinor: 0, subscriptionsMonthlyMinor: 0, subscriptionsAnnualMinor: 0, next30Minor: 0, next30Count: 0, newCount: 0, changedCount: 0, estimatedCount: 0, obligationsMonthlyMinor: 0 };

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
const shortDate = (iso: string) => `${MON[at(iso).getUTCMonth()]} ${at(iso).getUTCDate()}`;
const money = (m: number) => formatMoney(m, { cents: false });
const exact = (m: number) => formatMoney(m);
/** One amount, or the range it moves in (a bill, or a service billed in US dollars). */
const amountLine = (f: Found) => (f.minMinor !== null && f.maxMinor !== null && f.maxMinor - f.minMinor >= 50 ? `${exact(f.minMinor)}–${exact(f.maxMinor)}` : exact(f.amountMinor));
const CADENCE: Record<string, string> = { weekly: 'Weekly', biweekly: 'Every 2 weeks', semimonthly: 'Twice a month', monthly: 'Monthly', quarterly: 'Every 3 months', annual: 'Yearly', custom: 'Repeats' };
const OFTEN = [
  { value: 'monthly', label: 'Monthly' }, { value: 'weekly', label: 'Weekly' }, { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'weekdays', label: 'Every weekday' }, { value: 'annual', label: 'Yearly' },
];

/**
 * Bills and everything that repeats: what's due and when, credit cards and debts,
 * the recurring things you set up, what Pockit found in your bank (keep it, or say
 * it isn't recurring), and a quick way to add one, like a subscription or a
 * weekday breakfast.
 */
export default function Bills() {
  const c = useColors();
  const a = useAccent();
  const { refresh } = useSummary();
  const [d, setD] = useState<Data | null>(PREVIEW ? { today: todayIso(), overview: EMPTY, yours: [], found: [], moves: [], hints: [], notRecurring: [], cards: [], debts: [] } : null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Yours | null>(null);
  const [showNo, setShowNo] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // Claude's read of each found line, on request. A note only: nothing changes by it.
  const [verdicts, setVerdicts] = useState<Map<string, Verdict> | null>(null);
  const [asking, setAsking] = useState<'idle' | 'busy' | 'consent'>('idle');
  async function askAi() {
    if (asking === 'busy') return;
    setAsking('busy'); setError(null);
    try {
      const r = await api<{ verdicts: Verdict[]; error?: string }>('/api/mobile/recurring/ai', { method: 'POST' });
      setVerdicts(new Map(r.verdicts.map((v) => [v.key, v])));
      if (r.error) setError(r.error);
      setAsking('idle');
    } catch (e) {
      if (e instanceof ApiError && e.body.needsAiConsent) { setAsking('consent'); return; }
      setError(e instanceof Error ? e.message : 'Couldn’t ask right now.'); setAsking('idle');
    }
  }
  // Once AI is allowed, Bills reads its found lines straight away (the server caches
  // the answer for a day); before that, the button asks first.
  const { me } = useSession();
  const autoAsked = useRef(false);
  useEffect(() => {
    if (!d?.aiCheck || autoAsked.current || !me?.aiConsent || !(d.found.length || d.moves.length)) return;
    autoAsked.current = true;
    void askAi();
  }, [d, me?.aiConsent]); // eslint-disable-line react-hooks/exhaustive-deps
  const KIND_WORDS: Record<string, string> = { subscription: 'A subscription', bill: 'A bill', card_fee: 'A card fee', instalment: 'An instalment of an earlier purchase', transfer: 'Money moved between your accounts', not_recurring: 'Probably not recurring', unsure: 'Not sure' };
  const aiNote = (key: string) => {
    const v = verdicts?.get(key);
    return v ? (
      <View style={{ marginTop: 8, marginLeft: 48, padding: 10, borderRadius: 12, backgroundColor: a.soft, gap: 2 }}>
        <Text style={[type.footnote, { color: c.text, fontFamily: font.semibold }]}>{KIND_WORDS[v.kind] ?? v.kind}{v.what ? `: ${v.what}` : ''}</Text>
        <Text style={[type.footnote, { color: c.textMuted, lineHeight: 18 }]}>{v.reason} (Claude’s read; you decide.)</Text>
      </View>
    ) : null;
  };
  // What's being saved right now. A second tap on the same thing is ignored (it used
  // to send the request twice and list the name twice), and the row answers at once.
  const inFlight = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());

  const load = useCallback(async () => {
    if (PREVIEW) return;
    try { setD(await api<Data>('/api/mobile/recurring')); setError(null); } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t load your bills.'); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const after = async () => { await Promise.all([load(), refresh()]); };

  /**
   * One answer about one line: shown straight away, saved once, then everything
   * reloads quietly behind it. If saving fails, the row comes back and says why.
   */
  async function act(key: string, show: (was: Data) => Data, save: () => Promise<unknown>) {
    if (PREVIEW || inFlight.current.has(key)) return;
    inFlight.current.add(key); setPending(new Set(inFlight.current));
    const before = d;
    if (d) setD(show(d));
    setError(null);
    void Haptics.selectionAsync();
    try { await save(); void after(); }
    catch (e) { if (before) setD(before); setError(e instanceof Error ? e.message : 'That didn’t save. Try again.'); }
    finally { inFlight.current.delete(key); setPending(new Set(inFlight.current)); }
  }
  const without = (was: Data, name: string): Data => ({ ...was, found: was.found.filter((f) => f.name !== name), hints: was.hints.filter((h) => h.name !== name), moves: was.moves.filter((m) => m.name !== name) });

  /** Confirm: it becomes yours (exact, editable), on the account and category it was seen on. */
  function confirm(x: { name: string; amountMinor: number; cadence: string; next: string; income?: boolean; accountId: string | null; categoryId: string | null }) {
    return act(`name:${x.name}`, (was) => without(was, x.name), () => api('/api/schedules', { body: {
      name: x.name, amount: String(x.amountMinor / 100), cadence: x.cadence === 'custom' ? 'monthly' : x.cadence, startDate: x.next,
      direction: x.income ? 'inflow' : 'outflow', accountId: x.accountId, categoryId: x.categoryId,
      ...(x.cadence === 'monthly' ? { dayOfMonth: Number(x.next.slice(8)) } : {}),
    } }));
  }
  function dismiss(name: string, action: 'not-recurring' | 'ended') {
    return act(`name:${name}`, (was) => ({
      ...without(was, name),
      notRecurring: [...was.notRecurring.filter((n) => n.name !== name), { name, endedOn: action === 'ended' ? was.today : null }],
    }), () => api('/api/mobile/recurring', { body: { action, name } }));
  }
  function restore(name: string) {
    return act(`name:${name}`, (was) => ({ ...was, notRecurring: was.notRecurring.filter((n) => n.name !== name) }), () => api('/api/mobile/recurring', { body: { action: 'restore', name } }));
  }
  const busy = (name: string) => pending.has(`name:${name}`);
  /** Where a line came from: its latest charges, as the bank wrote them. */
  const sources = (f: Found) => open === f.key && f.charges?.length ? (
    <View style={{ marginTop: 8, marginLeft: 48, gap: 6, padding: 10, borderRadius: 12, backgroundColor: c.surface2 }}>
      <Text style={[type.footnote, { color: c.textMuted }]}>Found in these charges, as your bank shows them:</Text>
      {f.charges.map((x, i) => (
        <View key={`${x.date}-${i}`} style={{ flexDirection: 'row', gap: 8 }}>
          <Text style={[type.footnote, { color: c.textMuted, width: 48 }]}>{shortDate(x.date)}</Text>
          <Text style={[type.footnote, { color: c.text, flex: 1 }]}>{x.bankText}{x.account ? <Text style={{ color: c.textMuted }}>{` · ${x.account}`}</Text> : null}</Text>
          <Text style={[type.footnote, { color: c.text, fontVariant: ['tabular-nums'] }]}>{exact(x.amountMinor)}</Text>
        </View>
      ))}
    </View>
  ) : null;
  const toggleSources = (key: string) => setOpen((was) => (was === key ? null : key));

  if (!d) return <Screen section="home" title="Bills & recurring" back><Loading error={error} /></Screen>;

  // Everything with a date in the next 30 days, soonest first.
  const horizon = new Date(at(d.today).getTime() + 30 * 86_400_000).toISOString().slice(0, 10);
  const soon = [
    ...d.yours.filter((y) => y.next && y.next <= horizon).map((y) => ({ key: `y${y.id}`, name: y.name, date: y.next!, minor: y.amountMinor, inflow: y.direction === 'inflow', category: y.category })),
    ...d.found.filter((f) => f.next >= d.today && f.next <= horizon).map((f) => ({ key: `f${f.key}`, name: f.status === 'suggested' ? `${f.name} (estimate)` : f.name, date: f.next, minor: f.amountMinor, inflow: f.kind === 'income', category: f.category })),
    ...d.cards.filter((x) => !x.paid && x.dueDate <= horizon && (x.statementMinor ?? x.minimumMinor ?? 0) > 0).map((x) => ({ key: `c${x.id}`, name: `${x.name} payment`, date: x.dueDate, minor: x.statementMinor ?? x.minimumMinor ?? 0, inflow: false, category: 'credit card' })),
  ].sort((p, q) => p.date.localeCompare(q.date));
  const o = d.overview;
  const inDays = (date: string) => { const n = Math.round((at(date).getTime() - at(d.today).getTime()) / 86_400_000); return n <= 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`; };

  const row = (key: string, left: React.ReactNode, title: string, detail: string, right: React.ReactNode, last: boolean, onPress?: () => void) => (
    <Pressable key={key} onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderBottomColor: c.border, opacity: pressed ? 0.6 : 1 })}>
      {left}
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { color: c.text }]} numberOfLines={2}>{title}</Text>
        {/* Two lines: the schedule and the next date are the point of the row; never cut them off. */}
        <Text style={[type.footnote, { color: c.textMuted }]} >{detail}</Text>
      </View>
      {right}
    </Pressable>
  );

  return (
    <Screen section="home" title="Bills & recurring" back>
      <View style={{ gap: space.lg }}>
        {o.monthlyMinor ? (
          <Card style={{ paddingVertical: space.lg, gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: space.lg }}>
              <View style={{ flex: 1 }}>
                <Text style={[type.footnote, { color: c.textMuted }]}>Bills and subscriptions</Text>
                <Text style={{ fontFamily: font.bold, fontSize: fs(24), color: c.text, fontVariant: ['tabular-nums'] }}>{money(o.monthlyMinor)}<Text style={[type.footnote, { color: c.textMuted }]}> a month</Text></Text>
                <Text style={[type.footnote, { color: c.textMuted }]}>{money(o.annualMinor)} a year</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[type.footnote, { color: c.textMuted }]}>Subscriptions</Text>
                <Text style={{ fontFamily: font.bold, fontSize: fs(24), color: c.text, fontVariant: ['tabular-nums'] }}>{money(o.subscriptionsMonthlyMinor)}<Text style={[type.footnote, { color: c.textMuted }]}> a month</Text></Text>
                <Text style={[type.footnote, { color: c.textMuted }]}>{money(o.subscriptionsAnnualMinor)} a year</Text>
              </View>
            </View>
            <Text style={[type.footnote, { color: c.textMuted, lineHeight: 18 }]}>
              {[
                o.next30Count ? `${money(o.next30Minor)} due in the next 30 days` : null,
                o.obligationsMonthlyMinor > o.monthlyMinor ? `${money(o.obligationsMonthlyMinor)} a month with debt payments` : null,
                o.newCount ? `${o.newCount} new` : null,
                o.changedCount ? `${o.changedCount} changed price` : null,
                o.estimatedCount ? `${o.estimatedCount} still an estimate` : null,
              ].filter(Boolean).join(' · ')}
            </Text>
          </Card>
        ) : null}
        <Button label="Add a bill or subscription" accent={a.accent} onPress={() => { setEditing(null); setAdding(true); }} />

        {d.hints.length ? (
          <View>
            <SectionHeader title="Looks like a subscription" />
            <Card>
              {d.hints.map((h, i) => (
                <View key={h.key} style={{ paddingVertical: 10, borderBottomWidth: i < d.hints.length - 1 ? StyleSheet.hairlineWidth : 0, borderBottomColor: c.border }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <CategoryIcon name={h.name} size={36} />
                    <View style={{ flex: 1 }}>
                      <Text style={[type.body, { color: c.text }]} numberOfLines={2}>{h.name}</Text>
                      <Text style={[type.footnote, { color: c.textMuted }]}>Charged once so far, {shortDate(h.date)}{h.account ? ` on ${h.account}` : ''}. If it’s monthly, the next one is around {shortDate(h.nextIfMonthly)}.</Text>
                    </View>
                    <Text style={[type.body, { color: c.text, fontVariant: ['tabular-nums'] }]}>{exact(h.amountMinor)}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8, marginLeft: 48 }}>
                    <Pill label="It’s monthly" strong busy={busy(h.name)} onPress={() => void confirm({ name: h.name, amountMinor: h.amountMinor, cadence: 'monthly', next: h.nextIfMonthly, accountId: h.accountId, categoryId: h.categoryId })} />
                    <Pill label="Not a subscription" busy={busy(h.name)} onPress={() => void dismiss(h.name, 'not-recurring')} />
                  </View>
                </View>
              ))}
            </Card>
            <Text style={[type.footnote, { color: c.textMuted, marginTop: 8, paddingHorizontal: 4, lineHeight: 18 }]}>Not counted in anything until you say so.</Text>
          </View>
        ) : null}
        {adding || editing ? <RecurringForm editing={editing} onDone={async () => { setAdding(false); setEditing(null); await after(); }} onCancel={() => { setAdding(false); setEditing(null); }} /> : null}

        <View>
          <SectionHeader title="Due in the next 30 days" />
          <Card>
            {soon.length ? soon.map((s, i) => row(s.key,
              <View style={{ width: 44, alignItems: 'center' }}>
                <Text style={[type.footnote, { fontSize: fs(11), color: c.textMuted }]}>{MON[at(s.date).getUTCMonth()]!.toUpperCase()}</Text>
                <Text style={{ fontFamily: font.bold, fontSize: fs(17), color: c.text }}>{at(s.date).getUTCDate()}</Text>
              </View>,
              s.name, inDays(s.date),
              <Text style={[type.body, { color: s.inflow ? c.positive : c.text, fontVariant: ['tabular-nums'] }]}>{s.inflow ? '+' : ''}{money(s.minor)}</Text>,
              i === soon.length - 1)) : <Text style={[type.footnote, { color: c.textMuted, paddingVertical: 14 }]}>Nothing due in the next 30 days.</Text>}
          </Card>
        </View>

        <View>
          <SectionHeader title="Credit cards" action="Due dates" onAction={() => router.push('/accounts')} />
          <Card>
            {d.cards.length ? d.cards.map((x, i) => row(x.id, <CategoryIcon name="credit card" size={36} />, x.name,
              x.paid ? 'Paid for this statement' : `Due ${shortDate(x.dueDate)}${x.source === 'day' ? ' (from your due day)' : ''}`,
              <Text style={[type.body, { color: x.paid ? c.positive : c.text }]}>{x.paid ? 'Paid' : x.statementMinor ? money(x.statementMinor) : '—'}</Text>,
              i === d.cards.length - 1, () => router.push('/accounts'))) : (
              <Pressable onPress={() => router.push('/accounts')} style={{ paddingVertical: 14 }} accessibilityRole="button">
                <Text style={[type.footnote, { color: c.textMuted }]}>No card due dates yet. Connect your bank or set a due day in Accounts.</Text>
              </Pressable>
            )}
          </Card>
          {d.cards.some((x) => !x.paid) ? <Text style={[type.footnote, { color: c.textMuted, marginTop: 8, paddingHorizontal: 4, lineHeight: 18 }]}>The statement is what’s due now. Anything you’ve bought since goes on next month’s bill, and it’s already taken off what you can spend.</Text> : null}
        </View>

        {d.debts.length ? (
          <View>
            <SectionHeader title="Debts" />
            <Card>
              {d.debts.map((x, i) => row(x.id, <CategoryIcon name="debt" size={36} />, x.name,
                `${money(x.balanceMinor)} left${x.paymentDay ? ` · due ${ofEachMonth(x.paymentDay)}` : ''}`,
                <Text style={[type.body, { color: c.text }]}>{x.minPaymentMinor ? `${money(x.minPaymentMinor)}/mo` : '—'}</Text>, i === d.debts.length - 1))}
            </Card>
          </View>
        ) : null}

        <View>
          <SectionHeader title="Confirmed" />
          <Card>
            {d.yours.length ? d.yours.map((y, i) => row(y.id, <CategoryIcon name={y.category ?? y.name} size={36} />, y.name,
              y.paused ? 'Paused: not counted' : `${scheduleLine(y.cadence, y.next, y.direction === 'inflow', y.dayOfMonth)}${y.next ? ` · next ${shortDate(y.next)}` : ''}${y.account ? ` · ${y.account}` : ''}${y.category ? ` · ${y.category}` : ''}`,
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[type.body, { color: y.direction === 'inflow' ? c.positive : c.text, fontVariant: ['tabular-nums'] }]}>{money(y.amountMinor)}</Text>
                {y.cadence !== 'monthly' ? <Text style={[type.footnote, { color: c.textMuted }]}>{money(y.monthlyMinor)}/mo</Text> : null}
              </View>, i === d.yours.length - 1, () => { setAdding(false); setEditing(y); })) : <Text style={[type.footnote, { color: c.textMuted, paddingVertical: 14 }]}>Nothing yet. Add your pay, rent, phone and subscriptions, or confirm what Pockit found.</Text>}
          </Card>
        </View>

        {d.found.length || d.moves.length ? (
          d.aiCheck && asking !== 'consent' ? (
            <Button label={asking === 'busy' ? 'Asking Claude…' : verdicts ? 'Ask Claude again' : 'Ask Claude what these are'} variant="secondary" loading={asking === 'busy'} onPress={() => void askAi()} />
          ) : asking === 'consent' ? <AiConsentCard onAllowed={() => { setAsking('idle'); void askAi(); }} onDeclined={() => setAsking('idle')} /> : null
        ) : null}
        {d.found.length ? (
          <View>
            <SectionHeader title="Found in your accounts" />
            <Card>
              {d.found.map((f, i) => (
                <View key={f.key} style={{ paddingVertical: 10, borderBottomWidth: i < d.found.length - 1 ? StyleSheet.hairlineWidth : 0, borderBottomColor: c.border }}>
                  <Pressable onPress={() => toggleSources(f.key)} accessibilityRole="button" accessibilityHint="Shows the charges this was found in" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <CategoryIcon name={f.category ?? f.name} size={36} />
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={[type.body, { color: c.text, flexShrink: 1 }]} numberOfLines={2}>{f.name}</Text>
                        {f.status === 'suggested' ? <Tag label="Suggested" /> : f.isNew ? <Tag label="New" /> : null}
                      </View>
                      <Text style={[type.footnote, { color: c.textMuted }]}>
                        {amountLine(f)} · {scheduleLine(f.cadence, f.next, f.kind === 'income')} · next {shortDate(f.next)}
                        {f.accounts.length ? ` · ${f.accounts.join(', then ')}` : ''}
                        {` · seen ${f.times} times`}
                        {f.priceChange ? ` · went ${f.priceChange.toMinor > f.priceChange.fromMinor ? 'up' : 'down'} from ${exact(f.priceChange.fromMinor)} to ${exact(f.priceChange.toMinor)}` : ''}
                      </Text>
                    </View>
                    <Text style={[type.body, { color: f.kind === 'income' ? c.positive : c.text, fontVariant: ['tabular-nums'] }]}>{money(f.monthlyMinor)}/mo</Text>
                  </Pressable>
                  {sources(f)}
                  {aiNote(f.key)}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8, marginLeft: 48 }}>
                    <Pill label="Confirm" strong busy={busy(f.name)} onPress={() => void confirm({ name: f.name, amountMinor: f.amountMinor, cadence: f.cadence, next: f.next, income: f.kind === 'income', accountId: f.accountId, categoryId: f.categoryId })} />
                    {f.kind !== 'income' ? <Pill label="It ended" busy={busy(f.name)} onPress={() => void dismiss(f.name, 'ended')} /> : null}
                    <Pill label="Not recurring" busy={busy(f.name)} onPress={() => void dismiss(f.name, 'not-recurring')} />
                    <Pill label={open === f.key ? 'Hide charges' : 'See charges'} onPress={() => toggleSources(f.key)} />
                  </View>
                </View>
              ))}
            </Card>
            <Text style={[type.footnote, { color: c.textMuted, marginTop: 8, paddingHorizontal: 4, lineHeight: 18 }]}>Suggested ones have only been charged twice: they’re counted as an estimate until you confirm them. Confirm one to make it exact and change its amount or date.</Text>
          </View>
        ) : null}

        {d.moves.length ? (
          <View>
            <SectionHeader title="Transfers and repayments that repeat" />
            <Card>
              {d.moves.map((f, i) => (
                <View key={f.key}>
                  {row(f.key, <CategoryIcon name="transfer" size={36} />, f.name,
                    `${scheduleLine(f.cadence, f.next)} · next ${shortDate(f.next)}${f.account ? ` · from ${f.account}` : ''}`,
                    <Text style={[type.body, { color: c.text, fontVariant: ['tabular-nums'] }]}>{exact(f.amountMinor)}</Text>, i === d.moves.length - 1 && open !== f.key, () => toggleSources(f.key))}
                  {sources(f)}
                  {aiNote(f.key)}
                </View>
              ))}
            </Card>
            <Text style={[type.footnote, { color: c.textMuted, marginTop: 8, paddingHorizontal: 4, lineHeight: 18 }]}>Money moved between your own accounts or onto a debt, so not spending. Tap one to see the charges.</Text>
          </View>
        ) : null}

        {d.notRecurring.length ? (
          <Pressable onPress={() => setShowNo(!showNo)} accessibilityRole="button" style={{ paddingHorizontal: 4 }}>
            <Text style={[type.label, { color: c.textMuted }]}>{showNo ? 'Hide' : 'Show'} {d.notRecurring.length} you said ended or aren’t recurring</Text>
          </Pressable>
        ) : null}
        {showNo ? (
          <Card>
            {d.notRecurring.map((x, i) => row(x.name, <Icon name="xmark" size={14} color={c.textMuted} />, x.name, x.endedOn ? `Ended ${shortDate(x.endedOn)}: back if it’s charged again` : 'Not counted as a bill',
              <Pressable onPress={() => void restore(x.name)} disabled={busy(x.name)} hitSlop={8} accessibilityRole="button" style={{ opacity: busy(x.name) ? 0.4 : 1 }}><Text style={[type.label, { color: a.accent }]}>Undo</Text></Pressable>, i === d.notRecurring.length - 1))}
          </Card>
        ) : null}
        {error ? <Text style={[type.footnote, { color: c.negative }]}>{error}</Text> : null}
      </View>
    </Screen>
  );
}

function Pill({ label, onPress, strong, busy }: { label: string; onPress: () => void; strong?: boolean; busy?: boolean }) {
  const c = useColors();
  const a = useAccent();
  return (
    <Pressable onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityState={{ disabled: Boolean(busy), busy: Boolean(busy) }}
      style={({ pressed }) => ({ paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: strong ? a.soft : c.surface2, opacity: busy ? 0.45 : pressed ? 0.6 : 1 })}>
      <Text style={[type.label, { color: strong ? a.accent : c.text }]}>{label}</Text>
    </Pressable>
  );
}

/** Suggested or new: small, quiet, never colour alone. */
function Tag({ label }: { label: string }) {
  const c = useColors();
  return (
    <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, borderWidth: 1, borderColor: c.border }}>
      <Text style={[type.footnote, { fontSize: fs(11), color: c.textMuted }]}>{label}</Text>
    </View>
  );
}

/**
 * Add or change one recurring line: name, amount, how often, the next date, the
 * category, and money in or out. "Every weekday" is a weekly amount of five days
 * (a $5 breakfast is $25 a week).
 */
function RecurringForm({ editing, onDone, onCancel }: { editing: Yours | null; onDone: () => Promise<void>; onCancel: () => void }) {
  const c = useColors();
  const a = useAccent();
  const [name, setName] = useState(editing?.name ?? '');
  const [amount, setAmount] = useState(editing ? String(editing.amountMinor / 100) : '');
  const [often, setOften] = useState(editing?.cadence ?? 'monthly');
  const [next, setNext] = useState<string | null>(editing?.next ?? null);
  const [inflow, setInflow] = useState(editing?.direction === 'inflow');
  const [category, setCategory] = useState<{ id: string; name: string } | null>(null);
  const [cats, setCats] = useState<{ id: string; name: string; kind: string }[]>([]);
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openCats = async () => {
    if (!cats.length && !PREVIEW) { try { setCats((await api<{ categories: { id: string; name: string; kind: string }[] }>('/api/mobile/transactions')).categories); } catch { /* the list stays empty */ } }
    setPick(true);
  };
  const minor = toMinor(amount);
  const weekdays = often === 'weekdays';

  async function save() {
    setBusy(true); setError(null);
    try {
      if (!PREVIEW) {
        if (editing) {
          await api(`/api/schedules/${editing.id}`, { method: 'PATCH', body: {
            name: name.trim(), amount: String(minor! / 100), ...(category ? { categoryId: category.id } : {}),
            ...(often !== editing.cadence && often !== 'weekdays' ? { cadence: often } : {}),
            ...(next && next !== editing.next ? { nextDate: next } : {}),
          } });
        } else {
          const start = next ?? todayIso();
          await api('/api/schedules', { body: {
            name: weekdays ? `${name.trim()} (weekdays)` : name.trim(), amount: String((weekdays ? minor! * 5 : minor!) / 100),
            cadence: weekdays ? 'weekly' : often, startDate: start, direction: inflow ? 'inflow' : 'outflow',
            ...(category ? { categoryId: category.id } : {}), ...(often === 'monthly' ? { dayOfMonth: Number(start.slice(8)) } : {}),
          } });
        }
      }
      await onDone();
    } catch (e) { setError(e instanceof Error ? e.message : 'That couldn’t be saved.'); }
    finally { setBusy(false); }
  }
  async function pause(paused: boolean) {
    if (!editing) return;
    setBusy(true);
    try { if (!PREVIEW) await api(`/api/schedules/${editing.id}`, { method: 'PATCH', body: { status: paused ? 'paused' : 'active' } }); await onDone(); }
    catch (e) { setError(e instanceof Error ? e.message : 'That couldn’t be saved.'); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!editing) return;
    setBusy(true);
    try { if (!PREVIEW) await api(`/api/schedules/${editing.id}`, { method: 'DELETE' }); await onDone(); }
    catch (e) { setError(e instanceof Error ? e.message : 'That couldn’t be removed.'); }
    finally { setBusy(false); }
  }

  return (
    <Card style={{ paddingVertical: space.lg, gap: space.md }}>
      <Text style={[type.headline, { color: c.text }]}>{editing ? `Change ${editing.name}` : 'New bill or subscription'}</Text>
      {!editing ? (
        <ChipRow>
          <Chip label="Money out" selected={!inflow} onPress={() => setInflow(false)} />
          <Chip label="Money in" selected={inflow} onPress={() => setInflow(true)} />
        </ChipRow>
      ) : null}
      <Field label="Name" value={name} onChangeText={setName} placeholder={inflow ? 'Pay' : 'Spotify, rent, breakfast…'} />
      <Field label={weekdays ? 'About how much each day' : 'Amount'} prefix="$" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder={weekdays ? '5' : '11.99'} />
      <ChipRow>{OFTEN.filter((o) => !editing || o.value !== 'weekdays').map((o) => <Chip key={o.value} label={o.label} selected={often === o.value} onPress={() => setOften(o.value)} />)}</ChipRow>
      {weekdays && minor ? <Text style={[type.footnote, { color: c.textMuted }]}>{money(minor * 5)} a week, about {money(Math.round((minor * 5 * 52) / 12))} a month.</Text> : null}
      <DatePicker label={weekdays ? 'Starting' : 'Next one'} value={next} onChange={setNext} />
      <Pressable onPress={() => void openCats()} accessibilityRole="button"
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: c.border }}>
        <CategoryIcon name={category?.name ?? editing?.category ?? null} size={26} />
        <Text style={[type.body, { color: category || editing?.category ? c.text : c.textSubtle, flex: 1 }]}>{category?.name ?? editing?.category ?? 'Category (optional)'}</Text>
        <Icon name="chevron.right" size={12} color={c.textSubtle} />
      </Pressable>
      <FormError message={error} />
      <Button label={editing ? 'Save' : 'Add'} accent={a.accent} loading={busy} disabled={!name.trim() || !minor || (!editing && !next)} onPress={save} />
      {editing ? <Button label={editing.paused ? 'Resume' : 'Pause (stop counting it)'} variant="secondary" accent={a.accent} onPress={() => void pause(!editing.paused)} /> : null}
      {editing ? <Button label="Remove" variant="plain" accent={c.negative} onPress={remove} /> : null}
      <Button label="Cancel" variant="plain" accent={a.accent} onPress={onCancel} />
      <PickerSheet open={pick} title="Category" value={category?.id ?? null} onClose={() => setPick(false)}
        onPick={(v) => setCategory(cats.find((x) => x.id === v) ?? null)}
        options={cats.filter((x) => x.kind === (inflow ? 'income' : 'expense')).map((x) => ({ value: x.id, label: x.name, left: <CategoryIcon name={x.name} size={28} /> }))} />
    </Card>
  );
}
