// Supabase Edge Function: fcf-push  (build 11, Dec 1 2026)
//
// Sends the rows in push_outbox to Apple Push Notification service.
//
//   POST {action:'drain', limit?}   -> sends up to `limit` (max 50) queued rows.
//        Called by the push_outbox insert trigger and the fcf-push-drain cron.
//        No auth: it only ever sends what is already queued, nothing in the
//        request changes what or to whom.
//   POST {action:'test'} + member JWT -> queues one test push to the caller
//        (Settings > Notifications > "Send a test"). Rate limited to 1/min.
//
// Secrets (Supabase > Edge Functions > Secrets, added by Chad, never in chat):
//   APNS_KEY_ID     the 10-character key id of the .p8 key
//   APNS_TEAM_ID    3772GZ4MD5
//   APNS_AUTH_KEY   the .p8 file contents (BEGIN PRIVATE KEY ... END PRIVATE KEY)
//   APNS_TOPIC      optional, default fit.flightcrew.app
//   APNS_SANDBOX    optional "1" to use the sandbox gateway (TestFlight builds
//                   use production; only Xcode-run builds need sandbox)
//
// APNs HTTP/2 with a JWT (ES256) signed by the .p8 key; the token is reused
// for 50 minutes (Apple allows up to an hour). Deno's fetch speaks HTTP/2.
// A 410 or "BadDeviceToken" deletes the token row so we stop trying.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY  = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY     = Deno.env.get('SUPABASE_ANON_KEY')!;
const KEY_ID   = Deno.env.get('APNS_KEY_ID') || '';
const TEAM_ID  = Deno.env.get('APNS_TEAM_ID') || '';
const AUTH_KEY = Deno.env.get('APNS_AUTH_KEY') || '';
const TOPIC    = Deno.env.get('APNS_TOPIC') || 'fit.flightcrew.app';
const HOST     = Deno.env.get('APNS_SANDBOX') === '1' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });

// ── ES256 JWT for APNs ───────────────────────────────────────────────────
let cachedJwt: { token: string; at: number } | null = null;
let cachedKey: CryptoKey | null = null;

function b64url(data: ArrayBuffer | Uint8Array | string): string {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signingKey(): Promise<CryptoKey> {
  if (cachedKey) return cachedKey;
  const pem = AUTH_KEY.replace(/\\n/g, '\n');
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s+/g, '');
  const der = Uint8Array.from(atob(body), c => c.charCodeAt(0));
  cachedKey = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return cachedKey;
}

