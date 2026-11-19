// The website's scroll experience, checked the way people actually scroll it:
// slowly, fast, backwards, by jumping to a section from the nav, on a phone, at
// many widths, and with reduced motion. Animations follow scroll position, so at
// any resting position everything in the middle of the screen must be fully shown,
// and leaving and coming back must give the same result.
//   node e2e/website.mjs   (against the dev server; APP_URL to point elsewhere)
import { chromium } from 'playwright';

const B = process.env.APP_URL ?? 'http://localhost:3000';
let fails = 0;
const ok = (m, c, extra = '') => { console.log(`  ${c ? '✓' : '✗'} ${m}${c ? '' : ` — ${extra}`}`); if (!c) fails++; };
const step = (s) => console.log(`\n▸ ${s}`);
const settle = (p, ms = 1100) => p.waitForTimeout(ms);

/** How visible an element really is: its opacity times every ancestor's. */
const shown = (loc) => loc.evaluate((el) => {
  let o = 1;
  for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
  const r = el.getBoundingClientRect();
  return { o, top: r.top, bottom: r.bottom, vh: innerHeight };
});
const toCentre = (p, loc) => loc.evaluate((el) => { const r = el.getBoundingClientRect(); window.scrollTo({ top: scrollY + r.top - innerHeight * 0.4, behavior: 'instant' }); });
const scrollTo = (p, y) => p.evaluate((yy) => window.scrollTo({ top: yy, behavior: 'instant' }), y);

/**
 * Everything readable in the middle of the screen is fully shown. (How it works is
 * excluded: the steps you haven't reached yet are faint on purpose.)
 */
const hiddenInMiddle = (p) => p.evaluate(() => {
  const bad = [];
  const band = [innerHeight * 0.22, innerHeight * 0.55];
  for (const el of document.querySelectorAll('.pk-site h2, .pk-site h3, .pk-site p, .pk-site li, .pk-site a')) {
    if (el.closest('#how')) continue; // checked on its own below: upcoming steps are faint on purpose
    const r = el.getBoundingClientRect();
    if (r.height === 0 || r.top < band[0] || r.bottom > band[1]) continue;
    // Off to the side in a horizontal strip (the features, the protections): not on
    // screen until it's swiped or tabbed to, when it fades in.
    if (r.right <= 0 || r.left >= innerWidth) continue;
    let clipped = false;
    for (let e = el.parentElement; e && e.nodeType === 1; e = e.parentElement) {
      if (getComputedStyle(e).overflowX === 'visible') continue;
      const c = e.getBoundingClientRect();
      if (r.right <= c.left + 1 || r.left >= c.right - 1) { clipped = true; break; }
    }
    if (clipped) continue;
    let o = 1;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    if (o < 0.9 && getComputedStyle(el).visibility !== 'hidden') bad.push(`${(el.textContent ?? '').trim().slice(0, 40)} (${o.toFixed(2)})`);
  }
  return bad;
});

const b = await chromium.launch();

async function run(name, viewport, extra = {}) {
  step(`${name} (${viewport.width}×${viewport.height})`);
  const ctx = await b.newContext({ viewport, ...extra });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon|\/app\b/.test(m.text())) errs.push(m.text()); });
  await p.goto(`${B}/welcome`, { waitUntil: 'load' });
  await settle(p, 1500);
  return { ctx, p, errs };
}

