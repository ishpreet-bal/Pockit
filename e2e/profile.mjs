// Profile, reorganised: seven groups (Personal information, Financial preferences,
// Appearance, Accessibility, Notifications, Connected accounts & security, Account
// management), each a page of its own, each summarised on Profile by how it's set
// now. Old addresses (/settings, /more) land on Profile.
//   node e2e/profile.mjs   (against the dev server; APP_URL to point elsewhere)
//   SHOTS=dir to save screenshots of Profile and each page.
import { chromium } from 'playwright';

const B = process.env.APP_URL ?? 'http://localhost:3000';
let fails = 0;
const ok = (m, c, extra = '') => { console.log(`  ${c ? '✓' : '✗'} ${m}${c ? '' : ` — ${extra}`}`); if (!c) fails++; };
const GROUPS = ['Personal information', 'Financial preferences', 'Appearance', 'Accessibility', 'Notifications', 'Connected accounts & security', 'Account management'];

const b = await chromium.launch();
// The phone is in London; the account was made in Toronto.
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/London' });
const req = (path, init = {}) => ctx.request.fetch(`${B}${path}`, { ...init, headers: { ...(init.headers ?? {}), ...(token ? { authorization: `Bearer ${token}` } : {}) } });
let token = null;
const email = `profile-${Date.now()}@example.com`;
({ token } = await (await req('/api/mobile/auth/sign-up', { method: 'POST', data: { firstName: 'Noor', email, password: 'correcthorse1', timezone: 'America/Toronto' } })).json());
await req('/api/onboarding', { method: 'POST', data: { accounts: [{ name: 'Chequing', type: 'chequing', balance: '1500' }] } });
await req('/api/onboarding/apply', { method: 'POST' });
await req('/api/onboarding/state', { method: 'PATCH', data: { tourCompleted: true } });
await ctx.addInitScript((t) => { sessionStorage.setItem('pockit.session', t); try { localStorage.setItem('pockit.tourDone', '1'); } catch {} }, token);
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
const shot = async (name) => { if (!process.env.SHOTS) return; await p.waitForTimeout(1200); await p.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }); };

console.log('\n▸ Profile lists the seven groups, in order, each saying how it’s set');
await p.goto(`${B}/app/me`, { waitUntil: 'load' });
await p.getByText('Account management', { exact: true }).waitFor({ timeout: 30000 });
await p.getByText(/^1\saccount\s·\s/).waitFor({ timeout: 15000 }).catch(() => {});
const ys = [];
for (const g of GROUPS) ys.push((await p.getByText(g, { exact: true }).last().boundingBox())?.y ?? -1);
ok('all seven are there, in order', ys.every((y, i) => y > 0 && (i === 0 || y > ys[i - 1])), ys.join(','));
ok('Personal information shows who you are', await p.getByText(`Noor · ${email}`).count() > 0);
ok('Appearance says how it looks now', await p.getByText(/^(Match\sphone|Light|Dark)\s·\sPockit\sindigo$/).count() > 0);
ok('Accessibility says the text size and motion', await p.getByText(/Default\stext\s·\sStandard\smotion/).count() > 0);
ok('Connected accounts says how many accounts', await p.getByText(/^1\saccount\s·\sApp\slock\soff$/).count() > 0);
ok('no second “Settings” row pointing back to settings', await p.getByText('Face ID and bill reminders').count() === 0);
await shot('profile');

console.log('\n▸ Each group opens its own page');
for (const g of GROUPS) {
  await p.goto(`${B}/app/me`, { waitUntil: 'load' });
  await p.getByText(g, { exact: true }).last().click();
  await p.waitForURL(/settings\?section=/, { timeout: 10000 }).catch(() => {});
  const title = await p.getByRole('heading').first().textContent().catch(() => '');
  ok(`${g} → its page`, /section=/.test(p.url()) && (title?.includes(g) || await p.getByText(g === 'Connected accounts & security' ? 'Accounts & security' : g, { exact: true }).count() > 0), p.url());
  await shot(g.toLowerCase().replace(/[^a-z]+/g, '-'));
}

console.log('\n▸ Personal information: name, email, time zone');
await p.goto(`${B}/app/settings?section=personal`, { waitUntil: 'load' });
await p.getByText('Toronto', { exact: true }).waitFor({ timeout: 20000 });
ok('the account’s time zone is shown by name', true);
await p.getByText('Use London', { exact: true }).click();
await p.getByText('Time zone set to London.').waitFor({ timeout: 10000 });
const me = await (await req('/api/mobile/me')).json();
ok('“Use London” really changes it (dates now count from London)', me.timezone === 'Europe/London', me.timezone);
await p.getByLabel('First name').fill('Noor A');
await p.getByText('Save name', { exact: true }).click();
await p.getByText('Saved.', { exact: true }).waitFor({ timeout: 10000 });
ok('the name saves', (await (await req('/api/mobile/me')).json()).name === 'Noor A');

console.log('\n▸ A change shows on Profile straight away');
await p.goto(`${B}/app/settings?section=appearance`, { waitUntil: 'load' });
await p.getByText('Dark', { exact: true }).click();
await p.getByRole('button', { name: 'Mint' }).click();
await p.goto(`${B}/app/me`, { waitUntil: 'load' });
await p.getByText('Dark · Mint', { exact: true }).waitFor({ timeout: 15000 }).catch(() => {});
ok('Appearance now reads “Dark · Mint”', await p.getByText('Dark · Mint', { exact: true }).count() > 0);
await shot('profile-dark');

console.log('\n▸ Connected accounts & security, and the password page');
await p.goto(`${B}/app/settings?section=security`, { waitUntil: 'load' });
await p.getByText('Banks', { exact: true }).waitFor({ timeout: 15000 });
ok('banks, accounts, lock, password, two-step sign-in are all here', await p.getByText('All accounts', { exact: true }).count() === 1 && await p.getByText('Two-step sign-in', { exact: true }).count() === 1 && await p.getByText(/^Lock with /).count() === 1);
await p.getByText('Password', { exact: true }).click();
await p.getByLabel('Current password').waitFor({ timeout: 10000 });
ok('Password opens its own page', /section=password/.test(p.url()));

console.log('\n▸ Account management, and old addresses');
await p.goto(`${B}/app/settings`, { waitUntil: 'load' });
await p.waitForURL(/\/app\/me/, { timeout: 15000 }).catch(() => {});
ok('/settings on its own goes to Profile', /\/app\/me/.test(p.url()), p.url());
await p.goto(`${B}/app/more`, { waitUntil: 'load' });
await p.waitForURL(/\/app\/me/, { timeout: 15000 }).catch(() => {});
ok('/more goes to Profile', /\/app\/me/.test(p.url()), p.url());
await p.goto(`${B}/app/settings?section=account`, { waitUntil: 'load' });
await p.getByText(email, { exact: true }).waitFor({ timeout: 15000 });
ok('who’s signed in, the legal pages and Delete account are here', await p.getByText('Privacy policy', { exact: true }).count() === 1 && await p.getByText('Delete account', { exact: true }).count() === 1);
await p.getByText('Sign out', { exact: true }).click();
await p.waitForURL(/welcome/, { timeout: 15000 }).catch(() => {});
ok('Sign out signs out', /welcome/.test(p.url()) && (await req('/api/mobile/me')).status() === 401, p.url());

ok('no errors on any page', errs.length === 0, errs.join(' | '));
await b.close();
console.log(fails ? `\n${fails} failed.` : '\nProfile: all checks passed.');
process.exit(fails ? 1 : 0);
