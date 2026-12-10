// Meals logged, edited and removed offline are kept on the phone and sent
// when the connection returns (Dec 9 2026). Lifts the real code.
import { src, lift, liftConst } from './lift-from-app.mjs';

let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };

const fns = ['deviceOffline', 'netQuery', 'devCacheGet', 'devCacheSet', 'mealCacheRows', 'mealCacheStore', 'mealCacheReplaceRange',
  'mealCacheInRange', 'mealCacheUpsert', 'mealCacheRemove', 'mealPendingGet', 'mealPendingSet', 'isLocalMealId', 'mealNetFailure',
  'newMealClientId', 'applyPendingMeals', 'mealSwapLocalId', 'syncPendingMeals', 'sumMealNutrients', 'saveMealLog', 'updateMealLog',
  'deleteMealLog', 'loadTodaysMeals'];

// A tiny server: a table of rows, filters that match, and a switch for refusing.
function world() {
  const mem = {};
  const localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
  const navigator = { onLine: true };
  const server = { rows: [], nextId: 1, refuse: false, inserts: 0 };
  const SB = { from: () => {
    const st = { op: 'select', filters: [], payload: null };
    const q = {
      select: () => q, order: () => q, limit: () => q,
      eq: (c, v) => { st.filters.push(r => (c === 'meal_data->>clientId' ? r.meal_data && r.meal_data.clientId : r[c]) === v); return q; },
      gte: (c, v) => { st.filters.push(r => r[c] >= v); return q; },
      lt: (c, v) => { st.filters.push(r => r[c] < v); return q; },
      insert: rows => { st.op = 'insert'; st.payload = rows; return q; },
      update: row => { st.op = 'update'; st.payload = row; return q; },
      delete: () => { st.op = 'delete'; return q; },
      then: (res, rej) => {
        if (navigator.onLine === false) return Promise.reject(new TypeError('Load failed')).then(res, rej);
        if (server.refuse) return Promise.resolve({ data: null, error: { message: 'new row violates row-level security policy', code: '42501' } }).then(res, rej);
        const match = r => st.filters.every(f => f(r));
        let data = null;
        if (st.op === 'insert') { server.inserts++; data = st.payload.map(r => { const x = { ...r, id: 's' + server.nextId++ }; server.rows.push(x); return x; }); }
        else if (st.op === 'update') { data = server.rows.filter(match).map(r => Object.assign(r, st.payload)); }
        else if (st.op === 'delete') { server.rows = server.rows.filter(r => !match(r)); }
        else data = server.rows.filter(match);
        return Promise.resolve({ data, error: null }).then(res, rej);
      } };
    return q;
  } };
  const ST = { user: { id: 'u1' }, todaysMeals: [], tab: 'nutrition' };
  const toasts = [];
  const env = { localStorage, navigator, SB, ST, showToast: m => toasts.push(m), renderPage: () => {}, healthWrite: () => {}, scheduleWidgetPush: () => {}, console: { warn() {} } };
  const code = [liftConst('MEAL_CACHE_DAYS'), liftConst('MEAL_PENDING'), liftConst('MEAL_PENDING_MAX_TRIES'), 'let _mealSyncRunning = null;', ...fns.map(lift)].join('\n\n');
  const api = new Function(...Object.keys(env), code + '\nreturn {' + fns.join(',') + '};')(...Object.values(env));
  return { api, ST, server, navigator, toasts };
}
const items = [{ description: 'Turkey wrap', nutrients: { calories: 420, protein: 30, carbs: 40, fat: 12, fiber: 3, sugar: 4 } }];
const flush = () => new Promise(r => setTimeout(r, 0));

