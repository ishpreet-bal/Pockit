/**
 * One key per merchant, however the bank words it.
 *
 * The same subscription reaches a statement many ways: "CLAUDE.AI SUBSCRIPTION
 * ANTHROPIC.COM CA" one month, "ANTHROPIC* CLAUDE SAN FRANCISCO" the next, with
 * Plaid's cleaned merchant name ("Anthropic") on some rows and not others, through a
 * payment processor ("PAYPAL *SPOTIFY", "SQ *JOES COFFEE", "GOOGLE *YouTube"), with
 * reference numbers and a city on the end. Grouping by the raw text splits one
 * subscription into several one-off charges, and none of them ever looks recurring.
 *
 * recurringKey() strips processors, references, domains and places, recognises
 * well-known services by any of their names, and otherwise keeps the first two
 * meaningful words. Pure, tested, used by detection and by "is this the same as the
 * one you set up yourself".
 */

interface Brand { key: string; name: string; match: RegExp; subscription: boolean }

/**
 * Services that bill on a schedule. `subscription` marks ones that are almost always
 * a subscription, so even a single charge is worth asking about. Telecoms are bills,
 * recognised so their many descriptors group, but a single charge isn't flagged.
 */
const BRANDS: Brand[] = [
  { key: 'claude', name: 'Claude', match: /\b(anthropic|claude(\s*\.?\s*ai)?)\b/i, subscription: true },
  { key: 'chatgpt', name: 'ChatGPT', match: /\b(openai|chatgpt|chat\s*gpt)\b/i, subscription: true },
  { key: 'netflix', name: 'Netflix', match: /\bnetflix\b/i, subscription: true },
  { key: 'spotify', name: 'Spotify', match: /\bspotify\b/i, subscription: true },
  { key: 'disney plus', name: 'Disney+', match: /\bdisney\s*(\+|plus)|\bdisneyplus\b/i, subscription: true },
  { key: 'crave', name: 'Crave', match: /\bcrave(\s*tv)?\b/i, subscription: true },
  { key: 'amazon prime', name: 'Amazon Prime', match: /\b(amazon\s*prime|prime\s*video|prime\s*member(ship)?|amzn\s*prime)\b/i, subscription: true },
  { key: 'youtube', name: 'YouTube Premium', match: /\byoutube\s*(premium|music|tv)?\b/i, subscription: true },
  { key: 'google one', name: 'Google One', match: /\bgoogle\s*\*?\s*(one|storage)\b/i, subscription: true },
  { key: 'icloud', name: 'iCloud+', match: /\bicloud\b/i, subscription: true },
  { key: 'apple', name: 'Apple', match: /\b(apple\s*\.?\s*com\s*\/?\s*bill|itunes|apple\s+services)\b/i, subscription: true },
  { key: 'microsoft', name: 'Microsoft', match: /\b(microsoft|msft|xbox|office\s*365)\b/i, subscription: true },
  { key: 'adobe', name: 'Adobe', match: /\badobe\b/i, subscription: true },
  { key: 'dropbox', name: 'Dropbox', match: /\bdropbox\b/i, subscription: true },
  { key: 'notion', name: 'Notion', match: /\bnotion\s*(labs|\.so)?\b/i, subscription: true },
  { key: 'github', name: 'GitHub', match: /\bgithub\b/i, subscription: true },
  { key: 'canva', name: 'Canva', match: /\bcanva\b/i, subscription: true },
  { key: 'duolingo', name: 'Duolingo', match: /\bduolingo\b/i, subscription: true },
  { key: 'audible', name: 'Audible', match: /\baudible\b/i, subscription: true },
  { key: 'paramount plus', name: 'Paramount+', match: /\bparamount\s*(\+|plus)\b/i, subscription: true },
  { key: 'max', name: 'Max', match: /\b(hbo\s*max|max\s*\.?\s*com)\b/i, subscription: true },
  { key: 'playstation', name: 'PlayStation Plus', match: /\b(playstation|psn|sony\s*interactive)\b/i, subscription: true },
  { key: 'nintendo', name: 'Nintendo', match: /\bnintendo\b/i, subscription: true },
  { key: 'patreon', name: 'Patreon', match: /\bpatreon\b/i, subscription: true },
  { key: 'linkedin', name: 'LinkedIn', match: /\blinkedin\b/i, subscription: true },
  { key: 'midjourney', name: 'Midjourney', match: /\bmidjourney\b/i, subscription: true },
  { key: 'uber one', name: 'Uber One', match: /\buber\s*one\b/i, subscription: true },
  { key: 'dashpass', name: 'DashPass', match: /\bdash\s*pass\b/i, subscription: true },
  { key: 'goodlife', name: 'GoodLife Fitness', match: /\bgood\s*life\b/i, subscription: true },
  { key: 'planet fitness', name: 'Planet Fitness', match: /\bplanet\s*fit(ness)?\b/i, subscription: true },
  { key: 'rogers', name: 'Rogers', match: /\brogers\b/i, subscription: false },
  { key: 'bell', name: 'Bell', match: /\bbell\s*(canada|mobility|mobile|internet)\b/i, subscription: false },
  { key: 'telus', name: 'Telus', match: /\btelus\b/i, subscription: false },
  { key: 'fido', name: 'Fido', match: /\bfido\b/i, subscription: false },
  { key: 'koodo', name: 'Koodo', match: /\bkoodo\b/i, subscription: false },
  { key: 'freedom mobile', name: 'Freedom Mobile', match: /\bfreedom\s*mobile\b/i, subscription: false },
  { key: 'virgin plus', name: 'Virgin Plus', match: /\bvirgin\s*(plus|mobile)\b/i, subscription: false },
  { key: 'public mobile', name: 'Public Mobile', match: /\bpublic\s*mobile\b/i, subscription: false },
];

