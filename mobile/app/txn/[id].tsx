import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text } from '@/components/Text';
import { DatePicker } from '@/components/DatePicker';
import { PickerSheet } from '@/components/PickerSheet';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Card, formatMoney, friendlyDate, Loading, Row, Screen, SectionHeader, useAccent } from '@/components/ui';
import { Button, Chip, ChipRow, Field, FormError } from '@/components/form';
import { SplitEditor, emptySplit, splitBody, type SplitChoice } from '@/components/SplitEditor';
import { api } from '@/lib/api';
import { PREVIEW } from '@/lib/session';
import { useSummary } from '@/lib/summary';
import { previewTransactions } from '@/data/preview';
import { space, type, useColors } from '@/theme/tokens';

export interface Share {
  id: string; transactionId: string; kind: 'split' | 'covered'; people: number | null; even: boolean; expectBack: boolean;
  withWhom: string | null; label: string; totalMinor: number; mineMinor: number; othersMinor: number; eachMinor: number | null;
  repaidMinor: number; owedMinor: number; settled: boolean; purchase: { name: string; date: string };
  repayments: { id: string; amountMinor: number; receivedOn: string; transactionId: string | null }[];
}

interface Detail {
  id: string; name: string; date: string; type: string; amountMinor: number;
  category: { id: string; name: string } | null; account: string | null; notes: string | null;
  fromBank: boolean; canSplit: boolean; share: Share | null;
  isRecurring?: boolean; needsReview?: boolean; excluded?: boolean;
  parts?: { categoryId: string | null; category: string | null; amountMinor: number }[];
  categories: { id: string; name: string; slug?: string }[];
}

function previewDetail(id: string): Detail | null {
  const t = previewTransactions.transactions.find((x) => x.id === id);
  if (!t) return null;
  const cats = previewTransactions.categories.filter((c) => c.kind === (t.amountMinor > 0 ? 'income' : 'expense'));
  return {
    id: t.id, name: t.name, date: t.date, type: t.amountMinor > 0 ? 'income' : 'expense', amountMinor: t.amountMinor,
    category: cats.find((c) => c.name === t.category) ?? null, account: 'Chequing', notes: null, fromBank: false,
    canSplit: t.amountMinor < 0, share: null, categories: cats,
  };
}

const toChoice = (s: Share): SplitChoice => ({
  kind: s.kind, people: s.people ?? 2, mine: s.even || s.kind === 'covered' ? '' : (s.mineMinor / 100).toFixed(2),
  expectBack: s.expectBack, withWhom: s.withWhom ?? '',
});

/**
 * One transaction: what it was, its category, and Split expense, which turns a
 * purchase into your share plus what's owed back to you.
 */
