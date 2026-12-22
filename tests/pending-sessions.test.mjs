// Workouts finished without signal are kept, shown and sent (Dec 22 2026).
// Before this the app said "Will sync when online" and nothing ever sent
// them. Lifts the real code out of app.js.
import { src, lift, liftConst } from './lift-from-app.mjs';
let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };
const fns = ['deviceOffline', 'netQuery', 'mealNetFailure', 'sessionForServer', 'pendingSessions', 'withPendingSessions', 'isPendingSession', 'savePendingSession', 'dropPendingSession', 'syncPendingSessions', 'sessionsFromRows', 'sessionCacheOnDevice', 'loadSessionCache', 'dbGetLastSession', 'dbGetRecentSessions'];
function world() {
  const mem = {};
  const localStorage = new Proxy({ getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { if (server.full) throw new Error('QuotaExceededError'); mem[k] = String(v); }, removeItem: k => { delete mem[k]; } },
    { ownKeys: () => Object.keys(mem), getOwnPropertyDescriptor: (o, k) => ({ enumerable: true, configurable: true, value: mem[k] }) });
  const navigator = { onLine: true };
  const server = { rows: [], refuse: null, dead: false, landsButNoAnswer: false, full: false, sends: 0 };
  const SB = { from: () => {
    const f = []; let op = 'select', payload, lim, desc;
    const q = { select: () => q, order: (c, o) => { desc = o && o.ascending === false; return q; }, limit: n => { lim = n; return q; }, eq: (c, v) => { f.push(r => r[c] === v); return q; }, gte: (c, v) => { f.push(r => r[c] >= v); return q; },
      upsert: rows => { op = 'upsert'; payload = rows; return q; },
      then: (res, rej) => {
        if (server.dead) return Promise.reject(new TypeError('Load failed')).then(res, rej);
        if (op === 'upsert') {
          server.sends++;
          if (server.refuse) return Promise.resolve({ data: null, error: server.refuse }).then(res, rej);
          payload.forEach(r => { const i = server.rows.findIndex(x => x.user_id === r.user_id && x.session_key === r.session_key); if (i >= 0) server.rows[i] = r; else server.rows.push(r); });
          if (server.landsButNoAnswer) return Promise.reject(new TypeError('Load failed')).then(res, rej);
          return Promise.resolve({ data: null, error: null }).then(res, rej);
        }
        let out = server.rows.filter(r => f.every(x => x(r))).sort((a, b) => (a.started_at > b.started_at ? 1 : -1) * (desc ? -1 : 1));
        if (lim) out = out.slice(0, lim);
        return Promise.resolve({ data: out, error: null }).then(res, rej);
      } };
    return q;
  } };
  const ST = { user: { id: 'u1', created_at: '2026-01-01T00:00:00Z' }, tab: 'today', crew: { loaded: true }, calendarSessions: {} };
  const after = [], toasts = [];
  const env = { localStorage, navigator, SB, ST, showToast: m => toasts.push(m), renderPage: () => {}, loadCrewProfile: async () => {}, afterSessionOnServer: async (s, k) => { after.push([s, k]); },
    withTimeout: p => (navigator.onLine ? p : Promise.reject(new Error('offline'))), setTimeout: () => 0, clearTimeout: () => {}, console: { warn() {} } };
  const code = [liftConst('SESSION_CACHE_KEY'), liftConst('SESSION_PENDING_PREFIX'), 'let _sessionRetryTimer = null, _sessionSyncRunning = null;', ...fns.map(lift)].join('\n\n');
  const api = new Function(...Object.keys(env), code + '\nreturn {' + fns.join(',') + '};')(...Object.values(env));
  return { api, ST, mem, server, navigator, after, toasts };
}
const day = n => new Date(Date.now() - n * 864e5).toISOString();
const wk = (d, mg) => ({ date: d, muscle_group: mg || 'Lower Body', sets: { a: [{ reps: '10' }] } });
const row = (k, d, u) => ({ user_id: u || 'u1', session_key: k, started_at: d, session_data: wk(d, 'Upper Pull') });

