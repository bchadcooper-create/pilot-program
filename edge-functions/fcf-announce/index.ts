// Supabase Edge Function: fcf-announce (member email sender, Nov 30 2026)
//
// Sends member emails from chad@flightcrew.fit through Mailtrap, the same
// provider Supabase Auth uses for password resets (secret MAILTRAP_API_TOKEN).
// Replies go to ADMIN_NOTIFY_EMAIL (Chad's inbox).
//
// Nothing here decides who gets what. Rows are written to public.email_outbox
// by hand (service role) with status 'held'; only rows Chad has approved are
// set to 'approved', and only those are sent. Tables are closed to the anon
// key (RLS on, no policies).
//
//   POST {action:'drain', limit?}  -> sends up to `limit` (max 50) approved rows whose
//        send_after has passed, skipping opt-outs and (skip_if_pro) members who are
//        already Pro. {SPOTS} is filled with founding_spots_left at send time.
//        A pg_cron job (fcf-announce-drain) calls this every 10 minutes.
//        Logs to announce_log.
//   GET or POST ?unsub=<token>     -> one-click unsubscribe (List-Unsubscribe),
//        adds the address to email_optouts and marks any held/approved rows skipped.
//
// verify_jwt is off so unsubscribe links work from any mail app.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SB = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const TOKEN = Deno.env.get('MAILTRAP_API_TOKEN');
const REPLY_TO = Deno.env.get('ADMIN_NOTIFY_EMAIL');
const FROM = { email: 'chad@flightcrew.fit', name: 'CA Coop' };
const SELF = 'https://dnxkydxbyihgsictbzjz.supabase.co/functions/v1/fcf-announce';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const page = (msg: string) => new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Flight Crew Fitness</title><body style="font-family:-apple-system,system-ui,sans-serif;background:#0b1220;color:#e8ecf3;display:flex;min-height:90vh;align-items:center;justify-content:center;text-align:center;padding:24px"><div><div style="color:#e9c46a;letter-spacing:.2em;font-size:13px;font-weight:700">FLIGHT CREW FITNESS</div><p style="font-size:18px;line-height:1.5;max-width:420px">${msg}</p></div></body>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

async function unsubscribe(token: string) {
  if (!UUID.test(token)) return false;
  const { data: row } = await SB.from('email_outbox').select('to_email,user_id').eq('unsub_token', token).maybeSingle();
  if (!row) return false;
  const email = row.to_email.toLowerCase();
  await SB.from('email_optouts').upsert({ email, user_id: row.user_id, source: 'link' }, { onConflict: 'email' });
  await SB.from('email_outbox').update({ status: 'skipped', detail: 'opted out' }).eq('to_email', row.to_email).in('status', ['held', 'approved']);
  return true;
}

async function isPro(userId: string) {
  const { data } = await SB.from('subscriptions').select('tier,status,current_period_end').eq('user_id', userId).maybeSingle();
  if (!data || data.tier !== 'pro' || !['active', 'grace'].includes(data.status)) return false;
  return !data.current_period_end || new Date(data.current_period_end) > new Date();
}
async function spotsLeft(): Promise<number | null> {
  const { data, error } = await SB.rpc('founding_spots_left');
  return error || data == null ? null : Number(data);
}

async function sendOne(r: any) {
  const unsub = `${SELF}?unsub=${r.unsub_token}`;
  const text = r.body_text.replaceAll('{UNSUB_URL}', unsub);
  const res = await fetch('https://send.api.mailtrap.io/api/send', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: FROM, to: [{ email: r.to_email }], reply_to: REPLY_TO ? { email: REPLY_TO } : undefined,
      subject: r.subject, text, category: r.campaign,
      headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    }),
  });
  const body = await res.text();
  return { ok: res.ok, detail: (res.status + ' ' + body).slice(0, 300) };
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const unsub = url.searchParams.get('unsub');
  if (unsub) {
    const ok = await unsubscribe(unsub);
    return page(ok ? 'You are unsubscribed. No more emails like this from Flight Crew Fitness. Your account and the app are not affected.' : 'That link did not work. Reply to any of my emails with "stop" and I will take you off by hand.');
  }
  if (req.method !== 'POST') return json({ error: 'not_found' }, 404);
  if (!TOKEN) return json({ error: 'mail_not_configured' }, 500);
  let body: any = {}; try { body = await req.json(); } catch (_e) { /* empty */ }
  if (body.action !== 'drain') return json({ error: 'invalid_action' }, 400);
  const limit = Math.min(50, Math.max(1, Number(body.limit) || 25));
  const nowIso = new Date().toISOString();
  const { data: rows, error } = await SB.from('email_outbox').select('*').eq('status', 'approved').or(`send_after.is.null,send_after.lte.${nowIso}`).order('id').limit(limit);
  if (error) return json({ error: error.message }, 500);
  const { data: outs } = await SB.from('email_optouts').select('email');
  const blocked = new Set((outs || []).map((o: any) => o.email.toLowerCase()));
  const result = { sent: 0, failed: 0, skipped: 0, errors: [] as string[] };
  for (const r of rows || []) {
    // Claim the row first so two drains never send it twice.
    const { data: claimed } = await SB.from('email_outbox').update({ status: 'sending' }).eq('id', r.id).eq('status', 'approved').select('id');
    if (!claimed || !claimed.length) continue;
    if (blocked.has(r.to_email.toLowerCase())) { await SB.from('email_outbox').update({ status: 'skipped', detail: 'opted out' }).eq('id', r.id); result.skipped++; continue; }
    if (r.skip_if_pro && r.user_id && await isPro(r.user_id)) { await SB.from('email_outbox').update({ status: 'skipped', detail: 'already Pro' }).eq('id', r.id); result.skipped++; continue; }
    if (r.body_text.includes('{SPOTS}') || r.subject.includes('{SPOTS}')) {
      const spots = await spotsLeft();
      if (spots === null) { await SB.from('email_outbox').update({ status: 'approved' }).eq('id', r.id); result.errors.push('spots count unavailable'); break; }
      r.body_text = r.body_text.replaceAll('{SPOTS}', String(spots)); r.subject = r.subject.replaceAll('{SPOTS}', String(spots));
    }
    const s = await sendOne(r);
    await SB.from('email_outbox').update({ status: s.ok ? 'sent' : 'failed', detail: s.detail, sent_at: s.ok ? new Date().toISOString() : null }).eq('id', r.id);
    await SB.from('announce_log').insert({ campaign: r.campaign, user_id: r.user_id, status: s.ok ? 'sent' : 'failed', detail: s.detail, sent_at: new Date().toISOString() });
    if (s.ok) result.sent++; else { result.failed++; result.errors.push(s.detail); }
    await new Promise(res => setTimeout(res, 250));
  }
  const { count } = await SB.from('email_outbox').select('id', { count: 'exact', head: true }).eq('status', 'approved').or(`send_after.is.null,send_after.lte.${nowIso}`);
  return json({ ...result, remaining: count || 0 });
});
