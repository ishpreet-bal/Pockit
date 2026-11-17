import 'server-only';

/**
 * Today's fuel price where you are, from official published averages.
 *
 * - Canada: Statistics Canada table 18-10-0001-01, the monthly average pump
 *   price in 18 cities (cents per litre, self-serve). Free, no key.
 * - United States: the U.S. Energy Information Administration's weekly retail
 *   survey, by city, state or region ($ per US gallon). Free key in EIA_API_KEY.
 *
 * Nowhere else publishes a free, official, current price we can use, and
 * scraping station apps breaks their terms, so for other places the person
 * enters the price at the pump and the app remembers it for that city.
 * These are averages: a single station can be 10–20 cents either way.
 */

export type Fuel = 'regular' | 'midgrade' | 'premium' | 'diesel';
export interface LocalPrice {
  /** Per litre, in `currency`. */
  perLitre: number;
  currency: 'CAD' | 'USD';
  fuel: Fuel;
  /** The place the average is for, e.g. "Toronto" or "California". */
  area: string;
  /** The period the average covers (ISO date it starts). */
  period: string;
  frequency: 'monthly' | 'weekly';
  source: 'Statistics Canada' | 'U.S. Energy Information Administration';
  sourceUrl: string;
}
export interface Where { lat: number; lon: number; country?: string | null; region?: string | null }

const LITRES_PER_US_GALLON = 3.785411784;
const km = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const R = 6371, r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export async function localPrice(where: Where, fuel: Fuel): Promise<LocalPrice | null> {
  const country = where.country?.toUpperCase() ?? guessCountry(where);
  if (country === 'CA') return canada(where, fuel);
  if (country === 'US') return unitedStates(where, fuel);
  return null;
}

/** Without a country from the map, a rough box is enough to tell Canada from the US for the cities we cover. */
function guessCountry(w: Where): string | null {
  const nearCa = CA_CITIES.some((c) => km(w, c) < 150);
  const nearUs = US_CITIES.some((c) => km(w, c) < 150);
  return nearCa && !nearUs ? 'CA' : nearUs && !nearCa ? 'US' : null;
}

/* ------------------------------ Canada ------------------------------ */

const STATCAN = 'https://www150.statcan.gc.ca/t1/wds/rest';
const STATCAN_TABLE = 18100001;
export const CA_CITIES = [
  { name: "St. John's", lat: 47.56, lon: -52.71 }, { name: 'Charlottetown', lat: 46.24, lon: -63.13 },
  { name: 'Halifax', lat: 44.65, lon: -63.58 }, { name: 'Saint John', lat: 45.27, lon: -66.06 },
  { name: 'Quebec', lat: 46.81, lon: -71.21 }, { name: 'Montreal', lat: 45.5, lon: -73.57 },
  { name: 'Ottawa-Gatineau', lat: 45.42, lon: -75.7 }, { name: 'Toronto', lat: 43.65, lon: -79.38 },
  { name: 'Thunder Bay', lat: 48.38, lon: -89.25 }, { name: 'Winnipeg', lat: 49.9, lon: -97.14 },
  { name: 'Regina', lat: 50.45, lon: -104.62 }, { name: 'Saskatoon', lat: 52.13, lon: -106.67 },
  { name: 'Edmonton', lat: 53.55, lon: -113.49 }, { name: 'Calgary', lat: 51.05, lon: -114.07 },
  { name: 'Vancouver', lat: 49.28, lon: -123.12 }, { name: 'Victoria', lat: 48.43, lon: -123.37 },
  { name: 'Whitehorse', lat: 60.72, lon: -135.06 }, { name: 'Yellowknife', lat: 62.45, lon: -114.37 },
];

interface Member { memberId: number; memberNameEn: string }
export interface StatcanMeta { object?: { dimension?: { dimensionPositionId: number; dimensionNameEn: string; member: Member[] }[] } }
export interface StatcanData { status?: string; object?: { vectorDataPoint?: { refPer: string; value: number | string | null }[] } }