export default function Transaction() {
  const { id, split: splitFirst } = useLocalSearchParams<{ id: string; split?: string }>();
  const c = useColors();
  const accent = c.section.spending;
  const { refresh } = useSummary();
  const [d, setD] = useState<Detail | null>(PREVIEW ? previewDetail(String(id)) : null);
  const [error, setError] = useState<string | null>(null);
  const [on, setOn] = useState(false);
  const [choice, setChoice] = useState<SplitChoice>(emptySplit);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [catNote, setCatNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (PREVIEW) return;
    try {
      const next = await api<Detail>(`/api/mobile/transactions/${id}`);
      setD(next);
      // Came here to split it: start with splitting turned on.
      setOn(Boolean(next.share) || (splitFirst === '1' && next.canSplit));
      if (next.share) setChoice(toChoice(next.share));
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'That transaction couldn’t be loaded.'); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  if (!d) return <Screen section="spending" title="Transaction" back><Loading error={error} /></Screen>;

  const dirty = d.share ? !on || JSON.stringify(splitBody(choice)) !== JSON.stringify(splitBody(toChoice(d.share))) : on;

  async function saveSplit() {
    setBusy(true); setError(null); setSaved(null);
    try {
      if (!PREVIEW) {
        if (on) {
          const r = await api<{ share: Share }>(`/api/mobile/transactions/${d!.id}/share`, { method: 'PUT', body: splitBody(choice) });
          setD({ ...d!, share: r.share });
        } else {
          await api(`/api/mobile/transactions/${d!.id}/share`, { method: 'DELETE' });
          setD({ ...d!, share: null });
        }
        await refresh();
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSaved(on ? 'Saved. Only your share counts in your budget now.' : 'Not split any more.');
    } catch (e) { setError(e instanceof Error ? e.message : 'That couldn’t be saved.'); }
    finally { setBusy(false); }
  }

  async function setCategory(categoryId: string) {
    const prev = d!.category;
    const next = d!.categories.find((x) => x.id === categoryId) ?? null;
    setD({ ...d!, category: next });
    void Haptics.selectionAsync();
    if (PREVIEW) return;
    try {
      const r = await api<{ alsoChanged?: number }>(`/api/transactions/${d!.id}`, { method: 'PATCH', body: { categoryId, rememberCategory: true } });
      const n = r.alsoChanged ?? 0;
      setCatNote(`Got it. ${d!.name} will go in ${next?.name ?? 'this category'} from now on${n ? `, and ${n} earlier purchase${n === 1 ? '' : 's'} moved too` : ''}.`);
      await refresh();
    } catch (e) { setD({ ...d!, category: prev }); setError(e instanceof Error ? e.message : 'That category couldn’t be saved.'); }
  }

  async function remove() {
    const go = async () => {
      try {
        if (!PREVIEW) { await api(`/api/transactions/${d!.id}`, { method: 'DELETE' }); await refresh(); }
        router.back();
      } catch (e) { setError(e instanceof Error ? e.message : 'That couldn’t be deleted.'); }
    };
    if (Platform.OS === 'web') { if (globalThis.confirm?.('Delete this transaction?')) await go(); return; }
    Alert.alert('Delete this transaction?', 'It comes out of your spending and balances.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void go() },
    ]);
  }

  const incoming = d.amountMinor > 0;
  const splitSection = d.canSplit ? (
          <>
            <SectionHeader title="Split with people" />
            <Card>
              <SplitEditor totalMinor={d.amountMinor} on={on} onToggle={(v) => { setOn(v); setSaved(null); }} value={choice} onChange={(v) => { setChoice(v); setSaved(null); }} accent={accent} />
            </Card>
            {saved ? <Text style={[type.footnote, { color: c.positive, marginTop: space.sm }]}>{saved}</Text> : null}
            <FormError message={error} />
            {dirty ? <View style={{ marginTop: space.md }}><Button label={on ? 'Save split' : 'Remove split'} accent={accent.accent} loading={busy} onPress={saveSplit} /></View> : null}
          </>
        ) : <FormError message={error} />;
  return (
    <Screen section="spending" title="Transaction" back>
      <Text style={[type.largeTitle, { color: incoming ? c.positive : c.text }]}>{formatMoney(d.amountMinor, { signed: incoming })}</Text>
      <Text style={[type.headline, { color: c.text, marginTop: 4 }]}>{d.name}</Text>
      <Text style={[type.footnote, { color: c.textMuted, marginTop: 2 }]}>
        {friendlyDate(d.date, new Date().toISOString().slice(0, 10))}{d.account ? ` · ${d.account}` : ''}{d.fromBank ? ' · from your bank' : ''}
      </Text>
      {d.share ? (
        <Text style={[type.subhead, { color: accent.accent, marginTop: space.sm }]}>
          {d.share.label} · yours {formatMoney(d.share.mineMinor)}{d.share.owedMinor ? ` · ${formatMoney(d.share.owedMinor)} owed to you` : ''}
        </Text>
      ) : null}

      {splitFirst === '1' ? splitSection : null}

      {d.categories.length ? (
        <>
          <SectionHeader title="Category" />
          {/* Just the current one until you want to change it: a long list of chips buries the split. */}
          <Card>
            <Row icon="" title={d.category?.name ?? 'Uncategorised'} value={picking ? 'Done' : 'Change'} valueColor={accent.accent} last onPress={() => setPicking(!picking)} />
          </Card>
          {catNote && !picking ? <Text style={[type.footnote, { color: c.positive, marginTop: space.sm, lineHeight: 20 }]}>{catNote}</Text> : null}
          {picking ? (
            <View style={{ marginTop: space.md }}>
              <ChipRow>
                {d.categories.map((cat) => (
                  <Chip key={cat.id} section="spending" label={cat.name} selected={d.category?.id === cat.id} onPress={() => { void setCategory(cat.id); setPicking(false); }} />
                ))}
              </ChipRow>
            </View>
          ) : null}
        </>
      ) : null}

      {d.categories.length && (d.type === 'expense' || d.type === 'income') ? <CategorySplit d={d} onSaved={load} /> : null}

      {splitFirst === '1' ? null : splitSection}

      {d.share && d.share.expectBack ? (
        <>
          <SectionHeader title="Paid back" action={d.share.owedMinor ? 'Record' : undefined} onAction={() => router.push('/owed')} />
          <Card>
            {d.share.repayments.length ? d.share.repayments.map((r, i) => (
              <Row key={r.id} icon="" title={r.transactionId ? 'Deposit' : 'Paid back'} detail={friendlyDate(r.receivedOn, new Date().toISOString().slice(0, 10))}
                value={formatMoney(r.amountMinor)} valueColor={c.positive} last={i === d.share!.repayments.length - 1 && !d.share!.owedMinor} />
            )) : null}
            {d.share.owedMinor ? (
              <Row icon="" title="Still owed to you" value={formatMoney(d.share.owedMinor)} valueColor={accent.accent} last onPress={() => router.push('/owed')} />
            ) : null}
          </Card>
        </>
      ) : null}

      <Manage d={d} onChange={(patch) => setD({ ...d, ...patch })} />

      {!d.fromBank ? (
        <Pressable onPress={() => void remove()} accessibilityRole="button" style={{ marginTop: space.xxl, alignSelf: 'center' }} hitSlop={8}>
          <Text style={[type.subhead, { color: c.negative }]}>Delete transaction</Text>
        </Pressable>
      ) : (
        <Text style={[type.footnote, { color: c.textMuted, marginTop: space.xxl, textAlign: 'center' }]}>From your bank, so it can’t be deleted. Leave it out of budgets instead.</Text>
      )}
    </Screen>
  );
}

/**
 * Details and options for one transaction. Only what the app really supports:
 * name, date and amount (amount only for ones you added), a note, "repeats",
 * "leave out of budgets" (kept as a transfer), and a flag for a second look.
 */
function Manage({ d, onChange }: { d: Detail; onChange: (patch: Partial<Detail>) => void }) {
  const c = useColors();
  const a = c.section.home;
  const { refresh } = useSummary();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(d.name);
  const [date, setDate] = useState<string | null>(d.date);
  const [amount, setAmount] = useState((Math.abs(d.amountMinor) / 100).toFixed(2));
  const [notes, setNotes] = useState(d.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  // One answer at a time: the switch shows the new state at once and ignores taps
  // until it's saved (a second tap used to send the answer twice).
  const savingRepeat = useRef(false);
  const [repeatBusy, setRepeatBusy] = useState(false);
  async function once(run: () => Promise<void>) {
    if (savingRepeat.current) return;
    savingRepeat.current = true; setRepeatBusy(true);
    try { await run(); } finally { savingRepeat.current = false; setRepeatBusy(false); }
  }

  /** "This repeats": a bill from now on, every time a purchase by this name comes in. */
  const startRecurring = (cadence: string) => once(async () => {
    const days = cadence === 'weekly' ? 7 : cadence === 'biweekly' ? 14 : 0;
    const next = new Date(`${d.date}T12:00:00Z`);
    if (days) next.setUTCDate(next.getUTCDate() + days); else if (cadence === 'annual') next.setUTCFullYear(next.getUTCFullYear() + 1); else next.setUTCMonth(next.getUTCMonth() + 1);
    const start = next.toISOString().slice(0, 10);
    onChange({ isRecurring: true });
    void Haptics.selectionAsync();
    if (PREVIEW) return;
    try {
      await Promise.all([
        api(`/api/transactions/${d.id}`, { method: 'PATCH', body: { isRecurring: true } }),
        api('/api/mobile/recurring', { body: { action: 'restore', name: d.name } }),
      ]);
      await api('/api/schedules', { body: {
        name: d.name, amount: String(Math.abs(d.amountMinor) / 100), cadence, startDate: start, direction: d.amountMinor > 0 ? 'inflow' : 'outflow',
        ...(d.category ? { categoryId: d.category.id } : {}), ...(cadence === 'monthly' ? { dayOfMonth: Number(start.slice(8)) } : {}),
      } });
      setNote(`${d.name} is now a bill, next on ${start}.`);
      void refresh();
    } catch (e) { onChange({ isRecurring: false }); setError(e instanceof Error ? e.message : 'That couldn’t be saved.'); }
  });
  /** "Not a bill": anything by this name stays out of recurring from now on. */
  const stopRecurring = () => once(async () => {
    onChange({ isRecurring: false });
    void Haptics.selectionAsync();
    if (PREVIEW) return;
    try {
      await Promise.all([
        api(`/api/transactions/${d.id}`, { method: 'PATCH', body: { isRecurring: false } }),
        api('/api/mobile/recurring', { body: { action: 'not-recurring', name: d.name } }),
      ]);
      setNote(`${d.name} won’t be counted as a bill.`);
      void refresh();
    } catch (e) { onChange({ isRecurring: true }); setError(e instanceof Error ? e.message : 'That couldn’t be saved.'); }
  });

  async function patch(body: Record<string, unknown>, local: Partial<Detail>) {
    setError(null);
    const before = { ...d };
    onChange(local);
    void Haptics.selectionAsync();
    if (PREVIEW) return;
    try { await api(`/api/transactions/${d.id}`, { method: 'PATCH', body }); await refresh(); }
    catch (e) { onChange(before); setError(e instanceof Error ? e.message : 'That couldn’t be saved.'); }
  }

  async function saveDetails() {
    setBusy(true);
    const body: Record<string, unknown> = { description: name.trim(), postedDate: date, notes: notes.trim() || null };
    if (!d.fromBank) body.amount = amount;
    await patch(body, { name: name.trim(), date: date ?? d.date, notes: notes.trim() || null, ...(!d.fromBank ? { amountMinor: Math.round(Number(amount) * 100) * (d.amountMinor < 0 ? -1 : 1) } : {}) });
    setBusy(false); setEditing(false);
  }

  const toggle = (label: string, detail: string, value: boolean, set: (v: boolean) => void, disabled = false) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border }}>
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { color: c.text }]}>{label}</Text>
        <Text style={[type.footnote, { color: c.textMuted }]}>{detail}</Text>
      </View>
      <Switch value={value} onValueChange={set} disabled={disabled} trackColor={{ true: a.accent, false: c.surface2 }} thumbColor="#ffffff" {...({ activeThumbColor: '#ffffff' } as object)} accessibilityLabel={label} />
    </View>
  );

  return (
    <>
      <SectionHeader title="Details" action={editing ? 'Cancel' : 'Edit'} onAction={() => setEditing(!editing)} />
      {editing ? (
        <Card style={{ paddingVertical: space.lg, gap: space.md }}>
          <Field label="Name" value={name} onChangeText={setName} />
          {!d.fromBank ? <Field label="Amount" prefix="$" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" /> : null}
          <DatePicker label="Date" value={date} onChange={setDate} />
          <Field label="Note" value={notes} onChangeText={setNotes} placeholder="Anything to remember" />
          <Button label="Save" accent={a.accent} loading={busy} disabled={!name.trim() || !date} onPress={saveDetails} />
        </Card>
      ) : (
        <Card>
          <Row icon="" title="Note" detail={d.notes ?? 'None'} value="›" valueColor={c.textSubtle} last onPress={() => setEditing(true)} />
        </Card>
      )}

      {d.amountMinor > 0 && d.type !== 'debt_payment' ? <MoneyKind d={d} onPick={(body, local) => void patch(body, local)} /> : null}

      <SectionHeader title="Options" />
      <Card>
        {toggle('Repeats', d.isRecurring ? 'Counted as a bill in your plan' : 'A bill or subscription that comes back', Boolean(d.isRecurring), (v) => { if (repeatBusy) return; if (v) setAsking(true); else void stopRecurring(); }, repeatBusy)}
        {toggle('Leave out of budgets', 'Not counted as spending or income', Boolean(d.excluded), (v) => void patch({ type: v ? 'transfer' : d.amountMinor > 0 ? 'income' : 'expense' }, { excluded: v }))}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={[type.body, { color: c.text }]}>{d.needsReview ? 'Flagged' : 'Something wrong?'}</Text>
            <Text style={[type.footnote, { color: c.textMuted }]}>{d.needsReview ? 'Marked for a second look' : 'Flag it to check later'}</Text>
          </View>
          <Pressable onPress={() => void patch({ needsReview: !d.needsReview }, { needsReview: !d.needsReview })} accessibilityRole="button"
            style={{ paddingHorizontal: 14, minHeight: 36, paddingVertical: 4, borderRadius: 18, justifyContent: 'center', backgroundColor: d.needsReview ? c.surface2 : a.soft }}>
            <Text style={[type.label, { color: d.needsReview ? c.text : a.accent }]}>{d.needsReview ? 'Clear flag' : 'Flag'}</Text>
          </Pressable>
        </View>
      </Card>
      {note ? <Text style={[type.footnote, { color: c.positive, marginTop: space.sm, lineHeight: 18 }]}>{note}</Text> : null}
      <FormError message={error} />
      <PickerSheet open={asking} title="How often?" value={null} onClose={() => setAsking(false)} onPick={(v) => void startRecurring(v)}
        options={[{ value: 'monthly', label: 'Monthly' }, { value: 'biweekly', label: 'Every 2 weeks' }, { value: 'weekly', label: 'Weekly' }, { value: 'annual', label: 'Yearly' }]} />
    </>
  );
}

