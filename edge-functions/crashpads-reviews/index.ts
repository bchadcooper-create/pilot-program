// Google rating for dfwcrashpads.com ("crashpads-reviews" edge function, project uvkkfkaqlhvmyacxwoey).
// Deploy with verify_jwt off; it checks callers itself.
//   From the app (manager signed in):  status, save (Google key), set (type the numbers in), check
//   From the database once a day (secret header):  check
// The Google key lives in cp_google, which no client can read. It is never sent back.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const CORS = {
  "access-control-allow-origin": "https://flightcrew.fit",
  "access-control-allow-headers": "authorization, content-type, apikey, x-client-info",
  "access-control-allow-methods": "POST,OPTIONS",
};
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (code: number, body: unknown) => new Response(JSON.stringify(body), { status: code, headers: { "content-type": "application/json", ...CORS } });
const setting = async (key: string) => (await db.from("cp_settings").select("value").eq("key", key).maybeSingle()).data?.value as string | undefined;
const row = async () => (await db.from("cp_google").select("*").eq("id", true).single()).data!;

class Plain extends Error {}

/** Google's errors, in words that say what to do. */
function explain(code: number, e: any): string {
  const msg = String(e?.error?.message ?? "");
  const why = JSON.stringify(e?.error?.details ?? "");
  if (/API_KEY_INVALID|API key not valid/i.test(why + msg)) return "Google does not recognise that key. Copy it again, all of it.";
  if (/BILLING/i.test(why + msg)) return "The Google project has no billing account linked yet.";
  if (/SERVICE_DISABLED|has not been used|is disabled/i.test(why + msg)) return "Places API (New) is not turned on in the Google project yet. If you just turned it on, wait five minutes.";
  if (/API_KEY_SERVICE_BLOCKED|blocked/i.test(why + msg)) return "The key is restricted and does not allow Places API (New).";
  return `Google said no (${code}). ${msg.slice(0, 160)}`;
}

type Place = { id: string; websiteUri?: string; displayName?: { text?: string }; rating?: number; userRatingCount?: number };
async function fromGoogle(key: string, placeId: string | null) {
  if (placeId) {
    const r = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, { headers: { "x-goog-api-key": key, "x-goog-fieldmask": "id,rating,userRatingCount" } });
    const p = await r.json().catch(() => ({}));
    if (r.ok) return p as Place;
    if (r.status !== 404 && !/NOT_FOUND|no longer valid/i.test(JSON.stringify(p))) throw new Plain(explain(r.status, p));
    // Google retires place IDs now and then. Fall through and look it up again.
  }
  const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key, "x-goog-fieldmask": "places.id,places.displayName,places.websiteUri,places.rating,places.userRatingCount" },
    // The address is hidden on the profile, which Google calls a pure service area business.
    body: JSON.stringify({ textQuery: "DFW Crashpads near DFW Airport", includePureServiceAreaBusinesses: true }),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Plain(explain(r.status, out));
  // Only the listing that links to our own site. There is a competitor with nearly the same name.
  const mine = ((out.places ?? []) as Place[]).find((p) => /^https?:\/\/(www\.)?dfwcrashpads\.com(\/|$)/i.test(p.websiteUri ?? ""));
  if (!mine) throw new Plain("The key works, but Google did not return the DFW Crashpads listing.");
  return mine;
}

async function toWebsite(rating: number, count: number) {
  const key = await setting("wp_api_key");
  if (!key) throw new Plain("The WordPress API key is missing in Settings.");
  const site = (await setting("wp_site")) || "https://dfwcrashpads.com";
  const r = await fetch(`${site}/wp-json/dfw/v1/availability`, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0 (compatible; DFWCrashpadsApp/1.0)", "x-dfw-key": key },
    body: JSON.stringify({ reviews: { rating, count } }),
  });
  if (!r.ok) throw new Plain(`The website did not take the update (${r.status}).`);
}

const saved = (o: Record<string, unknown>) => db.from("cp_google").update(o).eq("id", true);
async function store(rating: number, count: number, extra: Record<string, unknown> = {}) {
  await toWebsite(rating, count);
  await saved({ rating, count, checked_at: new Date().toISOString(), last_error: null, ...extra });
}

async function check(key: string, placeId: string | null, extra: Record<string, unknown> = {}) {
  const p = await fromGoogle(key, placeId);
  if (!p.rating || !p.userRatingCount) throw new Plain("Google returned the listing without a rating.");
  await store(p.rating, p.userRatingCount, { place_id: p.id, ...extra });
}

const status = async () => {
  const g = await row();
  return { ok: true, connected: !!g.api_key, rating: g.rating, count: g.count, checked_at: g.checked_at, error: g.last_error };
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json(405, { ok: false });
  const b = await req.json().catch(() => ({}));

  const secret = req.headers.get("x-push-secret");
  if (secret) {
    const { data: c } = await db.from("cp_push_config").select("secret").eq("id", true).single();
    if (!c || secret !== c.secret) return json(403, { ok: false });
    const g = await row();
    if (!g.api_key) return json(200, { ok: true, skipped: "no key yet" });
    try { await check(g.api_key, g.place_id); } catch (e) {
      await saved({ last_error: e instanceof Plain ? e.message : "Could not reach Google." });
    }
    return json(200, await status());
  }

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const { data: { user } } = await db.auth.getUser(token);
  const email = user?.email?.toLowerCase();
  const { data: mgrs } = await db.from("cp_managers").select("email");
  if (!email || !mgrs?.some((m) => m.email.toLowerCase() === email)) return json(401, { ok: false, message: "Sign in first." });

  try {
    if (b.action === "status") return json(200, await status());
    if (b.action === "save") {
      const key = String(b.key ?? "").trim();
      if (!/^[\w-]{30,80}$/.test(key)) throw new Plain("That does not look like a Google key. It is one long string that usually starts with AIza.");
      await check(key, null, { api_key: key }); // Saved only if it works.
      return json(200, await status());
    }
    if (b.action === "set") {
      const count = Math.floor(Number(b.count)), rating = Number(b.rating);
      if (!(count >= 1 && count < 10000) || !(rating >= 1 && rating <= 5)) throw new Plain("Enter the number of reviews and a rating from 1 to 5.");
      await store(rating, count);
      return json(200, await status());
    }
    if (b.action === "check") {
      const g = await row();
      if (!g.api_key) throw new Plain("Add the Google key first.");
      await check(g.api_key, g.place_id);
      return json(200, await status());
    }
    return json(400, { ok: false });
  } catch (e) {
    return json(400, { ok: false, message: e instanceof Plain ? e.message : "Something went wrong. Try again." });
  }
});
