// Pro stays Pro on an offline start (Dec 8 2026). Lifts the real code.
import { src, lift, liftConst } from './lift-from-app.mjs';

let pass = 0, fail = 0;
const t = (n, c, got) => { c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (got !== undefined ? '  got ' + JSON.stringify(got) : ''))); };

function world(serverReply) {
  const mem = {};
  const localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
  const ST = { user: { id: 'u1' }, subscription: null };
  const SB = { from: () => { const q = { select: () => q, eq: () => q, maybeSingle: async () => serverReply() }; return q; } };
  const api = new Function('localStorage', 'ST', 'SB',
    liftConst('SUB_CACHE_PREFIX') + '\n' + ['readCachedSubscription', 'writeCachedSubscription', 'loadSubscription', 'isPro'].map(lift).join('\n') +
    '\nreturn { loadSubscription, isPro };')(localStorage, ST, SB);
  return { api, ST, mem, setReply: f => { serverReply = f; } };
}
const future = new Date(Date.now() + 30 * 864e5).toISOString();
const past = new Date(Date.now() - 864e5).toISOString();
const row = { user_id: 'u1', tier: 'pro', status: 'active', current_period_end: future };

{
  const w = world(async () => ({ data: row, error: null }));
  await w.api.loadSubscription();
  t('online: Pro', w.api.isPro());
  w.setReply(async () => { throw new Error('Load failed'); });
  w.ST.subscription = null;
  await w.api.loadSubscription();
  t('offline next start: still Pro from the last server answer', w.api.isPro(), w.ST.subscription);
  w.setReply(async () => ({ data: null, error: { message: 'FetchError: offline' } }));
  w.ST.subscription = null;
  await w.api.loadSubscription();
  t('an error reply also keeps the last answer', w.api.isPro());
}
{
  const w = world(async () => { throw new Error('offline'); });
  await w.api.loadSubscription();
  t('never seen online: not Pro', !w.api.isPro() && w.ST.subscription === null);
}
{
  const w = world(async () => ({ data: row, error: null }));
  await w.api.loadSubscription();
  w.setReply(async () => ({ data: null, error: null }));
  await w.api.loadSubscription();
  t('server says no subscription: cache cleared', !w.api.isPro() && !Object.keys(w.mem).length);
  w.setReply(async () => { throw new Error('offline'); });
  await w.api.loadSubscription();
  t('and stays not Pro offline', !w.api.isPro());
}
{
  const w = world(async () => ({ data: { ...row, current_period_end: past }, error: null }));
  await w.api.loadSubscription();
  w.setReply(async () => { throw new Error('offline'); });
  await w.api.loadSubscription();
  t('an expired cached row is not Pro', !w.api.isPro());
}
{
  const w = world(async () => ({ data: row, error: null }));
  await w.api.loadSubscription();
  w.ST.user = { id: 'u2' }; w.ST.subscription = null;
  w.setReply(async () => { throw new Error('offline'); });
  await w.api.loadSubscription();
  t('another account on the same device does not inherit Pro', !w.api.isPro());
}
{
  let release;
  const w = world(async () => ({ data: row, error: null }));
  await w.api.loadSubscription();
  w.ST.subscription = null;
  w.setReply(() => new Promise(r => { release = () => r({ data: row, error: null }); }));
  const p = w.api.loadSubscription();
  t('a slow start shows Pro before the server answers', w.api.isPro());
  release(); await p;
}
t('boot still loads it through the guard', /bootGuard\(loadSubscription\(\), 'subscription', null\)/.test(src));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
