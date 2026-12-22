// Phone alerts for the crashpads app ("crashpads-push" edge function, project uvkkfkaqlhvmyacxwoey).
// Deploy with verify_jwt off; it checks callers itself.
//   From the app (manager signed in):  key, subscribe, unsubscribe, test
//   From the database (secret header):  lead   a new application just arrived
//                                       remind applications still waiting
// Keys are made here on first use and kept in cp_push_config, which no client can read.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import webpush from "npm:web-push@3.6.7";

const APP = "https://flightcrew.fit/crashpads/";
const CORS = {
  "access-control-allow-origin": "https://flightcrew.fit",
  "access-control-allow-headers": "authorization, content-type, apikey, x-client-info",
  "access-control-allow-methods": "POST,OPTIONS",
};
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (code: number, body: unknown) => new Response(JSON.stringify(body), { status: code, headers: { "content-type": "application/json", ...CORS } });

async function config() {
  const get = async () => (await db.from("cp_push_config").select("*").eq("id", true).single()).data!;
  let c = await get();
  if (!c.vapid_public) {
    const k = webpush.generateVAPIDKeys();
    await db.from("cp_push_config").update({ vapid_public: k.publicKey, vapid_private: k.privateKey }).eq("id", true).is("vapid_public", null);
    c = await get();
  }
  return c;
}

// Quiet from 8:30 PM to 7 AM Arizona time (UTC-7 all year). Returns the seconds left before quiet starts, 0 while quiet.
// Overnight applications go out at 7 AM through cp_push_remind() in the database.
function untilQuiet(now = Date.now()) {
  const s = Math.floor(now / 1000 - 7 * 3600) % 86400;
  return s < 7 * 3600 || s >= 20.5 * 3600 ? 0 : 20.5 * 3600 - s;
}

type Note = { title: string; body: string; url: string; tag: string };
async function send(note: Note, only?: string) {
  // A test is asked for by tapping a button, so it always goes. Everything else expires at 8:30 PM,
  // so a phone that was in airplane mode does not buzz late; the morning reminder covers it.
  const ttl = only ? 300 : untilQuiet();
  if (!ttl) return [];
  const c = await config();
  const { count } = await db.from("cp_leads").select("id", { count: "exact", head: true }).eq("status", "New");
  let q = db.from("cp_push_subs").select("*");
  if (only) q = q.eq("endpoint", only);
  const { data: subs } = await q;
  const out: number[] = [];
  for (const s of subs ?? []) {
    try {
      const r = webpush.generateRequestDetails(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ ...note, badge: count ?? 0 }),
        { TTL: ttl, urgency: "high", vapidDetails: { subject: "mailto:manager@dfwcrashpads.com", publicKey: c.vapid_public, privateKey: c.vapid_private } },
      );
      const headers = Object.fromEntries(Object.entries(r.headers).filter(([k]) => k !== "Content-Length").map(([k, v]) => [k, String(v)]));
      const res = await fetch(r.endpoint, { method: "POST", headers, body: r.body });
      out.push(res.status);
      if (res.status === 404 || res.status === 410) await db.from("cp_push_subs").delete().eq("id", s.id);
      else await db.from("cp_push_subs").update(res.ok ? { last_ok: new Date().toISOString(), last_error: null } : { last_error: `${res.status} ${(await res.text()).slice(0, 200)}` }).eq("id", s.id);
    } catch (e) {
      out.push(0);
      await db.from("cp_push_subs").update({ last_error: String(e).slice(0, 200) }).eq("id", s.id);
    }
  }
  return out;
}

const first = (n: string) => String(n || "Someone").trim().split(/\s+/)[0];
function about(l: Record<string, string | null>) {
  return [l.position, l.airline, l.bed_category ? `wants ${l.bed_category.toLowerCase()}` : null, l.desired_start ? `from ${Number(l.desired_start.slice(5, 7))}/${Number(l.desired_start.slice(8, 10))}` : null].filter(Boolean).join(", ");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json(405, { ok: false });
  const b = await req.json().catch(() => ({}));

  const secret = req.headers.get("x-push-secret");
  if (secret) {
    if (secret !== (await config()).secret) return json(403, { ok: false });
    if (b.action === "lead") {
      const { data: l } = await db.from("cp_leads").select("*").eq("id", b.lead_id).maybeSingle();
      if (!l) return json(200, { ok: true, sent: [] });
      return json(200, { ok: true, sent: await send({ title: `New application: ${l.name}`, body: `${about(l) || "No details yet"}. Tap to text back.`, url: `${APP}#lead=${l.id}`, tag: `lead-${l.id}` }) });
    }
    if (b.action === "remind") {
      const { data: ls } = await db.from("cp_leads").select("*").in("id", b.lead_ids ?? []).eq("status", "New").order("received_at");
      if (!ls?.length) return json(200, { ok: true, sent: [] });
      const h = Math.max(1, Math.round((Date.now() - new Date(ls[0].received_at).getTime()) / 3600000));
      const one = ls.length === 1;
      return json(200, { ok: true, sent: await send({
        title: one ? `${first(ls[0].name)} is still waiting` : `${ls.length} applications are waiting`,
        body: one ? `Applied ${h} hour${h === 1 ? "" : "s"} ago. Tap to text back.` : `${ls.map((l) => first(l.name)).join(", ")}. Tap to text back.`,
        url: one ? `${APP}#lead=${ls[0].id}` : `${APP}#leads`, tag: "waiting" }) });
    }
    return json(400, { ok: false });
  }

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const { data: { user } } = await db.auth.getUser(token);
  const email = user?.email?.toLowerCase();
  const { data: mgrs } = await db.from("cp_managers").select("email");
  if (!email || !mgrs?.some((m) => m.email.toLowerCase() === email)) return json(401, { ok: false, message: "Sign in first." });

  if (b.action === "key") return json(200, { ok: true, key: (await config()).vapid_public });
  if (b.action === "subscribe") {
    const s = b.sub ?? {};
    if (!/^https:\/\/([a-z0-9-]+\.)*(apple\.com|googleapis\.com|mozilla\.com|windows\.com)\//.test(s.endpoint ?? "") || !s.keys?.p256dh || !s.keys?.auth) return json(400, { ok: false, message: "This phone did not give a usable address." });
    const { error } = await db.from("cp_push_subs").upsert({ endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth, email, device: String(b.device ?? "").slice(0, 60) }, { onConflict: "endpoint" });
    return error ? json(500, { ok: false, message: error.message }) : json(200, { ok: true });
  }
  if (b.action === "unsubscribe") {
    await db.from("cp_push_subs").delete().eq("endpoint", String(b.endpoint ?? ""));
    return json(200, { ok: true });
  }
  if (b.action === "test") {
    const sent = await send({ title: "Alerts are working", body: "This is what a new application will look like.", url: `${APP}#leads`, tag: "test" }, String(b.endpoint || "none"));
    return json(200, { ok: sent.some((x) => x >= 200 && x < 300), sent });
  }
  return json(400, { ok: false });
});
