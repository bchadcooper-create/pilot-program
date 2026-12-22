// Chad, Dec 12 2026, screen recording on one bar of LTE: Trends showed him as
// a free member, the training calendar and lift history were empty ("Says
// I've never done deadlift? Really?"), Trends went blank, a meds check-off
// said "Saved on this phone" ten seconds late, and progress photos were
// black. Runs the real functions out of app.js.
import { src, lift, liftConst } from './lift-from-app.mjs';

let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function memStore() {
  const mem = {};
  const ls = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
  return { mem, ls: new Proxy(ls, { ownKeys: () => Object.keys(mem), getOwnPropertyDescriptor: (o, k) => (k in mem ? { enumerable: true, configurable: true, value: mem[k] } : (k in ls ? { enumerable: false, configurable: true, value: ls[k] } : undefined)) }) };
}

// ── 1. Requests that would go out without the sign-in ───────────────────────
{
  const anon = /\nconst SB_ANON_KEY = '[^']+';/.exec(src)[0];
  const sent = [];
  const { ls } = memStore();
  const env = { localStorage: ls, fetch: (u, i) => { sent.push(u); return Promise.resolve('sent'); } };
  ls.setItem('sb-dnxkydxbyihgsictbzjz-auth-token', '{"refresh_token":"r"}');
  const fns = ['sbSignedInOnDevice', 'sbAuthHeader', 'sbGuardedFetch'];
  const code = [anon, liftConst('SB_AUTH_STORAGE_KEY'), ...fns.map(lift)].join('\n');
  const api = new Function(...Object.keys(env), code + '\nreturn {SB_ANON_KEY, ' + fns.join(',') + '};')(...Object.values(env));
  const H = tok => ({ headers: { get: k => (k === 'Authorization' ? 'Bearer ' + tok : null) } });
  const base = 'https://dnxkydxbyihgsictbzjz.supabase.co';
  let err = null;
  await api.sbGuardedFetch(base + '/rest/v1/subscriptions?select=*', H(api.SB_ANON_KEY)).catch(e => { err = e; });
  t('signed in, table read with the anon key: fails like a dropped connection', err && /failed to fetch/i.test(err.message) && !sent.length, err && err.message);
  err = null;
  await api.sbGuardedFetch(base + '/storage/v1/object/list/progress-photos', H(api.SB_ANON_KEY)).catch(e => { err = e; });
  t('signed in, storage with the anon key: also stopped', !!err && !sent.length);
  t('signed in, a real sign-in token: goes out', await api.sbGuardedFetch(base + '/rest/v1/x', H('user.jwt.token')) === 'sent');
  t('token refresh (/auth/v1) with the anon key: goes out', await api.sbGuardedFetch(base + '/auth/v1/token?grant_type=refresh_token', H(api.SB_ANON_KEY)) === 'sent');
  ls.removeItem('sb-dnxkydxbyihgsictbzjz-auth-token');
  t('sign-in really ended (saved session deleted): anon reads go out as before', await api.sbGuardedFetch(base + '/rest/v1/x', H(api.SB_ANON_KEY)) === 'sent');
  t('plain-object headers are read too', api.sbAuthHeader({ headers: { Authorization: 'Bearer z' } }) === 'Bearer z');
  t('stopped reads are named AbortError, so postgrest-js does not retry them for 7 s', err && err.name === 'AbortError');
  t('reads wait at most 3 s for a token, then 0.3 s while the refresh is struggling (patched before the client is made)',
    /const SB_TOKEN_WAIT_MS = 3000;[\s\S]*SB_TOKEN_WAIT_STRUGGLING_MS = 300;[\s\S]*P\._getSessionToken = function[\s\S]*const SB = supabase\.createClient\(/.test(src));
  t('the sign-in coming back reloads what came from the phone copy', /_sbTokenStruggling = false;\s*setTimeout\(\(\) => \{ try \{ if \(ST\.authed\) \{ _wasEverOffline = true; ST\.authOffline = false; refreshOnReconnect\(\);/.test(src));
  t('the client is created with the guarded fetch', /createClient\([\s\S]{0,120}global: \{ fetch: \(input, init\) => sbGuardedFetch\(input, init\)/.test(src));
}

// ── 2. An empty answer never wipes the workout history ──────────────────────
{
  const { ls, mem } = memStore();
  let rows = [];
  const SB = { from: () => { const q = { select: () => q, eq: () => q, order: () => q, then: (a, b) => Promise.resolve({ data: rows, error: null }).then(a, b) }; return q; } };
  const ST = { user: { id: 'u1' } };
  const env = { localStorage: ls, SB, ST, navigator: { onLine: true }, withTimeout: p => p, setTimeout: () => 0, clearTimeout: () => {}, console: { warn() {} }, renderPage() {} };
  const fns = ['deviceOffline', 'sessionCacheOnDevice', 'pendingSessions', 'withPendingSessions', 'loadSessionCache', 'sessionsFromRows'];
  const code = [liftConst('SESSION_CACHE_KEY'), liftConst('SESSION_PENDING_PREFIX'), 'let _sessionRetryTimer = null;', ...fns.map(lift)].join('\n');
  const api = new Function(...Object.keys(env), code + '\nreturn {' + fns.join(',') + '};')(...Object.values(env));
  rows = [{ session_key: 'k', started_at: '2026-11-04T21:40:36Z', session_data: { date: '2026-11-04T21:40:36Z', sets: { c_ul_to1: [{ reps: '3', weight: '315' }] } } }];
  await api.loadSessionCache();
  t('history loads', ST.sessionCache.length === 1);
  rows = []; ST.sessionCache = null;
  await api.loadSessionCache(true);
  t('then an empty answer: the deadlift is still there', (ST.sessionCache || []).length === 1, ST.sessionCache);
  t('and the phone copy was not overwritten', JSON.parse(mem['fcf_session_cache'] || mem[Object.keys(mem).find(k => /session/.test(k))]).sessions.length === 1);
}

// ── 3. Trends never waits long on the network ───────────────────────────────
{
  let renders = 0;
  const ST = { tab: 'trends' };
  const env = { ST, renderPage: () => { renders++; }, setTimeout, clearTimeout };
  const code = ['const TRENDS_WAIT_MS = 50;', 'const _trendsLoads = {};', lift('trendsLoad')].join('\n');
  const api = new Function(...Object.keys(env), code + '\nreturn { trendsLoad };')(...Object.values(env));
  let t0 = Date.now();
  t('fast network: the real answer', await api.trendsLoad('a', async () => 'server', () => 'phone') === 'server');
  let release;
  const slow = () => new Promise(r => { release = r; });
  t0 = Date.now();
  const v = await api.trendsLoad('b', slow, () => 'phone');
  t('slow network: the phone copy, without waiting', v === 'phone' && Date.now() - t0 < 200, Date.now() - t0);
  release('server'); await sleep(5);
  t('the late answer asks for one redraw', renders === 1, renders);
  t('the redraw uses the late answer without asking again', await api.trendsLoad('b', () => { throw new Error('asked again'); }, () => 'phone') === 'server');
  t('a failed load falls back to the phone copy', await api.trendsLoad('c', async () => { throw new Error('x'); }, () => 'phone') === 'phone');
  t('renderTrends starts the three reads together', /const \[rangeData, , recentMeals\] = await Promise\.all\(\[\s*trendsLoad\('cal'/.test(src));
  t('no network read is awaited on its own in renderTrends', !/async function renderTrends\(p\)[\s\S]*?await load(CalendarRange|MedLogRange|RecentMealLogs)\(/.test(src.slice(src.indexOf('async function renderTrends(p)'), src.indexOf("sec('photos'"))));
}

// ── 4. Meds: saved on the phone first, notice while you are still looking ───
{
  const { ls } = memStore();
  let behave = 'ok';
  const ST = { user: { id: 'u1' } };
  const env = {
    localStorage: ls, ST, navigator: { onLine: true }, setTimeout, clearTimeout,
    sendMedOp: () => behave === 'ok' ? Promise.resolve() : behave === 'slow' ? sleep(120) : behave === 'net' ? Promise.reject(new Error('timeout')) : Promise.reject(new Error('row-level security')),
  };
  const fns = ['pendingMedOps', 'queueMedOp', 'dropPendingMedOpById', 'medSendOrQueue', 'isConnectionError', 'readLocalJSON', 'writeLocalJSON', 'newMedId', 'localDateStr'];
  const have = fns.filter(f => { try { lift(f); return true; } catch (e) { return false; } });
  const code = [liftConst('MEDS_PENDING_KEY'), liftConst('MED_SEND_WAIT_MS'), ...have.map(lift)].join('\n');
  const api = new Function(...Object.keys(env), code + '\nreturn {' + have.join(',') + '};')(...Object.values(env));
  const op = { med_id: 'm', date: '2026-12-12', time: '08:00', taken: true };
  let id = api.queueMedOp('m', '2026-12-12', '08:00', true);
  t('a fast send: sent, nothing left waiting', await api.medSendOrQueue(op, id) === 'sent' && api.pendingMedOps().length === 0);
  behave = 'slow'; id = api.queueMedOp('m', '2026-12-12', '08:00', true);
  let t0 = Date.now(), settled = false;
  const r = await api.medSendOrQueue(op, id, null, 30, () => { settled = true; });
  t('a slow send: reported as saved on the phone within the wait', r === 'queued' && Date.now() - t0 < 100, Date.now() - t0);
  t('kept on the phone meanwhile', api.pendingMedOps().length === 1);
  await sleep(150);
  t('when it finally lands, the phone copy is removed', api.pendingMedOps().length === 0 && settled);
  behave = 'net'; id = api.queueMedOp('m', '2026-12-12', '08:00', true);
  t('no connection: queued and kept', await api.medSendOrQueue(op, id) === 'queued' && api.pendingMedOps().length === 1);
  api.dropPendingMedOpById(id);
  behave = 'rls'; id = api.queueMedOp('m', '2026-12-12', '08:00', true);
  t('server refuses: rejected, not kept', await api.medSendOrQueue(op, id) === 'rejected' && api.pendingMedOps().length === 0);
  t('the Today card queues before it sends', /const opId = queueMedOp\(medId, today, time, nowTaken\);\s*\/\/[^\n]*\n[^\n]*\n\s*const r = await medSendOrQueue/.test(src));
}

// ── 5. Photos: the phone's small copy, kept and capped ───────────────────────
{
  const { ls } = memStore();
  const ST = { user: { id: 'u1' }, photoUrlCache: {} };
  const env = { localStorage: ls, ST };
  const fns = ['photoThumbsKey', 'photoThumbsAll', 'photoThumbGet', 'photoThumbSave', 'photoThumbDrop', 'photoUrlCached'];
  const code = [liftConst('PHOTO_URL_KEEP_MS'), liftConst('PHOTO_THUMB_MAX'), ...fns.map(lift)].join('\n');
  const api = new Function(...Object.keys(env), code + '\nreturn {' + fns.join(',') + '};')(...Object.values(env));
  for (let i = 0; i < 45; i++) api.photoThumbSave('u1/p' + i, 'data:image/jpeg;base64,' + i);
  t('copies are kept on the phone', api.photoThumbGet('u1/p44') === 'data:image/jpeg;base64,44');
  t('capped at the newest 40', Object.keys(api.photoThumbsAll()).length === 40);
  api.photoThumbDrop('u1/p44');
  t('a deleted photo loses its copy', api.photoThumbGet('u1/p44') === null);
  ST.photoUrlCache['u1/x'] = { url: 'https://a', at: Date.now() };
  ST.photoUrlCache['u1/old'] = { url: 'https://b', at: Date.now() - 55 * 60000 };
  t('a fresh link is reused (no download from scratch)', api.photoUrlCached('u1/x') === 'https://a');
  t('a link near the end of its hour is not', api.photoUrlCached('u1/old') === null);
  ST.user = { id: 'u2' };
  t('another account on the phone sees none of the copies', api.photoThumbGet('u1/p1') === null);
  t('opening Trends keeps working links', /setTimeout\(\(\) => refreshPhotoTimelineKeepLinks\(\)/.test(src));
  t('a photo list error is not read as "no photos"', /\/\/ read as "no photos yet" on a bad connection\.\n\s*if \(error\) throw error;/.test(src));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
