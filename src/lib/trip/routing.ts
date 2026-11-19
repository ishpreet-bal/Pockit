import 'server-only';

/**
 * Finding places and driving routes.
 *
 * With GOOGLE_MAPS_API_KEY set this uses Google (Places text search + the
 * Routes API) — the most accurate distances, and traffic-aware times. Without
 * a key it falls back to free OpenStreetMap services (Photon for search, the
 * public OSRM server for routes), which are good for trying the feature but
 * have no uptime promise, so production should set the key.
 */

export interface Place { name: string; address: string; lat: number; lon: number; country?: string | null; region?: string | null; city?: string | null }
export interface Avoid { tolls?: boolean; highways?: boolean }
export interface Route {
  distanceKm: number; durationMin: number; points: [number, number][]; source: 'google' | 'osm';
  /** Whether the route uses toll roads / highways (null when the map service can't say). */
  tolls: boolean | null; highways: boolean | null;
  /** Estimated tolls, when Google knows them for this road. */
  tollCost: { amount: number; currency: string } | null;
  /** Set when an avoid option couldn't be honoured, e.g. no toll-free road exists. */
  note: string | null;
  /** Other ways to go (up to two), when the map service offers them. */
  alternatives?: RouteOption[];
}
export type RouteOption = Omit<Route, 'source' | 'note' | 'alternatives'>;
const option = (r: Route): RouteOption => ({ distanceKm: r.distanceKm, durationMin: r.durationMin, points: r.points, tolls: r.tolls, highways: r.highways, tollCost: r.tollCost });

const KEY = () => process.env.GOOGLE_MAPS_API_KEY?.trim() || null;
const UA = { 'user-agent': 'Pockit/1.0 (personal finance app)' };

export async function searchPlaces(q: string, near?: { lat: number; lon: number }): Promise<Place[]> {
  const key = KEY();
  if (key) {
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.location,places.addressComponents' },
      body: JSON.stringify({
        textQuery: q, pageSize: 6,
        ...(near ? { locationBias: { circle: { center: { latitude: near.lat, longitude: near.lon }, radius: 50_000 } } } : {}),
      }),
    });
    if (!res.ok) throw new Error(`places ${res.status}`);
    type Part = { longText?: string; shortText?: string; types?: string[] };
    const j = (await res.json()) as { places?: { displayName?: { text: string }; formattedAddress?: string; location: { latitude: number; longitude: number }; addressComponents?: Part[] }[] };
    const part = (parts: Part[] | undefined, t: string) => parts?.find((x) => x.types?.includes(t));
    return (j.places ?? []).map((p) => ({
      name: p.displayName?.text ?? p.formattedAddress ?? q, address: p.formattedAddress ?? '', lat: p.location.latitude, lon: p.location.longitude,
      country: part(p.addressComponents, 'country')?.shortText?.toUpperCase() ?? null,
      region: part(p.addressComponents, 'administrative_area_level_1')?.longText ?? null,
      city: part(p.addressComponents, 'locality')?.longText ?? null,
    }));
  }
  // Free OpenStreetMap search: Photon first; if it's down, busy or finds nothing,
  // Nominatim (the OpenStreetMap Foundation's own geocoder) gets a turn. A street
  // address Photon didn't find to the door (no result with that house number) is
  // checked with Nominatim too, and its answer comes first.
  const query = expandPlaceQuery(q);
  const number = query.match(/^\s*(\d+[a-z]?)\s+\S/i)?.[1]?.toLowerCase() ?? null;
  let photonError: unknown = null;
  let found: Place[] = [];
  try { found = await photon(query, near); } catch (e) { photonError = e; }
  const exact = (p: Place) => number !== null && `${p.name} ${p.address}`.toLowerCase().split(/[\s,]+/).includes(number);
  if (found.length && (!number || found.some(exact))) return dedupePlaces(number ? [...found.filter(exact), ...found.filter((p) => !exact(p))] : found);
  try {
    const more = await nominatim(query);
    return dedupePlaces([...more.filter(exact), ...found.filter(exact), ...more.filter((p) => !exact(p)), ...found.filter((p) => !exact(p))]);
  } catch (e) {
    if (found.length) return dedupePlaces(found);
    throw photonError ?? e;
  }
}

