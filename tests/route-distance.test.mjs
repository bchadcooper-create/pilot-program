// Dec 3 2026. Chad, after a drive test: "when I stopped it, it did not
// record the distance in the distance field, just the time."
//
// Correct behaviour at the time, since distance came only from Apple Health
// and Health logs no walking distance for a drive. But it exposed the real
// gap: the app had just recorded the route and could measure it itself.
//
// He suggested "point A to point B, total distance, divide by time". A to B
// is displacement, not distance travelled: a loop finishes where it started
// and would measure zero. These sum each consecutive pair along the path.

let pass = 0, fail = 0;
const t = (label, cond) => { if (cond) { pass++; } else { fail++; console.log('FAIL: ' + label); } };
const close = (a, b, tol) => Math.abs(a - b) <= tol;

const R = 3958.7613;
function haversineMiles(a, b) {
  const toRad = d => d * Math.PI / 180;
  const la1 = toRad(a[0]), la2 = toRad(b[0]);
  const dLat = la2 - la1, dLon = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) * Math.sin(dLat / 2)
          + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
const ROUTE_MAX_STEP_MI = 0.5;
function routeDistanceMiles(pts) {
  if (!Array.isArray(pts) || pts.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (!Array.isArray(a) || !Array.isArray(b)) continue;
    const ok = [a[0], a[1], b[0], b[1]].every(v => typeof v === 'number' && isFinite(v));
    if (!ok) continue;
    if (Math.abs(a[0]) > 90 || Math.abs(b[0]) > 90 || Math.abs(a[1]) > 180 || Math.abs(b[1]) > 180) continue;
    const step = haversineMiles(a, b);
    if (step > 0 && step <= ROUTE_MAX_STEP_MI) total += step;
  }
  return Math.round(total * 100) / 100;
}

// ── Known distances ──────────────────────────────────────────────────────
{
  // Steps here are the size real fixes are: the recorder filters to 5 metres
  // apart, so 0.0001 degrees of latitude (about 11 m) is a realistic hop.
  // A degree of latitude is about 69 miles, so 0.001 deg is about 0.069.
  t('a thousandth of a degree is about 0.069 miles', close(routeDistanceMiles([[33, -111], [33.001, -111]]), 0.069, 0.005));
  // 0.01 degrees walked in 100 small hops must total the same as one leg.
  const hops = []; for (let i = 0; i <= 100; i++) hops.push([33 + i * 0.0001, -111]);
  t('a hundred small hops sum to the whole leg', close(routeDistanceMiles(hops), 0.69, 0.02));
  t('a long single leg is rejected as implausible', routeDistanceMiles([[33, -111], [34, -111]]) === 0);
}

// ── The loop case, which is why A-to-B is wrong ──────────────────────────
{
  // A square, roughly 0.2 miles a side at this latitude, ending where it began.
  const d = 0.0015; // degrees, about 110 m a side
  const loop = [[33.25, -111.6], [33.25 + d, -111.6], [33.25 + d, -111.6 + d], [33.25, -111.6 + d], [33.25, -111.6]];
  const measured = routeDistanceMiles(loop);
  t('a loop measures its perimeter, not zero', measured > 0.2 && measured < 0.6);
  t('start and finish really are the same point', haversineMiles(loop[0], loop[loop.length - 1]) === 0);
}

// ── An out-and-back ──────────────────────────────────────────────────────
{
  const out = [[33.25, -111.6], [33.2505, -111.6], [33.251, -111.6]];
  const back = [[33.25, -111.6], [33.2505, -111.6], [33.251, -111.6], [33.2505, -111.6], [33.25, -111.6]];
  t('turning round doubles the distance', close(routeDistanceMiles(back), routeDistanceMiles(out) * 2, 0.02));
}

// ── Degenerate input must never throw or invent distance ─────────────────
{
  t('no points', routeDistanceMiles([]) === 0);
  t('one point', routeDistanceMiles([[33, -111]]) === 0);
  t('null', routeDistanceMiles(null) === 0);
  t('undefined', routeDistanceMiles(undefined) === 0);
  t('not an array', routeDistanceMiles('33,-111') === 0);
  t('standing still measures nothing', routeDistanceMiles([[33, -111], [33, -111], [33, -111]]) === 0);
  // A bad point in the middle is skipped; the legs either side of it are
  // skipped with it, because a leg needs two good ends. What must never
  // happen is a throw, or distance invented out of the bad value.
  const good = [[33, -111], [33.0005, -111], [33.001, -111]];
  const span = routeDistanceMiles(good);
  t('a clean three-point path measures something sane', span > 0 && span < 0.2);
  const bad = v => routeDistanceMiles([[33, -111], [33.0005, -111], v, [33.0015, -111], [33.002, -111]]);
  t('a null point does not throw', typeof bad(null) === 'number');
  t('a null point invents no distance', bad(null) <= span);
  t('NaN invents no distance', bad([NaN, -111]) <= span);
  t('a string coordinate invents no distance', bad(['33.001', -111]) <= span);
  t('an impossible latitude invents no distance', bad([500, -111]) <= span);
  t('an impossible longitude invents no distance', bad([33.001, -999]) <= span);
}