{
  const w = world(); w.server.rows = [row('1', day(3))]; w.server.dead = true;
  const d = day(0);
  t('kept on the phone', w.api.savePendingSession(wk(d), '555') && w.api.isPendingSession('555'));
  t('nothing sent while the connection is dead', await w.api.syncPendingSessions() === 0 && w.api.isPendingSession('555'));
  w.server.dead = false;
  await w.api.loadSessionCache();
  t('a good read of the history still shows it (it used to vanish here)', w.ST.sessionCache.length === 2 && w.ST.sessionCache[1]._key === '555', w.ST.sessionCache);
  t('the phone\'s copy of the server list does not claim the server has it', JSON.parse(w.mem.fcf_session_cache_v1).sessions.length === 1);
  t('sent once the connection is back', await w.api.syncPendingSessions() === 1 && w.server.rows.length === 2);
  const saved = w.server.rows[1];
  t('stored under its own key and time', saved.session_key === '555' && saved.started_at === d && saved.workout_key === 'Lower Body', saved);
  t('bookkeeping fields are not sent', !('_uid' in saved.session_data) && !('_key' in saved.session_data) && !('_pending' in saved.session_data), saved.session_data);
  t('and is off the waiting list', !w.api.isPendingSession('555') && w.ST.sessionCache.length === 2);
  t('crew feed and leaderboards run for it', w.after.length === 1 && w.after[0][1] === '555');
  t('the member is told', /synced/.test(w.toasts.join()));
  t('a second pass sends nothing', await w.api.syncPendingSessions() === 0 && w.server.sends === 1);
}
{
  const w = world(); w.server.landsButNoAnswer = true;
  w.api.savePendingSession(wk(day(0)), '7');
  await w.api.syncPendingSessions(); w.server.landsButNoAnswer = false; await w.api.syncPendingSessions();
  t('a save that landed without an answer never becomes two workouts', w.server.rows.length === 1 && !w.api.isPendingSession('7'), w.server.rows);
}
{
  const w = world(); w.server.refuse = { code: '42501', message: 'row-level security' };
  w.api.savePendingSession(wk(day(1)), '8');
  for (let i = 0; i < 12; i++) await w.api.syncPendingSessions();
  t('a refused workout is never dropped', w.api.isPendingSession('8'));
}
{
  const w = world();
  w.api.savePendingSession(wk(day(1)), '9'); w.ST.user = { id: 'u2', created_at: '2026-01-01T00:00:00Z' };
  t('another account on the phone neither sees nor sends it', !w.api.pendingSessions().length && await w.api.syncPendingSessions() === 0 && !w.server.rows.length);
}
{
  const w = world(); const d1 = day(20), d2 = day(19);
  w.mem['fcf_session_100'] = JSON.stringify(wk(d1)); w.mem['fcf_session_200'] = JSON.stringify(wk(d2));
  w.mem['fcf_session_300'] = JSON.stringify(wk('2025-06-01T00:00:00Z'));
  w.server.rows = [row('99', d2)];
  await w.api.syncPendingSessions();
  t('a workout lost before this fix is recovered', w.server.rows.some(r => r.session_key === '100'));
  t('one the server already has is not doubled', w.server.rows.length === 2 && !('fcf_session_200' in w.mem), w.server.rows.map(r => r.session_key));
  t('one older than the account is left alone', 'fcf_session_300' in w.mem);
}
{
  const w = world(); w.server.rows = [row('1', day(3))];
  await w.api.loadSessionCache(); w.navigator.onLine = false;
  const last = await w.api.dbGetLastSession();
  t('offline, the last session is a real workout, not the cache object', last && last.date && last.muscle_group === 'Upper Pull', last);
  t('offline, recent sessions come from the phone', (await w.api.dbGetRecentSessions(7)).length === 1);
}
{
  const w = world(); w.server.full = true;
  t('a full phone is reported, not hidden', w.api.savePendingSession(wk(day(0)), '1') === false);
}
t('sent at launch, on reconnect and when the app comes back on screen', (src.match(/^\s*syncPendingSessions\(\);|refreshOnReconnect\(\); syncPendingSessions\(\);/gm) || []).length >= 4);
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
