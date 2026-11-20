import { Children } from 'react';
import { Text as RNText, type TextProps } from 'react-native';

const NBSP = ' ';
/** Pieces up to this long stay on one line; longer ones may wrap inside. */
const KEEP_TOGETHER = 26;

/**
 * "A little behind · $300/mo · done Aug 2027" wraps between its pieces, never inside
 * one, so a line never ends on "done" with "Aug 2027" hanging below. Exported for tests.
 */
export function keepPiecesTogether(s: string): string {
  if (!s.includes(' · ')) return s;
  return s
    .split(' · ')
    .map((p) => (p.length <= KEEP_TOGETHER ? p.replace(/ /g, NBSP) : p))
    .join(`${NBSP}· `);
}

/**
 * Text that never leaves a word hanging on a line by itself: iPhone pushes a line
 * down to keep the last line from being a lone word, Android balances the lines,
 * and a "this · that" line breaks only between its pieces. (In the browser, the
 * same is done by `text-wrap: pretty` in app/_layout.tsx.)
 * Text is never cut off with "…": nothing in the app sets numberOfLines.
 */
export function Text({ children, ...props }: TextProps & { ref?: React.Ref<RNText> }) {
  const parts = Children.toArray(children);
  const plain = parts.length > 0 && parts.every((p) => typeof p === 'string' || typeof p === 'number');
  return (
    <RNText lineBreakStrategyIOS="push-out" textBreakStrategy="balanced" {...props}>
      {plain ? keepPiecesTogether(parts.join('')) : children}
    </RNText>
  );
}
