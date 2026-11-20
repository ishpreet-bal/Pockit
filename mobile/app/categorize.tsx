import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Button, FormError } from '@/components/form';
import { Card, Loading, Screen, formatMoney, useAccent } from '@/components/ui';
import { CategoryIcon } from '@/components/CategoryIcon';
import { Icon } from '@/components/Icon';
import { AiConsentCard } from '@/components/AiConsent';
import { api, ApiError } from '@/lib/api';
import { useSummary } from '@/lib/summary';
import { space, type, useColors } from '@/theme/tokens';

interface Item {
  id: string; date: string; name: string; bankText: string; amountMinor: number;
  suggestion: { categoryId: string; category: string; confidence: 'high' | 'medium' | 'low'; what: string } | null;
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };

/**
 * Claude's suggested category for each purchase without one. Nothing changes until
 * you accept: confident suggestions start ticked, low-confidence ones don't, and any
 * can be ticked or unticked. Accepted ones are saved like a category you picked.
 */
export default function Categorize() {
  const c = useColors();
  const a = useAccent();
  const { refresh } = useSummary();
  const [items, setItems] = useState<Item[] | null>(null);
  const [state, setState] = useState<'loading' | 'consent' | 'ready'>('loading');
  const [take, setTake] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  async function load() {
    setState('loading'); setError(null);
    try {
      const r = await api<{ items: Item[]; error?: string }>('/api/mobile/categorize', { method: 'POST' });
      setItems(r.items);
      setTake(new Set(r.items.filter((i) => i.suggestion && i.suggestion.confidence !== 'low').map((i) => i.id)));
      if (r.error) setError(r.error);
      setState('ready');
    } catch (e) {
      if (e instanceof ApiError && e.body.needsAiConsent) { setState('consent'); return; }
      setItems([]); setError(e instanceof Error ? e.message : 'Couldn’t get suggestions right now.'); setState('ready');
    }
  }
  useEffect(() => { void load(); }, []);

  async function apply() {
    if (saving.current || !items) return;
    saving.current = true; setBusy(true); setError(null);
    const chosen = items.filter((i) => take.has(i.id) && i.suggestion);
    let done = 0;
    try {
      for (const i of chosen) {
        await api(`/api/transactions/${i.id}`, { method: 'PATCH', body: { categoryId: i.suggestion!.categoryId } });
        done++;
      }
      void refresh();
      router.back();
    } catch (e) {
      setItems((xs) => xs?.filter((x) => !chosen.slice(0, done).some((d) => d.id === x.id)) ?? xs);
      setError(`${done ? `${done} saved. ` : ''}${e instanceof Error ? e.message : 'The rest didn’t save.'}`);
    } finally { saving.current = false; setBusy(false); }
  }

  const title = 'Suggested categories';
  if (state === 'consent') return <Screen section="home" title={title} back><AiConsentCard onAllowed={() => void load()} onDeclined={() => router.back()} /></Screen>;
  if (state === 'loading' || !items) return <Screen section="home" title={title} back><Loading error={null} /><Text style={[type.footnote, { color: c.textMuted, textAlign: 'center', marginTop: space.md }]}>Claude is reading your purchases…</Text></Screen>;

  const withIdea = items.filter((i) => i.suggestion);
  const without = items.filter((i) => !i.suggestion);
  return (
    <Screen section="home" title={title} back>
      <View style={{ gap: space.lg }}>
        <Text style={[type.footnote, { color: c.textMuted, lineHeight: 19 }]}>
          {items.length ? 'Claude’s suggestions for purchases without a category. Nothing changes until you save. Tap one to tick or untick it.' : 'Every recent purchase already has a category.'}
        </Text>
        {withIdea.length ? (
          <Card>
            {withIdea.map((i, n) => {
              const on = take.has(i.id);
              const s = i.suggestion!;
              return (
                <Pressable key={i.id} onPress={() => setTake((t) => { const x = new Set(t); if (on) x.delete(i.id); else x.add(i.id); return x; })}
                  accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${i.name}: ${s.category}`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: n < withIdea.length - 1 ? StyleSheet.hairlineWidth : 0, borderBottomColor: c.border }}>
                  <View style={{ width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? a.accent : 'transparent', borderWidth: on ? 0 : 2, borderColor: c.border }}>
                    {on ? <Icon name="checkmark" size={12} color="#fff" /> : null}
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[type.body, { color: c.text }]}>{i.name}</Text>
                    <Text style={[type.footnote, { color: c.textMuted }]}>{short(i.date)} · {formatMoney(Math.abs(i.amountMinor))} · {s.what}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                      <CategoryIcon name={s.category} size={20} />
                      <Text style={[type.footnote, { color: c.text }]}>{s.category}</Text>
                      {s.confidence === 'low' ? <Text style={[type.footnote, { color: c.textMuted }]}>· a guess</Text> : null}
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </Card>
        ) : null}
        {without.length ? (
          <Text style={[type.footnote, { color: c.textMuted, lineHeight: 19 }]}>
            No suggestion for {without.length}: {without.slice(0, 4).map((i) => i.name).join(', ')}{without.length > 4 ? '…' : ''}. Pick those in Activity.
          </Text>
        ) : null}
        <FormError message={error} />
        {withIdea.length ? <Button label={take.size ? `Save ${take.size} categor${take.size === 1 ? 'y' : 'ies'}` : 'Tick the ones to save'} loading={busy} disabled={!take.size} onPress={() => void apply()} /> : null}
        <Button label="Not now" variant="plain" disabled={busy} onPress={() => router.back()} />
      </View>
    </Screen>
  );
}
