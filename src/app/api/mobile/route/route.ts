import { NextResponse } from 'next/server';
import { requireAuthApi } from '@/lib/auth/api';
import { checkRateLimit } from '@/lib/auth/rate-limit';
import { drivingRoute, RouteError } from '@/lib/trip/routing';

export const dynamic = 'force-dynamic';

/** ?from=lat,lon&to=lat,lon[&tolls=avoid][&highways=avoid] → driving distance, time, tolls and the line to draw. */
export async function GET(request: Request) {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  // Map lookups cost money per call: a generous cap per person stops a runaway loop or abuse.
  if (!(await checkRateLimit(`route:${ctx.user.id}`, 120, 60 * 60)).allowed) return NextResponse.json({ error: 'Lots of routes in a short time. Try again in a few minutes.' }, { status: 429 });
  const p = new URL(request.url).searchParams;
  const parse = (s: string | null) => {
    if (!s || !/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(s)) return null;
    const [lat, lon] = (s ?? '').split(',').map(Number);
    return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat!) <= 90 && Math.abs(lon!) <= 180 ? { lat: lat!, lon: lon! } : null;
  };
  const from = parse(p.get('from')), to = parse(p.get('to'));
  if (!from || !to) return NextResponse.json({ error: 'Pick where you’re starting and where you’re going.' }, { status: 400 });
  try {
    const avoid = { tolls: p.get('tolls') === 'avoid', highways: p.get('highways') === 'avoid' };
    return NextResponse.json({ route: await drivingRoute(from, to, avoid) });
  } catch (e) {
    if (e instanceof RouteError && e.kind === 'none') return NextResponse.json({ error: 'There’s no road route between these places. Check that both are reachable by car.' }, { status: 404 });
    return NextResponse.json({ error: 'The map service didn’t answer just now. Try again in a moment.' }, { status: 502 });
  }
}
