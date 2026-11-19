// Together, with real accounts, end to end: a shared space, invitations by email and
// by link (expiring, single-use, revocable), joining, the shared budget, who paid
// what, equal and custom splits, recording a settlement (a record, not a payment),
// removing a member, and privacy enforced by the database itself.
//   node e2e/together.mjs   (dev server; APP_URL to point elsewhere)
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';

const B = process.env.APP_URL ?? 'http://localhost:3000';
const DB = process.env.DATABASE_URL ?? 'postgres://appuser@127.0.0.1:5434/hosted';
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const ok = (m) => console.log(`  ✓ ${m}`);
const step = (m) => console.log(`\n▸ ${m}`);
const stamp = Date.now();
// stderr is kept quiet: the refusals tested below are expected errors.
const sql = (q) => execSync(`psql "${DB}" -tAqc "${q.replace(/"/g, '\\"')}"`, { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();

async function person(name, email = `tog-${name.toLowerCase()}-${stamp}@example.com`) {
  sql("delete from pockit.rate_limits where key like 'signup:%'");
  const r = await fetch(`${B}/api/mobile/auth/sign-up`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ firstName: name, email, password: 'correcthorse1', timezone: 'America/Toronto' }) });
  const { token } = await r.json();
  assert.ok(token, `sign-up ${name}`);
  const api = async (path, { method, body, space } = {}) => {
    const res = await fetch(`${B}${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...(space ? { 'x-pockit-space': space } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, ...(await res.json().catch(() => ({}))) };
  };
  await api('/api/onboarding/apply', { method: 'POST' });
  const me = await api('/api/mobile/me');
  return { name, email, api, id: me.id };
}
/** A query run as the app's restricted database role, as this person: what row-level security allows. */
// The restricted role the app runs as: pockit_app where it could be created, Supabase's `authenticated` otherwise.
const RLS_ROLE = sql("select rolname from pg_roles where rolname in ('pockit_app', 'authenticated') and not rolbypassrls and not rolsuper order by rolname = 'pockit_app' desc limit 1");
assert.ok(RLS_ROLE, 'no restricted database role to test row-level security with');
const asUser = (userId, q) => sql(`begin; set local role ${RLS_ROLE}; select set_config('pockit.user_id', '${userId}', true); ${q}; commit;`).split('\n').filter((l) => l && !/^[0-9a-f-]{36}$/.test(l)).pop() ?? '';

const ava = await person('Ava');
const ben = await person('Ben');
const cy = await person('Cy');

step('Ava starts a space and invites Ben by email');
const { id: space } = await ava.api('/api/mobile/spaces', { body: { action: 'create', name: 'Flat' } });
assert.ok(space);
const inv = await ava.api(`/api/mobile/spaces/${space}`, { body: { action: 'invite', email: ben.email } });
assert.equal(inv.status, 200, JSON.stringify(inv));
assert.match(inv.link, /\/join\/[A-Za-z0-9_-]{30,}$/);
assert.equal(inv.expiresInDays, 7);
let d = await ava.api(`/api/mobile/spaces/${space}`);
assert.deepEqual(d.invites.map((i) => [i.email, i.kind]), [[ben.email, 'email']]);
ok(`invite for ${ben.email}: a link and a code, expiring in 7 days; listed as pending${inv.emailed ? ' (emailed)' : ' (email not set up here: the link is shown to share)'}`);

const wrong = await cy.api('/api/mobile/spaces', { body: { action: 'join', code: inv.link } });
assert.equal(wrong.status, 403);
ok('Cy can’t use an invite sent to Ben’s email');

const joined = await ben.api('/api/mobile/spaces', { body: { action: 'join', code: inv.link } });
assert.equal(joined.status, 200, JSON.stringify(joined));
assert.equal(joined.id, space);
d = await ava.api(`/api/mobile/spaces/${space}`);
assert.deepEqual(d.members.map((m) => m.name).sort(), ['Ben', 'You']);
assert.equal(d.invites.length, 0);
const again = await cy.api('/api/mobile/spaces', { body: { action: 'join', code: inv.code } });
assert.equal(again.status, 404);
ok('Ben joins with the link; the invite is used up (its code doesn’t work again)');

step('The link in a browser, signed out');
{
  const fresh = await ava.api(`/api/mobile/spaces/${space}`, { body: { action: 'invite' } });
  const r = await fetch(fresh.link, { redirect: 'manual' });
  assert.equal(r.status, 303);
  assert.match(r.headers.get('location'), /\/sign-up\?invite=1$/);
  assert.match(r.headers.get('set-cookie') ?? '', /pockit-join=[A-Za-z0-9_-]+;.*HttpOnly/i);
  const bad = await fetch(`${B}/join/not-a-real-invite-token-at-all`, { redirect: 'manual' });
  assert.match(bad.headers.get('location'), /\/sign-up\?invite=1$/);
  const page = await (await fetch(`${B}/join/problem?why=invalid`)).text();
  assert.match(page, /didn’t work/);
  await ava.api(`/api/mobile/spaces/${space}`, { body: { action: 'revoke', code: fresh.code } });
  ok('signed out: the invite is remembered (an HttpOnly cookie) and they’re sent to create an account or sign in; a bad link explains itself');
}

step('A link invite, revoked before anyone uses it');
const link2 = await ava.api(`/api/mobile/spaces/${space}`, { body: { action: 'invite' } });
d = await ava.api(`/api/mobile/spaces/${space}`);
assert.deepEqual(d.invites.map((i) => i.kind), ['link']);
assert.equal((await ava.api(`/api/mobile/spaces/${space}`, { body: { action: 'revoke', code: link2.code } })).status, 200);
assert.equal((await cy.api('/api/mobile/spaces', { body: { action: 'join', code: link2.link } })).status, 404);
assert.equal((await ava.api(`/api/mobile/spaces/${space}`)).invites.length, 0);
ok('revoked: no longer pending, and the link doesn’t work');
sql(`update pockit.space_invites set expires_at = now() - interval '1 minute' where code = '${(await ava.api(`/api/mobile/spaces/${space}`, { body: { action: 'invite' } })).code}'`);
assert.equal((await ava.api(`/api/mobile/spaces/${space}`)).invites.length, 0);
ok('an expired invite isn’t listed (and can’t be used)');

step('Shared budget and who paid what');
const txs = await ava.api('/api/mobile/transactions', { space });
const shared = txs.accounts.find((a) => a.name === 'Shared spending').id;
const groceries = txs.categories.find((c) => c.name === 'Food' || c.name === 'Groceries').id;
assert.equal((await ava.api('/api/mobile/budget', { space, body: { lines: [{ categoryId: groceries, amount: 500 }] } })).status, 200);
for (const [p, amt, what] of [[ava, 60, 'Groceries'], [ben, 120, 'Costco']]) {
  const t = await p.api('/api/transactions', { space, body: { accountId: shared, type: 'expense', amount: String(amt), postedDate: today, description: what, categoryId: groceries } });
  assert.equal(t.status, 200, JSON.stringify(t));
}
d = await ava.api(`/api/mobile/spaces/${space}`);
assert.deepEqual(d.budget, { totalMinor: 50000, spentMinor: 18000, remainingMinor: 32000 });
assert.deepEqual(d.thisMonth.contributions.map((c) => [c.name, c.paidMinor, c.pct]).sort(), [['Ben', 12000, 67], ['You', 6000, 33]]);
ok('budget $500: $180 spent, $320 left; Ava paid $60 (33%), Ben $120 (67%)');

step('Split equally, then 60/40');
assert.deepEqual(d.balances.settle.map((s) => [s.from, s.to, s.amountMinor]), [['You', 'Ben', 3000]]);
ok('equal: Ava owes Ben $30');
assert.equal((await ben.api(`/api/mobile/spaces/${space}`, { body: { action: 'split', mode: 'custom', shares: [{ userId: ava.id, percent: 60 }, { userId: ben.id, percent: 40 }] } })).status, 403);
assert.equal((await ava.api(`/api/mobile/spaces/${space}`, { body: { action: 'split', mode: 'custom', shares: [{ userId: ava.id, percent: 70 }, { userId: ben.id, percent: 40 }] } })).status, 400);
assert.equal((await ava.api(`/api/mobile/spaces/${space}`, { body: { action: 'split', mode: 'custom', shares: [{ userId: ava.id, percent: 60 }, { userId: ben.id, percent: 40 }] } })).status, 200);
d = await ben.api(`/api/mobile/spaces/${space}`);
assert.deepEqual(d.split.people.map((p) => [p.name, p.pct]).sort(), [['Ava', 60], ['You', 40]]);
assert.deepEqual(d.balances.settle.map((s) => [s.from, s.to, s.amountMinor]), [['Ava', 'You', 4800]]);
ok('only Ava (who started it) can change the split; shares must add to 100%; 60/40: Ava owes Ben $48');

step('Recording that Ava paid Ben back: a record, not a payment');
const spentBefore = (await ava.api('/api/mobile/summary', { space })).month.spentMinor;
assert.equal((await cy.api(`/api/mobile/spaces/${space}`, { body: { action: 'settle', fromUserId: ava.id, toUserId: ben.id, amount: 48 } })).status, 404);
const st = await ben.api(`/api/mobile/spaces/${space}`, { body: { action: 'settle', fromUserId: ava.id, toUserId: ben.id, amount: 48 } });
assert.equal(st.status, 200, JSON.stringify(st));
d = await ava.api(`/api/mobile/spaces/${space}`);
assert.deepEqual(d.balances.settle, []);
assert.deepEqual(d.balances.people.map((p) => p.balanceMinor), [0, 0]);
assert.deepEqual(d.settlements.map((s) => [s.from, s.to, s.amountMinor, s.yours]), [['You', 'Ben', 4800, false]]);
assert.equal((await ava.api('/api/mobile/summary', { space })).month.spentMinor, spentBefore);
assert.equal(d.thisMonth.spentMinor, 18000);
ok('Ben records it; all square; listed as recorded; spending unchanged (no transaction made)');
assert.equal((await ava.api(`/api/mobile/spaces/${space}`, { body: { action: 'unsettle', id: st.id } })).status, 404);
ok('only the person who recorded it can remove it');

step('The database enforces the boundaries, not just the app');
assert.equal(asUser(cy.id, `select count(*) from pockit.transactions where workspace_id = '${space}'`), '0');
assert.equal(asUser(cy.id, `select count(*) from pockit.space_settlements where workspace_id = '${space}'`), '0');
assert.equal(asUser(ben.id, `select count(*) from pockit.transactions where workspace_id = '${space}'`), '2');
ok('Cy (not a member) sees none of the space’s purchases or settlements; Ben sees both purchases');
const sneak = (() => { try { asUser(cy.id, `insert into pockit.workspace_members (workspace_id, user_id, role) values ('${space}', '${cy.id}', 'member')`); return 'allowed'; } catch { return 'refused'; } })();
assert.equal(sneak, 'refused');
const benAdds = (() => { try { asUser(ben.id, `insert into pockit.workspace_members (workspace_id, user_id, role) values ('${space}', '${cy.id}', 'member')`); return 'allowed'; } catch { return 'refused'; } })();
assert.equal(benAdds, 'refused');
const benSplit = (() => { try { asUser(ben.id, `update pockit.space_split_shares set weight_bps = 0 where workspace_id = '${space}' returning 1`); return asUser(ben.id, `select weight_bps from pockit.space_split_shares where workspace_id = '${space}' and user_id = '${ava.id}'`); } catch { return 'refused'; } })();
assert.equal(benSplit, '6000');
const fake = (() => { try { asUser(cy.id, `insert into pockit.space_settlements (workspace_id, from_user, to_user, amount_minor, settled_on, created_by) values ('${space}', '${ava.id}', '${ben.id}', 100, current_date, '${cy.id}')`); return 'allowed'; } catch { return 'refused'; } })();
assert.equal(fake, 'refused');
ok('directly in the database: no joining without an invite, no adding others unless owner, no changing the split unless owner, no settlements for other people');
const avaPersonal = sql(`select w.id from pockit.workspaces w where w.owner_user_id = '${ava.id}' and w.kind = 'personal' limit 1`);
assert.equal(asUser(ben.id, `select count(*) from pockit.accounts where workspace_id = '${avaPersonal}'`), '0');
ok('sharing a space shows nothing of Ava’s personal money to Ben');

step('Removing a member');
assert.equal((await ben.api(`/api/mobile/spaces/${space}`, { body: { action: 'remove', userId: ava.id } })).status, 403);
assert.equal((await ava.api(`/api/mobile/spaces/${space}`, { body: { action: 'remove', userId: ben.id } })).status, 200);
assert.equal((await ben.api(`/api/mobile/spaces/${space}`)).status, 404);
assert.ok(!(await ben.api('/api/mobile/spaces')).spaces.some((s) => s.id === space));
const benView = await ben.api('/api/mobile/transactions', { space });
assert.ok(!benView.accounts.some((a) => a.id === shared));
assert.equal(asUser(ben.id, `select count(*) from pockit.transactions where workspace_id = '${space}'`), '0');
ok('Ben can’t remove Ava; Ava removes Ben; he loses access at once (app and database)');

step('The owner deletes their account: the space passes to another member');
{
  const inv3 = await ava.api(`/api/mobile/spaces/${space}`, { body: { action: 'invite', email: cy.email } });
  assert.equal((await cy.api('/api/mobile/spaces', { body: { action: 'join', code: inv3.code } })).status, 200);
  const del = await ava.api('/api/account/delete', { body: { password: 'correcthorse1' } });
  assert.ok(del.status === 200, JSON.stringify(del));
  const d2 = await cy.api(`/api/mobile/spaces/${space}`);
  assert.equal(d2.status, 200);
  assert.equal(d2.owner, true);
  assert.deepEqual(d2.members.map((m) => m.name), ['You']);
  assert.equal(d2.thisMonth.spentMinor, 18000);
  assert.deepEqual(d2.thisMonth.contributions.map((c) => [c.name, c.paidMinor]), [['You', 0], ['Former members', 18000]]);
  ok('Cy now runs “Flat”; all $180 of its purchases still count, shown as paid by former members');
}

console.log('\nTogether: all checks passed.');