async function apnsJwt(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedJwt && now - cachedJwt.at < 50 * 60) return cachedJwt.token;
  const header = b64url(JSON.stringify({ alg: 'ES256', kid: KEY_ID }));
  const claims = b64url(JSON.stringify({ iss: TEAM_ID, iat: now }));
  const input = `${header}.${claims}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await signingKey(), new TextEncoder().encode(input));
  // WebCrypto gives the raw r||s signature, which is what JWT ES256 wants.
  const token = `${input}.${b64url(sig)}`;
  cachedJwt = { token, at: now };
  return token;
}

// ── One send ─────────────────────────────────────────────────────────────
async function sendOne(token: string, row: any): Promise<{ ok: boolean; status: number; reason?: string; apnsId?: string }> {
  const payload = {
    aps: {
      alert: { title: row.title, body: row.body },
      sound: 'default',
      'thread-id': row.kind,
      // A test push exists to prove delivery, so it must not be held back by
      // Scheduled Summary, which silently batches 'active' notifications into
      // a digest instead of showing a banner. That looks identical to push
      // being broken. Real reminders stay 'active' so they respect the
      // member's summary and Focus settings.
      'interruption-level': row.kind === 'test' ? 'time-sensitive' : 'active',
    },
    // What the app reads on tap (AppDelegate -> .fcfPushNotificationTapped -> deepLink).
    deepLink: row.deep_link || 'today',
    kind: row.kind,
    outboxId: row.id,
  };
  const res = await fetch(`${HOST}/3/device/${token}`, {
    method: 'POST',
    headers: {
      'authorization': `bearer ${await apnsJwt()}`,
      'apns-topic': TOPIC,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'apns-expiration': String(Math.floor(Date.now() / 1000) + 6 * 3600),
      'apns-collapse-id': String(row.dedupe_key || row.id).slice(0, 64),
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  // apns-unique-id identifies this exact delivery to Apple. Without it a
  // "sent" row is just our own claim; with it a notification that never
  // appeared can be told apart from one that was never accepted.
  const apnsId = res.headers.get('apns-unique-id') || res.headers.get('apns-id') || undefined;
  if (res.ok) return { ok: true, status: res.status, apnsId };
  let reason = '';
  try { reason = (await res.json())?.reason || ''; } catch { /* no body */ }
  return { ok: false, status: res.status, reason, apnsId };
}

// ── Drain ────────────────────────────────────────────────────────────────
async function drain(limit: number) {
  if (!KEY_ID || !TEAM_ID || !AUTH_KEY) return json({ error: 'apns_not_configured', hint: 'Add APNS_KEY_ID, APNS_TEAM_ID, APNS_AUTH_KEY to Edge Function secrets.' }, 503);
  const sb = createClient(SUPABASE_URL, SERVICE_KEY);
  const { data: rows, error } = await sb.from('push_outbox').select('*')
    .eq('status', 'queued').lte('send_after', new Date().toISOString())
    .order('id').limit(Math.min(Math.max(limit, 1), 50));
  if (error) return json({ error: error.message }, 500);
  let sent = 0, failed = 0, skipped = 0;
  for (const row of rows || []) {
    // Claim it so a second drain never sends the same row.
    const { data: claimed } = await sb.from('push_outbox').update({ status: 'sending', attempts: row.attempts + 1 })
      .eq('id', row.id).eq('status', 'queued').select('id');
    if (!claimed || !claimed.length) continue;
    const { data: tokens } = await sb.from('push_tokens').select('token').eq('user_id', row.user_id).eq('platform', 'apns');
    if (!tokens || !tokens.length) {
      await sb.from('push_outbox').update({ status: 'skipped', last_error: 'no_token' }).eq('id', row.id);
      skipped++; continue;
    }
    let anyOk = false; let lastErr = ''; let apnsId: string | undefined;
    for (const t of tokens) {
      try {
        const r = await sendOne(t.token, row);
        if (r.apnsId) apnsId = r.apnsId;
        if (r.ok) { anyOk = true; continue; }
        lastErr = `${r.status} ${r.reason}`;
        if (r.status === 410 || r.reason === 'BadDeviceToken' || r.reason === 'Unregistered' || r.reason === 'DeviceTokenNotForTopic') {
          await sb.from('push_tokens').delete().eq('token', t.token);
        }
        if (r.reason === 'ExpiredProviderToken' || r.reason === 'InvalidProviderToken') cachedJwt = null;
      } catch (e) {
        lastErr = String(e?.message || e);
      }
    }
    if (anyOk) {
      await sb.from('push_outbox').update({ status: 'sent', sent_at: new Date().toISOString(), last_error: null, apns_id: apnsId || null }).eq('id', row.id);
      sent++;
    } else {
      // One retry in 10 minutes, then give up.
      const again = row.attempts + 1 < 2;
      await sb.from('push_outbox').update({
        status: again ? 'queued' : 'failed',
        send_after: new Date(Date.now() + 10 * 60000).toISOString(),
        last_error: lastErr.slice(0, 200),
        apns_id: apnsId || null,
      }).eq('id', row.id);
      failed++;
    }
  }
  return json({ ok: true, sent, failed, skipped, remaining: Math.max(0, (rows?.length || 0) - sent - failed - skipped) });
}

// ── Test push for the signed-in member ───────────────────────────────────
async function test(req: Request) {
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'unauthorized' }, 401);
  const userSb = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } } });
  const { data: { user } } = await userSb.auth.getUser();
  if (!user) return json({ error: 'unauthorized' }, 401);
  const sb = createClient(SUPABASE_URL, SERVICE_KEY);
  const { data: tokens } = await sb.from('push_tokens').select('id').eq('user_id', user.id).eq('platform', 'apns').limit(1);
  if (!tokens || !tokens.length) return json({ ok: false, code: 'no_token', message: 'This iPhone has not registered for notifications yet. Allow notifications, then reopen the app.' });
  const { data: recent } = await sb.from('push_outbox').select('id').eq('user_id', user.id).eq('kind', 'test').gte('created_at', new Date(Date.now() - 60000).toISOString()).limit(1);
  if (recent && recent.length) return json({ ok: false, code: 'rate_limited', message: 'One test a minute.' });
  const { error } = await sb.from('push_outbox').insert({ user_id: user.id, kind: 'test', title: 'Flight Crew Fitness', body: 'Notifications are working. Blue side up.', deep_link: 'today' });
  if (error) return json({ error: error.message }, 500);
  return json({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  if (body.action === 'drain') return drain(Number(body.limit) || 50);
  if (body.action === 'test') return test(req);
  return json({ error: 'invalid_action' }, 400);
});