/** Short names people type that the free geocoders don't all know. */
const ALIASES: [RegExp, string][] = [
  [/^nyc$/i, 'New York City'], [/^n\.?y\.?c\.?$/i, 'New York City'], [/^la$/i, 'Los Angeles'], [/^sf$/i, 'San Francisco'],
  [/^(dc|d\.c\.)$/i, 'Washington, DC'], [/^mtl$/i, 'Montréal'], [/^(gta|the 6ix|the six)$/i, 'Toronto'], [/^yyc$/i, 'Calgary'], [/^yvr$/i, 'Vancouver'],
];
export function expandPlaceQuery(q: string): string {
  const t = q.trim();
  for (const [re, full] of ALIASES) if (re.test(t)) return full;
  // "123 Main St, NYC" → "…, New York City"
  return t.replace(/,\s*nyc\s*$/i, ', New York City');
}

/** The same place twice (two geocoders, or one listing it twice) is shown once. */
export function dedupePlaces(places: Place[]): Place[] {
  const seen = new Set<string>();
  return places.filter((p) => {
    const k = `${p.name.toLowerCase()}|${p.lat.toFixed(3)}|${p.lon.toFixed(3)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 6);
}

/** Photon search. "Near me" is a gentle nudge (bias scale 0.1), so a city across the border still comes first when you type its name. */
export async function photon(q: string, near?: { lat: number; lon: number }): Promise<Place[]> {
  const url = new URL('https://photon.komoot.io/api/');
  url.searchParams.set('q', q); url.searchParams.set('limit', '6'); url.searchParams.set('lang', 'en');
  if (near) { url.searchParams.set('lat', String(near.lat)); url.searchParams.set('lon', String(near.lon)); url.searchParams.set('location_bias_scale', '0.1'); }
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8_000) });
  if (!res.ok) throw new Error(`photon ${res.status}`);
  return fromPhoton((await res.json()) as PhotonResponse, q);
}

export interface PhotonResponse { features?: { geometry: { coordinates: [number, number] }; properties: Record<string, string | undefined> }[] }
export function fromPhoton(j: PhotonResponse, q: string): Place[] {
  return (j.features ?? []).map((f) => {
    const p = f.properties;
    const name = p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || q;
    const address = [p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.street, p.city, p.state, p.country].filter((x) => x && x !== name).join(', ');
    return { name, address, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], country: p.countrycode?.toUpperCase() ?? null, region: p.state ?? null, city: p.city ?? (p.type === 'city' ? p.name : null) ?? null };
  });
}

/** Nominatim search (OpenStreetMap). Used sparingly, as its usage policy asks. */
export async function nominatim(q: string): Promise<Place[]> {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', q); url.searchParams.set('format', 'jsonv2'); url.searchParams.set('limit', '6'); url.searchParams.set('addressdetails', '1');
  const res = await fetch(url, { headers: { ...UA, 'accept-language': 'en' }, signal: AbortSignal.timeout(8_000) });
  if (!res.ok) throw new Error(`nominatim ${res.status}`);
  return fromNominatim((await res.json()) as NominatimResult[]);
}

export interface NominatimResult { lat: string; lon: string; name?: string; display_name: string; address?: Record<string, string | undefined> }
export function fromNominatim(rows: NominatimResult[]): Place[] {
  return rows.map((r) => {
    const a = r.address ?? {};
    const street = a.house_number && a.road ? `${a.house_number} ${a.road}` : a.road;
    const city = a.city ?? a.town ?? a.village ?? null;
    const name = r.name || street || city || r.display_name.split(',')[0]!;
    const address = [street, city, a.state, a.country].filter((x) => x && x !== name).join(', ');
    return { name, address, lat: Number(r.lat), lon: Number(r.lon), country: a.country_code?.toUpperCase() ?? null, region: a.state ?? null, city };
  }).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
}

export async function reverse(lat: number, lon: number): Promise<Place> {
  const fallback = { name: 'Current location', address: `${lat.toFixed(4)}, ${lon.toFixed(4)}`, lat, lon };
  const key = KEY();
  if (key) {
    // Google's Geocoding API: the street address at these coordinates. The coordinates
    // themselves are kept, so the route starts exactly where you are.
    try {
      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.searchParams.set('latlng', `${lat},${lon}`); url.searchParams.set('key', key); url.searchParams.set('result_type', 'street_address|premise|route');
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      const j = (await res.json()) as { results?: { formatted_address: string; address_components: { long_name: string; short_name: string; types: string[] }[] }[] };
      const r = j.results?.[0];
      if (res.ok && r) {
        const part = (t: string) => r.address_components.find((x) => x.types.includes(t));
        return { name: 'Current location', address: r.formatted_address, lat, lon, country: part('country')?.short_name.toUpperCase() ?? null, region: part('administrative_area_level_1')?.long_name ?? null, city: part('locality')?.long_name ?? null };
      }
    } catch { /* the free service below */ }
  }
  try {
    const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lon}`, { headers: UA, signal: AbortSignal.timeout(6000) });
    if (!res.ok) return fallback;
    const j = (await res.json()) as { features: { properties: Record<string, string | undefined> }[] };
    const p = j.features[0]?.properties;
    if (!p) return fallback;
    return { name: 'Current location', address: [p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.name, p.city].filter(Boolean).join(', '), lat, lon, country: p.countrycode?.toUpperCase() ?? null, region: p.state ?? null, city: p.city ?? null };
  } catch { return fallback; }
}

