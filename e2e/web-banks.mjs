// The website's bank screens: the same questions and choices as the app.
// Against the dev server and the Plaid stand-in (e2e/fake-plaid.mjs), like bank-history.mjs:
//   node e2e/web-banks.mjs   (SHOTS=dir to save screenshots)
import { chromium } from 'playwright';

const B = process.env.APP_URL ?? 'http://localhost:3000';
const PLAID = process.env.FAKE_PLAID ?? 'http://127.0.0.1:4010';
let fails = 0;
const ok = (m, c, extra = '') => { console.log(`  ${c ? '✓' : '✗'} ${m}${c ? '' : ` — ${extra}`}`); if (!c) fails++; };
const step = (s) => console.log(`\n▸ ${s}`);
const fake = (path, body) => fetch(`${PLAID}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });

await fake('/fake/reset');
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
const EMAIL = `webbank-${Date.now()}@example.com`, PASSWORD = 'correcthorse1';
const made = await (await ctx.request.post(`${B}/api/mobile/auth/sign-up`, { data: { firstName: 'Web', email: EMAIL, password: PASSWORD, timezone: 'America/Toronto' } })).json();
const H = { authorization: `Bearer ${made.token}` };
await ctx.request.post(`${B}/api/onboarding/apply`, { headers: H });
await ctx.request.patch(`${B}/api/onboarding/state`, { headers: H, data: { tourCompleted: true } });
const api = async (path, data, method) => (await ctx.request.fetch(`${B}${path}`, { method: method ?? (data ? 'POST' : 'GET'), headers: H, data })).json();
const connect = async (mode) => {
  await fake('/fake/next-item', { mode });
  const link = await api('/api/mobile/bank/link', {}, 'POST');
  await fetch(link.url, { method: 'POST' });
  return api('/api/mobile/bank/complete', { linkToken: link.linkToken, ticket: link.ticket });
};
await connect('same');
const first = (await api('/api/mobile/bank')).connections[0];
await api(`/api/mobile/bank/${first.id}/disconnect`, { mode: 'keep' });
await connect('reconnect');

const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
const shot = async (n) => { if (!process.env.SHOTS) return; await p.waitForTimeout(400); await p.screenshot({ path: `${process.env.SHOTS}/${n}.png`, fullPage: true }); };
await p.goto(`${B}/sign-in`);
await p.fill('#email', EMAIL); await p.fill('#password', PASSWORD);
await p.getByRole('button', { name: /sign in/i }).click();
await p.waitForURL((u) => !/sign-in/.test(u.pathname), { timeout: 40000 });

step('Accounts shows the open questions, past accounts and banks');
await p.goto(`${B}/accounts`);
await p.getByText('This looks like an account you had before').first().waitFor({ timeout: 90000 });
ok('three “had before” questions', (await p.getByText('This looks like an account you had before').count()) === 3);
ok('past accounts listed', await p.getByText('Past accounts').isVisible());
await shot('web-accounts');

step('Review one side by side and merge it');
await p.getByRole('link', { name: 'Review manually' }).first().click();
await p.getByText('that look the same').waitFor({ timeout: 90000 });
ok('pairs shown', (await p.getByText('In Pockit ·').count()) > 0);
await shot('web-review');
await p.getByRole('button', { name: 'Confirm' }).click();
await p.waitForURL((u) => u.pathname === '/accounts', { timeout: 90000 });
await p.getByText('Banks', { exact: true }).waitFor();
ok('back on Accounts with one question fewer', (await p.getByText('This looks like an account you had before').count()) === 2);

step('Answer the others straight from their cards (double click is one answer)');
for (let i = 0; i < 2; i++) {
  const btn = p.getByRole('button', { name: 'Merge their history' }).first();
  await btn.dblclick();
  await p.waitForTimeout(2500);
}
await p.reload();
ok('no questions left', (await p.getByText('This looks like an account you had before').count()) === 0);
const reviews = (await api('/api/mobile/bank')).reviews;
ok('the server agrees', reviews.length === 0, JSON.stringify(reviews));

step('Disconnect, choosing what to keep');
await p.getByRole('link', { name: 'Disconnect…' }).first().click();
await p.getByText('What happens to its').waitFor({ timeout: 90000 });
// The page shows before it responds to clicks, so choose again until it takes.
for (let i = 0; i < 20 && !(await p.getByRole('button', { name: 'Remove all' }).isVisible()); i++) {
  await p.getByText('Choose which to keep').click();
  await p.waitForTimeout(500);
}
await p.getByRole('button', { name: 'Remove all' }).click();
await p.locator('input[type=checkbox]').first().check();
await shot('web-disconnect');
p.once('dialog', (d) => d.accept());
await p.getByRole('button', { name: /Disconnect and remove/ }).click();
await p.waitForURL((u) => u.pathname === '/accounts', { timeout: 90000 });
await p.getByText('Removed with a bank').waitFor({ timeout: 90000 });
ok('the bank is gone; what was removed can be restored', await p.getByRole('button', { name: 'Restore' }).isVisible());

step('Restore');
await p.getByRole('button', { name: 'Restore' }).click();
await p.getByText(/restored/).waitFor({ timeout: 90000 });
await p.reload();
ok('nothing left to restore', (await p.getByText('Removed with a bank').count()) === 0);
await shot('web-restored');

ok('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
console.log(fails ? `\n${fails} failed.` : '\nWebsite banks: all checks passed.');
process.exit(fails ? 1 : 0);
