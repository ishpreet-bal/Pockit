/**
 * New-user setup, end to end in the app: the sourced statistic, priorities, budgeting
 * experience, twice-a-month pay on the 15th and the last day, going back without losing
 * answers, a debt payment, and Home reflecting the answers. Run: node e2e/personalise.mjs
 */
import { chromium } from 'playwright';
const B=process.env.BASE ?? 'http://localhost:3000'; let fails=0;
const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:1});
const r = await ctx.request.post(B+'/api/mobile/auth/sign-up',{data:{firstName:'Tess',email:`setup-${Date.now()}@example.com`,password:'correcthorse1',timezone:'America/Toronto'}});
const { token } = await r.json(); const h={authorization:`Bearer ${token}`};
await ctx.addInitScript((t)=>{sessionStorage.setItem('pockit.session',t)},token);
const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
const ok=(n,c)=>{ console.log((c?'  ✓ ':'  ✗ ')+n); if(!c) fails++; };
const click=async(t)=>{ await p.getByText(t,{exact:true}).first().click(); await p.waitForTimeout(700); };
await p.goto(B+'/app/setup'); await p.waitForTimeout(5000);
ok('it greets them by name', await p.getByText('Hi Tess. Let’s make Pockit yours.').waitFor({timeout:20000}).then(()=>true,()=>false));
ok('it says why each question is asked, and that nothing is judged', await p.getByText(/sets the pace: more explaining, or less/).count()>0 && await p.getByText(/nothing is judged/).count()>0);
ok('no statistic before anyone has said how they feel', await p.getByText(/43%/).count()===0);
await click('Let’s go');

// What brings you here: each pick says what it changes, and un-picking takes it back.
await click('Saving more');
ok('picking “Saving more” says what it changes', await p.getByText('Your goals sit at the top of Home.').count()===1);
await click('Keeping spending on track');
ok('a second pick adds its own line', await p.getByText('Home shows the budgets closest to running out.').count()===1);
await click('Sharing money with someone'); await click('Sharing money with someone');
ok('un-picking removes its line', await p.getByText(/shared space with them/).count()===0);
await click('Continue');

// How money feels: Pock replies; only "weighs on me" brings the statistic, with its source.
await click('Honestly, it weighs on me');
ok('Pock replies to “it weighs on me”', await p.getByText(/Thanks for telling us\. Pockit will go one thing at a time/).count()>0);
ok('the statistic is shown with its source', await p.getByText(/43% of Canadians/).count()>0 && await p.getByText(/FP Canada, 2026 Financial Stress Index/).count()>0);
await click('Fine, but I’d like more left over');
ok('changing the answer changes the reply', await p.getByText(/let’s find some room/).count()>0 && await p.getByText(/Thanks for telling us/).count()===0);
ok('and the statistic goes with it', await p.getByText(/43% of Canadians/).count()===0);
await click('Continue');
await click('I’ve tried, but it hasn’t stuck'); await click('Continue');
await click('Twice a month');
await p.getByLabel('Each payday').fill('2100');
await p.getByLabel('Second payday of the month: Last day').click();
await p.getByLabel('First payday of the month: 15th').click();

await click('Continue');
// Back keeps the answers
await p.getByLabel('Back to the previous question').click(); await p.waitForTimeout(700);
ok('going back keeps the pay amount', await p.getByLabel('Each payday').inputValue()==='2100');
await click('Continue');
await click('I’ll add these later');
await click('+ Car loan');
await p.getByLabel('Monthly payment').fill('320'); await p.getByLabel('Payment day: 5th').click();
await click('Continue');
await click('I’ll set a budget later');
await p.getByLabel('In your everyday (chequing) account').fill('2400');
await click('Continue');
await click('Emergency fund');
await click('Finish'); await p.waitForTimeout(3000);

ok('summary suggests budgets for someone who struggles to stick to one', await p.getByText('Set your category budgets').count()>0);
const me = await (await ctx.request.get(B+'/api/mobile/me',{headers:h})).json();
ok('answers are saved and come back at start-up', JSON.stringify(me.personalization)===JSON.stringify({focus:['save','spending'],comfort:'better_saving',experience:'struggle',irregularIncome:false}));
const s = await (await ctx.request.get(B+'/api/mobile/summary',{headers:h})).json();
const pay = s.nextMonth.lines.find(l=>l.key==='income');
ok('next month has two paydays, on the 15th and the last day', pay.items.length===2 && pay.items[0].date.endsWith('-15') && Number(pay.items[1].date.slice(8))>=28);
ok('the car loan is in the plan', s.plan.bills.some(x=>x.kind==='debt' && x.name==='Car loan' && x.monthlyMinor===32000));
ok('monthly income is two paydays', s.plan.incomeMinor===420000);
await p.goto(B+'/app/'); await p.waitForTimeout(5000);
ok('Home shows the setup checklist', await p.getByText('Finish setting up').count()>0);
ok('Home puts savings and budgets first, as Pock said it would', await p.getByText('Your savings').count()>0 && await p.getByText('Budgets to watch').count()>0);

ok('no browser errors', errs.length===0); await b.close(); console.log(fails ? fails+' failed.' : 'Setup and personalisation: all checks passed.'); process.exit(fails ? 1 : 0);