export async function drivingRoute(from: { lat: number; lon: number }, to: { lat: number; lon: number }, avoid: Avoid = {}): Promise<Route> {
  const key = KEY();
  if (key) {
    const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: {
        'content-type': 'application/json', 'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.staticDuration,routes.polyline.encodedPolyline,routes.travelAdvisory.tollInfo',
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: from.lat, longitude: from.lon } } },
        destination: { location: { latLng: { latitude: to.lat, longitude: to.lon } } },
        travelMode: 'DRIVE',
        routeModifiers: { avoidTolls: Boolean(avoid.tolls), avoidHighways: Boolean(avoid.highways) },
        extraComputations: ['TOLLS'],
        computeAlternativeRoutes: true,
      }),
    });
    if (!res.ok) throw new RouteError('unavailable', `routes ${res.status}`);
    const j = (await res.json()) as GoogleRoutes;
    if (j.routes?.length) return googleWithAlternatives(j, avoid);
    if (avoid.tolls || avoid.highways) {
      const plain = await drivingRoute(from, to, {});
      return { ...plain, note: unmet(avoid, plain) };
    }
    throw new RouteError('none', 'no route');
  }
  // OpenStreetMap: the car profile can leave out toll roads or motorways (one at a time on the public server).
  const base = `https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=simplified&geometries=polyline&steps=true&alternatives=true`;
  const wanted = [avoid.tolls ? 'toll' : null, avoid.highways ? 'motorway' : null].filter(Boolean) as string[];
  const tries = wanted.length === 2 ? [wanted, ['motorway'], ['toll']] : [wanted];
  let refused = false;
  for (const [i, ex] of tries.entries()) {
    const res = await fetch(ex.length ? `${base}&exclude=${ex.join(',')}` : base, { headers: UA, signal: AbortSignal.timeout(10_000), next: { revalidate: 3600 } })
      .catch((e) => { throw new RouteError('unavailable', String(e)); });
    const j = (await res.json().catch(() => null)) as OsrmResponse | null;
    if (res.ok && j?.code === 'Ok' && j.routes?.[0]) {
      const r = osrmWithAlternatives(j);
      return { ...r, note: i > 0 ? `This map service can’t leave out tolls and highways together, so this route only avoids ${ex[0] === 'toll' ? 'tolls' : 'highways'}.` : null };
    }
    if (!ex.length) {
      if (j?.code === 'NoRoute') throw new RouteError('none', 'no route');
      throw new RouteError('unavailable', `osrm ${res.status} ${j?.code ?? ''}`);
    }
    // "NoRoute" with an exclude means the road network really has no such route. Anything
    // else (the option refused, the server busy) says nothing about the roads.
    if (j?.code !== 'NoRoute') refused = true;
  }
  const plain = await drivingRoute(from, to, {});
  return { ...plain, note: unmet(avoid, plain, refused ? 'unsupported' : 'none') };
}

/** Why a route couldn't be shown: no road connects the places, or the map service didn't answer. */
export class RouteError extends Error {
  constructor(public kind: 'none' | 'unavailable', message: string) { super(message); }
}

/**
 * The note shown when an avoid option couldn't be applied. Never says there's no
 * toll-free route unless the map service said so; and says nothing when the usual
 * route already avoids what was asked (no tolls on it anyway).
 */
