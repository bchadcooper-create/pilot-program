// Dec 22 2026: the live map joins a walk from pieces. Its distance must match
// the walk however long or slow it is. Lifts the real functions from app.js
// and walks a stand-in for the Swift recorder (5 m filter, first fix on every
// Start, nothing handed over with fewer than two fixes).
import { lift, liftConst } from './lift-from-app.mjs';
let pass = 0, fail = 0;
const check = (n, c, got) => { if (c) pass++; else { fail++; console.log('FAIL ' + n + '  got ' + JSON.stringify(got)); } };
const names = ['routeClean', 'haversineMiles', 'routeDistanceMiles', 'routeLiveMerge', 'routeDraftMiles', 'routeLivePace'];
const consts = ['ROUTE_MAX_POINTS', 'ROUTE_MAX_STEP_MI', 'ROUTE_LIVE_MS', 'ROUTE_LIVE_MAX_POINTS', 'ROUTE_LIVE_MIN_STEP_MI'];
const app = new Function(consts.map(liftConst).join('\n') + '\nlet _routeLiveWait = ROUTE_LIVE_MS;\n' + names.map(lift).join('\n') +
  '\nreturn { merge: routeLiveMerge, miles: routeDraftMiles, pace: routeLivePace, wait: () => _routeLiveWait, reset: () => { _routeLiveWait = ROUTE_LIVE_MS; } };')();
const MI = 1609.344, KX = 111320 * Math.cos(33.1 * Math.PI / 180);
const T0 = 1.8e12;
function walk(targetMi, speed, stale) {
  app.reset();
  let d = null, seg = [], x = 0, y = 0, dist = 0, next = 8, prev = null, prevFix = null;
  const fix = t => { seg.push([33.1 + y / 111320, -117.3 + x / KX, T0 + t * 1000]); prevFix = [x, y]; };
  fix(0);
  for (let t = 1; dist < targetMi * MI; t++) {
    const h = Math.sin(dist / 60) * 1.1 + dist / 900;
    prev = [33.1 + y / 111320, -117.3 + x / KX, T0 + (t - 1) * 1000 - 2000];
    x += Math.cos(h) * speed; y += Math.sin(h) * speed; dist += speed;
    if (Math.hypot(x - prevFix[0], y - prevFix[1]) >= 5) fix(t);
    if (t >= next) {
      const ok = seg.length >= 2;
      if (ok) d = app.merge(d, { success: true, points: seg }, 'r') || d;
      app.pace(ok);
      next = t + app.wait() / 1000;
      seg = []; if (stale) seg.push(prev); fix(t);
    }
  }
  if (seg.length >= 2) d = app.merge(d, { success: true, points: seg }, 'r') || d;
  return { true: dist / MI, got: app.miles(d) };
}
for (const speed of [0.6, 1.0, 1.35, 3, 4.5]) for (const mi of [0.5, 3, 6]) {
  const r = walk(mi, speed, false);
  check(`${mi} mi at ${speed} m/s reads within 4%`, Math.abs(r.got - r.true) / r.true < 0.04, r);
}
const st = walk(3, 1.35, true);
check('a cached fix from before each handover adds no distance', Math.abs(st.got - st.true) / st.true < 0.04, st);
// Standing still: GPS restarts on the same spot over and over.
let still = app.merge(null, { success: true, points: [[33.1, -117.3, T0], [33.1002, -117.3, T0 + 9000]] }, 'r');
const before = app.miles(still);
for (let i = 1; i < 50; i++) still = app.merge(still, { success: true, points: [[33.10021, -117.3, T0 + 1e4 * i], [33.10019, -117.30001, T0 + 1e4 * i + 5000]] }, 'r') || still;
check('waiting at a light adds nothing', app.miles(still) === before, [before, app.miles(still)]);
const old = app.merge({ pts: [[33.1, -117.3], [33.105, -117.3], [33.11, -117.3]], src: 'FCF', recId: 'r' }, { success: true, points: [[33.1101, -117.3, T0], [33.111, -117.3, T0 + 9000]] }, 'r');
check('a walk started on the earlier version carries its miles over', app.miles(old) > 0.74 && app.miles(old) < 0.78, app.miles(old));
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
