import { View } from 'react-native';
import { Text } from '@/components/Text';
import { useEffect, useRef } from 'react';
import Svg, { Circle } from 'react-native-svg';
import Animated, { Easing, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
import { Icon } from './Icon';
import { useTint } from '@/theme/palette';
import { font, useColors } from '@/theme/tokens';

/**
 * A category as a bright round badge with a white symbol: Groceries is a cart,
 * Gas a pump, Gym a dumbbell. Same colour as the category everywhere else, so a
 * glance is enough to know what a line is.
 */
const GLYPHS: [RegExp, string][] = [
  [/emergency|safety|rainy|cushion/, 'lifepreserver'],
  [/vacation|holiday|japan|trip|travel/, 'airplane'],
  [/grocer|supermarket/, 'cart'],
  [/coffee|caf[eé]/, 'cup.and.saucer'],
  [/eat|restaurant|food|dining|takeaway|take-out|fast food/, 'fork.knife'],
  [/gas|fuel/, 'fuelpump'],
  [/parking/, 'parkingsign'],
  [/transit|bus|train|subway/, 'bus'],
  [/transport|car|auto|uber|taxi|ride/, 'car'],
  [/rent|mortgage|housing|home/, 'house'],
  [/utilit|hydro|electric|power|bills?$/, 'bolt'],
  [/phone|mobile|cell/, 'iphone'],
  [/internet|wifi/, 'wifi'],
  [/subscri|stream/, 'play.rectangle'],
  [/entertain|movie|\bevents?\b|concert|\bfun\b/, 'film'],
  [/cloth|apparel|fashion/, 'tshirt'],
  [/shop|amazon|retail/, 'bag'],
  [/gym|fitness|sport/, 'dumbbell'],
  [/health|medical|pharma|doctor|dental/, 'heart'],
  [/travel|flight|trip|hotel/, 'airplane'],
  [/educat|school|tuition|course/, 'graduationcap'],
  [/gift|giving|donat|charit/, 'gift'],
  [/income|salary|pay(cheque|check|roll)|wage/, 'dollarsign'],
  [/business|work/, 'briefcase'],
  [/debt|loan|credit|card/, 'creditcard'],
  [/personal care|hair|beauty|salon|barber/, 'scissors'],
  [/pet/, 'pawprint'],
  [/electronic|tech|computer/, 'laptopcomputer'],
  [/saving|invest|tfsa|rrsp/, 'chart.line.uptrend.xyaxis'],
  [/insurance/, 'lifepreserver'],
  [/transfer/, 'arrow.left.arrow.right'],
];

export function glyphFor(name: string | null | undefined): string | null {
  const n = (name ?? '').toLowerCase();
  for (const [re, glyph] of GLYPHS) if (re.test(n)) return glyph;
  return null;
}

/** The round badge. `name` picks both the colour and the symbol; `color` overrides the colour. */
export function CategoryIcon({ name, size = 40, color }: { name: string | null | undefined; size?: number; color?: string }) {
  const tint = useTint();
  const bg = color ?? tint(name);
  const glyph = glyphFor(name);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no">
      {glyph ? <Icon name={glyph} size={size * 0.48} color="#ffffff" /> : <Text style={{ fontFamily: font.bold, fontSize: size * 0.42, color: '#ffffff' }}>{(name ?? '?').trim()[0]?.toUpperCase() ?? '?'}</Text>}
    </View>
  );
}

/**
 * The badge inside a ring that fills as the budget is used: an empty ring means
 * plenty left, a full one means it's all gone. Over budget turns the ring red.
 */
export function CategoryRing({ name, used, size = 84 }: { name: string; used: number; size?: number }) {
  const c = useColors();
  const tint = useTint();
  const color = tint(name);
  const stroke = 7;
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, used));
  const grow = useSharedValue(0);
  useEffect(() => { grow.value = withTiming(v, { duration: 800, easing: Easing.out(Easing.cubic) }); }, [v]);
  const ring = useAnimatedProps(() => ({ strokeDasharray: `${len * grow.value} ${len}` }));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.bg} strokeWidth={stroke} fill="none" />
        {v > 0 ? (
          <AnimatedCircle cx={size / 2} cy={size / 2} r={r} stroke={used > 1 ? c.negative : color} strokeWidth={stroke} fill="none"
            animatedProps={ring} strokeLinecap="round" transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        ) : null}
      </Svg>
      <CategoryIcon name={name} size={size - stroke * 2 - 10} />
    </View>
  );
}

/** A donut of a few parts (largest first), with a gap between each. */
export function Donut({ parts, size = 132, stroke = 22, bg }: { parts: { key: string; value: number; color: string }[]; size?: number; stroke?: number; bg?: string }) {
  const c = useColors();
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  // A cover the colour of the card unwinds clockwise, so the ring fills in on arrival.
  // It runs once, when there is first something to show: not on an empty ring while
  // the numbers load (which then snapped back and started again, the "hesitation"),
  // and not again when fresher numbers arrive, which just redraw the slices.
  const total = parts.reduce((t, p) => t + Math.max(0, p.value), 0);
  const reveal = useSharedValue(0);
  const revealed = useRef(false);
  useEffect(() => {
    if (total <= 0 || revealed.current) return;
    revealed.current = true;
    reveal.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) });
  }, [total > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const cover = useAnimatedProps(() => ({ strokeDashoffset: -len * reveal.value }));
  let offset = 0;
  const gap = parts.length > 1 ? 3 : 0;
  return (
    <Svg width={size} height={size}>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.surface2} strokeWidth={stroke} fill="none" />
      {total > 0 ? parts.map((p) => {
        const seg = (Math.max(0, p.value) / total) * len;
        const el = (
          <Circle key={p.key} cx={size / 2} cy={size / 2} r={r} stroke={p.color} strokeWidth={stroke} fill="none"
            strokeDasharray={`${Math.max(0, seg - gap)} ${len}`} strokeDashoffset={-offset} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        );
        offset += seg;
        return el;
      }) : null}
      {/* Only over coloured slices: an empty month keeps its plain track visible. */}
      {total > 0 ? (
        <AnimatedCircle cx={size / 2} cy={size / 2} r={r} stroke={bg ?? c.surface} strokeWidth={stroke + 2} fill="none"
          strokeDasharray={`${len} ${len}`} animatedProps={cover} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      ) : null}
    </Svg>
  );
}