export function unmet(avoid: Avoid, route: Pick<Route, 'tolls' | 'highways'>, why: 'none' | 'unsupported' = 'none'): string | null {
  const uses = [avoid.tolls && route.tolls !== false ? 'toll roads' : null, avoid.highways && route.highways !== false ? 'highways' : null].filter(Boolean);
  if (!uses.length) return null;
  const wanted = [avoid.tolls ? 'tolls' : null, avoid.highways ? 'highways' : null].filter(Boolean).join(' and ');
  const unknown = (avoid.tolls && route.tolls === null) || (avoid.highways && route.highways === null);
  if (why === 'unsupported') {
    return `The map service couldn’t apply “avoid ${wanted}” for this trip, so this is the usual route${unknown ? '. It may use' : ', which uses'} ${uses.join(' and ')}. That doesn’t mean there’s no other way.`;
  }
  return `There’s no route that avoids ${wanted} between these places, so this is the best one${unknown ? '. It may use' : ', and it uses'} ${uses.join(' and ')}.`;
}

/** Google's first route, plus up to two others; and an honest note if tolls couldn't all be avoided. */
export function googleWithAlternatives(j: GoogleRoutes, avoid: Avoid = {}): Route {
  const all = (j.routes ?? []).map((_, i) => fromGoogle({ routes: [j.routes![i]!] }, avoid));
  // With "avoid tolls", prefer a toll-free one if Google offered any.
  const order = avoid.tolls ? [...all].sort((a, b) => Number(a.tolls) - Number(b.tolls)) : all;
  const first = order[0]!;
  const note = avoid.tolls && first.tolls
    ? `Every route Google found uses a toll road${first.tollCost ? ` (about ${first.tollCost.currency} ${first.tollCost.amount.toFixed(2)} in tolls)` : ''}, so this is the one with the least.`
    : null;
  return { ...first, note, alternatives: order.slice(1, 3).map(option) };
}

export function osrmWithAlternatives(j: OsrmResponse): Route {
  const all = (j.routes ?? []).map((_, i) => fromOsrm({ code: j.code, routes: [j.routes![i]!] }));
  return { ...all[0]!, alternatives: all.slice(1, 3).map(option) };
}

/* ---------- response shapes, and turning them into a Route (exported for tests) ---------- */

export interface GoogleRoutes {
  routes?: {
    distanceMeters: number; duration: string; staticDuration?: string; polyline: { encodedPolyline: string };
    travelAdvisory?: { tollInfo?: { estimatedPrice?: { currencyCode: string; units?: string; nanos?: number }[] } };
  }[];
}
export function fromGoogle(j: GoogleRoutes, avoid: Avoid = {}): Route {
  const r = j.routes?.[0];
  if (!r) throw new Error('no route');
  // Free-flow time judges city vs highway better than a traffic-jammed one.
  const secs = parseInt(r.staticDuration ?? r.duration, 10);
  // tollInfo is present only when the route has tolls; an empty price list means "tolls, price unknown".
  const toll = r.travelAdvisory?.tollInfo;
  const price = toll?.estimatedPrice?.[0];
  const amount = price ? Number(price.units ?? 0) + (price.nanos ?? 0) / 1e9 : null;
  return {
    distanceKm: r.distanceMeters / 1000, durationMin: secs / 60, points: decodePolyline(r.polyline.encodedPolyline), source: 'google',
    tolls: Boolean(toll), highways: avoid.highways ? false : null,
    tollCost: price && amount !== null && amount > 0 ? { amount, currency: price.currencyCode } : null,
    note: null,
  };
}

export interface OsrmResponse {
  code: string;
  routes?: { distance: number; duration: number; geometry: string; legs?: { steps?: { intersections?: { classes?: string[] }[] }[] }[] }[];
}
export function fromOsrm(j: OsrmResponse): Route {
  const r = j.routes?.[0];
  if (!r) throw new Error('no route');
  const classes = new Set((r.legs ?? []).flatMap((l) => l.steps ?? []).flatMap((s) => s.intersections ?? []).flatMap((x) => x.classes ?? []));
  return {
    distanceKm: r.distance / 1000, durationMin: r.duration / 60, points: decodePolyline(r.geometry), source: 'osm',
    tolls: classes.has('toll'), highways: classes.has('motorway'), tollCost: null, note: null,
  };
}

/** Google's encoded polyline format (precision 5), used by both Google and OSRM. */
export function decodePolyline(s: string): [number, number][] {
  const out: [number, number][] = [];
  let i = 0, lat = 0, lon = 0;
  while (i < s.length) {
    for (const which of [0, 1]) {
      let shift = 0, result = 0, b: number;
      do { b = s.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += d; else lon += d;
    }
    out.push([lat / 1e5, lon / 1e5]);
  }
  // A map line doesn't need thousands of points.
  const step = Math.max(1, Math.ceil(out.length / 400));
  return out.filter((_, k) => k % step === 0 || k === out.length - 1);
}
