import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, FormError } from '@/components/form';
import { Card, Loading, Screen, SectionHeader, formatMoney, useAccent } from '@/components/ui';
import { CHOICES, TITLES, decidePairs, decideReview, pairsToCheck, reviewDetail, setBankFlash, type AccountBrief, type Pair, type Review } from '@/lib/bank';
import { useSummary } from '@/lib/summary';
import { space, type, useColors } from '@/theme/tokens';

type Decision = (typeof CHOICES)[number]['value'];
type Call = 'same' | 'both' | 'open';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
const span = (x: AccountBrief) => (x.first && x.last ? `${short(x.first)} ${x.first.slice(0, 4)} to ${short(x.last)} ${x.last.slice(0, 4)}` : 'no history yet');

/**
 * A newly connected account that may be one Pockit already has, side by side with
 * the transactions that look the same. Nothing is decided until the person says so;
 * until then the look-alikes are held out of every total.
 *
 * /bank-review/check: the transactions still to check after an account was decided
 * (the close calls Pockit wouldn't decide on its own).
 */
export default function BankReview() {
  const c = useColors();
  const a = useAccent();
  const { refresh } = useSummary();
  const { id } = useLocalSearchParams<{ id: string }>();
  const checking = id === 'check';
  const [match, setMatch] = useState<(Review & { status: string }) | null>(null);
  const [pairs, setPairs] = useState<Pair[] | null>(null);
  const [calls, setCalls] = useState<Map<string, Call>>(new Map());
  const [decision, setDecision] = useState<Decision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  useEffect(() => {
    if (!id) return;
    (checking ? pairsToCheck() : reviewDetail(id)).then((r) => {
      setMatch(r.match);
      const open = r.pairs.filter((p) => p.status === 'pending');
      setPairs(open);
      // Pockit's suggestion to start from: confident matches are the same purchase; close calls are left open.
      setCalls(new Map(open.map((p) => [p.id, p.confidence === 'unsure' ? 'open' : 'same'])));
      if (r.match) setDecision(r.match.kind === 'replacement' ? 'replace' : r.match.kind === 'overlap' ? 'merge' : 'merge');
    }).catch((e) => setError(e instanceof Error ? e.message : 'Couldn’t load this.'));
  }, [id, checking]);

  const ids = (call: Call) => [...calls].filter(([, v]) => v === call).map(([k]) => k);
  async function save() {
    if (sending.current) return;
    sending.current = true; setBusy(true); setError(null);
    try {
      if (checking) {
        const decisions = [...ids('same').map((x) => ({ id: x, status: 'duplicate' as const })), ...ids('both').map((x) => ({ id: x, status: 'distinct' as const }))];
        if (decisions.length) await decidePairs(decisions);
        setBankFlash(decisions.length ? `Saved ${decisions.length} answer${decisions.length === 1 ? '' : 's'}.` : null);
      } else if (match && decision) {
        // A decision for every pair the person changed; the rest follow the choice.
        const r = await decideReview(match.id, decision, decision === 'separate' ? { duplicate: ids('same').filter((x) => touched.current.has(x)) } : { duplicate: ids('same'), distinct: ids('both') });
        setBankFlash(r.alreadyDecided ? 'That was already decided.' : [
          decision === 'replace' ? 'Done: the new card takes over.' : decision === 'merge' ? 'Done: one account, one history.' : 'Added as a separate account.',
          r.stillToCheck ? `${r.stillToCheck} close call${r.stillToCheck === 1 ? '' : 's'} left to check.` : '',
        ].filter(Boolean).join(' '));
      }
      void refresh();
      router.back();
    } catch (e) { setError(e instanceof Error ? e.message : 'That didn’t save. Nothing was changed.'); }
    finally { sending.current = false; setBusy(false); }
  }
  const touched = useRef(new Set<string>());
  const flip = (p: Pair) => setCalls((m) => {
    touched.current.add(p.id);
    const now = m.get(p.id) ?? 'open';
    return new Map(m).set(p.id, now === 'same' ? 'both' : 'same');
  });

  if (!pairs) return <Screen section="more" title={checking ? 'Possible duplicates' : 'Is this the same account?'} back><Loading error={error} /></Screen>;

  const box = (label: string, x: AccountBrief | null) => x ? (
    <View style={{ flex: 1, gap: 2, padding: 12, borderRadius: 14, backgroundColor: c.surface2 }}>
      <Text style={[type.footnote, { color: c.textMuted }]}>{label}</Text>
      <Text style={[type.bodyStrong, { color: c.text }]}>{x.name}</Text>
      <Text style={[type.footnote, { color: c.textMuted }]}>{x.mask && !x.name.includes(x.mask) ? `••${x.mask} · ` : ''}{x.count} transaction{x.count === 1 ? '' : 's'} · {span(x)}</Text>
      <Text style={[type.footnote, { color: c.textMuted }]}>{x.connected ? 'Connected' : x.isActive ? 'Not connected' : 'No longer updating'}</Text>
    </View>
  ) : null;

  const open = ids('open').length;
  return (
    <Screen section="more" title={checking ? 'Possible duplicates' : 'Is this the same account?'} back>
      <View style={{ gap: space.lg }}>
        {match ? (
          <Card style={{ paddingVertical: space.lg, gap: 12 }}>
            <Text style={[type.headline, { color: c.text }]}>{TITLES[match.kind]}</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>{box('Already in Pockit', match.existingAccount)}{box('Just connected', match.newAccount)}</View>
            <View style={{ gap: 4 }}>
              <Text style={[type.footnote, { color: c.textMuted }]}>Why Pockit asks:</Text>
              {match.reasons.map((r) => <Text key={r} style={[type.footnote, { color: c.text, lineHeight: 19 }]}>• {r}</Text>)}
            </View>
          </Card>
        ) : (
          <Text style={[type.footnote, { color: c.textMuted, lineHeight: 19 }]}>These came from a bank and look like transactions already in Pockit, but Pockit wasn’t sure enough to decide. They’re left out of your totals until you say.</Text>
        )}

        {match ? (
          <View style={{ gap: 10 }}>
            <SectionHeader title="What should Pockit do?" />
            {CHOICES.map((o) => {
              const on = decision === o.value;
              return (
                <Pressable key={o.value} onPress={() => setDecision(o.value)} accessibilityRole="radio" accessibilityState={{ checked: on }}
                  style={{ flexDirection: 'row', gap: 12, padding: 16, borderRadius: 16, borderWidth: on ? 2 : StyleSheet.hairlineWidth, borderColor: on ? a.accent : c.border, backgroundColor: on ? a.soft : c.surface }}>
                  <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? a.accent : c.border, alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>
                    {on ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: a.accent }} /> : null}
                  </View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={[type.bodyStrong, { color: c.text }]}>{o.title}</Text>
                    <Text style={[type.footnote, { color: c.textMuted, lineHeight: 19 }]}>{o.detail}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        <View style={{ gap: 8 }}>
          <SectionHeader title={pairs.length ? `${pairs.length} transaction${pairs.length === 1 ? '' : 's'} that look the same` : 'No transactions in common'} />
          {pairs.length ? (
            <Text style={[type.footnote, { color: c.textMuted, lineHeight: 19 }]}>Tap one to change Pockit’s call. “Same purchase” keeps the one already in Pockit, with your category and name. “Both real” adds the new one too.</Text>
          ) : null}
          {pairs.length ? (
            <Card>
              {pairs.map((p, i) => {
                const call = calls.get(p.id) ?? 'open';
                const tag = call === 'same' ? 'Same purchase' : call === 'both' ? 'Both real' : 'Not sure yet';
                return (
                  <Pressable key={p.id} onPress={() => flip(p)} accessibilityRole="button" accessibilityLabel={`${p.existing.name}, ${formatMoney(p.existing.amountMinor)}: ${tag}. Tap to change.`}
                    style={{ paddingVertical: 12, gap: 6, borderBottomWidth: i < pairs.length - 1 ? StyleSheet.hairlineWidth : 0, borderBottomColor: c.border }}>
                    {[['In Pockit', p.existing], ['New', p.incoming] as const].map(([label, s]) => (
                      <View key={label as string} style={{ flexDirection: 'row', gap: 10 }}>
                        <Text style={[type.footnote, { color: c.textMuted, width: 62 }]}>{label as string}</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={[type.footnote, { color: c.text }]}>{(s as Pair['existing']).bankText}</Text>
                          <Text style={[type.footnote, { color: c.textMuted }]}>{short((s as Pair['existing']).date)}{(s as Pair['existing']).account ? ` · ${(s as Pair['existing']).account}` : ''}</Text>
                        </View>
                        <Text style={[type.footnote, { color: c.text, fontVariant: ['tabular-nums'] }]}>{formatMoney((s as Pair['existing']).amountMinor)}</Text>
                      </View>
                    ))}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 72 }}>
                      <View style={{ paddingHorizontal: 10, height: 26, borderRadius: 13, justifyContent: 'center', backgroundColor: call === 'same' ? a.soft : call === 'both' ? c.surface2 : 'transparent', borderWidth: call === 'open' ? 1 : 0, borderColor: c.border }}>
                        <Text style={[type.footnote, { color: call === 'same' ? a.accent : c.text }]}>{tag}</Text>
                      </View>
                      {p.confidence === 'unsure' ? <Text style={[type.footnote, { color: c.textMuted }]}>a close call</Text> : null}
                    </View>
                  </Pressable>
                );
              })}
            </Card>
          ) : null}
        </View>

        <View style={{ gap: 10 }}>
          {checking && open ? <Text style={[type.footnote, { color: c.textMuted, textAlign: 'center' }]}>{open} not decided yet: they stay out of your totals until you choose.</Text> : null}
          <FormError message={error} />
          <Button label={checking ? 'Save' : 'Confirm'} loading={busy} disabled={!checking && !decision} onPress={() => void save()} />
          <Button label="Not now" variant="plain" disabled={busy} onPress={() => router.back()} />
        </View>
      </View>
    </Screen>
  );
}
