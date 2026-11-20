import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Switch, TextInput, View, Platform } from 'react-native';
import { Text } from '@/components/Text';
import { router, useFocusEffect } from 'expo-router';
import { Card, formatMoney, friendlyDate, useAccent } from '@/components/ui';
import { CategoryIcon } from '@/components/CategoryIcon';
import { Icon } from '@/components/Icon';
import { PickerSheet } from '@/components/PickerSheet';
import { DatePicker, todayIso } from '@/components/DatePicker';
import { api } from '@/lib/api';
import { PREVIEW } from '@/lib/session';
import { previewTransactions } from '@/data/preview';
import { font, space, type, useColors, fs } from '@/theme/tokens';

interface Txn {
  id: string; name: string; date: string; amountMinor: number; category: string | null; categoryId?: string | null;
  account?: string | null; accountId?: string; excluded?: boolean;
  split: { label: string; mineMinor: number; owedMinor: number } | null;
  /** In a category view: how much of it counts toward that category. */
  inCategoryMinor?: number | null;
}
interface ListResponse {
  transactions: Txn[]; totals: { outMinor: number; inMinor: number; categoryMinor?: number | null }; scope?: string[] | null;
  categories: { id: string; name: string; kind: string }[]; accounts: { id: string; name: string }[]; aiCategorize?: boolean;
}

