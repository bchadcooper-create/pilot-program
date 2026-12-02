const NAME_OK = /^([0-9]{4}-[0-9]{2}-[0-9]{2}\/[0-9a-f-]{36}\.(jpg|png|webp|mp4|mov)|trainer\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(mp4|mov)|_test\/[0-9a-z-]{1,60}\.txt)$/;
const MAX_BYTES = 95 * 1024 * 1024;

async function sign(key, text) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(text));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/health") return json({ ok: true, bucket: !!env.MEDIA, key: !!env.SHARED_KEY });
    if (!env.MEDIA || !env.SHARED_KEY) return json({ error: "worker not set up" }, 500);

    const action = url.pathname === "/list" ? "LIST" : req.method;
    const name = action === "LIST" ? (url.searchParams.get("prefix") ?? "") : decodeURIComponent(url.pathname.slice(1));
    const exp = Number(url.searchParams.get("exp") ?? 0);
    const sig = url.searchParams.get("sig") ?? "";
    if (!exp || exp < Date.now() / 1000) return json({ error: "link expired" }, 403);
    if (!same(sig, await sign(env.SHARED_KEY, `${action}\n${name}\n${exp}`))) return json({ error: "bad signature" }, 403);

    if (action === "LIST") {
      const out = [];
      let cursor;
      do {
        const page = await env.MEDIA.list({ prefix: name, cursor, limit: 1000 });
        for (const o of page.objects) out.push({ name: o.key, size: o.size });
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      return json({ objects: out });
    }
    if (!NAME_OK.test(name)) return json({ error: "bad file name" }, 400);
    if (action === "PUT") {
      const len = Number(req.headers.get("content-length") ?? 0);
      if (len > MAX_BYTES) return json({ error: "file too large" }, 413);
      const type = (req.headers.get("content-type") ?? "application/octet-stream").split(";")[0].trim();
      const obj = await env.MEDIA.put(name, req.body, { httpMetadata: { contentType: type } });
      return json({ ok: true, name, size: obj?.size ?? null });
    }
    // Signed reads. The fb-media files are served from the public r2.dev
    // link, which is fine for something already posted to Facebook. A video
    // of a client's body is not that: trainer photos live in a private
    // bucket behind signed URLs, and video has to match or the weaker of
    // the two defines the privacy. A signed GET keeps the bytes behind the
    // same expiring link the rest of trainer media uses.
    if (action === "GET" || action === "HEAD") {
      const obj = await env.MEDIA.get(name);
      if (!obj) return json({ error: "not found" }, 404);
      const h = new Headers();
      obj.writeHttpMetadata(h);
      h.set("etag", obj.httpEtag);
      h.set("Cache-Control", "private, max-age=3600");
      h.set("Accept-Ranges", "bytes");
      return new Response(action === "HEAD" ? null : obj.body, { headers: h });
    }
    if (action === "DELETE") {
      await env.MEDIA.delete(name);
      return json({ ok: true, name });
    }
    return json({ error: "method not allowed" }, 405);
  },
};