/** Which table row to read: the nearest city within 200 km, otherwise the Canada average. */
export function pickCanada(meta: StatcanMeta, where: Where, fuel: Fuel): { coordinate: string; area: string } | null {
  const dims = meta.object?.dimension ?? [];
  const geo = dims.find((d) => /geograph/i.test(d.dimensionNameEn));
  const type = dims.find((d) => /fuel/i.test(d.dimensionNameEn));
  if (!geo || !type) return null;
  const nearest = CA_CITIES.map((c) => ({ c, d: km(where, c) })).sort((a, b) => a.d - b.d)[0];
  const city = nearest && nearest.d <= 200 ? geo.member.find((m) => plain(m.memberNameEn).startsWith(plain(nearest.c.name))) : undefined;
  const area = city ?? geo.member.find((m) => plain(m.memberNameEn) === 'canada');
  // Self-serve is what nearly everyone pays; midgrade isn't published, so it reads as regular.
  const want = fuel === 'diesel' ? /^diesel.*self/ : fuel === 'premium' ? /^premium.*self/ : /^regular.*self/;
  const kind = type.member.find((m) => want.test(plain(m.memberNameEn)));
  if (!area || !kind) return null;
  const coord = Array(10).fill(0);
  coord[geo.dimensionPositionId - 1] = area.memberId;
  coord[type.dimensionPositionId - 1] = kind.memberId;
  return { coordinate: coord.join('.'), area: city ? nearest!.c.name : 'Canada' };
}

async function canada(where: Where, fuel: Fuel): Promise<LocalPrice | null> {
  const metaRes = await fetch(`${STATCAN}/getCubeMetadata`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify([{ productId: STATCAN_TABLE }]),
    signal: AbortSignal.timeout(10_000), next: { revalidate: 7 * 86_400 },
  });
  if (!metaRes.ok) throw new Error(`statcan meta ${metaRes.status}`);
  const meta = ((await metaRes.json()) as StatcanMeta[])[0];
  const pick = meta ? pickCanada(meta, where, fuel) : null;
  if (!pick) return null;
  const res = await fetch(`${STATCAN}/getDataFromCubePidCoordAndLatestNPeriods`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify([{ productId: STATCAN_TABLE, coordinate: pick.coordinate, latestN: 1 }]),
    signal: AbortSignal.timeout(10_000), next: { revalidate: 12 * 3600 },
  });
  if (!res.ok) throw new Error(`statcan data ${res.status}`);
  return readCanada(((await res.json()) as StatcanData[])[0], pick.area, fuel);
}

export function readCanada(d: StatcanData | undefined, area: string, fuel: Fuel): LocalPrice | null {
  const point = d?.object?.vectorDataPoint?.[0];
  const cents = point ? Number(point.value) : NaN;
  if (!point || !Number.isFinite(cents) || cents <= 0) return null;
  return {
    perLitre: Math.round(cents) / 100, currency: 'CAD', fuel, area, period: point.refPer.slice(0, 10), frequency: 'monthly',
    source: 'Statistics Canada', sourceUrl: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810000101',
  };
}

/* ------------------------------ United States ------------------------------ */

