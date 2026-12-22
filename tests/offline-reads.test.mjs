// Offline reads (Dec 9 2026): meals, workout history and weight show from the
// phone's copy in airplane mode, without waiting on the network. Lifts the
// real functions out of app.js.
import { src, lift, liftConst } from './lift-from-app.mjs';

let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };

const fns = ['deviceOffline', 'netQuery', 'devCacheGet', 'devCacheSet', 'mealCacheRows', 'mealCacheStore', 'mealCacheReplaceRange',
  'mealCacheInRange', 'mealCacheUpsert', 'mealCacheRemove', 'mealPendingGet', 'mealPendingSet', 'isLocalMealId', 'mealNetFailure', 'applyPendingMeals', 'loadTodaysMeals', 'loadRecentMealLogs', 'fuelDayStart', 'loadMealsForDay',
  'deleteMealLog', 'pendingSessions', 'withPendingSessions', 'loadSessionCache', 'sessionCacheOnDevice', 'sessionsFromRows'];
function world({ online = true, rows = [], hang = false, sessions = [] } = {}) {
  const mem = {};
  const localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
  const navigator = { onLine: online };
  const calls = [];
  // A Supabase builder sends nothing until it is awaited, so a network call
  // is counted when then() runs, not when from() builds the query.
  const SB = { from: (table) => {
    const q = { select: () => q, eq: () => q, gte: () => q, lt: () => q, order: () => q, delete: () => q,
      then: (res, rej) => { calls.push(table); return (hang ? new Promise(() => {}) : Promise.resolve({ data: table === 'workout_sessions' ? sessions : rows, error: null })).then(res, rej); } };
    return q;
  } };
  const ST = { user: { id: 'u1' }, todaysMeals: null };
  const env = { localStorage, navigator, SB, ST, withTimeout: (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('timeout')), ms))]),
    showToast: () => {}, renderPage: () => {}, setTimeout, clearTimeout, console: { warn() {} } };
  // Object.keys(localStorage) in loadSessionCache: give it a real-looking object.
  const lsProxy = new Proxy(localStorage, { ownKeys: () => Object.keys(mem), getOwnPropertyDescriptor: (o, k) => ({ enumerable: true, configurable: true, value: mem[k] }) });
  env.localStorage = lsProxy;
  const code = [liftConst('MEAL_CACHE_DAYS'), liftConst('MEAL_PENDING'), liftConst('SESSION_CACHE_KEY'), liftConst('SESSION_PENDING_PREFIX'), 'let _sessionRetryTimer = null;', ...fns.map(lift)].join('\n\n');
  const api = new Function(...Object.keys(env), code + '\nreturn {' + fns.join(',') + '};')(...Object.values(env));
  return { api, ST, mem, navigator, calls, set: o => { if ('rows' in o) rows = o.rows; if ('hang' in o) hang = o.hang; } };
}
const today = new Date(); today.setHours(9, 0, 0, 0);
const yday = new Date(today); yday.setDate(yday.getDate() - 1);
const meal = (id, d) => ({ id, logged_at: d.toISOString(), meal_type: 'lunch', meal_data: { totals: { calories: 500 } } });

{
  const w = world({ rows: [meal('a', today)] });
  await w.api.loadTodaysMeals();
  t('online: today read from the server', w.ST.todaysMeals.length === 1);
  w.navigator.onLine = false; w.ST.todaysMeals = null; w.calls.length = 0;
  const t0 = Date.now();
  await w.api.loadTodaysMeals();
  t('airplane mode: today shows from the phone', w.ST.todaysMeals.length === 1 && w.ST.todaysMeals[0].id === 'a', w.ST.todaysMeals);
  t('airplane mode: no server call at all', w.calls.length === 0, w.calls);
  t('airplane mode: instant', Date.now() - t0 < 50);
}
{
  const w = world({ rows: [meal('a', today)] });
  await w.api.loadTodaysMeals();
  w.set({ hang: true }); w.ST.todaysMeals = null;
  const t0 = Date.now();
  await w.api.loadTodaysMeals();
  t('online but hanging (unpaid aircraft wifi): phone copy within about 6 s', w.ST.todaysMeals.length === 1 && Date.now() - t0 < 7000, Date.now() - t0);
}
{
  const w = world({ rows: [meal('y', yday)] });
  const ds = `${yday.getFullYear()}-${String(yday.getMonth() + 1).padStart(2, '0')}-${String(yday.getDate()).padStart(2, '0')}`;
  await w.api.loadMealsForDay(ds);
  w.navigator.onLine = false;
  await w.api.loadMealsForDay(ds);
  t('a past day shows offline once seen online', w.ST.fuelDayMeals.length === 1 && w.ST.fuelDayMeals[0].id === 'y');
}
{
  const w = world({ rows: [meal('a', today), meal('y', yday)] });
  await w.api.loadRecentMealLogs(14);
  w.navigator.onLine = false;
  const r = await w.api.loadRecentMealLogs(14);
  t('Fuel trends work offline', r.length === 2, r.length);
}
{
  const w = world({ rows: [meal('a', today), meal('b', today)] });
  await w.api.loadTodaysMeals();
  w.set({ rows: [meal('b', today)] });
  await w.api.loadTodaysMeals();
  w.navigator.onLine = false; w.ST.todaysMeals = null;
  await w.api.loadTodaysMeals();
  t('a meal deleted on the server leaves the phone copy too', w.ST.todaysMeals.length === 1 && w.ST.todaysMeals[0].id === 'b', w.ST.todaysMeals.map(m => m.id));
}
{
  const w = world({ rows: [meal('a', today)] });
  await w.api.loadTodaysMeals();
  await w.api.deleteMealLog('a');
  w.navigator.onLine = false; w.ST.todaysMeals = null;
  await w.api.loadTodaysMeals();
  t('deleting here removes it from the phone copy', w.ST.todaysMeals.length === 0);
}
{
  const old = new Date(Date.now() - 40 * 86400000);
  const w = world({ rows: [meal('old', old), meal('a', today)] });
  await w.api.loadRecentMealLogs(60);
  t('the phone copy keeps about five weeks', w.api.mealCacheRows().every(r => r.id !== 'old'));
}
{
  const w = world({ rows: [meal('a', today)] });
  await w.api.loadTodaysMeals();
  w.ST.user = { id: 'u2' }; w.navigator.onLine = false; w.ST.todaysMeals = null;
  await w.api.loadTodaysMeals();
  t('another account on the phone sees none of it', w.ST.todaysMeals.length === 0);
}
{
  const s = { session_key: 'k1', started_at: today.toISOString(), session_data: { date: today.toISOString(), name: 'Upper' } };
  const w = world({ sessions: [s] });
  await w.api.loadSessionCache();
  w.navigator.onLine = false; w.ST.sessionCache = null; w.calls.length = 0;
  const t0 = Date.now();
  await w.api.loadSessionCache(true);
  t('workout history shows offline, at once, no server call', (w.ST.sessionCache || []).length === 1 && w.calls.length === 0 && Date.now() - t0 < 50, w.ST.sessionCache);
}

// Pinned in the source.
t('saving a meal updates the phone copy', /ST\.todaysMeals\.push\(saved\);\n    mealCacheUpsert\(saved\);/.test(src));
t('editing a meal updates the phone copy', /m\.id === id \? saved : m\);\n    mealCacheUpsert\(saved\);/.test(src));
t('the calendar skips the server offline', /const \{ data, error \} = await netQuery\(query, 6000\);/.test(src));
t('weight charts keep a phone copy', /devCacheSet\('weight_log', data\);/.test(src) && /devCacheGet\('weight_log'\)/.test(src));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
