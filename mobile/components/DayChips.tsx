import { Pressable, ScrollView, View } from 'react-native';
import { Text } from '@/components/Text';
import { dayLabel, monthlyLine } from '@/lib/words';
import { font, fs, type, useColors } from '@/theme/tokens';

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

/**
 * Pick a day of the month (1st … 30th, Last day), with the result said in words
 * underneath: "Due on the 15th of each month". `say` is false where the label
 * already says it (paydays).
 */
export function DayChips({ value, onPick, label, inflow = false, say = true }: { value: number; onPick: (d: number) => void; label: string; inflow?: boolean; say?: boolean }) {
  const c = useColors();
  return (
    <View>
      <Text style={[type.footnote, { color: c.textMuted, marginBottom: 8 }]}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {DAYS.map((d) => {
          const on = value === d;
          return (
            <Pressable key={d} onPress={() => onPick(d)} accessibilityRole="button" accessibilityLabel={`${label}: ${dayLabel(d)}`} accessibilityState={{ selected: on }}
              style={{ minWidth: d === 31 ? 76 : 46, minHeight: 44, paddingVertical: 4, paddingHorizontal: 10, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.section.home.accent : c.surface, borderWidth: 1, borderColor: on ? c.section.home.accent : c.border }}>
              <Text style={{ fontFamily: font.semibold, fontSize: fs(14), color: on ? '#fff' : c.text }}>{dayLabel(d)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {say ? <Text style={[type.footnote, { color: c.textMuted, marginTop: 8 }]}>{monthlyLine(value, inflow)}</Text> : null}
    </View>
  );
}