/**
 * One purchase across several categories ($120 at Costco: $90 Groceries, $30
 * Household). The parts must add up to the total; what's left shows as you type.
 */
function CategorySplit({ d, onSaved }: { d: Detail; onSaved: () => Promise<void> }) {
  const c = useColors();
  const a = c.section.home;
  const { refresh } = useSummary();
  const total = Math.abs(d.amountMinor);
  const start = d.parts?.length ? d.parts.map((p) => ({ categoryId: p.categoryId, amount: (p.amountMinor / 100).toFixed(2) }))
    : [{ categoryId: d.category?.id ?? null, amount: (total / 100).toFixed(2) }, { categoryId: null as string | null, amount: '' }];
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState(start);
  const [picking, setPicking] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sum = lines.reduce((t, l) => t + (Math.round(Number(l.amount || 0) * 100) || 0), 0);
  const left = total - sum;
  const name = (id: string | null) => d.categories.find((x) => x.id === id)?.name ?? 'Pick a category';

  async function save() {
    setBusy(true); setError(null);
    try {
      if (!PREVIEW) {
        await api(`/api/mobile/transactions/${d.id}/categories`, { method: 'PUT', body: { lines: lines.filter((l) => Number(l.amount) > 0).map((l) => ({ categoryId: l.categoryId, amount: Number(l.amount) })) } });
        await Promise.all([onSaved(), refresh()]);
      }
      setOpen(false);
    } catch (e) { setError(e instanceof Error ? e.message : 'That couldn’t be saved.'); }
    finally { setBusy(false); }
  }
  async function undo() {
    setBusy(true);
    try { if (!PREVIEW) { await api(`/api/mobile/transactions/${d.id}/categories`, { method: 'DELETE' }); await Promise.all([onSaved(), refresh()]); } setLines(start); }
    finally { setBusy(false); }
  }

  if (!open) {
    return d.parts?.length ? (
      <>
        <SectionHeader title="Split by category" action="Change" onAction={() => setOpen(true)} />
        <Card>
          {d.parts.map((p, i) => <Row key={i} icon="" title={p.category ?? 'Uncategorised'} value={formatMoney(p.amountMinor)} last={i === d.parts!.length - 1} />)}
        </Card>
        <Pressable onPress={() => void undo()} style={{ marginTop: 8 }} accessibilityRole="button"><Text style={[type.footnote, { color: a.accent }]}>Back to one category</Text></Pressable>
      </>
    ) : (
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" style={{ marginTop: space.md }}>
        <Text style={[type.label, { color: a.accent }]}>Split across categories</Text>
      </Pressable>
    );
  }
  return (
    <>
      <SectionHeader title="Split by category" />
      <Card style={{ paddingVertical: space.md, gap: 10 }}>
        {lines.map((l, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pressable onPress={() => setPicking(i)} accessibilityRole="button" style={{ flex: 1, minHeight: 44, paddingVertical: 4, borderRadius: 12, borderWidth: 1, borderColor: c.border, justifyContent: 'center', paddingHorizontal: 12 }}>
              <Text style={[type.body, { color: l.categoryId ? c.text : c.textSubtle }]}>{name(l.categoryId)}</Text>
            </Pressable>
            <View style={{ width: 110 }}><Field label="" prefix="$" value={l.amount} onChangeText={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: v } : x)))} keyboardType="decimal-pad" placeholder="0.00" /></View>
            {lines.length > 2 ? <Pressable onPress={() => setLines(lines.filter((_, j) => j !== i))} hitSlop={8} accessibilityLabel="Remove this part"><Text style={[type.body, { color: c.textMuted }]}>✕</Text></Pressable> : null}
          </View>
        ))}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Pressable onPress={() => setLines([...lines, { categoryId: null, amount: left > 0 ? (left / 100).toFixed(2) : '' }])} accessibilityRole="button" disabled={lines.length >= 10}>
            <Text style={[type.label, { color: a.accent }]}>+ Add a part</Text>
          </Pressable>
          <Text style={[type.footnote, { color: left === 0 ? c.positive : c.negative }]}>{left === 0 ? 'Adds up' : left > 0 ? `${formatMoney(left)} left` : `${formatMoney(-left)} too much`}</Text>
        </View>
        <FormError message={error} />
        <Button label="Save split" accent={a.accent} loading={busy} disabled={left !== 0 || lines.some((l) => !l.categoryId || !(Number(l.amount) > 0))} onPress={save} />
        <Button label="Cancel" variant="plain" accent={a.accent} onPress={() => { setOpen(false); setLines(start); }} />
      </Card>
      <PickerSheet open={picking !== null} title="Category" value={picking !== null ? lines[picking]?.categoryId ?? null : null} onClose={() => setPicking(null)}
        onPick={(v) => setLines(lines.map((x, j) => (j === picking ? { ...x, categoryId: v } : x)))}
        options={d.categories.map((x) => ({ value: x.id, label: x.name }))} />
    </>
  );
}

