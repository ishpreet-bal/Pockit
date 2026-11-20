import { Modal, Pressable, ScrollView, View } from 'react-native';
import { Text } from '@/components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from './Icon';
import { font, space, type, useColors, fs } from '@/theme/tokens';

export interface PickerOption { value: string; label: string; detail?: string; left?: React.ReactNode }

/** A short list that slides up from the bottom; tap one to choose it. */
export function PickerSheet({ open, title, options, value, onPick, onClose }: {
  open: boolean; title: string; options: PickerOption[]; value: string | null; onPick: (v: string) => void; onClose: () => void;
}) {
  const c = useColors();
  const a = c.section.home;
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} accessibilityLabel="Close" style={{ flex: 1, backgroundColor: 'rgba(10,12,20,0.32)' }} />
      <View style={{ backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 10, paddingBottom: Math.max(insets.bottom, space.lg), maxHeight: '75%' }}>
        <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: c.border, alignSelf: 'center' }} />
        <Text style={[type.title3, { color: c.text, paddingHorizontal: space.xl, paddingTop: space.md, paddingBottom: space.sm }]} accessibilityRole="header">{title}</Text>
        <ScrollView>
          {options.map((o) => {
            const on = o.value === value;
            return (
              <Pressable key={o.value} onPress={() => { onPick(o.value); onClose(); }} accessibilityRole="button" accessibilityState={{ selected: on }}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: space.xl, minHeight: 52, backgroundColor: pressed ? c.surface2 : 'transparent' })}>
                {o.left}
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: on ? font.bold : font.regular, fontSize: fs(16), color: c.text }}>{o.label}</Text>
                  {o.detail ? <Text style={[type.footnote, { color: c.textMuted }]}>{o.detail}</Text> : null}
                </View>
                {on ? <Icon name="checkmark" size={18} color={a.accent} /> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}
