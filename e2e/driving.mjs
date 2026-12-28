// Driving, in the browser: a real map (route, start and destination drawn on it),
// finding a city like New York, avoid-tolls explained instead of failing, a home
// address saved on this device only, and the tile server refusing nonsense.
// Map services are faked so the suite doesn't depend on free public servers.
//   node e2e/driving.mjs   (against the dev server; APP_URL to point elsewhere)
import { chromium } from 'playwright';

const B = process.env.APP_URL ?? 'http://localhost:3000';
let fails = 0;
const ok = (m, c, extra = '') => { console.log(`  ${c ? '✓' : '✗'} ${m}${c ? '' : ` — ${extra}`}`); if (!c) fails++; };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const place = (name, lat, lon, address) => ({ name, address, lat, lon, country: lat > 42 && lon > -80 && lon < -74 && lat < 41 ? 'US' : 'CA', region: null, city: name });

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
console.log('\n▸ The tile server');
ok('a tile outside the world is refused', (await ctx.request.get(`${B}/api/map/tiles/3/9/0.png`)).status() === 404);
ok('a zoom level past street level is refused', (await ctx.request.get(`${B}/api/map/tiles/25/0/0.png`)).status() === 404);
ok('letters instead of numbers are refused', (await ctx.request.get(`${B}/api/map/tiles/a/b/c.png`)).status() === 404);

const r = await ctx.request.post(`${B}/api/mobile/auth/sign-up`, { data: { firstName: 'Dev', email: `drive-${Date.now()}@example.com`, password: 'correcthorse1', timezone: 'America/Toronto' } });
const { token } = await r.json();
await ctx.request.post(`${B}/api/onboarding/apply`, { headers: { authorization: `Bearer ${token}` } });
await ctx.request.patch(`${B}/api/onboarding/state`, { headers: { authorization: `Bearer ${token}` }, data: { tourCompleted: true } });
await ctx.addInitScript((t) => { sessionStorage.setItem('pockit.session', t); try { localStorage.setItem('pockit.tourDone', '1'); } catch {} }, token);
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.route('**/api/map/tiles/**', (rq) => rq.fulfill({ body: PNG, contentType: 'image/png' }));
await p.route('**/api/mobile/places?*', (rq) => {
  const q = (new URL(rq.request().url()).searchParams.get('q') ?? '').toLowerCase();
  const places = q.includes('new york') ? [place('New York', 40.7128, -74.006, 'New York, United States')]
    : q.includes('queen') ? [place('100 Queen Street West', 43.6534, -79.3841, 'Toronto, Ontario, Canada')]
    : q.includes('toronto') ? [place('Toronto', 43.6532, -79.3832, 'Ontario, Canada')] : [];
  return rq.fulfill({ json: { places } });
});
await p.route('**/api/mobile/route?*', (rq) => {
  const tolls = new URL(rq.request().url()).searchParams.get('tolls') === 'avoid';
  return rq.fulfill({ json: { route: { distanceKm: 790, durationMin: 520, points: [[43.6532, -79.3832], [42.9, -78.9], [41.5, -76.2], [40.7128, -74.006]], source: 'osm', tolls: true, highways: true, tollCost: null,
    note: tolls ? 'There’s no route that avoids tolls between these places, so this is the best one, and it uses toll roads.' : null } } });
});
await p.route('**/api/mobile/fuel-price?*', (rq) => rq.fulfill({ json: { price: null, place: null } }));

console.log('\n▸ Finding places and seeing the route on a map');
await p.goto(`${B}/app/trip`, { waitUntil: 'load' });
await p.getByText('Search for a place', { exact: true }).first().waitFor({ timeout: 30000 });
await p.getByText('Search for a place', { exact: true }).first().click();
await p.getByRole('textbox', { name: 'From place' }).fill('100 Queen St W Toronto');
await p.getByText('100 Queen Street West', { exact: true }).click();
await p.locator('.leaflet-container').waitFor({ timeout: 15000 });
ok('a map appears as soon as the start is chosen', await p.locator('.leaflet-container').count() === 1);
await p.getByText('Search for a place', { exact: true }).click();
await p.getByRole('textbox', { name: 'To place' }).fill('New York City');
await p.getByText('New York', { exact: true }).click();
await p.getByText(/790\skm\s·\sabout/).waitFor({ timeout: 15000 });
ok('New York City is found and the drive worked out', true);
const drawn = await p.locator('.leaflet-container path').count();
ok('the route and both ends are drawn on the map', drawn >= 3, `${drawn} shapes`);
ok('map tiles load through Pockit (OpenStreetMap credited)', (await p.locator('.leaflet-tile-loaded').count()) > 0 && /OpenStreetMap/.test(await p.locator('.leaflet-control-attribution').textContent()));

console.log('\n▸ Avoid tolls never turns into “no route”');
await p.getByText('Avoid tolls', { exact: true }).click();
await p.getByText(/no\sroute\sthat\savoids\stolls\sbetween\sthese\splaces,\sso\sthis\sis\sthe\sbest\sone/).waitFor({ timeout: 10000 });
ok('it shows the best route and says why tolls couldn’t be avoided', await p.getByText(/790\skm/).count() > 0);
if (process.env.SHOT) { await p.locator('.leaflet-container').scrollIntoViewIfNeeded(); await p.screenshot({ path: process.env.SHOT }); }

console.log('\n▸ A home address, kept on this device');
await p.getByText('Save as home', { exact: true }).first().click();
await p.reload({ waitUntil: 'load' });
await p.getByText('Search for a place', { exact: true }).first().waitFor({ timeout: 30000 });
await p.getByText('Search for a place', { exact: true }).first().click();
const useHome = p.getByRole('button', { name: /^Use your home address/ });
await useHome.waitFor({ timeout: 10000 });
await useHome.click();
await p.getByText('100 Queen Street West', { exact: true }).first().waitFor();
ok('Home is offered next time and fills the start in one tap', true);
const stored = await p.evaluate(() => localStorage.getItem('pockit.trip.settings') ?? '');
ok('it lives in this browser’s storage, not on Pockit’s servers', stored.includes('100 Queen Street West'));

ok('no errors on the page', errs.length === 0, errs.join(' | '));
await b.close();
console.log(fails ? `\n${fails} failed.` : '\nDriving: all checks passed.');
process.exit(fails ? 1 : 0);