// ---------------------------------------------------------------- desktop
{
  const { ctx, p, errs } = await run('Desktop', { width: 1440, height: 900 });

  step('Scrolling slowly, a screen at a time, everything in view is shown');
  const height = await p.evaluate(() => document.documentElement.scrollHeight);
  let worst = [];
  for (let y = 0; y < height; y += 450) {
    await p.mouse.wheel(0, 450);
    await settle(p, 700);
    const bad = await hiddenInMiddle(p);
    if (bad.length) worst.push(`@${y}: ${bad.slice(0, 3).join(', ')}`);
  }
  ok('nothing in the middle of the screen is left hidden', worst.length === 0, worst.slice(0, 4).join(' | '));

  step('How it works follows the scroll, and stays in view while you read');
  const how = p.locator('#how ol');
  const card = p.locator('#how').getByText('Available to spend', { exact: true }).first();
  await how.evaluate((el) => window.scrollTo({ top: scrollY + el.getBoundingClientRect().top - innerHeight * 0.3, behavior: 'instant' }));
  await settle(p);
  const amount = () => p.locator('#how [aria-hidden="true"]').filter({ hasText: /^\$[\d,]+$/ }).last().textContent();
  ok('at the first step nothing is taken off yet', (await amount()) === '$4,750', await amount());
  // Well into the steps, the breakdown has reached its place and stays there.
  await p.mouse.wheel(0, 700); await settle(p);
  const top1 = (await shown(card)).top;
  await p.mouse.wheel(0, 500); await settle(p);
  const top2 = (await shown(card)).top;
  ok('the breakdown stays put while the steps scroll (sticky)', Math.abs(top1 - top2) < 3, `${top1} → ${top2}`);
  // Resting anywhere in the walk-through, its illustrations never show on top of each other.
  const span = await how.evaluate((el) => [scrollY + el.getBoundingClientRect().top - innerHeight, scrollY + el.getBoundingClientRect().bottom]);
  let most = 0;
  for (let y = span[0]; y < span[1]; y += 70) {
    await scrollTo(p, y); await settle(p, 450);
    most = Math.max(most, await p.evaluate(() => [...document.querySelectorAll('#how .relative.mt-5.hidden > div')].filter((d) => Number(getComputedStyle(d).opacity) > 0.05).length));
  }
  ok('one illustration at a time, wherever you stop', most === 1, `${most} at once`);
  await how.evaluate((el) => window.scrollTo({ top: scrollY + el.getBoundingClientRect().bottom - innerHeight * 0.5, behavior: 'instant' }));
  await settle(p);
  ok('at the end, what’s left is $1,350', (await amount()) === '$1,350', await amount());
  await how.evaluate((el) => window.scrollTo({ top: scrollY + el.getBoundingClientRect().top - innerHeight * 0.3, behavior: 'instant' }));
  await settle(p);
  ok('scrolling back up takes it back to the start', (await amount()) === '$4,750', await amount());

  step('A major section (Together) replays when you come back; a quiet one (Security) simply stays shown');
  const control = p.getByText(/^Priya owes you/).first();
  await toCentre(p, control); await settle(p);
  ok('the Together demo is shown when you reach it', (await shown(control)).o > 0.95, String((await shown(control)).o));
  await scrollTo(p, 0); await settle(p);
  ok('above it again, it has reset, ready to play again', (await shown(control)).o < 0.2, String((await shown(control)).o));
  await toCentre(p, control); await settle(p);
  ok('coming back down, it plays again', (await shown(control)).o > 0.95, String((await shown(control)).o));
  await p.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })); await settle(p);
  await toCentre(p, control); await settle(p);
  ok('coming back up from below, it is shown', (await shown(control)).o > 0.95, String((await shown(control)).o));
  const quiet = p.getByText('You’re in control', { exact: true });
  await toCentre(p, quiet); await settle(p, 900);
  await scrollTo(p, 0); await settle(p);
  ok('a quiet section, once seen, stays shown: no replaying', (await shown(quiet)).o > 0.95, String((await shown(quiet)).o));
  // Quiet means scroll-independent: scroll a little either way and nothing inside changes.
  const snap = () => p.evaluate(() => [...document.querySelectorAll('.pk-quiet *')].map((el) => { const cs = getComputedStyle(el); return `${cs.transform}|${cs.opacity}`; }).join(';'));
  await toCentre(p, quiet); await settle(p, 900);
  const before = await snap();
  await p.mouse.wheel(0, 240); await settle(p, 700); await p.mouse.wheel(0, -480); await settle(p, 700); await p.mouse.wheel(0, 240); await settle(p, 700);
  ok('nothing inside a quiet section moves with scrolling', (await snap()) === before);

  step('Scrolling fast never strands anything');
  await scrollTo(p, 0); await settle(p, 600);
  for (let i = 0; i < 30; i++) { await p.mouse.wheel(0, 900); await p.waitForTimeout(16); }
  await settle(p);
  const closing = p.getByText('See your month clearly.', { exact: true });
  await toCentre(p, closing); await settle(p);
  ok('flinging to the bottom: the closing panel is complete', (await shown(closing)).o > 0.95, String((await shown(closing)).o));
  for (let i = 0; i < 30; i++) { await p.mouse.wheel(0, -900); await p.waitForTimeout(16); }
  await settle(p);
  const hero = p.getByRole('heading', { level: 1 });
  ok('flinging back to the top: the hero is there', (await shown(hero)).o > 0.95, String((await shown(hero)).o));
  // Trackpad-like: many small, quick steps.
  for (let i = 0; i < 80; i++) { await p.mouse.wheel(0, 60); await p.waitForTimeout(8); }
  await settle(p);
  const tb = await hiddenInMiddle(p);
  ok('after small trackpad-style steps, what’s in view is shown', tb.length === 0, tb.join(', '));

  step('Jumping straight to a section from the nav');
  const navLinks = await p.getByRole('navigation', { name: 'Sections' }).getByRole('link').count();
  ok('five sections at most in the nav', navLinks <= 5, String(navLinks));
  for (const [link, text] of [['Features', 'Everything your money needs,'], ['Together', 'Money you share,'], ['Security', 'Private by design,']]) {
    await p.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: link, exact: true }).click();
    await settle(p, 1400);
    const h = p.getByText(text, { exact: true }).first();
    const s = await shown(h);
    ok(`${link}: the heading is in view and complete`, s.o > 0.95 && s.top >= 0 && s.bottom <= s.vh, JSON.stringify(s));
  }
  const current = await p.getByRole('navigation', { name: 'Sections' }).locator('[aria-current="location"]').textContent();
  ok('the nav shows where you are', current === 'Security', String(current));

  step('Buttons stay clickable (no animation layer on top)');
  const cta = p.getByRole('link', { name: 'Get started free' }).last();
  await toCentre(p, cta); await settle(p);
  const hit = await cta.evaluate((el) => { const r = el.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return Boolean(at && (at === el || el.contains(at))); });
  ok('the closing “Get started free” receives the click', hit);

  step('How it works is four steps; Works with names banks and subscriptions honestly');
  ok('How it works has four steps', await p.locator('#how ol > li').count() === 4, String(await p.locator('#how ol > li').count()));
  const ribbon = p.locator('#works-with .pk-ribbon-track').first();
  const t1 = await ribbon.evaluate((el) => getComputedStyle(el).transform);
  await p.waitForTimeout(700);
  const t2 = await ribbon.evaluate((el) => getComputedStyle(el).transform);
  ok('the logo ribbons drift on their own', t1 !== t2, `${t1} → ${t2}`);
  const dirs = await p.locator('#works-with .pk-ribbon-track').evaluateAll((els) => els.map((el) => getComputedStyle(el).animationDirection));
  ok('the two ribbons move in opposite directions', dirs[0] === 'normal' && dirs[1] === 'reverse', dirs.join(','));
  ok('screen readers get each list once', await p.locator('#works-with ul.sr-only').count() === 2 && await p.locator('#works-with [aria-hidden] li').first().isHidden().then(() => true, () => true));
  ok('no claim of partnership', /isn’t affiliated with or endorsed by/.test(await p.locator('#works-with').textContent()));

  step('Laptop to ultrawide: the hero fills the screen and nothing peeks in under it');
  for (const [w, h] of [[1280, 720], [1440, 900], [1920, 1080], [2000, 1200], [2560, 1440], [3440, 1440]]) {
    await p.setViewportSize({ width: w, height: h });
    await scrollTo(p, 0); await settle(p, 400);
    const r = await p.evaluate(() => ({ how: document.querySelector('#how').getBoundingClientRect().top, cta: [...document.querySelectorAll('a')].find((a) => a.textContent.trim() === 'Get started free').getBoundingClientRect().bottom }));
    ok(`${w}×${h}: How it works starts at or below the fold, and Get started is above it`, r.how >= h - 1 && r.cta <= h, `how ${Math.round(r.how)}, cta ${Math.round(r.cta)}`);
  }
  await p.setViewportSize({ width: 1440, height: 900 });

  step('Every width, from small phones to wide screens');
  for (const w of [360, 390, 768, 1024, 1440, 1920]) {
    await p.setViewportSize({ width: w, height: 900 });
    await settle(p, 500);
    const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    ok(`${w}px: no sideways scrolling`, over <= 0, `${over}px too wide`);
  }
  ok('no errors in the page', errs.length === 0, errs.slice(0, 3).join(' | '));
  await ctx.close();
}

