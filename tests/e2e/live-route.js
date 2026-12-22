// Live route run (Dec 22 2026). The iPhone app's route recorder is stood in
// for by a fake that behaves like the Swift one: Start clears its points,
// Stop hands them to the page as fcf:healthRoute (source FCF). The page
// should draw the walk as it goes by asking for the route every few seconds
// (Stop then Start), join the pieces, and still hand back one whole route
// when the walk is stopped.
//   node tests/e2e/live-route.js        (a walk)
//   node tests/e2e/live-route.js Run    (the same checks on a run)
const { webkit, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const { fakeBackend } = require('./fake-backend');
const fixtures = JSON.parse(JSON.stringify(require('./fixtures/weak-signal')));

const ROOT = path.resolve(__dirname, '..', '..');
const KIND = process.argv[2] === 'Run' ? 'Run' : 'Walk';
const PORT = KIND === 'Run' ? 4335 : 4334;
let fail = 0, pass = 0;
const check = (n, c, got) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got).slice(0, 300) : '')); } };

function nativeStub() {
  const rec = { exId: null, pts: [], log: [] };
  window.__rec = rec;
  // Each call is one more GPS fix, about 11 m north of the last.
  let lat = 33.25, lon = -111.64;
  window.__step = n => { for (let i = 0; i < (n || 1); i++) { lat += 0.0001; if (rec.exId) rec.pts.push([lat, lon, Date.now()]); } };
  const noop = { postMessage() {} };
  window.webkit = { messageHandlers: { storeKit: noop, haptics: noop, share: noop, healthkit: noop, liveActivity: noop,
    location: { postMessage(m) {
      rec.log.push(m.action);
      if (m.action === 'start') { rec.exId = m.exId; rec.pts = []; return; }
      if (m.action === 'stop') {
        const id = rec.exId, pts = rec.pts; rec.exId = null; rec.pts = [];
        if (m.discard || !id) return;
        const detail = pts.length >= 2 ? { exId: id, source: 'FCF', success: true, points: pts } : { exId: id, source: 'FCF', success: false, code: 'no_points' };
        setTimeout(() => window.dispatchEvent(new CustomEvent('fcf:healthRoute', { detail })), 0);
      }
    } } } };
  window.FCFBridge = new Proxy({ isNative: true, capabilities: { routeRecorder: true } }, { get: (t, k) => (k in t ? t[k] : () => {}) });
}

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  const url = 'http://127.0.0.1:' + PORT;
  for (let i = 0; i < 50; i++) { try { if ((await fetch(url + '/index.html')).ok) break; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  const browser = await webkit.launch();
  const fb = fakeBackend(fixtures);
  const ctx = await browser.newContext({ ...devices['iPhone 14'], timezoneId: 'America/Phoenix', serviceWorkers: 'block' });
  await fb.install(ctx, url);
  await ctx.addInitScript(nativeStub);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(url + '/robots.txt');
    const s = fb.storedSession(3600);
    await page.evaluate(([k, v]) => { localStorage.setItem(k, v); localStorage.setItem('fcf_disclaimer_accepted', '1'); }, [s.key, s.value]);
    await page.goto(url + '/?e2e=' + Date.now());
    await page.waitForFunction(() => { try { return _bootRenderDone && ST.authed; } catch (e) { return false; } }, null, { timeout: 30000 });
    await page.evaluate(k => startQuickCardio(k), KIND);
    await page.waitForTimeout(500);
    const id = await page.evaluate(() => ST.workout.enroute[0].id);
    check('before Start there is no live map', !(await page.evaluate(i => !!document.getElementById('routeLive_' + i), id)));
    await page.evaluate(i => startStopwatch(i, null, null), id);
    await page.waitForTimeout(300);
    check('Start begins the iPhone recorder', await page.evaluate(() => window.__rec.log.join(',') === 'stop,start'), await page.evaluate(() => window.__rec.log));
    check('the live map block shows, waiting for GPS', /Finding GPS/.test(await page.evaluate(i => (document.getElementById('routeLive_' + i) || {}).innerText || '', id)));

    // Three handovers, each with more steps. Driven directly rather than
    // waiting 8 s each.
    for (let k = 0; k < 3; k++) {
      await page.evaluate(() => window.__step(6));
      check('handover ' + (k + 1) + ' is sent while the page is on screen', await page.evaluate(() => routeLivePeek()));
      await page.waitForTimeout(250);
    }
    const draft = await page.evaluate(i => routeDraft(i), id);
    check('the pieces join into one line (18 fixes)', draft && draft.pts.length === 18, draft && draft.pts.length);
    check('the recorder was never left off between handovers', await page.evaluate(() => window.__rec.exId !== null));
    await page.waitForFunction(i => !!document.querySelector('#routeLive_' + i + ' .leaflet-overlay-pane path'), id, { timeout: 8000 }).catch(() => {});
    check('the street map is drawn with the line on it', await page.evaluate(i => !!document.querySelector('#routeLive_' + i + ' .leaflet-overlay-pane path'), id));
    const stats = await page.evaluate(i => (document.getElementById('routeLiveStats_' + i) || {}).textContent || '', id);
    check('live distance shows (about 0.12 mi)', /^0\.1[0-3] mi/.test(stats), stats);
    check('the distance box waits for Stop (no early done or badges)', !(await page.evaluate(i => (ST.sets[i][0] || {}).miles, id)));
    check('the live map sits above the time and distance boxes', await page.evaluate(i => { const m = document.getElementById('routeLive_' + i), b = document.getElementById('tb_' + i); return !!(m && b && (m.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)); }, id));
    // Chad, Dec 22: the boxes should fill as the walk goes.
    await page.evaluate(() => { ST.stopwatch.startTs -= 125000; });
    await page.waitForTimeout(1300);
    const boxes = await page.evaluate(i => ({ min: document.getElementById('wkMin_' + i).value, mi: document.getElementById('wkMi_' + i).value, ro: document.getElementById('wkMin_' + i).readOnly && document.getElementById('wkMi_' + i).readOnly }), id);
    check('the time box counts up while walking (2.0 min after 2:05)', ['2','2.1','2.2'].includes(boxes.min), boxes);
    check('the distance box shows the route so far', /^0\.1[0-3]$/.test(boxes.mi), boxes);
    check('both boxes are read-outs while timing', boxes.ro, boxes);
    check('still nothing written to the log until Stop', !(await page.evaluate(i => (ST.sets[i][0] || {}).miles || (ST.sets[i][0] || {}).seconds, id)));
    const mapEl = await page.evaluate(i => { window.__firstMap = _routeLive && _routeLive.map; return !!window.__firstMap; }, id);
    await page.evaluate(() => window.__step(4));
    await page.evaluate(() => routeLivePeek());
    await page.waitForTimeout(250);
    check('the same map updates rather than being rebuilt', mapEl && await page.evaluate(() => _routeLive.map === window.__firstMap));
    await page.screenshot({ path: path.join(__dirname, 'live-route.png') }).catch(() => {});

    // Chad's recording, Dec 22: he drags the map to look ahead.
    check('a walk is not labeled secondary movements', !/Secondary movements/i.test(await page.evaluate(() => document.getElementById('mainPage').innerText)));
    const btnShown = () => page.evaluate(() => { const b = document.getElementById('routeRecenter'); return !!b && getComputedStyle(b).display !== 'none'; });
    check('no Recenter button until he moves the map', !(await btnShown()));
    await page.evaluate(() => document.querySelectorAll('#fcf-big-toast,#fcf-big-toast-bg,.toast').forEach(e => e.remove()));
    await page.evaluate(i => document.getElementById('routeLive_' + i).scrollIntoView({ block: 'center' }), id);
    const bb = await page.locator('#routeLive_' + id).boundingBox();
    await page.mouse.move(bb.x + 220, bb.y + 110); await page.mouse.down();
    await page.mouse.move(bb.x + 120, bb.y + 90, { steps: 6 }); await page.waitForTimeout(150); await page.mouse.up();
    await page.waitForTimeout(400);
    const center = () => page.evaluate(() => { const c = _routeLive.map.getCenter(); return [c.lat, c.lng]; });
    const moved = await center();
    check('dragging shows Recenter', await btnShown());
    await page.evaluate(() => { window.__step(2); routeLivePeek(); }); await page.waitForTimeout(300);
    const held = await center();
    check('the next update leaves his view alone', Math.abs(moved[1] - held[1]) < 1e-6 && Math.abs(moved[0] - held[0]) < 1e-6, [moved, held]);
    await page.evaluate(() => renderFlight(document.getElementById('mainPage'))); await page.waitForTimeout(500);
    const redrawn = await center();
    check('so does a redraw of the page', Math.abs(moved[1] - redrawn[1]) < 1e-4 && await btnShown(), [moved, redrawn]);
    await page.screenshot({ path: path.join(__dirname, 'live-route-dragged.png') }).catch(() => {});
    await page.click('#routeRecenter'); await page.waitForTimeout(200);
    const back = await center();
    const dot = () => page.evaluate(() => { const h = _routeLive.here.getLatLng(); return [h.lat, h.lng, _routeLive.map.getZoom()]; });
    const near = (a, b) => Math.abs(a[0] - b[0]) < 5e-5 && Math.abs(a[1] - b[1]) < 5e-5;
    check('Recenter goes to him, close up, and hides itself', near(back, await dot()) && (await dot())[2] === 17 && !(await btnShown()), [back, await dot()]);
    await page.evaluate(() => { window.__step(3); routeLivePeek(); }); await page.waitForTimeout(300);
    check('and the map follows him on the next update', near(await center(), await dot()), [await center(), await dot()]);
    await page.click('#routeWhole'); await page.waitForTimeout(200);
    check('Whole route shows start and finish together', await page.evaluate(() => _routeLive.map.getBounds().contains(_routeLive.line.getBounds()) && getComputedStyle(document.getElementById('routeWhole')).display === 'none'));
    await page.click('#routeRecenter');

    // Phone locked: no handovers; the recorder keeps the steps.
    await page.evaluate(() => window.__step(5));
    // Stop: the last piece comes back and joins the rest.
    await page.evaluate(i => stopStopwatch(i, null), id);
    await page.waitForTimeout(400);
    const fin = await page.evaluate(i => ({ d: routeDraft(i), mi: ST.sets[i][0].miles, live: !!document.getElementById('routeLive_' + i), rec: window.__rec.exId }), id);
    check('Stop hands back one whole route, every piece included (32 fixes)', fin.d && fin.d.pts.length === 32, fin.d && fin.d.pts.length);
    check('the distance fills from the whole route', parseFloat(fin.mi) > 0.15, fin.mi);
    check('after Stop the live block gives way to the saved route', !fin.live);
    check('the recorder is off after Stop', fin.rec === null);
    const after = await page.evaluate(i => { const a = document.getElementById('wkMin_' + i), b = document.getElementById('wkMi_' + i); return { min: a && a.value, mi: b && b.value, ro: a && a.readOnly }; }, id);
    check('after Stop the boxes hold the saved values and can be edited', after.min && parseFloat(after.min) >= 2 && parseFloat(after.mi) > 0.15 && !after.ro, after);
    check('no handovers once stopped', !(await page.evaluate(() => routeLivePeek())));

    // A second walk on the same exercise starts a new line.
    await page.evaluate(i => startStopwatch(i, null, null), id);
    await page.evaluate(() => window.__step(3));
    await page.evaluate(i => stopStopwatch(i, null), id);
    await page.waitForTimeout(400);
    check('a new recording starts a new line, not joined to the last', (await page.evaluate(i => routeDraft(i).pts.length, id)) === 3);
    // Stop a moment after a handover: the last stretch is empty.
    await page.evaluate(i => { ST.sets[i] = [{}]; startStopwatch(i, null, null); }, id);
    await page.evaluate(() => { window.__step(20); routeLivePeek(); });
    await page.waitForTimeout(250);
    check('the box is not green while still timing', !(await page.evaluate(i => document.getElementById('tb_' + i).classList.contains('ok'), id)));
    await page.evaluate(i => stopStopwatch(i, null), id);
    await page.waitForTimeout(400);
    const quick = await page.evaluate(i => ST.sets[i][0].miles, id);
    check('Stop right after an update still fills the distance', parseFloat(quick) >= 0.12, quick);
    // Chad, Dec 22: the app is closed mid-walk and reopened a few blocks on.
    await page.evaluate(i => { ST.sets[i] = [{}]; startStopwatch(i, null, null); }, id);
    await page.evaluate(() => { window.__step(10); routeLivePeek(); }); await page.waitForTimeout(300);
    check('an unbroken walk has no dashed stretch', await page.evaluate(i => routeParts(routeDraft(i).pts).gaps.length === 0 && !document.getElementById('routeLiveNote_' + i).textContent, id));
    await page.reload();   // the fake recorder dies with the page, as the real one does with the app
    await page.waitForFunction(() => { try { return _bootRenderDone && ST.authed && ST.stopwatch.active; } catch (e) { return false; } }, null, { timeout: 30000 });
    await page.waitForFunction(() => window.__rec.exId !== null, null, { timeout: 5000 }).catch(() => {});
    check('reopening restarts the recorder within seconds', await page.evaluate(() => window.__rec.exId !== null));
    await page.evaluate(() => { window.__rec.pts = []; for (let k = 0; k < 6; k++) window.__rec.pts.push([33.2600 + k * 0.0001, -111.6350, Date.now()]); switchTab('flight'); routeLivePeek(); });
    await page.waitForTimeout(1200);
    const g = await page.evaluate(i => { const r = routeParts(routeDraft(i).pts); return { gaps: r.gaps.length, walked: r.walked.map(x => x.length), note: (document.getElementById('routeLiveNote_' + i) || {}).textContent, dashed: document.querySelectorAll('#routeLive_' + i + ' path[stroke-dasharray]').length, svg: (routeSvg(routeDraft(i).pts, 340, 200).match(/stroke-dasharray/g) || []).length }; }, id);
    check('the missing stretch is one dashed line, not the walk', g.gaps === 1 && g.walked.length === 2 && g.dashed >= 1 && g.svg === 1, g);
    check('and says why', /path is not known/.test(g.note || ''), g);
    await page.evaluate(i => document.getElementById('routeLive_' + i).scrollIntoView({ block: 'center' }), id);
    await page.evaluate(() => document.querySelectorAll('#fcf-big-toast,#fcf-big-toast-bg,.toast').forEach(e => e.remove()));
    await page.screenshot({ path: path.join(__dirname, 'live-route-gap.png') }).catch(() => {});
    // The debrief shows what the walk was: distance, pace and the map.
    await page.evaluate(i => stopStopwatch(i, null), id); await page.waitForTimeout(500);
    await page.evaluate(i => { ST.sets[i] = [{ seconds: '1531', miles: '1.25', milesFrom: 'route' }]; return setTheChocks(); }, id);
    await page.waitForTimeout(2500);
    await page.evaluate(() => document.querySelectorAll('#fcf-big-toast,#fcf-big-toast-bg,.toast').forEach(e => e.remove()));
    const deb = await page.evaluate(() => ({ tab: ST.tab, text: document.getElementById('mainPage').innerText, map: !!document.querySelector('#mainPage .route-map') }));
    check('the debrief shows distance and pace', deb.tab === 'debrief' && /1\.25/.test(deb.text) && /20:25/.test(deb.text), deb);
    check('and no reps or pounds for a ' + KIND.toLowerCase(), !/REPS|VOLUME LB/.test(deb.text), deb);
    check('and the route map', deb.map);
    await page.evaluate(() => { closeModal(); document.getElementById('mainPage').scrollTop = 0; });
    await page.screenshot({ path: path.join(__dirname, 'walk-debrief.png') }).catch(() => {});
    // A treadmill has time but no route.
    await page.evaluate(() => { discardWorkout(); });
    await page.waitForTimeout(300);
    await page.evaluate(() => { const tm = JSON.parse(JSON.stringify(WORKOUTS.comm['Run'].enroute[0])); tm.id = 'c_ca_er1'; tm.name = 'Treadmill Zone 2 Run'; engageWorkout({ taxi: [], takeoff: [], enroute: [tm], landing: [] }); ST.expanded.c_ca_er1 = true; window.__rec.log = []; startStopwatch('c_ca_er1', null, null); ST.stopwatch.startTs -= 65000; });
    await page.waitForTimeout(1300);
    const tread = await page.evaluate(() => ({ map: !!document.getElementById('routeLive_c_ca_er1'), gps: window.__rec.log.includes('start'), min: document.getElementById('wkMin_c_ca_er1').value, ro: document.getElementById('wkMi_c_ca_er1').readOnly }));
    check('a treadmill run has no map and leaves GPS off', !tread.map && !tread.gps, tread);
    check('its time still counts up and its distance can be typed', parseFloat(tread.min) >= 1 && !tread.ro, tread);
    check('no script errors', errors.length === 0, errors);
  } catch (e) { fail++; console.log('FAIL run crashed: ' + e.message); }
  await browser.close(); server.kill();
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
