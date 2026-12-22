// Quick walk run (Dec 22 2026, Chad: "Sometimes I just want to go for a
// walk and record that but I don't necessarily wanna do all the stretching").
// + then Quick Walk starts a session of only the walk with its stopwatch
// running; Stop and finish saves it as a Walk session.
//   node tests/e2e/quick-walk.js
const { webkit, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const { fakeBackend } = require('./fake-backend');
const fixtures = JSON.parse(JSON.stringify(require('./fixtures/weak-signal')));

const ROOT = path.resolve(__dirname, '..', '..');
const PORT = 4333;
let fail = 0, pass = 0;
const clearPopups = page => page.evaluate(() => document.querySelectorAll('#fcf-big-toast,#fcf-big-toast-bg,.toast').forEach(e => e.remove())).catch(() => {});
const check = (n, c, got) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got).slice(0, 300) : '')); } };

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  const url = 'http://127.0.0.1:' + PORT;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(url + '/index.html')).ok) break; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  const browser = await webkit.launch();
  const fb = fakeBackend(fixtures);
  const ctx = await browser.newContext({ ...devices['iPhone 14'], timezoneId: 'America/Phoenix', serviceWorkers: 'block' });
  await fb.install(ctx, url);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(url + '/robots.txt');
    const s = fb.storedSession(3600);
    await page.evaluate(([k, v]) => { localStorage.setItem(k, v); localStorage.setItem('fcf_disclaimer_accepted', '1'); }, [s.key, s.value]);
    await page.goto(url + '/?e2e=' + Date.now());
    await page.waitForFunction(() => { try { return _bootRenderDone && ST.authed; } catch (e) { return false; } }, null, { timeout: 30000 });
    const before = await page.evaluate(() => { ST.muscleGroup = 'Upper Push'; return ST.muscleGroup; });
    await clearPopups(page);
    await page.evaluate(() => openQuickActions());
    const sheet = await page.evaluate(() => document.getElementById('modalRoot').innerText);
    check('the + sheet offers Quick Walk and Quick Run', /Quick Walk/i.test(sheet) && /Quick Run/i.test(sheet), sheet);
    await page.screenshot({ path: path.join(__dirname, 'quick-walk-sheet.png') }).catch(() => {});
    await page.click('text=Quick Walk');
    await page.waitForTimeout(1000);
    const st = await page.evaluate(() => ({
      phases: ['taxi','takeoff','enroute','landing'].map(k => (ST.workout[k] || []).length),
      name: ST.workout.enroute[0].name, input: ST.workout.enroute[0].inputType,
      sw: ST.stopwatch.active, swEx: ST.stopwatch.exId, id: ST.workout.enroute[0].id,
      mg: ST.muscleGroup, tab: ST.tab,
    }));
    check('the session is only the walk, no warm-up or stretches', JSON.stringify(st.phases) === '[0,0,1,0]', st.phases);
    check('it is the Walking exercise with time and distance', st.name === 'Walking' && st.input === 'timed_distance', st);
    check('it opens ready, the clock does NOT start on its own', !st.sw, st);
    check('it saves as a Walk session', st.mg === 'Walk', st.mg);
    await clearPopups(page);
    await page.screenshot({ path: path.join(__dirname, 'quick-walk-running.png') }).catch(() => {});
    await page.evaluate(() => { ST.stopwatch.seconds = 65; });
    await page.evaluate(id => stopStopwatch(id, null), st.id);
    const secs = await page.evaluate(id => Number(ST.sets[id][0].seconds), st.id);
    check('stopping it records the time', secs >= 60, secs);
    await page.evaluate(() => { discardWorkout(); });
    await page.waitForTimeout(300);
    await page.evaluate(() => switchTab('preflight'));
    await page.waitForTimeout(800);
    const after = await page.evaluate(() => ST.muscleGroup);
    check('the pilot\'s own workout choice comes back afterwards', after === before, after);
    await page.evaluate(() => openQuickActions());
    check('+ still offers Quick Walk after', /Quick Walk/i.test(await page.evaluate(() => document.getElementById('modalRoot').innerText)));
    await page.evaluate(() => closeModal());
    await page.evaluate(() => startQuickCardio('Run'));
    await page.waitForTimeout(600);
    const run = await page.evaluate(() => ({ name: ST.workout.enroute[0].name, n: ['taxi','takeoff','enroute','landing'].reduce((a,k)=>a+(ST.workout[k]||[]).length,0), mg: ST.muscleGroup, sw: ST.stopwatch.active }));
    check('Quick Run is only the outdoor run, ready to start', run.name === 'Outdoor Run' && run.n === 1 && run.mg === 'Run' && !run.sw, run);
    await page.evaluate(() => openQuickActions());
    check('with a session going, + offers Return to Workout, not another quick start', !/Quick Walk/i.test(await page.evaluate(() => document.getElementById('modalRoot').innerText)));
    await page.evaluate(() => closeModal());
    // Chad's path, Dec 22: start the clock, remove the only exercise, finish.
    await page.evaluate(() => { const id = ST.workout.enroute[0].id; startStopwatch(id, null, null); removeCatalogExercise(id); closeModal(); });
    await page.waitForTimeout(500);
    const empty = await page.evaluate(() => document.getElementById('mainPage').innerText);
    check('an emptied session offers Discard on the page', /Discard this workout/i.test(empty), empty.slice(0, 300));
    await page.evaluate(() => confirmSetChocks());
    await page.waitForTimeout(300);
    const sheet2 = await page.evaluate(() => document.getElementById('modalRoot').innerText);
    check('Finish on an emptied session offers Discard, not a stuck save', /Nothing logged yet/i.test(sheet2) && /Discard Workout/i.test(sheet2), sheet2);
    const page2 = await page.evaluate(() => document.getElementById('mainPage').innerText);
    check('the finish button is never left on SAVING', !/SAVING/i.test(page2));
    await page.evaluate(() => { closeModal(); setTheChocks(); });
    await page.waitForTimeout(500);
    check('even a refused save paints the button back', !/SAVING/i.test(await page.evaluate(() => document.getElementById('mainPage').innerText)));
    await page.click('text=Discard this workout');
    await page.waitForTimeout(500);
    const gone = await page.evaluate(() => ({ w: !!ST.workout, sw: ST.stopwatch.active, tab: ST.tab }));
    check('Discard ends the session and its stopwatch', !gone.w && !gone.sw && gone.tab === 'today', gone);
    check('no script errors', errors.length === 0, errors);
  } catch (e) { fail++; console.log('FAIL run crashed: ' + e.message); }
  await browser.close(); server.kill();
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