type Range = 'month' | '30' | '90' | 'year' | 'custom';
const RANGES: { value: Range; label: string }[] = [
  { value: 'month', label: 'This month' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 3 months' },
  { value: 'year', label: 'This year' }, { value: 'custom', label: 'Pick dates' },
];
const SORTS = [{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }, { value: 'largest', label: 'Largest first' }, { value: 'smallest', label: 'Smallest first' }];
const minusDays = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

function rangeDates(r: Range, from: string | null, to: string | null): { from: string; to: string } {
  const today = todayIso();
  if (r === 'custom' && from && to) return { from, to };
  if (r === '30') return { from: minusDays(30), to: today };
  if (r === '90') return { from: minusDays(90), to: today };
  if (r === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: today };
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

/**
 * Activity: every transaction, searchable, filterable by date, category and
 * account, sortable, grouped by day. Tap one to change its category, edit it,
 * split it, leave it out of budgets, or flag it.
 */
export function Activity({ initialCategory, initialAccount, initialFrom, initialTo }: { initialCategory?: { id: string; name: string } | null; initialAccount?: { id: string; name: string } | null; initialFrom?: string | null; initialTo?: string | null }) {
  const c = useColors();
  const a = useAccent();
  const [q, setQ] = useState('');
  // Opened from a budget: its own dates. A budget that runs on the calendar month is
  // just "This month"; one that resets on payday starts on payday. Never past today,
  // as spending only counts what has happened.
  const today = todayIso();
  const startsMonth = initialFrom === `${today.slice(0, 7)}-01` && (!initialTo || initialTo >= today);
  const [range, setRange] = useState<Range>(initialFrom && !startsMonth ? 'custom' : 'month');
  const [from, setFrom] = useState<string | null>(initialFrom && !startsMonth ? initialFrom : null);
  const [to, setTo] = useState<string | null>(initialFrom && !startsMonth ? (initialTo && initialTo < today ? initialTo : today) : null);
  const [category, setCategory] = useState<{ id: string; name: string } | null>(initialCategory ?? null);
  const [account, setAccount] = useState<{ id: string; name: string } | null>(initialAccount ?? null);
  const [sort, setSort] = useState('newest');
  const [excluded, setExcluded] = useState(false);
  const [sheet, setSheet] = useState<null | 'range' | 'category' | 'account' | 'sort'>(null);
  const [data, setData] = useState<ListResponse | null>(PREVIEW ? previewTransactions as unknown as ListResponse : null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (initialCategory) setCategory(initialCategory); }, [initialCategory]);

  const dates = rangeDates(range, from, to);
  const query = useMemo(() => {
    const p = new URLSearchParams({ from: dates.from, to: dates.to, sort });
    if (q.trim()) p.set('q', q.trim());
    if (category) p.set('category', category.id);
    if (account) p.set('account', account.id);
    if (excluded) p.set('excluded', '1');
    return p.toString();
  }, [dates.from, dates.to, sort, q, category, account, excluded]);

  const load = useCallback(async () => {
    if (PREVIEW) return;
    try { setData(await api<ListResponse>(`/api/mobile/transactions?${query}`)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t load your activity.'); }
  }, [query]);
  // Typing waits a moment before asking the server; filters apply at once.
  useEffect(() => { const t = setTimeout(() => void load(), q ? 300 : 0); return () => clearTimeout(t); }, [load, q]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const list = PREVIEW && data ? data.transactions.filter((t) => !q || t.name.toLowerCase().includes(q.toLowerCase())) : data?.transactions ?? [];
  const groups = useMemo(() => {
    const out: { date: string; items: Txn[] }[] = [];
    for (const t of list) {
      const last = out[out.length - 1];
      if (sort.startsWith('newest') || sort === 'oldest') {
        if (last && last.date === t.date) last.items.push(t); else out.push({ date: t.date, items: [t] });
      } else { if (last) last.items.push(t); else out.push({ date: '', items: [t] }); }
    }
    return out;
  }, [list, sort]);

  const chip = (label: string, on: boolean, onPress: () => void, clear?: () => void) => (
    <Pressable onPress={onPress} accessibilityRole="button"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingVertical: 4, paddingHorizontal: 12, borderRadius: 18, backgroundColor: on ? a.soft : c.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: on ? a.soft : c.border }}>
      <Text style={[type.label, { color: on ? a.accent : c.text }]}>{label}</Text>
      {on && clear ? <Pressable onPress={clear} hitSlop={8} accessibilityLabel={`Clear ${label}`}><Icon name="xmark" size={12} color={a.accent} /></Pressable> : <Icon name="chevron.right" size={10} color={c.textMuted} />}
    </Pressable>
  );
  const rangeLabel = range === 'custom' && from && to ? `${from.slice(5)} – ${to.slice(5)}` : RANGES.find((r) => r.value === range)!.label;
  const cats = (data?.categories ?? []).filter((x) => x.kind === 'expense' || x.kind === 'income');

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, paddingVertical: 4, paddingHorizontal: 14, borderRadius: 14, backgroundColor: c.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
        <Icon name="magnifyingglass" size={16} color={c.textMuted} />
        <TextInput value={q} onChangeText={setQ} placeholder="Search purchases" placeholderTextColor={c.textSubtle} accessibilityLabel="Search purchases" returnKeyType="search"
          style={{ flex: 1, fontFamily: font.regular, fontSize: fs(16), color: c.text, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : {}) }} />
        {q ? <Pressable onPress={() => setQ('')} hitSlop={8} accessibilityLabel="Clear search"><Icon name="xmark" size={14} color={c.textMuted} /></Pressable> : null}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {chip(rangeLabel, range !== 'month', () => setSheet('range'), () => setRange('month'))}
        {chip(category?.name ?? 'Category', Boolean(category), () => setSheet('category'), () => setCategory(null))}
        {chip(account?.name ?? 'Account', Boolean(account), () => setSheet('account'), () => setAccount(null))}
        {chip(SORTS.find((s) => s.value === sort)!.label, sort !== 'newest', () => setSheet('sort'), () => setSort('newest'))}
      </View>

      {range === 'custom' ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><DatePicker label="From" value={from} onChange={setFrom} max={to ?? todayIso()} /></View>
          <View style={{ flex: 1 }}><DatePicker label="To" value={to} onChange={setTo} min={from ?? undefined} max={todayIso()} /></View>
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={[type.footnote, { color: c.textMuted, flex: 1 }]}>
          {!data ? ' ' : category && data.totals.categoryMinor != null
            // The same figure the category shows in Spending and budgets, for these dates.
            ? `${list.length} · ${formatMoney(data.totals.categoryMinor)} spent in ${category.name}`
            : `${list.length} · ${formatMoney(data.totals.outMinor, { cents: false })} out · ${formatMoney(data.totals.inMinor, { cents: false })} in`}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={[type.footnote, { color: c.textMuted }]}>Left out</Text>
          <Switch value={excluded} onValueChange={setExcluded} trackColor={{ true: a.accent, false: c.surface2 }} thumbColor="#ffffff" {...({ activeThumbColor: '#ffffff' } as object)} accessibilityLabel="Show transactions left out of budgets" />
        </View>
      </View>

      {category && data?.scope && data.scope.some((n) => n !== category.name) ? (
        <Text style={[type.footnote, { color: c.textMuted, marginTop: -4 }]}>Includes {data.scope.filter((n) => n !== category.name).join(', ')}</Text>
      ) : null}
      {/* Purchases without a category in view, and Claude available: offer its suggestions. */}
      {data?.aiCategorize && list.some((t) => !t.category && !t.excluded && t.amountMinor < 0) ? (
        <Pressable onPress={() => router.push('/categorize')} accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, backgroundColor: a.soft }}>
          <Icon name="sparkles" size={16} color={a.accent} />
          <Text style={[type.footnote, { color: c.text, flex: 1 }]}>{list.filter((t) => !t.category && !t.excluded && t.amountMinor < 0).length} without a category. See Claude’s suggestions</Text>
          <Icon name="chevron.right" size={11} color={a.accent} />
        </Pressable>
      ) : null}
      {error ? <Text style={[type.footnote, { color: c.negative }]}>{error}</Text> : null}
      {!data ? <Text style={[type.footnote, { color: c.textMuted }]}>Loading…</Text>
        : !list.length ? (
          <Card style={{ paddingVertical: 24, alignItems: 'center', gap: 6 }}>
            <Text style={[type.headline, { color: c.text }]}>Nothing here</Text>
            <Text style={[type.footnote, { color: c.textMuted, textAlign: 'center' }]}>{q || category || account || range !== 'month' ? 'Try another search or filter.' : 'Purchases show up here as they come in.'}</Text>
          </Card>
        ) : groups.map((g) => (
          <View key={g.date || 'all'} style={{ gap: 6 }}>
            {g.date ? <Text style={[type.label, { color: c.textMuted, paddingHorizontal: 4 }]}>{friendlyDate(g.date, todayIso())}</Text> : null}
            <Card>
              {g.items.map((t, i) => (
                <Pressable key={t.id} onPress={() => router.push(`/txn/${t.id}`)} accessibilityRole="button"
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, borderBottomWidth: i < g.items.length - 1 ? StyleSheet.hairlineWidth : 0, borderBottomColor: c.border, opacity: pressed ? 0.6 : t.excluded ? 0.55 : 1 })}>
                  <CategoryIcon name={t.category} size={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={[type.body, { color: c.text }]}>{t.name}</Text>
                    <Text style={[type.footnote, { color: c.textMuted }]}>
                      {[!g.date ? friendlyDate(t.date, todayIso()) : null, t.category ?? 'Uncategorised', t.account, t.excluded ? 'left out' : null, t.split ? t.split.label : null,
                        // Part of a split, or shared: say how much of it counts here.
                        category && t.inCategoryMinor != null && t.inCategoryMinor !== 0 && Math.abs(t.inCategoryMinor) !== Math.abs(t.amountMinor) ? `${formatMoney(Math.abs(t.inCategoryMinor))} in ${category.name}` : null].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <Text style={[type.body, { color: t.amountMinor > 0 ? c.positive : c.text, fontVariant: ['tabular-nums'] }]}>{formatMoney(t.amountMinor, { signed: t.amountMinor > 0 })}</Text>
                </Pressable>
              ))}
            </Card>
          </View>
        ))}

      <PickerSheet open={sheet === 'range'} title="Dates" value={range} onClose={() => setSheet(null)} onPick={(v) => setRange(v as Range)}
        options={RANGES.map((r) => ({ value: r.value, label: r.label }))} />
      <PickerSheet open={sheet === 'category'} title="Category" value={category?.id ?? null} onClose={() => setSheet(null)}
        onPick={(v) => setCategory(v === 'none' ? { id: 'none', name: 'Uncategorised' } : cats.find((x) => x.id === v) ?? null)}
        options={[{ value: 'none', label: 'Uncategorised' }, ...cats.map((x) => ({ value: x.id, label: x.name, left: <CategoryIcon name={x.name} size={28} /> }))]} />
      <PickerSheet open={sheet === 'account'} title="Account" value={account?.id ?? null} onClose={() => setSheet(null)}
        onPick={(v) => setAccount((data?.accounts ?? []).find((x) => x.id === v) ?? null)}
        options={(data?.accounts ?? []).map((x) => ({ value: x.id, label: x.name }))} />
      <PickerSheet open={sheet === 'sort'} title="Sort" value={sort} onClose={() => setSheet(null)} onPick={setSort} options={SORTS} />
    </View>
  );
}
