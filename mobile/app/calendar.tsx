import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { Card, EmptyCard, formatMoney, Loading, Screen } from '@/components/ui';
import { useAllowanceColors } from '@/components/home/Overview';
import { useSummary } from '@/lib/summary';
import { font, space, type, useColors, fs } from '@/theme/tokens';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const at = (iso: string) => new Date(`${iso}T12:00:00Z`);

/** The money calendar: pay, bills and goal money over the next five weeks, week by week. */
export default function Calendar() {
  const c = useColors();
  const col = useAllowanceColors();
  const { data, error } = useSummary();
  if (!data) return <Screen section="home" title="Calendar" back><Loading error={error} /></Screen>;
  const items = data.calendar ?? [];
  const weeks: { start: string; items: typeof items }[] = [];
  for (const it of items) {
    const d = at(it.date); const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
    const w = weeks.find((x) => x.start === monday);
    if (w) w.items.push(it); else weeks.push({ start: monday, items: [it] });
  }
  const color = (k: string) => k === 'income' ? c.positive : k === 'goal' || k === 'saving' ? col.savings : col.bills;
  return (
    <Screen section="home" title="Calendar" eyebrow="The next five weeks" back>
      <View style={{ flexDirection: 'row', gap: 16, marginBottom: space.lg }}>
        {[['Pay', c.positive], ['Bills', col.bills], ['Goals & saving', col.savings]].map(([l, cl]) => (
          <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: cl }} />
            <Text style={[type.footnote, { color: c.textMuted }]}>{l}</Text>
          </View>
        ))}
      </View>
      {!weeks.length ? <EmptyCard title="Nothing scheduled" body="Add your pay and bills in your plan, and give your goals a monthly amount." /> : weeks.map((w) => {
        const inMinor = w.items.filter((x) => x.kind === 'income').reduce((t, x) => t + x.amountMinor, 0);
        const outMinor = w.items.filter((x) => x.kind !== 'income').reduce((t, x) => t + x.amountMinor, 0);
        return (
          <View key={w.start} style={{ marginBottom: space.lg }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4, marginBottom: 6 }}>
              <Text style={[type.label, { color: c.textMuted }]}>Week of {MON[at(w.start).getUTCMonth()]} {at(w.start).getUTCDate()}</Text>
              <Text style={[type.footnote, { color: c.textMuted }]}>{inMinor ? `+${formatMoney(inMinor, { cents: false })} · ` : ''}−{formatMoney(outMinor, { cents: false })}</Text>
            </View>
            <Card>
              {w.items.map((it, i) => (
                <View key={`${it.name}-${it.date}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderBottomWidth: i < w.items.length - 1 ? StyleSheet.hairlineWidth : 0, borderBottomColor: c.border }}>
                  <View style={{ width: 40, alignItems: 'center' }}>
                    <Text style={[type.footnote, { fontSize: fs(11), color: c.textMuted }]}>{DAY[at(it.date).getUTCDay()]!.toUpperCase()}</Text>
                    <Text style={{ fontFamily: font.bold, fontSize: fs(16), color: c.text }}>{at(it.date).getUTCDate()}</Text>
                  </View>
                  <View style={{ width: 3, height: 28, borderRadius: 2, backgroundColor: color(it.kind) }} />
                  <Text style={[type.body, { color: c.text, flex: 1 }]}>{it.name}</Text>
                  <Text style={[type.body, { color: it.kind === 'income' ? c.positive : c.text, fontVariant: ['tabular-nums'] }]}>{it.kind === 'income' ? '+' : '−'}{formatMoney(it.amountMinor, { cents: false })}</Text>
                </View>
              ))}
            </Card>
          </View>
        );
      })}
    </Screen>
  );
}
