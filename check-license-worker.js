// Check — license server (Cloudflare Worker)
// Checks with Stripe whether a player's subscription (or free trial) is still active.
//
// Settings (Cloudflare dashboard > your Worker > Settings > Variables and Secrets):
//   STRIPE_SECRET_KEY  (Secret)  your Stripe secret key, starts with sk_live_ (or sk_test_ while testing)
//   LICENSE_SECRET     (Secret)  any long random text you make up; used to sign license keys
//   DOWNLOAD_URL       (Text)    where players download the panel, e.g. https://yoursite.com/Check.html
//   CHECK_PRODUCT_ID   (Text)    optional; the Stripe product that unlocks Check (default below)
//
// Addresses this Worker answers:
//   /activate?session_id=...  Stripe sends buyers here after checkout; shows their license key
//   /check   (POST {key})     the panel asks: is this key's subscription active or in trial?
//   /portal?key=...           sends the player to Stripe's page to cancel or update their card

const CHECK_PRODUCT_ID = "prod_VthLUC8yMnGaY8";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    try {
      if (url.pathname === "/activate") return await activate(url, env);
      if (url.pathname === "/check" && req.method === "POST") return await check(req, env);
      if (url.pathname === "/portal") return await portal(url, env);
      return json({ error: "not_found" }, 404);
    } catch (e) {
      console.error("check-license error", e && e.message);
      return json({ error: "server_error" }, 500);
    }
  },
};

// ---- Stripe ----
// Returns { ok, status, data }. ok is false for network failures, non-2xx responses and Stripe error bodies,
// so callers never mistake a Stripe problem for "no subscription".
async function stripe(env, path, form) {
  if (!env.STRIPE_SECRET_KEY) {
    console.error("STRIPE_SECRET_KEY is not set");
    return { ok: false, status: 0, data: { error: { type: "configuration_error" } } };
  }
  let r;
  try {
    r = await fetch("https://api.stripe.com/v1/" + path, {
      method: form ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + env.STRIPE_SECRET_KEY,
        ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      },
      body: form ? new URLSearchParams(form) : undefined,
    });
  } catch (e) {
    console.error("Stripe request failed", e && e.message);
    return { ok: false, status: 0, data: { error: { type: "api_connection_error" } } };
  }
  let data = null;
  try { data = await r.json(); } catch (e) { data = null; }
  if (!r.ok || !data || data.error) {
    const err = (data && data.error) || {};
    console.error("Stripe error", r.status, err.type || "", err.code || "");
    return { ok: false, status: r.status, data: data || { error: { type: "api_error" } } };
  }
  return { ok: true, status: r.status, data };
}
function stripeErr(res) { return (res && res.data && res.data.error) || {}; }
function customerId(c) { return typeof c === "string" ? c : (c && c.id) || ""; }

// ---- License keys: the Stripe customer id plus a signature only this server can make ----
async function sign(text, secret) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "").slice(0, 24);
}
async function makeKey(customer, env) {
  return "CHK-" + customer.replace(/^cus_/, "") + "-" + (await sign(customer, env.LICENSE_SECRET));
}
async function readKey(key, env) {
  const m = /^CHK-([A-Za-z0-9]+)-([A-Za-z0-9_-]{24})$/.exec(String(key || "").trim());
  if (!m) return null;
  const customer = "cus_" + m[1];
  return (await sign(customer, env.LICENSE_SECRET)) === m[2] ? customer : null;
}

