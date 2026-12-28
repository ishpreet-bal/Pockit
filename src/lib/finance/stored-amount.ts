/**
 * The sign a transaction is stored with, in its account's own direction: for an
 * asset account money in is positive; for a card, what adds to the debt is.
 */
import type { TxnType } from './types';

type NormalBalance = 'debit' | 'credit';

/** Types that can go either way, so the type alone doesn't say which. */
const EITHER_WAY = new Set<TxnType>(['transfer', 'investment']);

/** Did this stored amount bring money into the account (or pay a card down)? */
export function cameIn(amountMinor: bigint, normalBalance: NormalBalance): boolean {
  return normalBalance === 'credit' ? amountMinor < 0n : amountMinor > 0n;
}

/**
 * The amount to store for `type` in an account.
 *
 * `was` is the transaction as it stands, when one is being edited. A transfer keeps
 * the direction it already had whatever else changes (its amount, its account, or
 * its type becoming "transfer"). Reading the direction from the type instead turned
 * money that came in into money going out, moving the balance by twice the amount.
 */
export function storedAmount(
  type: TxnType,
  magnitude: bigint,
  normalBalance: NormalBalance,
  was?: { amountMinor: bigint; normalBalance: NormalBalance },
): bigint {
  const into = EITHER_WAY.has(type) && was
    ? cameIn(was.amountMinor, was.normalBalance)
    : type === 'income' || type === 'refund';
  return into === (normalBalance === 'debit') ? magnitude : -magnitude;
}