/** Payment processors and wallets that sit in front of the real merchant. */
const PROCESSOR = /^(sq|sp|tst|pp|pypl|paypal|fs|dd|ck|2co|paddle(\s*\.?\s*net)?|stripe|google|gpay|apple\s*pay|amzn|in|bt|wpy|zettle|izettle|lsp|sumup)\s*\*\s*/i;

/** Words that describe the charge, not the merchant. */
const NOISE = new Set([
  'pos', 'purchase', 'payment', 'debit', 'credit', 'visa', 'mastercard', 'interac', 'etransfer', 'preauth', 'pre', 'auth',
  'recurring', 'subscription', 'subscr', 'subs', 'membership', 'member', 'monthly', 'annual', 'yearly', 'billing', 'bill', 'renewal',
  'online', 'internet', 'www', 'com', 'ca', 'net', 'io', 'ai', 'co', 'org', 'app', 'help', 'inc', 'llc', 'ltd', 'corp', 'company', 'the',
  'usd', 'cad', 'fx', 'intl', 'international', 'store', 'shop',
  // Provinces, states and countries at the end of a descriptor.
  'on', 'qc', 'bc', 'ab', 'mb', 'sk', 'ns', 'nb', 'nl', 'pe', 'nt', 'yt', 'nu', 'us', 'usa', 'ny', 'tx', 'wa', 'can', 'gb', 'uk', 'ie', 'irl',
]);

function brandOf(...texts: (string | null | undefined)[]): Brand | null {
  for (const t of texts) {
    if (!t) continue;
    for (const b of BRANDS) if (b.match.test(t)) return b;
  }
  return null;
}

function words(raw: string): string[] {
  let s = raw.normalize('NFKD').replace(/[̀-ͯ]/g, '').trim();
  // A processor in front ("PAYPAL *SPOTIFY"): keep what follows. Repeat for "SQ *SP *".
  for (let i = 0; i < 2; i++) s = s.replace(PROCESSOR, '');
  s = s.toLowerCase()
    .replace(/https?:\/\//g, ' ')
    .replace(/\.(com|ca|ai|io|net|org|co|app|so|sh)\b/g, ' ')
    .replace(/[^a-z0-9& ]+/g, ' ');
  return s.split(/\s+/).filter((w) => w.length > 1 && !/\d/.test(w) && !NOISE.has(w));
}

/** The grouping key for one transaction (or a name someone typed). */
export function recurringKey(merchantName: string | null | undefined, description?: string | null): string {
  const brand = brandOf(merchantName, description);
  if (brand) return brand.key;
  const w = words(merchantName || description || '');
  if (w.length) return w.slice(0, 2).join(' ');
  return words(description ?? '').slice(0, 2).join(' ');
}

/** How to show the merchant: the service's own name when known, else the cleaned name. */
export function recurringName(merchantName: string | null | undefined, description?: string | null): string {
  const brand = brandOf(merchantName, description);
  if (brand) return brand.name;
  const source = (merchantName || description || '').trim();
  const w = words(source);
  if (!w.length) return source.slice(0, 48);
  // Prefer the merchant name as given when it's short and clean ("Toronto Hydro").
  if (merchantName && merchantName.length <= 40 && !/\d{3,}|\*/.test(merchantName)) return merchantName.trim();
  return w.slice(0, 3).map((x) => x[0]!.toUpperCase() + x.slice(1)).join(' ');
}

/** A service that almost always bills on a schedule, so even one charge is worth asking about. */
export function isSubscriptionBrand(merchantName: string | null | undefined, description?: string | null): boolean {
  return brandOf(merchantName, description)?.subscription ?? false;
}
