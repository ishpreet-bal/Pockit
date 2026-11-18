import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Map tiles for the browser version of the app, served from Pockit's own address.
 *
 * - The site's security policy only lets pages load images from Pockit itself, so
 *   tiles come through here rather than straight from a map company.
 * - The map company sees Pockit's server, not the visitor, so where someone is
 *   looking isn't shared with a third party.
 * - Tiles are cached hard at the edge, so the source is asked once per tile, not
 *   once per visitor, which is what the OpenStreetMap tile policy asks for.
 *
 * MAP_TILE_URL picks the source ({z}/{x}/{y} placeholders, e.g. a MapTiler or
 * Stadia URL with its key); by default OpenStreetMap's standard tiles.
 */
const DEFAULT = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export async function GET(_request: Request, { params }: { params: Promise<{ z: string; x: string; y: string }> }) {
  const { z: zs, x: xs, y: ys } = await params;
  const z = Number(zs), x = Number(xs), y = Number(ys.replace(/\.png$/, ''));
  const max = 2 ** z;
  if (![z, x, y].every(Number.isInteger) || z < 0 || z > 19 || x < 0 || y < 0 || x >= max || y >= max) {
    return NextResponse.json({ error: 'No such tile.' }, { status: 404 });
  }
  const url = (process.env.MAP_TILE_URL?.trim() || DEFAULT).replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
  try {
    const res = await fetch(url, {
      headers: { 'user-agent': 'Pockit/1.0 (personal finance app; map tiles cached per tile)' },
      signal: AbortSignal.timeout(8_000),
      next: { revalidate: 60 * 60 * 24 * 7 },
    });
    if (!res.ok) return NextResponse.json({ error: 'Map tile unavailable.' }, { status: 502 });
    return new NextResponse(await res.arrayBuffer(), {
      headers: {
        'content-type': res.headers.get('content-type') ?? 'image/png',
        // A week at the edge, a day in the browser; maps don't change by the minute.
        'cache-control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Map tile unavailable.' }, { status: 502 });
  }
}
