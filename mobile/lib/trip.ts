import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { api } from '@/lib/api';
import { PREVIEW } from '@/lib/session';

/** Plan a trip: the saved car, place search and routes — with sample answers in the demo. */

export interface Vehicle {
  id: number; year: number; make: string; model: string; detail: string;
  city: number; highway: number; electric: boolean;
  fuel: 'regular' | 'premium' | 'midgrade' | 'diesel' | 'electric';
  vehicleClass: string;
  custom?: boolean;
}
export interface Place { name: string; address: string; lat: number; lon: number; country?: string | null; region?: string | null; city?: string | null }
export interface Route {
  distanceKm: number; durationMin: number; points: [number, number][]; source: 'google' | 'osm' | 'demo';
  tolls?: boolean | null; highways?: boolean | null; tollCost?: { amount: number; currency: string } | null; note?: string | null;
  /** Other ways to go, when the map service offers them. */
  alternatives?: Omit<Route, 'source' | 'note' | 'alternatives'>[];
}
export interface Avoid { tolls: boolean; highways: boolean }
export interface LocalPrice {
  perLitre: number; currency: string; fuel: string; area: string; period: string;
  frequency: 'monthly' | 'weekly'; source: string; sourceUrl: string;
}

const memory = new Map<string, string>();
async function read(key: string) {
  if (Platform.OS !== 'web') return SecureStore.getItemAsync(`pockit.trip.${key}`);
  try { return globalThis.localStorage?.getItem(`pockit.trip.${key}`) ?? memory.get(key) ?? null; } catch { return memory.get(key) ?? null; }
}
async function write(key: string, v: string) {
  if (Platform.OS !== 'web') return SecureStore.setItemAsync(`pockit.trip.${key}`, v);
  memory.set(key, v);
  try { globalThis.localStorage?.setItem(`pockit.trip.${key}`, v); } catch { /* private browsing uses memory */ }
}

/** Kept on this device only (the phone's secure storage, or this browser): never sent to Pockit's servers. */
export interface TripSettings { vehicle: Vehicle | null; own: string; price: string; tank: string; priceCurrency?: string; home?: Place | null }
export async function loadSettings(): Promise<TripSettings> {
  try { const raw = await read(PREVIEW ? 'settings.demo' : 'settings'); if (raw) return { vehicle: null, own: '', price: '', tank: '', ...JSON.parse(raw) }; } catch { /* first time */ }
  return { vehicle: PREVIEW ? DEMO_CAR : null, own: '', price: '', tank: '' };
}
let pendingSave = Promise.resolve();
export function saveSettings(s: Partial<TripSettings>) {
  const key = PREVIEW ? 'settings.demo' : 'settings';
  // Edits can arrive together while SecureStore is still writing the last one.
  pendingSave = pendingSave.catch(() => {}).then(async () => {
    const raw = await read(key);
    const cur = raw ? JSON.parse(raw) as TripSettings : { vehicle: key.endsWith('.demo') ? DEMO_CAR : null, own: '', price: '', tank: '' };
    await write(key, JSON.stringify({ ...cur, ...s }));
  });
  return pendingSave;
}

/* ---------------- the car picker ---------------- */

const DEMO_CAR: Vehicle = { id: 37724, year: 2017, make: 'Toyota', model: 'Camry', detail: '2.5L · 4 cyl · Auto (S6)', city: 9.8, highway: 7.13, electric: false, fuel: 'regular', vehicleClass: 'Midsize Cars' };
// Offline samples only (no server to ask): the one sample car, so the menu never
// offers a make or model it can't price honestly.
const DEMO_MENU: Record<string, string[]> = {
  '': ['2017'],
  y: ['Toyota'],
  m: ['Camry'],
};

export async function vehicleMenu(year?: string, make?: string, model?: string): Promise<{ items?: string[]; versions?: { id: number; detail: string }[] }> {
  if (PREVIEW) {
    if (model) return { versions: [{ id: DEMO_CAR.id, detail: DEMO_CAR.detail }] };
    return { items: DEMO_MENU[make ? 'm' : year ? 'y' : '']! };
  }
  const q = new URLSearchParams();
  if (year) q.set('year', year);
  if (make) q.set('make', make);
  if (model) q.set('model', model);
  return api(`/api/mobile/vehicles?${q.toString()}`);
}

