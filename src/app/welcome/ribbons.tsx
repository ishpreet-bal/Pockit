import fs from 'node:fs';
import path from 'node:path';
import { MARKS } from './brand-marks';

/**
 * Two slow ribbons in one dark band: banks Pockit can connect to through Plaid,
 * and subscriptions it can spot in your transactions. One strip, no boxes: each
 * company shown by its own mark at a consistent height, with room around it.
 *
 * Accuracy
 * - Every bank is named by Plaid itself as supported: its Canadian coverage posts
 *   (RBC, TD, Scotiabank, BMO, CIBC, Tangerine, Desjardins, National Bank, Simplii)
 *   and its Trial-plan institution list (Chase, Bank of America, Wells Fargo,
 *   Capital One, Citi, U.S. Bank, PNC, American Express). Pockit asks Plaid for
 *   Canada and the US (src/lib/bank/plaid.ts).
 * - Subscriptions are recognised from your own transactions (recurring detection).
 * - No partnership is implied; the copy under the band says so.
 *
 * Artwork
 * - Official marks come from brand-marks.ts (Simple Icons and gilbarbara/logos,
 *   CC0 files of the companies' marks), drawn in the ribbon's colour.
 * - Where no official file was available to Pockit, the company's name is set in
 *   plain type; nothing is redrawn to look like a logo.
 * - To use a company's own artwork, put it at public/brands/<id>.svg: it replaces
 *   the name automatically, recoloured to match the strip.
 */

type Brand = { id: string; name: string; mark?: keyof typeof MARKS; show: 'wordmark' | 'mark+name' | 'name'; suffix?: string };

const BANKS: Brand[] = [
  { id: 'rbc', name: 'RBC', show: 'name' },
  { id: 'chase', name: 'Chase', mark: 'chase', show: 'mark+name' },
  { id: 'td', name: 'TD', show: 'name' },
  { id: 'bank-of-america', name: 'Bank of America', mark: 'bankofamerica', show: 'mark+name' },
  { id: 'scotiabank', name: 'Scotiabank', show: 'name' },
  { id: 'wells-fargo', name: 'Wells Fargo', show: 'name' }, // its mark is boxed text, unreadable this small
  { id: 'bmo', name: 'BMO', show: 'name' },
  { id: 'american-express', name: 'American Express', show: 'name' }, // likewise
  { id: 'cibc', name: 'CIBC', show: 'name' },
  { id: 'capital-one', name: 'Capital One', show: 'name' },
  { id: 'national-bank', name: 'National Bank', show: 'name' },
  { id: 'citi', name: 'Citi', show: 'name' },
  { id: 'desjardins', name: 'Desjardins', show: 'name' },
  { id: 'us-bank', name: 'U.S. Bank', show: 'name' },
  { id: 'tangerine', name: 'Tangerine', show: 'name' },
  { id: 'pnc', name: 'PNC', show: 'name' },
  { id: 'simplii', name: 'Simplii', show: 'name' },
];

const SERVICES: Brand[] = [
  { id: 'netflix', name: 'Netflix', mark: 'netflix', show: 'wordmark' },
  { id: 'spotify', name: 'Spotify', mark: 'spotify', show: 'wordmark' },
  { id: 'disney-plus', name: 'Disney+', show: 'name' },
  { id: 'youtube-premium', name: 'YouTube Premium', mark: 'youtube', show: 'wordmark', suffix: 'Premium' },
  { id: 'apple-tv', name: 'Apple TV+', mark: 'appletv', show: 'wordmark', suffix: '+' },
  { id: 'crave', name: 'Crave', show: 'name' },
  { id: 'prime-video', name: 'Prime Video', mark: 'primevideo', show: 'wordmark' },
  { id: 'paramount-plus', name: 'Paramount+', mark: 'paramount', show: 'mark+name' },
  { id: 'playstation-plus', name: 'PlayStation Plus', mark: 'playstation', show: 'mark+name' },
  { id: 'hulu', name: 'Hulu', mark: 'hulu', show: 'wordmark' },
  { id: 'icloud', name: 'iCloud+', mark: 'icloud', show: 'mark+name' },
  { id: 'audible', name: 'Audible', mark: 'audible', show: 'mark+name' },
  { id: 'crunchyroll', name: 'Crunchyroll', mark: 'crunchyroll', show: 'mark+name' },
  { id: 'duolingo', name: 'Duolingo', mark: 'duolingo', show: 'mark+name' },
  { id: 'uber-one', name: 'Uber One', mark: 'uber', show: 'wordmark', suffix: 'One' },
];

