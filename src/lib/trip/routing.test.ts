import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { drivingRoute, fromNominatim, fromPhoton, RouteError, searchPlaces, unmet } = await import('./routing');

/** Fake map services: each URL pattern answers with the given body (or status). */
function serve(routes: [RegExp, unknown, number?][]) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    const hit = routes.find(([re]) => re.test(url));
    if (!hit) throw new Error(`no fake for ${url}`);
    const [, body, status = 200] = hit;
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }));
  return calls;
}
afterEach(() => { vi.unstubAllGlobals(); delete process.env.GOOGLE_MAPS_API_KEY; });

const osrm = (km: number, classes: string[] = []) => ({ code: 'Ok', routes: [{ distance: km * 1000, duration: km * 40, geometry: '_p~iF~ps|U_ulLnnqC', legs: [{ steps: [{ intersections: [{ classes }] }] }] }] });

describe('routes', () => {
  it('a toll-free route that exists is used', async () => {
    serve([[/exclude=toll/, osrm(120)], [/route\/v1/, osrm(100, ['toll'])]]);
    const r = await drivingRoute({ lat: 43.6, lon: -79.4 }, { lat: 43.9, lon: -78.9 }, { tolls: true });
    expect(r.distanceKm).toBe(120);
    expect(r.tolls).toBe(false);
    expect(r.note).toBeNull();
  });

  it('when no toll-free route exists, it shows the best route and says why (never “no route”)', async () => {
    serve([[/exclude=toll/, { code: 'NoRoute' }, 400], [/route\/v1/, osrm(100, ['toll'])]]);
    const r = await drivingRoute({ lat: 43.6, lon: -79.4 }, { lat: 43.9, lon: -78.9 }, { tolls: true });
    expect(r.distanceKm).toBe(100);
    expect(r.note).toMatch(/no route that avoids tolls.*uses toll roads/);
  });

  it('a server that won’t take the option is treated the same way', async () => {
    serve([[/exclude=/, { code: 'InvalidValue' }, 400], [/route\/v1/, osrm(80)]]);
    const r = await drivingRoute({ lat: 1, lon: 1 }, { lat: 2, lon: 2 }, { highways: true });
    expect(r.distanceKm).toBe(80);
    expect(r.note).toMatch(/avoids highways/);
  });

  it('no road at all is a different message from the service being down', async () => {
    serve([[/route\/v1/, { code: 'NoRoute' }, 400]]);
    await expect(drivingRoute({ lat: 1, lon: 1 }, { lat: 2, lon: 2 })).rejects.toMatchObject({ kind: 'none' });
    serve([[/route\/v1/, { message: 'busy' }, 503]]);
    await expect(drivingRoute({ lat: 1, lon: 1 }, { lat: 2, lon: 2 })).rejects.toMatchObject({ kind: 'unavailable' });
    expect(new RouteError('none', 'x')).toBeInstanceOf(Error);
  });

  it('Google: avoid tolls is sent, and an empty answer falls back to the best route', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'test';
    const calls: { body: string }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
      calls.push({ body: String(init.body) });
      const avoiding = String(init.body).includes('"avoidTolls":true');
      return new Response(JSON.stringify(avoiding ? {} : { routes: [{ distanceMeters: 50_000, duration: '2400s', polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' }, travelAdvisory: { tollInfo: {} } }] }), { status: 200 });
    }));
    const r = await drivingRoute({ lat: 1, lon: 1 }, { lat: 2, lon: 2 }, { tolls: true });
    expect(calls[0]!.body).toContain('"avoidTolls":true');
    expect(r.distanceKm).toBe(50);
    expect(r.note).toMatch(/avoids tolls/);
  });

  it('the note names what couldn’t be avoided', () => {
    expect(unmet({ tolls: true, highways: true }, { tolls: true, highways: false })).toMatch(/avoids tolls and highways.*uses toll roads\./);
  });
});

describe('place search', () => {
  it('finds New York City', async () => {
    serve([[/photon/, { features: [{ geometry: { coordinates: [-74.006, 40.7128] }, properties: { name: 'New York', type: 'city', state: 'New York', country: 'United States', countrycode: 'us' } }] }]]);
    const r = await searchPlaces('New York City', { lat: 43.65, lon: -79.38 });
    expect(r[0]).toMatchObject({ name: 'New York', country: 'US', lat: 40.7128 });
  });

  it('“near me” is only a gentle nudge, so distant cities still come up', async () => {
    const calls = serve([[/photon/, { features: [] }], [/nominatim/, []]]);
    await searchPlaces('New York City', { lat: 43.65, lon: -79.38 });
    expect(calls[0]).toContain('location_bias_scale=0.1');
  });

  it('when Photon finds nothing or is down, Nominatim answers', async () => {
    const nyc = [{ lat: '40.7127', lon: '-74.0059', name: 'New York', display_name: 'New York, United States', address: { city: 'New York', state: 'New York', country: 'United States', country_code: 'us' } }];
    serve([[/photon/, { features: [] }], [/nominatim/, nyc]]);
    expect((await searchPlaces('new york city'))[0]).toMatchObject({ name: 'New York', country: 'US' });
    serve([[/photon/, { error: 'busy' }, 503], [/nominatim/, nyc]]);
    expect((await searchPlaces('new york city'))[0]?.lat).toBeCloseTo(40.7127);
  });

  it('a street address reads as one: number and street, then city', () => {
    expect(fromNominatim([{ lat: '43.6', lon: '-79.4', display_name: 'x', address: { house_number: '100', road: 'Queen Street West', city: 'Toronto', state: 'Ontario', country: 'Canada', country_code: 'ca' } }])[0])
      .toMatchObject({ name: '100 Queen Street West', address: 'Toronto, Ontario, Canada', country: 'CA' });
    expect(fromPhoton({ features: [{ geometry: { coordinates: [-79.4, 43.6] }, properties: { housenumber: '100', street: 'Queen Street West', city: 'Toronto', state: 'Ontario', country: 'Canada', countrycode: 'ca' } }] }, 'q')[0])
      .toMatchObject({ name: '100 Queen Street West', city: 'Toronto' });
  });
});
