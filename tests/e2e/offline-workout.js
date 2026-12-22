// A workout finished with no signal is still there afterwards (Dec 22 2026).
// The app promised "Will sync when online" and never sent it: the workout
// vanished the next time the app opened with signal.
//   node tests/e2e/offline-workout.js
const { webkit, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const { fakeBackend } = require('./fake-backend');
const base = require('./fixtures/weak-signal');
const ROOT = path.resolve(__dirname, '..', '..'), PORT = 4341, url = 'http://127.0.0.1:' + PORT;
let pass = 0, fail = 0;
const check = (n, c, got) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got).slice(0, 300) : '')); } };
const booted = page => page.waitForFunction(() => { try { return _bootRenderDone && ST.authed; } catch (e) { return false; } }, null, { timeout: 40000 });
(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(url + '/index.html')).ok) break; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  const browser = await webkit.launch();
  try {
    const fb = fakeBackend(base); fb.mode.store = true;
    const ctx = await browser.newContext({ ...devices['iPhone 14'], timezoneId: 'America/Phoenix', serviceWorkers: 'block' });
    await fb.install(ctx, url);
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto(url + '/robots.txt');
    const s = fb.storedSession(3600);
    await page.evaluate(([k, v]) => { localStorage.setItem(k, v); localStorage.setItem('fcf_disclaimer_accepted', '1'); }, [s.key, s.value]);
    await page.goto(url + '/'); await booted(page); await page.waitForTimeout(500);
    const before = await page.evaluate(() => ST.sessionCache.length);
    fb.mode.down = true;
    await page.evaluate(() => { ST.muscleGroup = 'Lower Body'; ST.env = 'room'; engageWorkout(); });
    const t0 = Date.now();
    await page.evaluate(() => { const e = ST.workout.takeoff[0]; ST.sets[e.id] = [{ reps: '12' }]; return setTheChocks(); });
    const took = Date.now() - t0;
    await page.waitForTimeout(300);
    const d = await page.evaluate(() => ({ tab: ST.tab, n: ST.sessionCache.length, text: document.getElementById('mainPage').innerText }));
    check('finishing with no signal still reaches the debrief', d.tab === 'debrief' && d.n === before + 1, { took, n: d.n });
    check('and says it is on the phone and will sync', /Saved on your phone/.test(d.text));
    await page.evaluate(() => document.querySelectorAll('#fcf-big-toast,#fcf-big-toast-bg,.toast').forEach(e => e.remove()));
    await page.screenshot({ path: path.join(__dirname, 'offline-workout.png') }).catch(() => {});
    check('nothing reached the server yet', !fb.tables.workout_sessions.some(r => (r.session_data.sets || {}).r_lb_to1 && r.session_data.sets.r_lb_to1[0].reps === '12') && fb.tables.workout_sessions.length === before);
    // The app is closed and opened again with signal: this is where it was lost.
    fb.mode.down = false;
    await page.reload(); await booted(page);
    await page.waitForFunction(() => !pendingSessions().length, null, { timeout: 15000 }).catch(() => {});
    check('opened with signal, the server gets it', fb.tables.workout_sessions.length === before + 1, fb.tables.workout_sessions.length);
    check('and it is still in the history', await page.evaluate(() => ST.sessionCache.length) === before + 1);
    check('it is posted to the crew feed like any workout', fb.writes.some(w => w.table === 'crew_activities'));
    await page.reload(); await booted(page); await page.waitForTimeout(800);
    check('one more launch: still there, still once', await page.evaluate(() => ST.sessionCache.length) === before + 1 && fb.tables.workout_sessions.length === before + 1);
    // No signal: Fuel draws at once and Trends still knows the training days.
    fb.mode.down = true;
    await page.evaluate(() => localStorage.removeItem('fcf_calendar_cache'));
    const fuel = await page.evaluate(async () => { switchTab('nutrition'); await new Promise(r => setTimeout(r, 50)); return document.getElementById('mainPage').innerText; });
    check('Fuel is drawn straight away with no signal', /Log a Meal/i.test(fuel) && /Checking for today/.test(fuel) && !/Nothing logged yet/.test(fuel), fuel.slice(0, 200));
    const cal = await page.evaluate(() => calendarFromDevice().sessions.length);
    check('the Trends calendar shows workouts from the phone', cal >= 3, cal);
    // A small text button takes a tap a finger's width around it.
    const hit = await page.evaluate(() => { switchTab('preflight'); const b = [...document.querySelectorAll('.btn-ghost')].find(x => /Back to Today/.test(x.innerText)), r = b.getBoundingClientRect(); return { h: r.height, above: document.elementFromPoint(r.left + 20, r.top - 8) === b, below: document.elementFromPoint(r.left + 20, r.bottom + 8) === b }; });
    check('small text buttons can be tapped just outside the text', hit.above && hit.below, hit);
    fb.mode.down = false;
    // Deleted before it was ever sent: it must not come back.
    fb.mode.down = true;
    await page.evaluate(async () => { ST.muscleGroup = 'Lower Body'; ST.env = 'room'; engageWorkout(); const e = ST.workout.takeoff[0]; ST.sets[e.id] = [{ reps: '9' }]; await setTheChocks(); await deleteSessionConfirmed(ST.lastDebrief ? ST.lastDebrief.key : ''); });
    fb.mode.down = false;
    await page.reload(); await booted(page); await page.waitForTimeout(1500);
    check('deleting one that was never sent keeps it deleted', fb.tables.workout_sessions.length === before + 1 && await page.evaluate(() => ST.sessionCache.length) === before + 1);
    check('no script errors', errs.length === 0, errs);
    await ctx.close();
  } catch (e) { fail++; console.log('FAIL run crashed: ' + e.message); }
  await browser.close(); server.kill();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
