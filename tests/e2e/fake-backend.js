// A stand-in for Supabase, so the real app can be driven in a real browser
// with no account, no password and no risk to real data. Added Dec 12 2026
// after Chad hit six bugs in one day that only showed up under real-world
// conditions (one bar of LTE, an expired sign-in, an empty answer).
//
// It answers the way the real server does, including the part that caused
// those bugs: a database read sent with the public anon key instead of a
// signed-in token gets zero rows back with a 200, exactly as row-level
// security does. That is how the "you have no subscription, no workouts"
// answers happened on Chad's phone.
//
// Usage:
//   const fb = fakeBackend(fixtures);
//   await fb.install(context);
//   fb.mode.refresh = 'fail';   // token refresh cannot get through
//   fb.mode.delayMs = 5000;     // every database answer is slow
//   fb.mode.down = true;        // nothing gets through at all

const PROJECT = 'dnxkydxbyihgsictbzjz';
const ANON = 'sb_publishable'; // compared by prefix: the app's real anon key is not needed here

function b64url(obj) { return Buffer.from(JSON.stringify(obj)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'); }
function fakeJwt(userId, expSec) {
  return b64url({ alg: 'HS256', typ: 'JWT' }) + '.' + b64url({ sub: userId, role: 'authenticated', aud: 'authenticated', exp: expSec, iat: expSec - 3600 }) + '.fakesig';
}

function fakeBackend(fixtures) {
  const user = fixtures.user;
  const tables = JSON.parse(JSON.stringify(fixtures.tables || {}));
  const writes = [];
  // store: keep what is written, so a later read finds it (off by default).
  const mode = { refresh: 'ok', delayMs: 0, down: false, anonEmpty: true, store: false };
  let tokenSerial = 0;
  const liveTokens = new Set();

  function session(expiresInSec) {
    const exp = Math.floor(Date.now() / 1000) + expiresInSec;
    const access = fakeJwt(user.id, exp) + (++tokenSerial);
    liveTokens.add(access);
    return { access_token: access, token_type: 'bearer', expires_in: expiresInSec, expires_at: exp, refresh_token: 'refresh-' + tokenSerial, user };
  }

  // What the app keeps in localStorage after a sign-in. expiresInSec < 0
  // gives a session whose token has already expired.
  function storedSession(expiresInSec) {
    return { key: 'sb-' + PROJECT + '-auth-token', value: JSON.stringify(session(expiresInSec)) };
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const json = (route, status, body, headers) => route.fulfill({ status, contentType: 'application/json', headers: Object.assign({ 'access-control-allow-origin': '*' }, headers || {}), body: body === undefined ? '' : JSON.stringify(body) });

  function rowsFor(table, url) {
    let rows = (tables[table] || []).slice();
    // The few filters the app's reads depend on for correctness here.
    for (const [k, v] of url.searchParams) {
      if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue;
      const m = /^(eq|gte|gt|lte|lt|neq)\.(.*)$/.exec(v);
      if (!m || k.includes('->')) continue;
      const [, op, raw] = m;
      rows = rows.filter(r => {
        if (!(k in r)) return true;
        const a = r[k], b = raw;
        if (op === 'eq') return String(a) === b;
        if (op === 'neq') return String(a) !== b;
        const na = Date.parse(a) || Number(a), nb = Date.parse(b) || Number(b);
        if (op === 'gte') return na >= nb; if (op === 'gt') return na > nb;
        if (op === 'lte') return na <= nb; if (op === 'lt') return na < nb;
        return true;
      });
    }
    const order = url.searchParams.get('order');
    if (order) {
      const [col, dir] = order.split('.');
      rows.sort((x, y) => (x[col] > y[col] ? 1 : x[col] < y[col] ? -1 : 0) * (dir === 'desc' ? -1 : 1));
    }
    const limit = parseInt(url.searchParams.get('limit') || '0', 10);
    if (limit) rows = rows.slice(0, limit);
    return rows;
  }

  async function handle(route) {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (mode.down) return route.abort('internetdisconnected');

    // ── Auth ──
    if (path.startsWith('/auth/v1/')) {
      if (path === '/auth/v1/token') {
        if (mode.refresh === 'fail') return route.abort('internetdisconnected');
        return json(route, 200, session(3600));
      }
      if (path === '/auth/v1/user') return json(route, 200, user);
      if (path === '/auth/v1/settings') return json(route, 200, { external: { apple: true, email: true } });
      return json(route, 200, {});
    }

    const auth = req.headers()['authorization'] || '';
    const token = auth.replace(/^Bearer /, '');
    const signedIn = liveTokens.has(token) || /^ey.*\.fakesig\d+$/.test(token);

    if (mode.delayMs) await sleep(mode.delayMs);

    // ── Database ──
    if (path.startsWith('/rest/v1/')) {
      const name = path.slice('/rest/v1/'.length);
      if (name.startsWith('rpc/')) {
        const fn = name.slice(4);
        const rpc = (fixtures.rpc || {})[fn];
        return json(route, 200, rpc === undefined ? null : rpc);
      }
      if (method === 'GET' || method === 'HEAD') {
        // Real row-level security: a read without a signed-in token sees nothing.
        const rows = signedIn || !mode.anonEmpty ? rowsFor(name, url) : [];
        const wantsObject = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
        if (wantsObject) return rows.length ? json(route, 200, rows[0]) : json(route, 406, { code: 'PGRST116', message: 'no rows' });
        return json(route, 200, rows, { 'content-range': '0-' + Math.max(rows.length - 1, 0) + '/' + rows.length });
      }
      // Writes are recorded so a test can check what the app sent.
      let body = null; try { body = req.postDataJSON(); } catch (e) {}
      writes.push({ table: name, method, body, signedIn, at: Date.now() });
      if (!signedIn) return json(route, 401, { code: '42501', message: 'new row violates row-level security policy' });
      if (mode.store && method === 'POST') {
        const t = tables[name] = tables[name] || [], on = (url.searchParams.get('on_conflict') || '').split(',').filter(Boolean);
        (Array.isArray(body) ? body : [body]).forEach(r => {
          const i = on.length ? t.findIndex(x => on.every(k => String(x[k]) === String(r[k]))) : -1;
          if (i >= 0) t[i] = Object.assign({}, t[i], r); else t.push(r);
        });
      }
      return json(route, method === 'POST' ? 201 : 200, Array.isArray(body) ? body : body ? [body] : []);
    }

    // ── Storage ──
    if (path.startsWith('/storage/v1/')) {
      if (/\/object\/list\//.test(path)) return json(route, 200, fixtures.photos || []);
      if (/\/object\/sign\//.test(path)) return json(route, 200, { signedURL: '/storage/v1/object/sign/fake.jpg?token=x' });
      return json(route, 200, {});
    }

    // ── Edge functions (AI coach and friends) ──
    if (path.startsWith('/functions/v1/')) return json(route, 200, { text: 'Coach note (test).', cached: true });
    return json(route, 200, {});
  }

  // allowOrigin: the site under test (the live site, or a local server).
  async function install(context, allowOrigin) {
    await context.route(new RegExp(PROJECT + '\\.supabase\\.co'), handle);
    // Nothing else leaves the machine: fonts, CDNs, Oura and the rest are cut.
    const allowed = new Set(['localhost', '127.0.0.1']);
    if (allowOrigin) allowed.add(new URL(allowOrigin).hostname);
    await context.route(u => !allowed.has(u.hostname) && !/supabase\.co$/.test(u.hostname), r => r.abort('blockedbyclient'));
  }

  return { install, storedSession, mode, writes, tables, user };
}

module.exports = { fakeBackend, fakeJwt };
