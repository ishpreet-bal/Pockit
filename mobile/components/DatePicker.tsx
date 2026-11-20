import { useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { Text } from '@/components/Text';
import { Icon } from './Icon';
import { font, space, type, useColors, fs } from '@/theme/tokens';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
export const todayIso = () => { const t = new Date(); return isoOf(t.getFullYear(), t.getMonth(), t.getDate()); };

/**
 * A real calendar date in a sensible range. Anything else (empty, malformed,
 * 2026-02-31) counts as "no date": an empty string split into numbers is year 0,
 * month -1, which JavaScript turns into December 1899.
 */
export function isRealIso(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number) as [number, number, number];
  if (y < 1970 || y > 2200) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** "Nov 16, 2026" (the year only when it isn't this year); empty for anything that isn't a date. */
export function niceDate(iso: string | null | undefined) {
  if (!isRealIso(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return `${SHORT[m - 1]} ${d}${y !== new Date().getFullYear() ? `, ${y}` : ''}`;
}

/**
 * A date field: shows the chosen date, and a tap opens a month calendar to pick
 * any day. `min`/`max` (YYYY-MM-DD) grey out days outside the range. With
 * `clearable`, a "No date" button sets it to null.
 */
export function DatePicker({ label, value, onChange, min, max, clearable = false, placeholder = 'Pick a date' }: {
  label: string; value: string | null; onChange: (iso: string | null) => void;
  min?: string; max?: string; clearable?: boolean; placeholder?: string;
}) {
  const c = useColors();
  const a = c.section.home;
  const [open, setOpen] = useState(false);
  // Whatever arrives, only a real date is a date; otherwise the calendar opens on today.
  value = isRealIso(value) ? value : null;
  const start = value ?? todayIso();
  const [view, setView] = useState({ y: Number(start.slice(0, 4)), m: Number(start.slice(5, 7)) - 1 });
  const first = new Date(view.y, view.m, 1).getDay();
  const days = new Date(view.y, view.m + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const step = (n: number) => setView((v) => { const d = new Date(v.y, v.m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const today = todayIso();

  return (
    <View style={{ gap: 6 }}>
      <Text style={[type.footnote, { color: c.textMuted }]}>{label}</Text>
      <Pressable onPress={() => { const s = value ?? todayIso(); setView({ y: Number(s.slice(0, 4)), m: Number(s.slice(5, 7)) - 1 }); setOpen(true); }}
        accessibilityRole="button" accessibilityLabel={`${label}: ${value ? niceDate(value) : placeholder}. Change`}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, paddingVertical: 4, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
        <Icon name="calendar" size={18} color={a.accent} />
        <Text style={[type.body, { color: value ? c.text : c.textSubtle, flex: 1 }]}>{value ? niceDate(value) : placeholder}</Text>
        <Icon name="chevron.right" size={14} color={c.textSubtle} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: 'rgba(10,20,15,0.4)', justifyContent: 'center', padding: space.xl }} accessibilityLabel="Close">
          <Pressable onPress={() => {}} style={{ backgroundColor: c.surface, borderRadius: 24, padding: space.lg }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md }}>
              <Pressable onPress={() => step(-1)} accessibilityRole="button" accessibilityLabel="Previous month" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="chevron.left" size={18} color={c.text} />
              </Pressable>
              <Text style={{ fontFamily: font.bold, fontSize: fs(17), color: c.text }}>{MONTHS[view.m]} {view.y}</Text>
              <Pressable onPress={() => step(1)} accessibilityRole="button" accessibilityLabel="Next month" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="chevron.right" size={18} color={c.text} />
              </Pressable>
            </View>
            <View style={{ flexDirection: 'row' }}>
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                <Text key={i} style={[type.footnote, { width: `${100 / 7}%`, textAlign: 'center', color: c.textMuted, fontFamily: font.semibold }]}>{d}</Text>
              ))}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 }}>
              {cells.map((d, i) => {
                if (d === null) return <View key={`e${i}`} style={{ width: `${100 / 7}%`, minHeight: 44, paddingVertical: 4 }} />;
                const iso = isoOf(view.y, view.m, d);
                const off = (min && iso < min) || (max && iso > max);
                const on = iso === value;
                return (
                  <Pressable key={iso} disabled={Boolean(off)} onPress={() => { onChange(iso); setOpen(false); }} accessibilityRole="button" accessibilityLabel={niceDate(iso)}
                    style={{ width: `${100 / 7}%`, minHeight: 44, paddingVertical: 4, alignItems: 'center', justifyContent: 'center' }}>
                    <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? a.accent : 'transparent', borderWidth: iso === today && !on ? 1 : 0, borderColor: a.accent }}>
                      <Text style={{ fontFamily: on ? font.bold : font.regular, fontSize: fs(15), color: on ? '#fff' : off ? c.textSubtle : c.text, opacity: off ? 0.4 : 1 }}>{d}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.md }}>
              {clearable ? (
                <Pressable onPress={() => { onChange(null); setOpen(false); }} accessibilityRole="button" style={{ padding: 10 }}>
                  <Text style={{ fontFamily: font.semibold, color: c.textMuted }}>No date</Text>
                </Pressable>
              ) : <View />}
              <Pressable onPress={() => setOpen(false)} accessibilityRole="button" style={{ padding: 10 }}>
                <Text style={{ fontFamily: font.bold, color: a.accent }}>Done</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