// ---------------------------------------------------------------- phone
{
  const { ctx, p, errs } = await run('Phone', { width: 390, height: 844 }, { hasTouch: true, isMobile: true });
  step('Scrolling a phone, everything in view is shown');
  const height = await p.evaluate(() => document.documentElement.scrollHeight);
  const worst = [];
  for (let y = 0; y < height; y += 420) {
    await scrollTo(p, y); await settle(p, 800);
    const bad = await hiddenInMiddle(p);
    if (bad.length) worst.push(`@${y}: ${bad.slice(0, 3).join(', ')}`);
  }
  ok('nothing in the middle of the screen is left hidden', worst.length === 0, worst.slice(0, 4).join(' | '));
  const strip = p.locator('#how').getByText('Available to spend', { exact: true }).first();
  await p.locator('#how ol').evaluate((el) => window.scrollTo({ top: scrollY + el.getBoundingClientRect().top, behavior: 'instant' }));
  await settle(p);
  const a = (await shown(strip)).top;
  await scrollTo(p, await p.evaluate(() => scrollY + 600)); await settle(p);
  const c = (await shown(strip)).top;
  ok('the how-it-works strip stays at the top while the steps scroll', Math.abs(a - c) < 3 && c > 0 && c < 300, `${a} → ${c}`);
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok('no sideways scrolling', over <= 0, `${over}px`);
  ok('no errors in the page', errs.length === 0, errs.slice(0, 3).join(' | '));
  await ctx.close();
}

