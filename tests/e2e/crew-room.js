// Crew room run (Dec 12 2026): a member who has not joined the crew sees the
// invite on Today, opens the crew room, sees the weekly challenge with a
// real count, joins, and lands on Everyone with the FCF Team post labeled
// OFFICIAL. WebKit against the fake server; no account needed.
//   node tests/e2e/crew-room.js
const { webkit, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const { fakeBackend } = require('./fake-backend');
const base = JSON.parse(JSON.stringify(require('./fixtures/weak-signal')));

const ROOT = path.resolve(__dirname, '..', '..');
const PORT = 4332;
let fail = 0, pass = 0;
const clearPopups = page => page.evaluate(() => document.querySelectorAll('#fcf-big-toast,#fcf-big-toast-bg,.toast').forEach(e => e.remove())).catch(() => {});
const check = (n, c, got) => { if (c) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got).slice(0, 300) : '')); } };

const fixtures = Object.assign({}, base);
fixtures.tables = Object.assign({}, base.tables, { crew_profiles: [] });   // not in the crew yet
const TEAM = '0fc7ea30-0000-4000-8000-0000000fc7ea';
fixtures.rpc = Object.assign({}, base.rpc, {
  crew_challenge_stats: { active: 3, done: 1 },
  crew_feed: [{ id: '11111111-1111-4111-8111-111111111111', user_id: TEAM, callsign: 'FCF Team', base: null, kind: 'team', title: 'Workout of the day: Upper Push, hotel room', note: 'No gym needed.', performed_at: new Date().toISOString(), visibility: 'everyone', kudos_count: 2, my_kudos: false, comment_count: 0, kudos_names: [] }],
  crew_follows_active: false,
});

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
    await page.waitForFunction(() => { try { return _bootRenderDone && ST.authed && ST.crew.loaded; } catch (e) { return false; } }, null, { timeout: 30000 });
    await page.evaluate(() => switchTab('today'));
    await page.waitForTimeout(800);
    const today = await page.evaluate(() => document.getElementById('mainPage').innerText);
    check('Today invites a non-member to the crew room', /Join us in the crew room/.test(today));
    await page.waitForFunction(() => /3 crew members trained this week/.test((document.getElementById('todayCrewCount') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
    check('the invite shows the real count from the server', /3 crew members trained this week/.test(await page.evaluate(() => (document.getElementById('todayCrewCount') || {}).textContent)));
    await clearPopups(page);
    await page.locator('#todayCrewInvite').screenshot({ path: path.join(__dirname, 'crew-room-today-invite.png') }).catch(() => {});
    await page.click('text=Open the crew room');
    await page.waitForTimeout(1200);
    const room = await page.evaluate(() => document.getElementById('mainPage').innerText);
    check('the crew room shows this week\'s challenge', /THIS WEEK'S CREW CHALLENGE/i.test(room));
    check('the challenge shows the real count', /3 crew members are on it this week\. 1 has finished\./.test(room), room.slice(0, 400));
    check('and the join card', /Join the crew/.test(room));
    await clearPopups(page);
    await page.locator('#crewChallengeCard').screenshot({ path: path.join(__dirname, 'crew-room-challenge.png') }).catch(() => {});
    await page.fill('#crewCallsign', 'WeakSig');
    await page.check('#crewRules');
    await page.click('button:has-text("Join the crew")');
    await page.waitForFunction(() => crewIsMember(), null, { timeout: 15000 }).catch(() => {});
    check('joining writes a crew profile', fb.writes.some(w => w.table === 'crew_profiles' && w.method === 'POST' && w.signedIn));
    await page.waitForTimeout(1500);
    const feed = await page.evaluate(() => document.getElementById('mainPage').innerText);
    check('a new member who follows nobody lands on Everyone', await page.evaluate(() => ST.crew.scope) === 'all');
    check('the FCF Team post is on the feed', /Workout of the day: Upper Push, hotel room/.test(feed));
    check('labeled OFFICIAL', /OFFICIAL/.test(feed));
    await clearPopups(page);
    await page.screenshot({ path: path.join(__dirname, 'crew-room-feed.png') }).catch(() => {});
    check('no page errors', errors.length === 0, errors);
  } catch (e) {
    fail++; console.log('FAIL run stopped: ' + e.message);
    await page.screenshot({ path: path.join(__dirname, 'crew-room-failure.png') }).catch(() => {});
  } finally { await browser.close(); server.kill(); }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
