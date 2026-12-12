// Weak-signal run: the real app, in Safari's engine (WebKit), against a fake
// server (fake-backend.js). Needs no account and no password, so it can run
// on every change and every morning.
//
// Written Dec 12 2026 from the bugs Chad found by hand that day on one bar
// of LTE. Each check names the bug it guards:
//   - Pro shown as free when the sign-in token could not refresh
//   - training calendar and lift history empty ("never done deadlift?")
//   - Trends blank for 5+ seconds on a slow connection
//   - a swapped-in exercise sharing its entries with another card
//   - gym equipment offered as alternates in a hotel room
//
//   node tests/e2e/weak-signal.js            (serves the repo on :4329 itself)
//   BASE_URL=https://flightcrew.fit node tests/e2e/weak-signal.js   (live site)
const { webkit, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const { fakeBackend } = require('./fake-backend');
const fixtures = require('./fixtures/weak-signal');

const ROOT = path.resolve(__dirname, '..', '..');
const PORT = 4329;
let fail = 0, pass = 0;
const check = (n, c, got) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got).slice(0, 300) : '')); } };

async function waitForServer(url) {
  for (let i = 0; i < 50; i++) { try { const r = await fetch(url); if (r.ok) return; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('local server did not start');
}

(async () => {
  let server = null;
  let base = process.env.BASE_URL;
  if (!base) {
    server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
    base = 'http://127.0.0.1:' + PORT;
    await waitForServer(base + '/index.html');
  }
  const browser = await webkit.launch();
  const fb = fakeBackend(fixtures);
  const ctx = await browser.newContext({ ...devices['iPhone 14'], timezoneId: 'America/Phoenix', serviceWorkers: 'block' });
  await fb.install(ctx, base);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  // A start that never finishes is a failed check, not the end of the run,
  // so one bad phase still shows how the others did.
  const booted = () => page.waitForFunction(() => { try { return _bootRenderDone && ST.authed; } catch (e) { return false; } }, null, { timeout: 45000 })
    .then(() => true, () => { check('app finished starting', false, 'still not started after 45 s'); return false; });
  const setStored = async (expiresInSec) => {
    const s = fb.storedSession(expiresInSec);
    await page.evaluate(([k, v]) => { localStorage.setItem(k, v); localStorage.setItem('fcf_disclaimer_accepted', '1'); }, [s.key, s.value]);
  };
  const mainText = () => page.evaluate(() => (document.getElementById('mainPage') || {}).innerText || '');
  const openTrends = async () => {
    const t0 = Date.now();
    await page.evaluate(() => switchTab('trends'));
    await page.waitForFunction(() => ((document.getElementById('mainPage') || {}).innerText || '').length > 200, null, { timeout: 20000 }).catch(() => {});
    return Date.now() - t0;
  };

  try {
    // ── 1. A good connection: the baseline ─────────────────────────────
    await page.goto(base + '/robots.txt');
    await setStored(3600);
    await page.goto(base + '/?e2e=' + Date.now());
    await booted();
    check('good signal: signed in and Today drawn', (await mainText()).length > 200);
    check('good signal: Pro', await page.evaluate(() => isPro()));
    await page.waitForFunction(() => (ST.sessionCache || []).length >= 3, null, { timeout: 15000 }).catch(() => {});
    check('good signal: lift history loaded', await page.evaluate(() => (ST.sessionCache || []).length) >= 3);
    await openTrends();
    check('good signal: Trends shows no Pro lock', !/Unlock with Pro/i.test(await mainText()));

    // ── 2. Expired token, refresh cannot get through (Chad, Dec 12) ────
    // supabase-js then sends reads as a signed-out visitor; the fake server,
    // like the real one, answers those with zero rows.
    await setStored(-600);
    fb.mode.refresh = 'fail';
    let t0 = Date.now();
    await page.goto(base + '/?e2e=' + Date.now());
    await booted();
    const boot2 = Date.now() - t0;
    check('token not refreshed: app opens signed in within 6 s, no reload to the homepage (took ' + boot2 + ' ms)', boot2 < 6000);
    await page.waitForTimeout(3000);
    check('token not refreshed: still Pro', await page.evaluate(() => isPro()), await page.evaluate(() => ST.subscription));
    check('token not refreshed: lift history kept ("never done deadlift?")', await page.evaluate(() => (ST.sessionCache || []).length) >= 3, await page.evaluate(() => (ST.sessionCache || []).length));
    check('token not refreshed: last deadlift is 315', await page.evaluate(() => lastLoggedMaxField('c_ul_to1', 'weight', 'Conventional Deadlift')) === 315);
    const ms2 = await openTrends();
    const t2 = await mainText();
    check('token not refreshed: Trends drawn (' + ms2 + ' ms)', t2.length > 200);
    check('token not refreshed: Trends shows no Pro lock', !/Unlock with Pro/i.test(t2));
    const cal = await page.evaluate(() => { const c = calendarFromDevice(); return c.sessions.length; });
    check('token not refreshed: calendar keeps this week\'s sessions', cal >= 2, cal);
    check('token not refreshed: nothing was written as a signed-out visitor', !fb.writes.some(w => !w.signedIn), fb.writes.filter(w => !w.signedIn).map(w => w.table));

    // The connection comes back: the token refreshes and the app reloads
    // its data from the server on its own.
    fb.mode.refresh = 'ok';
    fb.tables.workout_sessions.push({ user_id: fixtures.user.id, session_key: 'k-new', started_at: new Date().toISOString(), workout_key: 'Walk', session_data: { env: 'comm', date: new Date().toISOString(), goal: 'strength', muscleGroup: 'Walk', sets: {} } });
    await page.evaluate(() => SB.from('subscriptions').select('*').limit(1));
    await page.waitForFunction(() => (ST.sessionCache || []).length >= 4, null, { timeout: 20000 }).catch(() => {});
    check('signal back: the app reloads from the server by itself', await page.evaluate(() => (ST.sessionCache || []).length) >= 4, await page.evaluate(() => (ST.sessionCache || []).length));
    fb.tables.workout_sessions.pop();

    // ── 3. Slow connection: every answer takes 5 seconds ───────────────
    fb.mode.refresh = 'ok';
    await setStored(3600);
    fb.mode.delayMs = 5000;
    t0 = Date.now();
    await page.goto(base + '/?e2e=' + Date.now());
    await booted();
    const boot3 = Date.now() - t0;
    check('slow signal: app opens within 12 s (took ' + boot3 + ' ms)', boot3 < 12000);
    await page.evaluate(() => switchTab('today'));
    const ms3 = await openTrends();
    check('slow signal: Trends drawn within 3 s (took ' + ms3 + ' ms)', ms3 < 3000);
    fb.mode.delayMs = 0;

    // ── 4. Workout: a swap never shares a card with another slot ───────
    await page.goto(base + '/?e2e=' + Date.now());
    await booted();
    const swap = await page.evaluate(() => {
      ST.env = 'comm'; ST.muscleGroup = 'Upper Pull';
      engageWorkout();
      const all = ['taxi', 'takeoff', 'enroute', 'landing'].flatMap(p => ST.workout[p]);
      const target = ST.workout.taxi.find(e => e.name !== 'Lat Hang Stretch' && e.name !== 'Arm Circles (progressive)') || ST.workout.taxi[1];
      swapExercise(target.id, { name: 'Lat Hang Stretch', target: '45s', note: 'test', inputType: 'timed' });
      const hangs = ['taxi', 'takeoff', 'enroute', 'landing'].flatMap(p => ST.workout[p]).filter(e => e.name === 'Lat Hang Stretch');
      return { count: hangs.length, ids: hangs.map(h => h.id) };
    });
    check('swap: two Lat Hang Stretch cards have two ids', swap.count < 2 || new Set(swap.ids).size === swap.count, swap);
    const dupIds = await page.evaluate(() => { const ids = ['taxi', 'takeoff', 'enroute', 'landing'].flatMap(p => ST.workout[p]).map(e => e.id); return ids.filter((x, i) => ids.indexOf(x) !== i); });
    check('swap: no two cards in the workout share an id', dupIds.length === 0, dupIds);
    await page.evaluate(() => { ST.workout = null; clearWorkoutState(); });

    // ── 5. Hotel room: no gym alternates ───────────────────────────────
    const room = await page.evaluate(() => {
      ST.env = 'room';
      const names = alternatesFor('Band Pull-Apart', 'room').map(a => a.name);
      return names;
    });
    check('hotel room: Band Pull-Apart has equipment-free alternates', room.length > 0 && !room.some(n => /band|cable|machine|dumbbell|\bDB\b|barbell/i.test(n)), room);

    check('no page errors', errors.length === 0, errors);
  } catch (e) {
    fail++; console.log('FAIL run stopped: ' + e.message);
    console.log('STATE', JSON.stringify(await page.evaluate(() => { try { return { authed: ST.authed, user: !!ST.user, authOffline: ST.authOffline, boot: typeof _bootRenderDone !== 'undefined' && _bootRenderDone, init: _appInitStarted, landing: ST.showLanding, tab: ST.tab, text: (document.getElementById('mainPage')||{}).innerText.slice(0,200), log: localStorage.getItem('fcf_boot_log') }; } catch (e) { return String(e); } }).catch(e => String(e))));
    await page.screenshot({ path: path.join(__dirname, 'weak-signal-failure.png') }).catch(() => {});
  } finally {
    await browser.close();
    if (server) server.kill();
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
