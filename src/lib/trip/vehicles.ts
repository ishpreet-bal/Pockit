import 'server-only';
import data from './vehicles-data.json';

/**
 * EPA-rated gasoline, diesel and electric cars, by year → make → model → version.
 *
 * The snapshot is refreshed with npm run vehicles:update. Newer years come
 * live from fueleconomy.gov's free web service, which has the current model
 * year as soon as it's rated; if that site is unreachable the bundled list
 * still works for older cars. Both use the EPA's own vehicle ids.
 */

type Row = [number, number, string, string, string, number | null, number | null, string, number | null, number | null, string];
const ROWS = data as unknown as Row[];
const BUNDLED_TO = ROWS.reduce((max, row) => Math.max(max, row[1]), 0);
const BY_ID = new Map(ROWS.map((row) => [row[0], row]));
/** Year, then make: picking a car shouldn't read through every car since 1984. */
const BY_YEAR = new Map<number, Map<string, Row[]>>();
for (const row of ROWS) {
  let ofYear = BY_YEAR.get(row[1]);
  if (!ofYear) BY_YEAR.set(row[1], ofYear = new Map());
  const ofMake = ofYear.get(row[2]);
  if (ofMake) ofMake.push(row); else ofYear.set(row[2], [row]);
}
const rowsOf = (year: number, make: string) => BY_YEAR.get(year)?.get(make) ?? [];
const EPA = 'https://www.fueleconomy.gov/ws/rest/vehicle';

export interface Vehicle {
  id: number;
  year: number;
  make: string;
  model: string;
  detail: string;
  /** L/100km, or kWh/100km when electric. */
  city: number;
  highway: number;
  electric: boolean;
  fuel: 'regular' | 'premium' | 'midgrade' | 'diesel' | 'electric';
  vehicleClass: string;
}

const FUEL: Record<string, Vehicle['fuel']> = { R: 'regular', P: 'premium', M: 'midgrade', D: 'diesel', E: 'electric' };
const uniq = (xs: string[]) => [...new Set(xs)].sort((a, b) => a.localeCompare(b));

function fromRow(r: Row): Vehicle {
  const electric = r[7] === 'E';
  return {
    id: r[0], year: r[1], make: r[2], model: r[3], detail: r[4],
    city: (electric ? r[8] : r[5]) ?? 0, highway: (electric ? r[9] : r[6]) ?? 0,
    electric, fuel: FUEL[r[7]] ?? 'regular', vehicleClass: r[10],
  };
}

