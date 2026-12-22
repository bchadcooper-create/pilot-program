// First flight (Dec 22 2026): 78 sign-ups, 12 ever trained. A brand new account
// is walked through setup once, then lands on Today, where a member must get
// from Today to a running workout in one tap, finish it, and only then
// be asked about goals. Someone with history, or on a dropped signal, must
// never see it.
//   node tests/e2e/first-flight.js
const { webkit, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const { fakeBackend } = require('./fake-backend');
const base = require('./fixtures/weak-signal');
const ROOT = path.resolve(__dirname, '..', '..'), PORT = 4336, url = 'http://127.0.0.1:' + PORT;
let pass = 0, fail = 0;
const check = (n, c, got) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got).slice(0, 300) : '')); } };
const clear = p => p.evaluate(() => document.querySelectorAll('#fcf-big-toast,#fcf-big-toast-bg,.toast').forEach(e => e.remove()));
async function open(browser, fixtures, extra) {
  const fb = fakeBackend(fixtures);
  const ctx = await browser.newContext({ ...devices['iPhone 14'], timezoneId: 'America/Phoenix', serviceWorkers: 'block' });
  await fb.install(ctx, url);
  const page = await ctx.newPage(); page.errs = []; page.on('pageerror', e => page.errs.push(e.message));
  await page.goto(url + '/robots.txt');
  const s = fb.storedSession(3600);
  await page.evaluate(([k, v]) => { localStorage.setItem(k, v); localStorage.setItem('fcf_disclaimer_accepted', '1'); }, [s.key, s.value]);
  if (extra) await extra(fb, page);
  await page.goto(url + '/?e2e=' + Date.now());
  await page.waitForFunction(() => { try { return _bootRenderDone && ST.authed; } catch (e) { return false; } }, null, { timeout: 40000 });
  await page.waitForTimeout(500);
  return { ctx, page, fb };
}
(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(url + '/index.html')).ok) break; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  const browser = await webkit.launch();
  const fresh = JSON.parse(JSON.stringify(base)); Object.keys(fresh.tables).forEach(k => { fresh.tables[k] = []; });
  try {
    for (const [where, label, n] of [['room', 'In a hotel room or at home', 5], ['gym', 'At a gym', 6], ['walk', 'Heading out for a walk', 1]]) {
      const { ctx, page, fb } = await open(browser, fresh);
      const first = await page.evaluate(() => ({ tab: ST.tab, card: !!document.getElementById('firstFlightCard'), golds: [...document.querySelectorAll('#mainPage .btn-gold')].filter(b => b.offsetParent).length, top: (document.getElementById('firstFlightCard') || document.body).getBoundingClientRect().bottom, vh: innerHeight }));
      if (where === 'room') {
        check('someone who has not trained lands on Today with the question', first.tab === 'today' && first.card, first);
        check('the whole card fits on the first screen', first.top < first.vh - 60, first);
        check('no second Start button competes with it', first.golds === 0, first);
        await page.screenshot({ path: path.join(__dirname, 'first-flight.png') }).catch(() => {});
      }
      await clear(page); await page.click('text=' + label); await page.waitForTimeout(700);
      const w = await page.evaluate(() => ({ tab: ST.tab, n: ['taxi', 'takeoff', 'enroute', 'landing'].reduce((a, k) => a + ST.workout[k].length, 0), ids: ['taxi', 'takeoff', 'enroute', 'landing'].flatMap(k => ST.workout[k].map(e => e.id)), mg: ST.muscleGroup }));
      check(where + ': one tap opens a running workout of ' + n, w.tab === 'flight' && w.n === n && new Set(w.ids).size === n, w);
      if (where === 'room') {
        await page.screenshot({ path: path.join(__dirname, 'first-flight-room.png') }).catch(() => {});
        await page.evaluate(() => { ['taxi', 'takeoff', 'enroute', 'landing'].forEach(k => ST.workout[k].forEach(e => { ST.sets[e.id] = ST.sets[e.id].map(s => { const o = {}; Object.keys(s).forEach(f => { o[f] = '10'; }); return o; }); })); return setTheChocks(); });
        await page.waitForTimeout(2500); await clear(page);
        const d = await page.evaluate(() => ({ tab: ST.tab, card: !!document.getElementById('firstDebriefCard'), n: (ST.sessionCache || []).length, mg: ST.lastDebrief && ST.lastDebrief.session.muscle_group }));
        check('finishing it lands on the debrief with one next step', d.tab === 'debrief' && d.card && d.n === 1 && d.mg === 'Starter Strength', d);
        await page.screenshot({ path: path.join(__dirname, 'first-flight-debrief.png') }).catch(() => {});
        await page.click('text=Build my next workout'); await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(__dirname, 'plan-goal.png') }).catch(() => {});
        const abandoned = await page.evaluate(() => { planPickGoal('muscle'); closeModal(); return { picked: !!ST.goalPicked, goal: ST.goal }; });
        check('leaving half way saves nothing', !abandoned.picked && abandoned.goal !== 'muscle', abandoned);
        await page.click('text=Build my next workout'); await page.click('text=Muscle Gain'); await page.click('text=Beginner'); await page.waitForTimeout(400);
        const plan = await page.evaluate(() => ({ goal: ST.goal, level: ST.level, picked: ST.goalPicked, sheet: (document.getElementById('planPicker') || {}).innerText }));
        const sent = fb.writes.filter(w => w.table === 'user_profiles').map(w => (Array.isArray(w.body) ? w.body[0] : w.body).profile_data).pop() || {};
        check('two taps set the goal and level, and it is saved', plan.goal === 'muscle' && plan.level === 'beginner' && plan.picked && sent.goal === 'muscle' && sent.level === 'beginner' && sent.goalPicked === true, { plan, sent });
        check('and it says what comes next', /Next up/.test(plan.sheet || '') && /Lower Body/.test(plan.sheet || ''), plan.sheet);
        await page.screenshot({ path: path.join(__dirname, 'plan-ready.png') }).catch(() => {});
        await page.click('text=Done for today'); await page.waitForTimeout(500);
        check('then Today, not a settings page', await page.evaluate(() => ST.tab === 'today'));
        check('and the question is gone for good', !(await page.evaluate(() => !!document.getElementById('firstFlightCard'))));
      }
      check(where + ': no script errors', page.errs.length === 0, page.errs);
      await ctx.close();
    }
    // Apple's Health and Calendar pop-ups wait until they have trained once.
    const native = () => { window.__asked = []; window.FCFBridge = new Proxy({ isNative: true, capabilities: {}, requestHealthKit: () => window.__asked.push('health'), requestCalendar: () => window.__asked.push('calendar') }, { get: (t, k) => (k in t ? t[k] : () => {}) }); };
    for (const [who, fx, want] of [['a new member', fresh, 0], ['a member with history', base, 2]]) {
      const n = await open(browser, fx, async (fb, page) => { await page.addInitScript(native); });
      await n.page.evaluate(() => { ST.user.created_at = new Date().toISOString(); });
      await n.page.waitForTimeout(4500);
      const asked = await n.page.evaluate(() => window.__asked);
      check(who + ' gets ' + want + ' permission pop-ups at launch', asked.length === want, asked);
      if (!want) {
        const later = await n.page.evaluate(() => ({ now: firstVisitQuiet(), tomorrow: firstVisitQuiet(Date.now() + 25 * 3600 * 1000) }));
        check('and is asked from the second day on', later.now && !later.tomorrow, later);
      }
      await n.ctx.close();
    }
    // The walkthrough: a new account, once, then Today with their plan on top.
    const brandNew = JSON.parse(JSON.stringify(fresh)); brandNew.user.created_at = new Date().toISOString();
    const g = await open(browser, brandNew);
    const setup = await g.page.evaluate(() => ({ tab: ST.tab, text: document.getElementById('mainPage').innerText }));
    check('a brand new account is walked through setup first', setup.tab === 'profile' && /Welcome aboard/.test(setup.text) && /Done\. Take me to Today/i.test(setup.text), setup);
    await g.page.evaluate(() => { ST.level = 'beginner'; selectGoal('muscle'); }); await g.page.waitForTimeout(500); await clear(g.page);
    await g.page.click('text=/Done\\. Take me to Today/i'); await g.page.waitForTimeout(700); await clear(g.page);
    const after = await g.page.evaluate(() => { const c = document.getElementById('firstFlightCard'); return { tab: ST.tab, text: c && c.innerText, bottom: c && Math.max(...[...c.querySelectorAll('.btn-outline')].map(b => b.getBoundingClientRect().bottom)), vh: innerHeight }; });
    check('then Today offers the plan they just built, above the short ones', after.tab === 'today' && /Start my plan: Lower Body/.test(after.text || '') && !/Set up my full plan/.test(after.text) && after.bottom < after.vh - 60, after);
    await g.page.screenshot({ path: path.join(__dirname, 'after-setup.png') }).catch(() => {});
    await g.page.click('text=Start my plan'); await g.page.waitForTimeout(600);
    check('and it opens that workout', await g.page.evaluate(() => ST.tab === 'preflight' && ST.muscleGroup === 'Lower Body'));
    await g.page.reload(); await g.page.waitForFunction(() => { try { return _bootRenderDone && ST.authed; } catch (e) { return false; } }); await g.page.waitForTimeout(400);
    check('the next launch opens on Today', await g.page.evaluate(() => ST.tab === 'today'));
    check('walkthrough: no script errors', !g.page.errs.length, g.page.errs);
    await g.ctx.close();
    const h = await open(browser, fresh);
    await clear(h.page); await h.page.click('text=Look around first'); await h.page.waitForTimeout(400);
    const hid = await h.page.evaluate(() => ({ card: !!document.getElementById('firstFlightCard'), list: /PREFLIGHT CHECKLIST/i.test(document.getElementById('mainPage').innerText) }));
    check('Look around first puts the normal Today back', !hid.card && hid.list, hid);
    await h.ctx.close();
    const old = await open(browser, base);
    check('a member with history never sees it', !(await old.page.evaluate(() => !!document.getElementById('firstFlightCard'))));
    await old.ctx.close();
    const lost = await open(browser, base, async fb => { fb.mode.down = true; });
    check('nor does anyone whose history could not be read', !(await lost.page.evaluate(() => !!document.getElementById('firstFlightCard'))));
    await lost.ctx.close();
  } catch (e) { fail++; console.log('FAIL run crashed: ' + e.message); }
  await browser.close(); server.kill();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
