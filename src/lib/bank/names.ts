/**
 * Account names people can read. Some banks name a card after its holder and a
 * reference ("ISHPREET BAL -81008"), so "American Express (Canada) ISHPREET BAL
 * -81008" reached every screen. The bank's own name for the product is used when
 * there is one; otherwise the bank's short name and the last four digits.
 */

const SHORT: [RegExp, string][] = [
  [/^american express/i, 'Amex'],
  [/^canadian imperial bank of commerce/i, 'CIBC'],
  [/^royal bank of canada/i, 'RBC'],
  [/^(the )?toronto[- ]dominion|^td canada trust/i, 'TD'],
  [/^bank of montreal/i, 'BMO'],
  [/^(the )?bank of nova scotia/i, 'Scotiabank'],
];

/** "American Express (Canada)" → "Amex"; "Tangerine Bank" stays. */
export function shortInstitution(institution: string): string {
  const plain = institution.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [re, short] of SHORT) if (re.test(plain)) return short;
  return plain;
}

/** A holder name plus a reference: all capitals, then a dash and digits. Not a product name. */
const HOLDER_LABEL = /^[A-Z][A-Z'.-]*(\s+[A-Z][A-Z'.-]*)*\s*-?\s*\d{3,}$/;

/**
 * What to call a bank account. `name` is the bank's short name for it, `official` its
 * product name when the bank gives one.
 */
export function bankAccountName(input: { institution: string | null; name: string; official?: string | null; mask?: string | null }): string {
  const inst = input.institution ? shortInstitution(input.institution) : null;
  const raw = input.name.trim();
  const holderOnly = HOLDER_LABEL.test(raw);
  const digits = input.mask ?? raw.match(/(\d{4})\D*$/)?.[1] ?? null;
  if (holderOnly) {
    const product = input.official?.trim() && !HOLDER_LABEL.test(input.official.trim()) ? input.official.trim() : null;
    const base = product ? (inst && !product.toLowerCase().includes(inst.toLowerCase()) ? `${inst} ${product}` : product) : inst ?? 'Card';
    return digits ? `${base} ••${digits}` : base;
  }
  return input.institution ? `${input.institution} ${raw}` : raw;
}

/**
 * The same, for a name already stored (made before names were tidied):
 * "American Express (Canada) ISHPREET BAL -81008" → "Amex ••1008".
 */
export function displayAccountName(stored: string, institution: string | null, mask?: string | null): string {
  if (!institution || !stored.startsWith(institution)) return stored;
  const rest = stored.slice(institution.length).trim();
  if (!HOLDER_LABEL.test(rest)) return stored;
  return bankAccountName({ institution, name: rest, mask });
}