export const US_CITIES = [
  { code: 'YBOS', name: 'Boston', lat: 42.36, lon: -71.06 }, { code: 'YORD', name: 'Chicago', lat: 41.88, lon: -87.63 },
  { code: 'YCLE', name: 'Cleveland', lat: 41.5, lon: -81.69 }, { code: 'YDEN', name: 'Denver', lat: 39.74, lon: -104.99 },
  { code: 'Y44HO', name: 'Houston', lat: 29.76, lon: -95.37 }, { code: 'Y05LA', name: 'Los Angeles', lat: 34.05, lon: -118.24 },
  { code: 'YMIA', name: 'Miami', lat: 25.76, lon: -80.19 }, { code: 'Y35NY', name: 'New York City', lat: 40.71, lon: -74.01 },
  { code: 'Y05SF', name: 'San Francisco', lat: 37.77, lon: -122.42 }, { code: 'Y48SE', name: 'Seattle', lat: 47.61, lon: -122.33 },
];
const STATES: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE',
  'district of columbia': 'DC', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA',
  kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ',
  'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR',
  pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT',
  vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
};
const STATE_SERIES = new Set(['CA', 'CO', 'FL', 'MA', 'MN', 'NY', 'OH', 'TX', 'WA']);
const PADD: [string, string, string[]][] = [
  ['R1X', 'New England', ['CT', 'ME', 'MA', 'NH', 'RI', 'VT']],
  ['R1Y', 'Central Atlantic', ['DE', 'DC', 'MD', 'NJ', 'NY', 'PA']],
  ['R1Z', 'Lower Atlantic', ['FL', 'GA', 'NC', 'SC', 'VA', 'WV']],
  ['R20', 'Midwest', ['IL', 'IN', 'IA', 'KS', 'KY', 'MI', 'MN', 'MO', 'NE', 'ND', 'SD', 'OH', 'OK', 'TN', 'WI']],
  ['R30', 'Gulf Coast', ['AL', 'AR', 'LA', 'MS', 'NM', 'TX']],
  ['R40', 'Rocky Mountain', ['CO', 'ID', 'MT', 'UT', 'WY']],
  ['R50', 'West Coast', ['AK', 'AZ', 'CA', 'HI', 'NV', 'OR', 'WA']],
];
const PRODUCT: Record<Fuel, string> = { regular: 'EPMR', midgrade: 'EPMM', premium: 'EPMP', diesel: 'EPD2D' };

/** The most local series first: the city within 60 km, then the state, then its region, then the country. */
export function usAreas(where: Where): { code: string; name: string }[] {
  const out: { code: string; name: string }[] = [];
  const city = US_CITIES.find((c) => km(where, c) <= 60);
  if (city) out.push({ code: city.code, name: city.name });
  const raw = (where.region ?? '').trim();
  const st = raw.length === 2 ? raw.toUpperCase() : STATES[raw.toLowerCase()];
  if (st && STATE_SERIES.has(st)) out.push({ code: `S${st}`, name: Object.keys(STATES).find((k) => STATES[k] === st)!.replace(/\b\w/g, (x) => x.toUpperCase()) });
  const padd = st ? PADD.find(([, , list]) => list.includes(st)) : undefined;
  if (padd) out.push({ code: padd[0], name: padd[1] });
  out.push({ code: 'NUS', name: 'U.S.' });
  return out;
}

export interface EiaData { response?: { data?: { period: string; duoarea: string; value: number | string | null }[] } }

export function readUs(j: EiaData, areas: { code: string; name: string }[], fuel: Fuel): LocalPrice | null {
  const rows = j.response?.data ?? [];
  for (const a of areas) {
    const row = rows.filter((r) => r.duoarea === a.code && Number(r.value) > 0).sort((x, y) => y.period.localeCompare(x.period))[0];
    if (!row) continue;
    return {
      perLitre: Math.round((Number(row.value) / LITRES_PER_US_GALLON) * 1000) / 1000, currency: 'USD', fuel, area: a.name,
      period: row.period, frequency: 'weekly', source: 'U.S. Energy Information Administration',
      sourceUrl: 'https://www.eia.gov/petroleum/gasdiesel/',
    };
  }
  return null;
}

async function unitedStates(where: Where, fuel: Fuel): Promise<LocalPrice | null> {
  const key = process.env.EIA_API_KEY?.trim();
  if (!key) return null;
  const areas = usAreas(where);
  const url = new URL('https://api.eia.gov/v2/petroleum/pri/gnd/data/');
  url.searchParams.set('api_key', key);
  url.searchParams.set('frequency', 'weekly');
  url.searchParams.append('data[0]', 'value');
  url.searchParams.append('facets[product][]', PRODUCT[fuel]);
  for (const a of areas) url.searchParams.append('facets[duoarea][]', a.code);
  url.searchParams.set('sort[0][column]', 'period');
  url.searchParams.set('sort[0][direction]', 'desc');
  url.searchParams.set('length', String(areas.length * 3));
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), next: { revalidate: 12 * 3600 } });
  if (!res.ok) throw new Error(`eia ${res.status}`);
  return readUs((await res.json()) as EiaData, areas, fuel);
}