/** Official artwork someone has dropped into public/brands, by id. Read once per server start. */
const DROPPED = (() => {
  try { return new Set(fs.readdirSync(path.join(process.cwd(), 'public', 'brands')).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4))); }
  catch { return new Set<string>(); }
})();

/** Wordmarks are sized by height, with wide ones a little shorter so they carry the same weight. */
const HEIGHT = 26;
function Mark({ id, height }: { id: keyof typeof MARKS; height: number }) {
  const m = MARKS[id]!;
  return <svg viewBox={m.viewBox} height={height} width={Math.round(height * m.ratio)} fill="currentColor" aria-hidden className="block shrink-0" dangerouslySetInnerHTML={{ __html: m.body }} />;
}

function Item({ b }: { b: Brand }) {
  const label = 'text-[19px] font-semibold tracking-[-0.01em] whitespace-nowrap';
  let inner: React.ReactNode;
  if (DROPPED.has(b.id)) {
    // The company's own file, made to match the strip. A plain img on purpose: a
    // 26px SVG gains nothing from image optimisation.
    // eslint-disable-next-line @next/next/no-img-element
    inner = <img src={`/brands/${b.id}.svg`} alt="" height={HEIGHT} className="block h-[26px] w-auto brightness-0 invert" />;
  } else if (b.mark && b.show === 'wordmark') {
    const ratio = MARKS[b.mark]!.ratio;
    inner = (
      <span className={`flex items-center ${b.suffix === '+' ? 'gap-0.5' : 'gap-2'}`}>
        <Mark id={b.mark} height={ratio > 3 ? 22 : HEIGHT} />
        {b.suffix ? <span className={`${label} ${b.suffix.length > 1 ? 'text-[15px] font-medium opacity-80' : ''}`}>{b.suffix}</span> : null}
      </span>
    );
  } else if (b.mark) {
    inner = <span className="flex items-center gap-2.5"><Mark id={b.mark} height={24} /><span className={label}>{b.name}</span></span>;
  } else {
    inner = <span className={label}>{b.name}</span>;
  }
  return <li className="flex h-14 shrink-0 items-center px-7 text-[var(--ribbon-soft)] transition-colors duration-300 hover:text-[var(--ribbon-fg)] sm:px-9">{inner}</li>;
}

function Ribbon({ label, brands, reverse }: { label: string; brands: Brand[]; reverse?: boolean }) {
  return (
    <div>
      <p className="mb-1 px-4 text-center text-xs font-semibold uppercase tracking-[0.14em] text-[var(--ribbon-muted)]">{label}</p>
      <div className="pk-ribbon" data-reverse={reverse ? '' : undefined}>
        {/* Read once by screen readers; the moving copy is decoration. */}
        <ul className="sr-only" aria-label={label}>{brands.map((b) => <li key={b.id}>{b.name}</li>)}</ul>
        <div className="pk-ribbon-track" aria-hidden>
          {[0, 1].map((copy) => <ul key={copy} className="pk-ribbon-set">{brands.map((b) => <Item key={b.id} b={b} />)}</ul>)}
        </div>
      </div>
    </div>
  );
}

export function Ribbons() {
  return (
    <div className="pk-ribbon-band space-y-7 py-10">
      <Ribbon label="Banks you can connect through Plaid" brands={BANKS} />
      <Ribbon label="Subscriptions Pockit can spot in your transactions" brands={SERVICES} reverse />
    </div>
  );
}
