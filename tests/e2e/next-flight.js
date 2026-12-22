// The second visit (Dec 22 2026): someone who trained once comes back and is
// one tap from a second, different workout they can do where they are.
//   node tests/e2e/next-flight.js
const { webkit, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const { fakeBackend } = require('./fake-backend');
const base = require('./fixtures/weak-signal');
const ROOT = path.resolve(__dirname, '..', '..'), PORT = 4342, url = 'http://127.0.0.1:' + PORT;
let pass = 0, fail = 0;
const check = (n, c, got) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got).slice(0, 400) : '')); } };
const FIRST = ['ss_mip', 'r_lb_er5', 'r_up_to1', 'ss_gb', 'c_rn_l2'];
function trained(n, profile, env) {
  const f = JSON.parse(JSON.stringify(base)); Object.keys(f.tables).forEach(k => { f.tables[k] = []; });
  f.tables.workout_sessions = Array.from({ length: n }, (_, i) => { const d = new Date(Date.now() - (n - i) * 2 * 864e5).toISOString();
    return { user_id: base.user.id, session_key: 'k' + i, workout_key: 'Starter Strength', started_at: d, session_data: { env: env || 'room', date: d, goal: 'longevity', level: 'intermediate', muscle_group: 'Starter Strength', durationMinutes: 11, sets: { ss_gb: [{ reps: '12' }] } } }; });
  if (profile) f.tables.user_profiles = [{ user_id: base.user.id, profile_data: profile }];
  return f;
}
async function open(browser, fixtures, device) {
  const fb = fakeBackend(fixtures);
  const ctx = await browser.newContext({ ...devices[device || 'iPhone 14'], timezoneId: 'America/Phoenix', serviceWorkers: 'block' });
  await fb.install(ctx, url);
  const page = await ctx.newPage(); page.errs = []; page.on('pageerror', e => page.errs.push(e.message));
  await page.goto(url + '/robots.txt'); const s = fb.storedSession(3600);
  await page.evaluate(([k, v]) => { localStorage.setItem(k, v); localStorage.setItem('fcf_disclaimer_accepted', '1'); }, [s.key, s.value]);
  await page.goto(url + '/');
  await page.waitForFunction(() => { try { return _bootRenderDone && ST.authed; } catch (e) { return false; } }, null, { timeout: 40000 });
  await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelectorAll('#fcf-big-toast,#fcf-big-toast-bg,.toast').forEach(e => e.remove()));
  return { ctx, page };
}
(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(url + '/index.html')).ok) break; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  const browser = await webkit.launch();
  try {
    const one = await open(browser, trained(1));
    const v = await one.page.evaluate(() => { const c = document.getElementById('nextFlightCard'); return { text: c && c.innerText, bottom: c && c.getBoundingClientRect().bottom, vh: innerHeight, junk: /undefined|NaN/.test(document.getElementById('mainPage').innerText) }; });
    check('after one workout, Today knows it and offers the second', v.text && /number 2/.test(v.text) && /Starter Strength/.test(v.text), v);
    check('the whole card fits the first screen, with no junk on the page', v.bottom < v.vh - 60 && !v.junk, v);
    await one.page.screenshot({ path: path.join(__dirname, 'next-flight.png') }).catch(() => {});
    await one.page.evaluate(() => switchTab('preflight')); await one.page.waitForTimeout(400);
    const pf = await one.page.evaluate(() => ({ mg: ST.muscleGroup, env: ST.env, text: document.getElementById('mainPage').innerText }));
    check('Start a Workout from the + sheet is the same gentle session, where they trained', pf.mg === 'Starter Strength' && pf.env === 'room' && !/Commercial Gym|Same as your usual plan/.test(pf.text), { mg: pf.mg, env: pf.env });
    await one.page.evaluate(() => switchTab('today')); await one.page.waitForTimeout(300);
    await one.page.click('text=In a hotel room or at home'); await one.page.waitForTimeout(600);
    const w = await one.page.evaluate(() => ({ tab: ST.tab, ids: ['taxi', 'takeoff', 'enroute', 'landing'].flatMap(k => ST.workout[k].map(e => e.id)), mg: ST.muscleGroup }));
    check('one tap starts it, and the main moves are new', w.tab === 'flight' && w.ids.length === 5 && w.ids.slice(1).every(id => !FIRST.includes(id)), w);
    // Do it all by thumb: one tap a move, no keyboard.
    let taps = 0;
    for (; taps < 8; taps++) {
      const b = one.page.locator('button:has-text("Did it:")'); if (!(await b.count())) break;
      if (taps === 1) await one.page.screenshot({ path: path.join(__dirname, 'did-it.png') }).catch(() => {});
      await b.first().click(); await one.page.waitForTimeout(200);
    }
    const logged = await one.page.evaluate(() => ({ sets: ST.sets, focus: document.activeElement && document.activeElement.tagName, finish: (r => r.top > 0 && r.bottom < innerHeight)(document.getElementById('finishWorkoutBtn').getBoundingClientRect()) }));
    check('five moves log in five taps, each opening the next', taps === 5 && logged.focus !== 'INPUT' && Object.values(logged.sets).every(l => l.every(x => Object.values(x).every(v => v))), { taps, ...logged });
    check('and Finish is on screen after the last', logged.finish);
    await one.page.click('#finishWorkoutBtn'); await one.page.waitForTimeout(2500);
    check('which saves a complete workout', await one.page.evaluate(() => ST.tab === 'debrief' && ST.lastDebrief.summary.completionPct === 100));
    check('no script errors', one.page.errs.length === 0, one.page.errs);
    await one.ctx.close();
    const two = await open(browser, trained(2));
    await two.page.click('text=At a gym'); await two.page.waitForTimeout(600);
    const g = await two.page.evaluate(() => ['takeoff', 'enroute'].flatMap(k => ST.workout[k].map(e => [e.target, e.sets, ST.sets[e.id].length])));
    check('the third one asks for a set more', g.length && g.every(([target, n, boxes]) => /^3/.test(target) && n === 3 && boxes === 3), g);
    // A lift: set 1 typed, the rest copied with the keyboard still up.
    await two.page.evaluate(() => { const e = ST.workout.enroute[0]; ST.expanded = { [e.id]: true }; renderPage(); });
    const box = two.page.locator('.set-tile input'); await box.nth(0).fill('10'); await box.nth(1).fill('25');
    await two.page.evaluate(() => copyFirstSet(ST.workout.enroute[0].id)); await two.page.waitForTimeout(200);
    const lift = await two.page.evaluate(() => ({ sets: ST.sets[ST.workout.enroute[0].id], shown: [...document.querySelectorAll('.set-tile input')].map(i => i.value) }));
    check('Copy set 1 fills the other sets of a lift, on screen too', lift.sets.length === 3 && lift.sets.every(x => x.reps === '10' && Number(x.weight) === 25) && lift.shown.join() === '10,25,10,25,10,25', lift);
    await two.page.evaluate(() => { ST.workout = null; ST.tab = 'today'; startFirstFlight('room'); }); await two.page.waitForTimeout(400);
    await two.page.click('#finishWorkoutBtn'); await two.page.click('text=I did it all as written'); await two.page.waitForTimeout(2500);
    check('finishing with nothing typed can still save what was done', await two.page.evaluate(() => ST.tab === 'debrief' && ST.lastDebrief.summary.completionPct === 100));
    await two.ctx.close();
    // Someone who chose a goal before the app kept a flag for it.
    const goal = await open(browser, trained(1, { goal: 'chest', level: 'beginner', sex: 'male', lastWeight: 180 }));
    const h = await goal.page.evaluate(() => ({ card: !!document.getElementById('nextFlightCard'), text: document.getElementById('mainPage').innerText, picked: ST.goalPicked }));
    check('someone with a goal sees what comes next in their plan', !h.card && h.picked && /Next up: Upper Push/.test(h.text) && /2 of 5/.test(h.text), h.text.slice(0, 200));
    await goal.ctx.close();
  } catch (e) { fail++; console.log('FAIL run crashed: ' + e.message); }
  await browser.close(); server.kill();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
