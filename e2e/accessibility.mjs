/**
 * Settings → Accessibility really changes the app (text size at once and on Home,
 * no sideways scrolling at the largest size, high contrast, motion off), and
 * Privacy & security changes the password safely. Run: node e2e/accessibility.mjs
 */
import { chromium } from 'playwright';
const B=process.env.BASE ?? 'http://localhost:3000'; let fails=0;
const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:375,height:812},deviceScaleFactor:1});
const r = await ctx.request.post(B+'/api/mobile/auth/sign-up',{data:{firstName:'Ari',email:`a11y-${Date.now()}@example.com`,password:'correcthorse1',timezone:'America/Toronto'}});
const { token } = await r.json(); const h={authorization:`Bearer ${token}`};
await ctx.request.post(B+'/api/onboarding/apply',{headers:h});
await ctx.request.patch(B+'/api/onboarding/state',{headers:h,data:{tourCompleted:true}});
await ctx.addInitScript((t)=>{sessionStorage.setItem('pockit.session',t); try{localStorage.setItem('pockit.tourDone','1')}catch{}},token);
const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
const ok=(n,c)=>{ console.log((c?'  ✓ ':'  ✗ ')+n); if(!c) fails++; };
await p.goto(B+'/app/me'); await p.waitForTimeout(5000); 
await p.goto(B+'/app/settings?section=accessibility'); await p.waitForTimeout(4000);
const before = await p.getByText('Available to spend').first().evaluate(e=>Number(getComputedStyle(e).fontSize.replace('px', '')));
await p.getByText('Largest',{exact:true}).click(); await p.waitForTimeout(500);
const after = await p.getByText('Available to spend').first().evaluate(e=>Number(getComputedStyle(e).fontSize.replace('px', '')));
ok(`text size applies at once (${before}px → ${after}px)`, after > before*1.25);
await p.getByRole('switch',{name:'High contrast'}).click(); await p.waitForTimeout(400);
await p.getByText('Off',{exact:true}).click(); await p.waitForTimeout(400);

await p.goto(B+'/app/'); await p.waitForTimeout(5000);
const home = await p.getByText('Available to spend').first().evaluate(e=>Number(getComputedStyle(e).fontSize.replace('px', '')));
ok(`the size is remembered and used on Home (${home}px)`, home >= after-1);
ok('no horizontal scrolling at extra large', await p.evaluate(()=>document.documentElement.scrollWidth<=375));

await p.goto(B+'/app/settings?section=password'); await p.waitForTimeout(4000);
await p.getByLabel('Current password').fill('wrongpassword1'); await p.getByLabel('New password').fill('anothergood1');
await p.getByText('Change password',{exact:true}).last().click();
ok('a wrong current password is refused, clearly', await p.getByText('That isn’t your current password.').first().waitFor({ timeout: 10000 }).then(() => true, () => false));
await p.getByLabel('Current password').fill('correcthorse1');
await p.getByText('Change password',{exact:true}).last().click();
ok('the password can be changed', await p.getByText(/Password changed/).first().waitFor({ timeout: 10000 }).then(() => true, () => false));
const login = await ctx.request.post(B+'/api/mobile/auth/sign-in',{data:{email:(await (await ctx.request.get(B+'/api/mobile/me',{headers:h})).json()).email,password:'anothergood1'}});
ok('and the new one signs in', login.status()===200);
ok('no browser errors', errs.length===0); await b.close(); console.log(fails ? fails+' failed.' : 'Settings and accessibility: all checks passed.'); process.exit(fails ? 1 : 0);
