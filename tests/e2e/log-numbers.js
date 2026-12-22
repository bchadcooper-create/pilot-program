// + then "Log Weight / BP / Glucose" opens the form itself (Dec 22 2026).
//   node tests/e2e/log-numbers.js
const { webkit, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const { fakeBackend } = require('./fake-backend');
const ROOT = path.resolve(__dirname, '..', '..'), PORT = 4344, url = 'http://127.0.0.1:' + PORT;
let pass = 0, fail = 0;
const check = (n, c, got) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got).slice(0, 400) : '')); } };
(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(url + '/index.html')).ok) break; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  const browser = await webkit.launch();
  try {
    const fb = fakeBackend(require('./fixtures/weak-signal'));
    const ctx = await browser.newContext({ ...devices['iPhone 14'], timezoneId: 'America/Phoenix', serviceWorkers: 'block' });
    await fb.install(ctx, url);
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto(url + '/robots.txt'); const s = fb.storedSession(3600);
    await page.evaluate(([k, v]) => { localStorage.setItem(k, v); localStorage.setItem('fcf_disclaimer_accepted', '1'); }, [s.key, s.value]);
    await page.goto(url + '/');
    await page.waitForFunction(() => { try { return _bootRenderDone && ST.authed; } catch (e) { return false; } }, null, { timeout: 40000 });
    await page.waitForTimeout(800);
    const tapIt = async () => { await page.evaluate(() => { document.querySelectorAll('#fcf-big-toast,#fcf-big-toast-bg,.toast').forEach(e => e.remove()); openQuickActions(); }); await page.click('text=Log Weight / BP / Glucose'); await page.waitForTimeout(1800); };
    const look = () => page.evaluate(() => { const r = id => { const e = document.getElementById(id); return e ? e.getBoundingClientRect() : null; }; const pg = r('mainPage'), h = r('trendsHead_log'), w = r('inp_wt'), g = r('inp_gluc');
      return { tab: ST.tab, head: h && Math.round(h.top - pg.top), wt: w && w.height > 0 && w.top > pg.top && w.bottom < pg.bottom, gluc: g && g.height > 0 && g.bottom < pg.bottom, saved: localStorage.getItem('fcf_trends_open') }; });
    await tapIt(); let v = await look();
    check('the form is open and on screen', v.tab === 'trends' && v.wt && v.gluc && v.head >= 0 && v.head < 60, v);
    check('the saved layout of Trends is not changed', !v.saved, v);
    await page.screenshot({ path: '/tmp/log-numbers.png' });
    // Something above it grows after it opened.
    await page.evaluate(() => { document.getElementById('trendsHead_cal').style.marginTop = '180px'; }); await page.waitForTimeout(2200); v = await look();
    check('it stays put when the cards above grow', v.head >= 0 && v.head < 60, v);
    // A late answer redraws the page while a number is being typed.
    await page.click('#inp_wt'); await page.keyboard.type('201');
    const kept = await page.evaluate(async () => { _lastTrendsHtml = 'x'; await renderPage(); return { v: document.getElementById('inp_wt').value, focus: document.activeElement.id }; });
    check('a redraw while typing takes nothing away', kept.v === '201' && kept.focus === 'inp_wt', kept);
    await page.evaluate(() => { _lastTrendsHtml = 'x'; document.activeElement.blur(); }); await page.waitForTimeout(1500);
    check('and the number survives the redraw after it', await page.evaluate(() => _lastTrendsHtml !== 'x' && document.getElementById('inp_wt').value === '201'));
    await page.evaluate(() => { document.getElementById('mainPage').scrollTop = 0; }); await tapIt(); v = await look();
    check('works when Trends is already open', v.wt && v.gluc && v.head < 60, v);
    await page.evaluate(() => { switchTab('today'); switchTab('trends'); }); await page.waitForTimeout(2600); v = await look();
    check('a plain visit to Trends starts at the top, form closed', !v.wt && await page.evaluate(() => document.getElementById('mainPage').scrollTop === 0), v);
    await page.evaluate(() => { document.getElementById('mainPage').scrollTop = 0; }); await tapIt(); v = await look();
    check('and from an open Trends with the form closed', !v.saved && v.wt && v.gluc && v.head < 60, v);
    check('no page errors', !errs.length, errs);
  } catch (e) { check('ran to the end', false, e.message); }
  await browser.close(); server.kill();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