export async function getVehicle(id: number, label?: { year: string; make: string; model: string }): Promise<Vehicle> {
  if (PREVIEW) return label ? { ...DEMO_CAR, year: Number(label.year), make: label.make, model: label.model } : DEMO_CAR;
  return (await api<{ vehicle: Vehicle }>(`/api/mobile/vehicles?id=${id}`)).vehicle;
}

/* ---------------- places and routes ---------------- */

const DEMO_PLACES: Place[] = [
  { name: 'CN Tower', address: '290 Bremner Blvd, Toronto, ON', lat: 43.6426, lon: -79.3871 },
  { name: 'Parliament Hill', address: 'Wellington St, Ottawa, ON', lat: 45.4236, lon: -75.7009 },
  { name: 'Square One', address: '100 City Centre Dr, Mississauga, ON', lat: 43.5931, lon: -79.6424 },
  { name: 'Niagara Falls', address: 'Niagara Falls, ON', lat: 43.0896, lon: -79.0849 },
];

export async function searchPlaces(q: string, near?: { lat: number; lon: number } | null): Promise<Place[]> {
  if (PREVIEW) return DEMO_PLACES.filter((p) => `${p.name} ${p.address}`.toLowerCase().includes(q.toLowerCase())).concat(DEMO_PLACES).slice(0, 4);
  const p = new URLSearchParams({ q });
  if (near) { p.set('lat', String(near.lat)); p.set('lon', String(near.lon)); }
  return (await api<{ places: Place[] }>(`/api/mobile/places?${p.toString()}`)).places;
}

export async function nameHere(lat: number, lon: number): Promise<Place> {
  if (PREVIEW) return { name: 'Current location', address: 'Toronto, ON', lat, lon };
  return (await api<{ place: Place }>(`/api/mobile/places?lat=${lat}&lon=${lon}`)).place;
}

export async function route(from: Place, to: Place, avoid: Avoid = { tolls: false, highways: false }): Promise<Route> {
  if (PREVIEW) {
    // A straight-ish line is fine for the demo; distance from the real Toronto–Ottawa drive scaled by crow-flies.
    // Leaving out highways makes it longer and slower, the way it would be.
    const km = haversine(from, to) * (avoid.highways ? 1.4 : 1.25);
    return { distanceKm: km, durationMin: km / (avoid.highways ? 60 : 85) * 60, points: [[from.lat, from.lon], [to.lat, to.lon]], source: 'demo', tolls: false, highways: !avoid.highways, tollCost: null, note: null };
  }
  const q = new URLSearchParams({ from: `${from.lat},${from.lon}`, to: `${to.lat},${to.lon}` });
  if (avoid.tolls) q.set('tolls', 'avoid');
  if (avoid.highways) q.set('highways', 'avoid');
  return (await api<{ route: Route }>(`/api/mobile/route?${q.toString()}`)).route;
}

/** The latest official average pump price near a place (or a typed city). Null where none is published. */
export async function localPrice(where: { place?: Place; city?: string }, fuel: 'regular' | 'midgrade' | 'premium' | 'diesel'): Promise<{ price: LocalPrice | null; place: string | null }> {
  if (PREVIEW) {
    return { price: { perLitre: fuel === 'premium' ? 1.79 : fuel === 'diesel' ? 1.66 : 1.52, currency: 'CAD', fuel, area: 'Toronto', period: '2026-09-01', frequency: 'monthly', source: 'Statistics Canada', sourceUrl: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810000101' }, place: where.city ?? null };
  }
  const q = new URLSearchParams({ fuel });
  if (where.city) q.set('city', where.city);
  else if (where.place) {
    q.set('lat', String(where.place.lat)); q.set('lon', String(where.place.lon));
    if (where.place.country) q.set('country', where.place.country);
    if (where.place.region) q.set('region', where.place.region);
  }
  return api(`/api/mobile/fuel-price?${q.toString()}`);
}

function haversine(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371, r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** A starting price when they haven't set one — roughly the Canadian average, by fuel. */
export function defaultPrice(v: Vehicle | null): number {
  switch (v?.fuel) {
    case 'premium': return 1.85;
    case 'midgrade': return 1.72;
    case 'diesel': return 1.70;
    case 'electric': return 0.15;
    default: return 1.55;
  }
}
