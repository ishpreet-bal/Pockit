import { NextResponse } from 'next/server';
import { requireAuthApi } from '@/lib/auth/api';
import { checkRateLimit } from '@/lib/auth/rate-limit';
import { localPrice, type Fuel } from '@/lib/trip/prices';
import { searchPlaces } from '@/lib/trip/routing';

export const dynamic = 'force-dynamic';

const FUELS: Fuel[] = ['regular', 'midgrade', 'premium', 'diesel'];

/**
 * ?lat&lon[&country&region] or ?city=… , &fuel=regular|midgrade|premium|diesel
 * → the latest official average pump price there, with where it's from, or
 *   { price: null } when nobody publishes one for that place.
 */
export async function GET(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  if (!(await checkRateLimit(`fuel:${ctx.user.id}`, 60, 60 * 60)).allowed) return NextResponse.json({ error: 'Lots of price checks in a short time. Try again in a few minutes.' }, { status: 429 });
  const p = new URL(request.url).searchParams;
  const fuel = (p.get('fuel') ?? 'regular') as Fuel;
  if (!FUELS.includes(fuel)) return NextResponse.json({ error: 'Pick a fuel type.' }, { status: 400 });
  const text = (k: string, max: number) => { const v = p.get(k)?.trim(); return v && v.length <= max && /^[\p{L}\p{M}\s.,'’-]+$/u.test(v) ? v : null; };

  let where: { lat: number; lon: number; country: string | null; region: string | null; label: string | null } | null = null;
  const city = text('city', 80);
  if (city) {
    try {
      const hit = (await searchPlaces(city))[0];
      if (hit) where = { lat: hit.lat, lon: hit.lon, country: hit.country ?? null, region: hit.region ?? null, label: [hit.city ?? hit.name, hit.region].filter(Boolean).join(', ') };
    } catch { /* falls through to "couldn't find" */ }
    if (!where) return NextResponse.json({ error: 'Couldn’t find that city. Try adding the province, state or country.' }, { status: 404 });
  } else {
    const lat = Number(p.get('lat')), lon = Number(p.get('lon'));
    if (!p.get('lat') || !p.get('lon') || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return NextResponse.json({ error: 'Share your location or type a city.' }, { status: 400 });
    }
    const country = p.get('country')?.trim().toUpperCase() ?? null;
    where = { lat, lon, country: country && /^[A-Z]{2}$/.test(country) ? country : null, region: text('region', 60), label: null };
  }

  try {
    const price = await localPrice(where, fuel);
    return NextResponse.json({ price, place: where.label, country: where.country });
  } catch {
    return NextResponse.json({ error: 'The price source isn’t answering right now. Enter the price at the pump instead.' }, { status: 502 });
  }
}