{
  const w = world();
  w.navigator.onLine = false;
  const saved = await w.api.saveMealLog('lunch', items);
  t('offline save returns the meal (no error)', saved && w.api.isLocalMealId(saved.id) && saved._pending);
  t('it shows in today\'s meals at once', w.ST.todaysMeals.length === 1);
  t('nothing reached the server', w.server.rows.length === 0);
  t('it is queued', w.api.mealPendingGet().length === 1);
  t('the person is told it will sync', w.toasts.some(m => /syncs when you are back online/.test(m)));
  w.ST.todaysMeals = [];
  await w.api.loadTodaysMeals();
  t('an offline relaunch still shows it', w.ST.todaysMeals.length === 1 && w.ST.todaysMeals[0]._pending);
  w.navigator.onLine = true;
  const n = await w.api.syncPendingMeals();
  t('back online: it is sent', n === 1 && w.server.rows.length === 1 && w.api.mealPendingGet().length === 0);
  t('the phone now holds the server id', w.ST.todaysMeals.length === 1 && w.ST.todaysMeals[0].id === w.server.rows[0].id && !w.ST.todaysMeals[0]._pending, w.ST.todaysMeals);
  await w.api.loadTodaysMeals();
  t('a fresh read shows it once, not twice', w.ST.todaysMeals.length === 1);
}
{
  const w = world();
  w.navigator.onLine = false;
  await w.api.saveMealLog('lunch', items);
  w.navigator.onLine = true;
  // The insert lands but its answer is lost: simulate by putting the row on the server first.
  const q = w.api.mealPendingGet()[0];
  w.server.rows.push({ ...q.row, id: 'sX' });
  await w.api.syncPendingMeals();
  t('a meal that already landed is not stored twice', w.server.rows.length === 1 && w.server.inserts === 0, w.server.rows.length);
}
{
  const w = world();
  w.navigator.onLine = false;
  const a = await w.api.saveMealLog('lunch', items);
  await w.api.updateMealLog(a.id, 'dinner', items);
  t('editing an unsent meal changes the queued copy, still one in the queue', w.api.mealPendingGet().length === 1 && w.api.mealPendingGet()[0].row.meal_type === 'dinner');
  await w.api.deleteMealLog(a.id);
  t('removing an unsent meal empties the queue', w.api.mealPendingGet().length === 0 && w.ST.todaysMeals.length === 0);
}
{
  const w = world();
  const a = await w.api.saveMealLog('lunch', items);
  t('online save goes straight to the server', !w.api.isLocalMealId(a.id) && w.server.rows.length === 1);
  w.navigator.onLine = false;
  await w.api.updateMealLog(a.id, 'snack', items);
  t('offline edit of a synced meal is queued and shown', w.api.mealPendingGet()[0].op === 'update' && w.ST.todaysMeals[0].meal_type === 'snack');
  w.navigator.onLine = true;
  await w.api.syncPendingMeals();
  t('the edit reaches the server', w.server.rows[0].meal_type === 'snack');
  w.navigator.onLine = false;
  await w.api.deleteMealLog(a.id);
  t('offline delete removes it from the screen and queues it', w.ST.todaysMeals.length === 0 && w.api.mealPendingGet()[0].op === 'delete');
  w.navigator.onLine = true;
  await w.api.loadTodaysMeals();
  t('a server read before the sync does not bring it back', w.ST.todaysMeals.length === 0, w.ST.todaysMeals);
  await w.api.syncPendingMeals();
  t('the delete reaches the server', w.server.rows.length === 0);
}
{
  const w = world();
  w.server.refuse = true;
  const r = await w.api.saveMealLog('lunch', items);
  t('a server refusal is not queued; it still fails', r === null && w.api.mealPendingGet().length === 0);
}
{
  const w = world();
  w.navigator.onLine = false;
  await w.api.saveMealLog('lunch', items);
  await w.api.saveMealLog('dinner', items);
  w.navigator.onLine = true;
  await w.api.saveMealLog('snack', items);   // the next save that gets through sends the rest
  await flush(); await flush(); await flush();
  t('the next online save also sends what was queued', w.server.rows.length === 3 && w.api.mealPendingGet().length === 0, w.server.rows.length);
}
{
  const w = world();
  w.navigator.onLine = false;
  await w.api.saveMealLog('lunch', items);
  w.ST.user = { id: 'u2' };
  t('another account does not see or send this queue', w.api.mealPendingGet().length === 0);
}

{
  // Online, but the server reads before the queued meal is sent: it must still show.
  const w = world();
  w.navigator.onLine = false;
  await w.api.saveMealLog('lunch', items);
  w.navigator.onLine = true; w.ST.todaysMeals = [];
  await w.api.loadTodaysMeals();
  t('a server read while a meal is still queued keeps showing it', w.ST.todaysMeals.length === 1 && w.ST.todaysMeals[0]._pending, w.ST.todaysMeals);
}
{
  // The connection drops part way through a sync: nothing is lost.
  const w = world();
  w.navigator.onLine = false;
  await w.api.saveMealLog('lunch', items);
  await w.api.saveMealLog('dinner', items);
  w.navigator.onLine = true;
  const realFrom = w.server.rows;
  let calls = 0;
  const origPush = Array.prototype.push;
  // Drop the connection after the first insert lands.
  w.server.rows = new Proxy(realFrom, { get(tg, k) { if (k === 'push') return (...a) => { calls++; if (calls === 1) setTimeout(() => {}, 0); const r = origPush.apply(tg, a); if (calls === 1) w.navigator.onLine = false; return r; }; return tg[k]; } });
  await w.api.syncPendingMeals();
  t('a sync cut short keeps the unsent meal queued', w.api.mealPendingGet().length === 1 && realFrom.length === 1, { q: w.api.mealPendingGet().length, s: realFrom.length });
}

t('the meal builder keeps the draft when a save is refused', /if \(!ok\) \{ showBigToast\('Could not save that meal\./.test(src));
t('reconnect sends the queue', /syncPendingMeals\(\)\.catch\(e => console\.warn\('syncPendingMeals failed:'/.test(src));
t('launch sends the queue', /syncPendingMeals failed at boot/.test(src));
t('unsent meals are marked on the Fuel log', /WAITING TO SYNC/.test(src));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