async function epa<T>(path: string): Promise<T> {
  const res = await fetch(`${EPA}${path}`, { headers: { accept: 'application/json' }, next: { revalidate: 86_400 }, signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`EPA ${res.status}`);
  return res.json() as Promise<T>;
}

interface Menu { menuItem?: { text: string; value: string } | { text: string; value: string }[] }
const items = (m: Menu) => (m.menuItem ? (Array.isArray(m.menuItem) ? m.menuItem : [m.menuItem]) : []);

export async function years(): Promise<number[]> {
  const bundled = [...new Set(ROWS.map((r) => r[1]))];
  // Current cars must work without waiting for a third-party service.
  if (BUNDLED_TO >= new Date().getUTCFullYear() + 1) return bundled.sort((a, b) => b - a);
  try {
    const live = items(await epa<Menu>('/menu/year')).map((i) => Number(i.value)).filter((y) => Number.isInteger(y) && y >= 1984 && y <= new Date().getUTCFullYear() + 2);
    return [...new Set([...live, ...bundled])].sort((a, b) => b - a);
  } catch {
    return bundled.sort((a, b) => b - a);
  }
}

export async function makes(year: number): Promise<string[]> {
  if (year <= BUNDLED_TO) return uniq([...(BY_YEAR.get(year)?.keys() ?? [])]);
  return uniq(items(await epa<Menu>(`/menu/make?year=${year}`)).map((i) => i.text));
}

export async function models(year: number, make: string): Promise<string[]> {
  if (year <= BUNDLED_TO) return uniq(rowsOf(year, make).map((r) => r[3]));
  return uniq(items(await epa<Menu>(`/menu/model?year=${year}&make=${encodeURIComponent(make)}`)).map((i) => i.text));
}

/**
 * The versions of a model, each listed once. The EPA data often has the same
 * label more than once: sometimes the very same car under two IDs (shown once),
 * sometimes different cars it doesn't name apart, like a regular and a turbo
 * engine (each keeps its own line, labelled with its rated fuel use so the
 * difference is visible).
 */
export async function versions(year: number, make: string, model: string): Promise<{ id: number; detail: string }[]> {
  if (year <= BUNDLED_TO) {
    return distinctVersions(rowsOf(year, make).filter((r) => r[3] === model).map(fromRow));
  }
  const menu = items(await epa<Menu>(`/menu/options?year=${year}&make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}`))
    .map((i) => ({ id: Number(i.value), detail: i.text }));
  const count = new Map<string, number>();
  return menu.map((v) => {
    const n = (count.get(v.detail) ?? 0) + 1;
    count.set(v.detail, n);
    const total = menu.filter((m) => m.detail === v.detail).length;
    return total > 1 ? { id: v.id, detail: `${v.detail} (version ${n} of ${total})` } : v;
  });
}

/** One line per real version: exact repeats folded together, look-alikes told apart by fuel use. */
export function distinctVersions(cars: Vehicle[]): { id: number; detail: string }[] {
  const unit = (v: Vehicle) => (v.electric ? 'kWh' : 'L');
  const figures = (v: Vehicle) => `${v.city.toFixed(1)}|${v.highway.toFixed(1)}|${v.fuel}`;
  const out: { id: number; detail: string }[] = [];
  const groups = new Map<string, Vehicle[]>();
  for (const v of cars) groups.set(v.detail, [...(groups.get(v.detail) ?? []), v]);
  for (const [detail, group] of groups) {
    // Keep the first ID of exact repeats, so a car someone already chose still resolves the same way.
    const unique: Vehicle[] = [];
    for (const v of group) if (!unique.some((u) => figures(u) === figures(v))) unique.push(v);
    if (unique.length === 1) { out.push({ id: unique[0]!.id, detail }); continue; }
    const cityAlone = new Set(unique.map((v) => v.city.toFixed(1))).size === unique.length;
    for (const v of unique.sort((x, y) => x.city - y.city)) {
      const use = cityAlone ? `${v.city.toFixed(1)} ${unit(v)}/100 km city` : `${v.city.toFixed(1)} city, ${v.highway.toFixed(1)} highway ${unit(v)}/100 km`;
      out.push({ id: v.id, detail: `${detail} · ${use}${v.fuel === 'premium' ? ' · premium' : ''}` });
    }
  }
  return out;
}

interface EpaVehicle {
  id: string; year: string; make: string; model: string; trany?: string; drive?: string; displ?: string; cylinders?: string; atvType?: string;
  city08: string; highway08: string; cityE?: string; highwayE?: string; fuelType1: string; VClass: string;
}

export async function vehicle(id: number): Promise<Vehicle | null> {
  const row = BY_ID.get(id);
  if (row) return fromRow(row);
  const v = await epa<EpaVehicle>(`/${id}`);
  if (Number(v.id) !== id || !v.make || !v.model || !['Regular Gasoline', 'Premium Gasoline', 'Midgrade Gasoline', 'Diesel', 'Electricity'].includes(v.fuelType1)) return null;
  const electric = v.fuelType1 === 'Electricity';
  const mpgToL = (mpg: string) => (Number(mpg) > 0 ? 235.215 / Number(mpg) : 0);
  const kwh = (x?: string) => (Number(x) > 0 ? Number(x) / 1.609344 : 0);
  const fuel = electric ? 'electric' : v.fuelType1.startsWith('Premium') ? 'premium' : v.fuelType1.startsWith('Midgrade') ? 'midgrade' : v.fuelType1 === 'Diesel' ? 'diesel' : 'regular';
  const city = electric ? kwh(v.cityE) : mpgToL(v.city08);
  const highway = electric ? kwh(v.highwayE) : mpgToL(v.highway08);
  if (!Number.isFinite(city) || !Number.isFinite(highway) || city <= 0 || highway <= 0) return null;
  return {
    id: Number(v.id), year: Number(v.year), make: v.make, model: v.model,
    detail: [v.displ && !electric ? `${Number(v.displ).toFixed(1)}L` : '', v.cylinders && !electric ? `${v.cylinders} cyl` : '', v.trany ?? '', v.drive, v.atvType && v.atvType !== 'null' ? v.atvType : ''].filter(Boolean).join(' · '),
    city, highway,
    electric, fuel, vehicleClass: v.VClass,
  };
}