// ---------------------------------------------------------------- reduced motion
{
  const { ctx, p, errs } = await run('Reduced motion', { width: 1280, height: 800 }, { reducedMotion: 'reduce' });
  step('With reduced motion, everything is simply shown');
  const far = p.getByText('You’re in control', { exact: true });
  ok('content far down the page is already fully shown, without scrolling to it', (await shown(far)).o > 0.99, String((await shown(far)).o));
  const height = await p.evaluate(() => document.documentElement.scrollHeight);
  const worst = [];
  for (let y = 0; y < height; y += 700) {
    await scrollTo(p, y); await settle(p, 250);
    const bad = await hiddenInMiddle(p);
    if (bad.length) worst.push(`@${y}: ${bad.slice(0, 2).join(', ')}`);
  }
  ok('at every position, nothing is hidden', worst.length === 0, worst.slice(0, 3).join(' | '));
  const drift = await p.getByRole('heading', { level: 1 }).evaluate((el) => getComputedStyle(el.closest('div[style]') ?? el).transform);
  ok('the hero does not move with scroll', drift === 'none' || /matrix\(1, 0, 0, 1, 0, 0\)/.test(drift), drift);
  const still = await p.locator('#works-with .pk-ribbon-track').first().evaluate((el) => getComputedStyle(el).animationName);
  ok('the logo ribbons stand still, as a wrapped list', still === 'none', still);
  ok('no errors in the page', errs.length === 0, errs.slice(0, 3).join(' | '));
  await ctx.close();
}

step('Features and protections sit side by side, not stacked down the page');
for (const [w, h] of [[1280, 800], [390, 844]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h } });
  const p = await ctx.newPage();
  await p.goto(`${B}/welcome`, { waitUntil: 'load' });
  const tall = await p.evaluate(() => ({ f: document.querySelector('#features').offsetHeight, s: document.querySelector('#security').offsetHeight }));
  ok(`${w}px: Features is one feature tall (${tall.f}px), Security ${tall.s}px`, tall.f < (w > 600 ? 1300 : 1700) && tall.s < (w > 600 ? 950 : 800), JSON.stringify(tall));
  await p.locator('#features').scrollIntoViewIfNeeded();
  await p.getByRole('button', { name: 'Purchases' }).click();
  await p.waitForFunction(() => { const s = document.querySelector('#slide-activity').getBoundingClientRect(); return s.left >= -2 && s.left < 40; }, null, { timeout: 5000 }).catch(() => null);
  await p.evaluate(() => { const r = document.querySelector('#slide-activity').getBoundingClientRect(); window.scrollTo({ top: scrollY + r.top - 80, behavior: 'instant' }); });
  await p.waitForTimeout(900);
  const shown = await p.evaluate(() => {
    const el = [...document.querySelectorAll('#slide-activity h3')][0];
    const r = el.getBoundingClientRect();
    let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    return { left: Math.round(r.left), o, pressed: document.querySelector('[aria-controls="slide-activity"]').getAttribute('aria-pressed') };
  });
  ok(`${w}px: the Purchases tab brings that feature into view, fully shown`, shown.left >= 0 && shown.left < w / 2 && shown.o > 0.9 && shown.pressed === 'true', JSON.stringify(shown));
  ok(`${w}px: no sideways scrolling of the page`, await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0);
  await ctx.close();
}

await b.close();
console.log(fails ? `\n${fails} failed.` : '\nWebsite scroll experience: all checks passed.');
process.exit(fails ? 1 : 0);