// ── A GPS jump must not invent distance ──────────────────────────────────
{
  // A fix that lands hundreds of miles away is the failure this guards: a
  // straight line to it and back would add distance nobody travelled.
  const clean = [[33.25, -111.6], [33.2505, -111.6], [33.251, -111.6]];
  const withJump = [[33.25, -111.6], [33.2505, -111.6], [40.0, -120.0], [33.251, -111.6]];
  const j = routeDistanceMiles(withJump);
  t('a wild fix adds no distance', j <= routeDistanceMiles(clean));
  t('and certainly not hundreds of miles', j < 1);
  t('a jump alone measures nothing', routeDistanceMiles([[33.25, -111.6], [40.0, -120.0]]) === 0);
}

// ── Extra elements on a point (timestamps) are ignored ───────────────────
{
  const withTs = [[33.25, -111.6, 1700000000000], [33.2505, -111.6, 1700000060000]];
  const without = [[33.25, -111.6], [33.2505, -111.6]];
  t('a timestamp third element does not affect the maths', routeDistanceMiles(withTs) === routeDistanceMiles(without));
}

// ── Precedence: who gets to write the distance field ─────────────────────
{
  const fill = (set, miles) => {
    const has = set.miles !== undefined && set.miles !== null && set.miles !== '';
    if (has && set.milesFrom !== 'route') return false;
    set.miles = String(miles); set.milesFrom = 'route';
    return true;
  };
  t('an empty field is filled from the route', fill({}, 1.2) === true);
  t('a typed figure is never overwritten', fill({ miles: '3.0' }, 1.2) === false);
  t('a Health figure is never overwritten', fill({ miles: '3.0', milesFrom: 'health' }, 1.2) === false);
  t('an earlier route figure is replaced', fill({ miles: '0.9', milesFrom: 'route' }, 1.2) === true);

  // Health arriving later should beat a provisional route figure.
  const typedCheck = cur => cur.miles !== undefined && cur.miles !== null && cur.miles !== '' && cur.milesFrom !== 'route';
  t('Health overrides a route figure', typedCheck({ miles: '1.2', milesFrom: 'route' }) === false);
  t('Health defers to a typed figure', typedCheck({ miles: '1.2' }) === true);
  t('Health defers to an earlier Health figure', typedCheck({ miles: '1.2', milesFrom: 'health' }) === true);
}

// ── The shipped source ───────────────────────────────────────────────────
{
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { dirname, join } = await import('node:path');
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app.js'), 'utf8');

  t('the distance helper exists', src.includes('function routeDistanceMiles'));
  t('the great-circle helper exists', src.includes('function haversineMiles'));
  const fn = src.slice(src.indexOf('function routeDistanceMiles'), src.indexOf('function fillDistanceFromRoute'));
  // The loop existing is not enough: it has to read consecutive pairs. A
  // version that loops but reads pts[0] and pts[length-1] measures
  // displacement, which is exactly the mistake this whole change avoids.
  t('it loops over the points', /for \(let i = 1; i < pts\.length; i\+\+\)/.test(fn));
  t('it reads the previous point, not the first', /const a = pts\[i - 1\]/.test(fn));
  t('it reads the current point, not the last', /b = pts\[i\]/.test(fn));
  t('it never reaches for the endpoints', !/pts\[0\]|pts\[pts\.length - 1\]/.test(fn));
  t('it sums into a running total', /total \+= step/.test(fn));
  t('it caps an implausible step', /step <= ROUTE_MAX_STEP_MI/.test(fn));

  t('it runs when our own route arrives', /if \(d\.src === 'FCF'\) fillDistanceFromRoute/.test(src));
  const filler = src.slice(src.indexOf('function fillDistanceFromRoute'), src.indexOf('function healthDistanceUpdate'));
  t('the filler respects an existing figure', /if \(has && set\.milesFrom !== 'route'\) return false/.test(filler));
  t('the filler marks its own work', /milesFrom = 'route'/.test(filler));
  t('Health marks its work too', /milesFrom: 'health'/.test(src));
  const hdu = src.slice(src.indexOf('function healthDistanceUpdate'), src.indexOf('function healthDistanceUpdate') + 1800);
  t('Health no longer treats a route figure as typed', /cur\.milesFrom !== 'route'/.test(hdu));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
