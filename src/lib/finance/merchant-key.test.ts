import { describe, expect, it } from 'vitest';
import { isSubscriptionBrand, recurringKey, recurringName } from './merchant-key';

describe('one key per merchant, however the bank words it', () => {
  it('Claude: every way it appears on a statement is one merchant', () => {
    const ways: [string | null, string][] = [
      [null, 'CLAUDE.AI SUBSCRIPTION ANTHROPIC.COM CA'],
      ['Anthropic', 'ANTHROPIC* CLAUDE SAN FRANCISCO'],
      ['Claude.ai', 'CLAUDE.AI SUBSCRIPTION'],
      [null, 'ANTHROPIC PBC 4155550100 CA'],
    ];
    for (const [m, d] of ways) expect(recurringKey(m, d), d).toBe('claude');
    expect(recurringName(null, 'CLAUDE.AI SUBSCRIPTION ANTHROPIC.COM CA')).toBe('Claude');
    expect(isSubscriptionBrand(null, 'CLAUDE.AI SUBSCRIPTION')).toBe(true);
  });

  it('looks past payment processors, references and places', () => {
    expect(recurringKey(null, 'PAYPAL *SPOTIFY 4029357733')).toBe('spotify');
    expect(recurringKey(null, 'SQ *JOES COFFEE TORONTO ON')).toBe(recurringKey(null, 'SQ *JOES COFFEE #1234 TORONTO ON'));
    expect(recurringKey(null, 'GOOGLE *YouTubePremium g.co/helppay#')).toBe('youtube');
    expect(recurringKey(null, 'NETFLIX.COM 866-579-7172 CA')).toBe('netflix');
    expect(recurringKey('Toronto Hydro', 'TORONTO HYDRO ELECTRIC 001234')).toBe('toronto hydro');
  });

  it('different businesses stay different', () => {
    expect(recurringKey(null, 'UBER TRIP')).not.toBe(recurringKey(null, 'UBER EATS'));
    expect(recurringKey(null, 'PIZZA PIZZA 123')).not.toBe(recurringKey(null, 'PIZZA NOVA'));
    expect(isSubscriptionBrand(null, 'LOBLAWS 1029')).toBe(false);
    // A phone bill is recognised, but isn't flagged from a single charge.
    expect(recurringKey(null, 'ROGERS ******1234')).toBe('rogers');
    expect(isSubscriptionBrand(null, 'ROGERS ******1234')).toBe(false);
  });
});