// ---- /activate: shown right after checkout ----
async function activate(url, env) {
  const sid = url.searchParams.get("session_id") || "";
  if (!/^cs_[A-Za-z0-9_]+$/.test(sid)) return page("Something went wrong", "<p>This link is missing its checkout details. Go back to the Check website and start your free trial again, or contact us.</p>", 400);
  const res = await stripe(env, "checkout/sessions/" + encodeURIComponent(sid) + "?expand[]=line_items");
  if (!res.ok) {
    const err = stripeErr(res);
    if (res.status === 404 || err.code === "resource_missing") return page("Checkout not found", "<p>We couldn't find that checkout. If you just paid or started a trial, contact us with the email you used at checkout.</p>", 404);
    return page("Something went wrong", "<p>We couldn't reach the payment service right now. Please refresh this page in a minute. Your trial or subscription is safe.</p>", 502);
  }
  const s = res.data;
  const customer = customerId(s.customer);
  if (!customer) return page("Something went wrong", "<p>We couldn't find that checkout. If you were charged, contact us with your receipt.</p>", 404);
  if (s.status !== "complete") return page("Checkout not finished", "<p>This checkout hasn't been completed yet. Finish checkout to get your license key.</p>", 400);
  if (s.mode && s.mode !== "subscription") return page("Something went wrong", "<p>This checkout isn't a Check subscription.</p>", 400);
  const product = env.CHECK_PRODUCT_ID || CHECK_PRODUCT_ID;
  const items = (s.line_items && s.line_items.data) || [];
  if (items.length && !items.some((li) => li.price && (typeof li.price.product === "string" ? li.price.product : li.price.product && li.price.product.id) === product)) {
    return page("Something went wrong", "<p>This checkout isn't a Check subscription.</p>", 400);
  }
  const key = await makeKey(customer, env);
  const dl = env.DOWNLOAD_URL ? `<p><a class="btn" href="${esc(env.DOWNLOAD_URL)}">Download Check</a></p>` : "";
  const intro = s.payment_status === "no_payment_required" || !s.payment_status
    ? "Your 7-day free trial has started. Here is your license key. Copy it and keep it somewhere safe."
    : "Thanks for subscribing to Check. Here is your license key. Copy it and keep it somewhere safe.";
  return page("You're in!", `
    <p>${intro}</p>
    <p class="key" id="k">${esc(key)}</p>
    <p><button class="btn" onclick="navigator.clipboard.writeText(document.getElementById('k').textContent).then(()=>this.textContent='Copied')">Copy key</button></p>
    ${dl}
    <p class="small">Open Check.html, paste the key when it asks, and press Activate.</p>`);
}

// ---- /check: called by the panel ----
async function check(req, env) {
  const body = await req.json().catch(() => ({}));
  const customer = await readKey(body && typeof body === "object" ? body.key : null, env);
  if (!customer) return json({ ok: false, status: "invalid_key" });
  const product = env.CHECK_PRODUCT_ID || CHECK_PRODUCT_ID;
  const subs = [];
  let startingAfter = "";
  for (let pageNo = 0; pageNo < 10; pageNo++) {
    const res = await stripe(env, "subscriptions?customer=" + encodeURIComponent(customer) + "&status=all&limit=100" + (startingAfter ? "&starting_after=" + encodeURIComponent(startingAfter) : ""));
    // A Stripe problem is a server error (HTTP 502), not "subscription ended": the panel then keeps
    // working on its offline grace period instead of locking the player out.
    if (!res.ok || !Array.isArray(res.data.data)) return json({ ok: false, status: "server_error" }, 502);
    subs.push(...res.data.data);
    if (!res.data.has_more || !res.data.data.length) break;
    startingAfter = res.data.data[res.data.data.length - 1].id;
  }
  const mine = subs.filter((s) => (s.items && s.items.data || []).some((it) => it.price && (typeof it.price.product === "string" ? it.price.product : it.price.product && it.price.product.id) === product));
  const live = mine.find((s) => s.status === "active" || s.status === "trialing");
  return json({
    ok: !!live,
    status: live ? live.status : (mine[0] ? mine[0].status : "none"),
    trial_end: live && live.status === "trialing" ? live.trial_end : null,
  });
}

// ---- /portal: manage or cancel the subscription ----
async function portal(url, env) {
  const customer = await readKey(url.searchParams.get("key"), env);
  if (!customer) return page("Key not recognized", "<p>Check that you copied the whole license key.</p>", 400);
  const res = await stripe(env, "billing_portal/sessions", { customer, return_url: env.DOWNLOAD_URL || "https://stripe.com" });
  const s = res.ok ? res.data : null;
  if (!s || !s.url) return page("Something went wrong", "<p>The subscription page isn't available right now. Try again later.</p>", 502);
  return Response.redirect(s.url, 303);
}

// ---- helpers ----
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...CORS } });
}
function esc(t) {
  return String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function page(title, body, status = 200) {
  return new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Check — ${esc(title)}</title>
<style>body{margin:0;background:#0e0e0f;color:#f3f1ea;font:17px/1.55 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh}main{max-width:520px;padding:32px 24px}
h1{font:800 40px/1.05 Impact,"Arial Narrow",sans-serif;text-transform:uppercase;margin:0 0 14px}.key{font:600 18px/1.4 ui-monospace,Consolas,monospace;background:#1d1d1f;border:1px solid #2a2a2c;padding:14px;word-break:break-all}
.btn{display:inline-block;background:#f3f1ea;color:#0e0e0f;border:0;padding:12px 22px;font:700 16px system-ui,sans-serif;text-decoration:none;cursor:pointer}.small{color:#a8a6a0;font-size:14px}</style></head>
<body><main><h1>${esc(title)}</h1>${body}</main></body></html>`, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