/**
 * Money coming in, said plainly: pay, extra income, a refund, or a move from
 * another of your accounts. It decides how Pockit counts it: pay matches your
 * payday, extra income is counted once, refunds aren't income, and moves between
 * your own accounts aren't counted at all.
 */
function MoneyKind({ d, onPick }: { d: Detail; onPick: (body: Record<string, unknown>, local: Partial<Detail>) => void }) {
  const c = useColors();
  const a = useAccent();
  const salary = d.categories.find((x) => x.slug === 'salary');
  const other = d.categories.find((x) => x.slug === 'other-income');
  const current = d.type === 'refund' ? 'refund' : d.type === 'transfer' ? 'move' : d.category?.id && d.category.id === salary?.id ? 'pay' : d.type === 'income' && d.category?.id === other?.id ? 'extra' : d.type === 'income' ? 'income' : null;
  const options: { key: string; label: string; detail: string; body: Record<string, unknown>; local: Partial<Detail> }[] = [
    { key: 'pay', label: 'Pay', detail: 'Your regular paycheque. Matches your payday so it isn’t counted twice.', body: { type: 'income', categoryId: salary?.id ?? null }, local: { type: 'income', category: salary ? { id: salary.id, name: salary.name } : null } },
    { key: 'extra', label: 'Extra income', detail: 'A bonus, a gift, an e-Transfer from someone. Counted once, this month.', body: { type: 'income', categoryId: other?.id ?? null }, local: { type: 'income', category: other ? { id: other.id, name: other.name } : null } },
    { key: 'refund', label: 'A refund', detail: 'Money back on something you bought. Not counted as income.', body: { type: 'refund' }, local: { type: 'refund' } },
    { key: 'move', label: 'From my own account', detail: 'Moving money between your accounts. Not income at all.', body: { type: 'transfer' }, local: { type: 'transfer', excluded: true } },
  ];
  return (
    <>
      <SectionHeader title="What is this money?" />
      <Card>
        {options.map((o, i) => {
          const on = current === o.key;
          return (
            <Pressable key={o.key} onPress={() => { if (!on) onPick(o.body, o.local); }} accessibilityRole="radio" accessibilityState={{ checked: on }}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 12, borderBottomWidth: i < options.length - 1 ? 0.5 : 0, borderBottomColor: c.border, opacity: pressed ? 0.7 : 1 })}>
              <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? a.accent : c.border, alignItems: 'center', justifyContent: 'center' }}>
                {on ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: a.accent }} /> : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[type.body, { color: c.text }]}>{o.label}</Text>
                <Text style={[type.footnote, { color: c.textMuted, lineHeight: 18 }]}>{o.detail}</Text>
              </View>
            </Pressable>
          );
        })}
      </Card>
    </>
  );
}
