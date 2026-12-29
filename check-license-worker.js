// Check — license server (Cloudflare Worker)
// Checks with Stripe whether a player's subscription (or free trial) is still active.
//
// Settings (Cloudflare dashboard > your Worker > Settings > Variables and Secrets):
//   STRIPE_SECRET_KEY   (Secret)  your Stripe secret key (restricted rk_live_ key needs Checkout Sessions read, Subscriptions read, Customers write, Customer portal write)
//   LICENSE_SECRET      (Secret)  any long random text you make up; used to sign license keys
//   DOWNLOAD_URL        (Text)    where players download the panel, e.g. https://check-chess.pages.dev/Check.html
//   FIREBASE_PROJECT_ID (Text)    your Firebase project id (for Google sign-in on the website), e.g. check-chess
//   SITE_URL            (Text)    optional; website URL for billing portal return_url, e.g. https://check-chess.pages.dev
//   CHECK_PRODUCT_ID    (Text)    optional; the Stripe product that unlocks Check (default below)
//
// Addresses this Worker answers:
//   /activate?session_id=...  Stripe sends buyers here after checkout; shows their license key
//   /check   (POST {key})     the panel asks: is this key's subscription active or in trial?
//   /portal?key=...           sends the player to Stripe's page to cancel or update their card
//   /account (POST {idToken, session_id?})  the website asks: what is this signed-in Google account's subscription?
//                             With session_id (right after checkout) it also links the new Stripe customer to the account.
//   /portal  (POST {idToken}) same as /portal above, for a signed-in account; answers {url}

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
      if (url.pathname === "/reset-device" && req.method === "POST") return await resetDevice(req, env);
      if (url.pathname === "/app-link" && req.method === "POST") return await appLink(req, env);
      if (url.pathname === "/app-claim" && req.method === "POST") return await appClaim(req, env);
      if (url.pathname === "/account" && req.method === "POST") return await account(req, env);
      if (url.pathname === "/portal" && req.method === "POST") return await portalForAccount(req, env);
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
function escStripeQuery(s) { return String(s || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'"); }
function matchesProduct(sub, product) {
  const items = (sub && sub.items && sub.items.data) || [];
  if (!items.length) return true;
  return items.some((it) => {
    const p = it && it.price && it.price.product;
    return (typeof p === "string" ? p : p && p.id) === product;
  });
}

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
async function makeAppToken(customer, device, env) {
  const devTag = (await keyHash(device)).slice(0, 12);
  const sig = await sign("appg:" + customer + ":" + device, env.LICENSE_SECRET);
  return "CHKG-" + customer.replace(/^cus_/, "") + "-" + devTag + "-" + sig;
}
async function readAppToken(token, device, env) {
  const m = /^CHKG-([A-Za-z0-9]+)-([a-f0-9]{12})-([A-Za-z0-9_-]{24})$/.exec(String(token || "").trim());
  if (!m || !DEVICE_RE.test(String(device || ""))) return null;
  const customer = "cus_" + m[1];
  const devTag = (await keyHash(device)).slice(0, 12);
  if (devTag !== m[2]) return null;
  return (await sign("appg:" + customer + ":" + device, env.LICENSE_SECRET)) === m[3] ? customer : null;
}

// ---- Subscription lookup with product check & pagination ----
async function subStatus(customer, env) {
  const product = env.CHECK_PRODUCT_ID || CHECK_PRODUCT_ID;
  const subs = [];
  let startingAfter = "";
  for (let pageNo = 0; pageNo < 10; pageNo++) {
    const qs = "subscriptions?customer=" + encodeURIComponent(customer) + "&status=all&limit=100" + (startingAfter ? "&starting_after=" + encodeURIComponent(startingAfter) : "");
    const res = await stripe(env, qs);
    if (!res.ok) return { error: true, status: res.status };
    const batch = (res.data && res.data.data) || [];
    subs.push(...batch);
    if (!res.data.has_more || !batch.length) break;
    startingAfter = batch[batch.length - 1].id;
  }
  const list = subs.filter((s) => matchesProduct(s, product));
  const live = list.find((s) => s.status === "active" || s.status === "trialing");
  return {
    error: false,
    ok: !!live,
    status: live ? live.status : (list[0] ? list[0].status : "none"),
    trial_end: live && live.status === "trialing" ? live.trial_end : null,
  };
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

// ---- One-time key redemption (Cloudflare KV CHECK_REDEMPTIONS) ----
// The first device that successfully checks a key is recorded. Later checks from another device are rejected.
// Only a SHA-256 hash of the key is stored, never the key itself.
const DEVICE_RE = /^[A-Za-z0-9_-]{16,80}$/;
async function keyHash(key) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(key).trim()));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function readRecord(raw) {
  if (!raw) return null;
  try { const o = JSON.parse(raw); return o && typeof o.device === "string" ? o : null; } catch (e) { return null; }
}
// Returns "ok", "already_redeemed", or "unavailable".
async function bindDevice(env, key, device) {
  if (!env.CHECK_REDEMPTIONS) return "unavailable";
  const id = "k:" + (await keyHash(key));
  const existing = readRecord(await env.CHECK_REDEMPTIONS.get(id));
  if (existing) return existing.device === device ? "ok" : "already_redeemed";
  const nonce = crypto.randomUUID();
  await env.CHECK_REDEMPTIONS.put(id, JSON.stringify({ device, nonce, at: Date.now() }));
  // KV has no compare-and-swap. Read back: if two first redemptions raced, only the write that remains wins.
  const stored = readRecord(await env.CHECK_REDEMPTIONS.get(id));
  if (!stored) return "unavailable";
  if (stored.device === device) return "ok";
  return "already_redeemed";
}

// ---- /check: called by the panel ----
async function check(req, env) {
  const body = await req.json().catch(() => ({}));
  const device = body && typeof body.device === "string" ? body.device.trim() : "";
  if (body && typeof body === "object" && typeof body.appToken === "string" && body.appToken.trim()) {
    const appCust = await readAppToken(body.appToken, device, env);
    if (!appCust) return json({ ok: false, status: "invalid_key" });
    const st = await subStatus(appCust, env);
    if (st.error) return json({ error: "stripe_unavailable" }, 502);
    return json({ ok: st.ok, status: st.status, trial_end: st.trial_end });
  }
  const key = body && typeof body === "object" ? body.key : null;
  const customer = await readKey(key, env);
  if (!customer) return json({ ok: false, status: "invalid_key" });
  const st = await subStatus(customer, env);
  if (st.error) return json({ error: "stripe_unavailable" }, 502);
  // Older downloaded panels do not send a device id. Let those checks through without binding,
  // so people who already activated are not locked out before they update.
  if (st.ok && DEVICE_RE.test(device)) {
    const bound = await bindDevice(env, key, device);
    if (bound === "unavailable") return json({ error: "redemption_unavailable" }, 502);
    if (bound === "already_redeemed") return json({ ok: false, status: "already_redeemed" }, 403);
  }
  return json({ ok: st.ok, status: st.status, trial_end: st.trial_end });
}

// ---- /reset-device: signed-in subscriber moves the key binding to this browser ----
async function resetDevice(req, env) {
  const body = await req.json().catch(() => ({}));
  const u = await verifyIdToken(body && body.idToken, env);
  if (!u) return json({ error: "signed_out" }, 401);
  const device = body && typeof body.device === "string" ? body.device.trim() : "";
  if (!DEVICE_RE.test(device)) return json({ error: "bad_device" }, 400);
  const found = await customerFor(u, env);
  if (found.error) return json({ error: "stripe_unavailable" }, 502);
  if (!found.customer) return json({ error: "no_customer" }, 404);
  const st = await subStatus(found.customer, env);
  if (st.error) return json({ error: "stripe_unavailable" }, 502);
  if (!st.ok) return json({ ok: false, status: st.status }, 403);
  if (!env.CHECK_REDEMPTIONS) return json({ error: "redemption_unavailable" }, 502);
  const key = await makeKey(found.customer, env);
  const id = "k:" + (await keyHash(key));
  await env.CHECK_REDEMPTIONS.put(id, JSON.stringify({ device, nonce: crypto.randomUUID(), at: Date.now(), reset: true }));
  return json({ ok: true });
}

// ---- Desktop app browser-handoff Google sign-in (/app-link & /app-claim) ----
const NONCE_RE = /^[A-Za-z0-9_-]{24,96}$/;
const APP_LINK_TTL_SEC = 600;
const RL = new Map();
function rateLimited(req, bucket, limit, windowMs = 60000) {
  const ip = (req.headers.get("CF-Connecting-IP") || req.headers.get("X-Forwarded-For") || "local").split(",")[0].trim();
  const k = bucket + ":" + ip;
  const now = Date.now();
  let rec = RL.get(k);
  if (!rec || now - rec.t > windowMs) rec = { t: now, n: 0 };
  rec.n++;
  RL.set(k, rec);
  if (RL.size > 5000) {
    for (const [rk, rv] of RL) if (now - rv.t > windowMs) RL.delete(rk);
  }
  return rec.n > limit;
}

async function appLink(req, env) {
  if (rateLimited(req, "app-link", 20)) return json({ ok: false, error: "rate_limited" }, 429);
  const body = await req.json().catch(() => ({}));
  const nonce = body && typeof body.nonce === "string" ? body.nonce.trim() : "";
  if (!NONCE_RE.test(nonce)) return json({ ok: false, error: "bad_nonce" }, 400);
  const u = await verifyIdToken(body && body.idToken, env);
  if (!u) return json({ ok: false, status: "signed_out" }, 401);
  const found = await customerFor(u, env);
  if (found.error) return json({ error: "stripe_unavailable" }, 502);
  if (!found.customer) return json({ ok: false, status: "none", email: u.email || "" });
  const st = await subStatus(found.customer, env);
  if (st.error) return json({ error: "stripe_unavailable" }, 502);
  if (!st.ok) return json({ ok: false, status: st.status, email: u.email || "" });
  if (!env.CHECK_REDEMPTIONS) return json({ error: "redemption_unavailable" }, 502);
  const h = await keyHash(nonce);
  const used = await env.CHECK_REDEMPTIONS.get("app-used:" + h);
  if (used) return json({ ok: false, status: "used" }, 410);
  const rec = {
    customer: found.customer,
    status: st.status,
    trial_end: st.trial_end,
    email: u.email || "",
    name: u.name || "",
    picture: u.picture || "",
    uid: u.uid || "",
    exp: Date.now() + APP_LINK_TTL_SEC * 1000,
  };
  await env.CHECK_REDEMPTIONS.put("app-link:" + h, JSON.stringify(rec), { expirationTtl: APP_LINK_TTL_SEC });
  return json({ ok: true, status: st.status, trial_end: st.trial_end, email: u.email || "" });
}

async function appClaim(req, env) {
  if (rateLimited(req, "app-claim", 60)) return json({ ok: false, status: "rate_limited" }, 429);
  const body = await req.json().catch(() => ({}));
  const nonce = body && typeof body.nonce === "string" ? body.nonce.trim() : "";
  if (!NONCE_RE.test(nonce)) return json({ ok: false, status: "bad_nonce" }, 400);
  const rawDev = body && (typeof body.deviceId === "string" ? body.deviceId : typeof body.device === "string" ? body.device : "");
  const device = rawDev.trim();
  if (!DEVICE_RE.test(device)) return json({ ok: false, status: "bad_device" }, 400);
  if (!env.CHECK_REDEMPTIONS) return json({ error: "redemption_unavailable" }, 502);
  const h = await keyHash(nonce);
  const linkKey = "app-link:" + h;
  const usedKey = "app-used:" + h;
  const raw = await env.CHECK_REDEMPTIONS.get(linkKey);
  if (!raw) {
    const used = await env.CHECK_REDEMPTIONS.get(usedKey);
    if (used) return json({ ok: false, status: "used" }, 410);
    return json({ ok: false, status: "pending" });
  }
  await env.CHECK_REDEMPTIONS.delete(linkKey);
  await env.CHECK_REDEMPTIONS.put(usedKey, "1", { expirationTtl: APP_LINK_TTL_SEC });
  let rec = null;
  try { rec = JSON.parse(raw); } catch (e) { rec = null; }
  if (!rec || !rec.customer) return json({ ok: false, status: "expired" }, 410);
  if (typeof rec.exp === "number" && Date.now() > rec.exp) return json({ ok: false, status: "expired" }, 410);
  const appToken = await makeAppToken(rec.customer, device, env);
  return json({
    ok: true,
    status: rec.status || "active",
    trial_end: rec.trial_end || null,
    email: rec.email || "",
    name: rec.name || "",
    picture: rec.picture || "",
    appToken,
  });
}

// ---- /portal: manage or cancel the subscription ----
async function portal(url, env) {
  const customer = await readKey(url.searchParams.get("key"), env);
  if (!customer) return page("Key not recognized", "<p>Check that you copied the whole license key.</p>", 400);
  const res = await stripe(env, "billing_portal/sessions", { customer, return_url: env.SITE_URL || env.DOWNLOAD_URL || "https://stripe.com" });
  if (!res.ok || !res.data || !res.data.url) return page("Something went wrong", "<p>The subscription page isn't available right now. Try again later.</p>", 502);
  return Response.redirect(res.data.url, 303);
}

// ---- Google sign-in: verify a Firebase ID token (signed by Google) ----
let JWKS = null, JWKS_AT = 0;
const b64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
async function getJwks(force = false) {
  const now = Date.now();
  if (!JWKS || now - JWKS_AT > 3600e3 || (force && now - JWKS_AT > 60e3)) {
    const r = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
    if (!r.ok) return JWKS || [];
    const j = await r.json();
    if (j && Array.isArray(j.keys)) {
      JWKS = j.keys;
      JWKS_AT = now;
    }
  }
  return JWKS || [];
}
async function verifyIdToken(token, env) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || !env.FIREBASE_PROJECT_ID) return null;
  let head, claims, sig;
  try {
    head = JSON.parse(new TextDecoder().decode(b64u(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(b64u(parts[1])));
    sig = b64u(parts[2]);
  } catch (e) {
    return null;
  }
  if (!head || head.alg !== "RS256" || typeof head.kid !== "string" || !claims) return null;
  let keys = await getJwks(false);
  let jwk = keys.find((k) => k.kid === head.kid);
  if (!jwk) {
    keys = await getJwks(true);
    jwk = keys.find((k) => k.kid === head.kid);
  }
  if (!jwk) return null;
  let ok = false;
  try {
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig, new TextEncoder().encode(parts[0] + "." + parts[1]));
  } catch (e) {
    return null;
  }
  const now = Math.floor(Date.now() / 1000), pid = env.FIREBASE_PROJECT_ID;
  if (!ok || claims.aud !== pid || claims.iss !== "https://securetoken.google.com/" + pid || typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 128 || claims.exp < now || claims.iat > now + 300) return null;
  const picture = typeof claims.picture === "string" && claims.picture.startsWith("https://") ? claims.picture : "";
  return { uid: claims.sub, email: typeof claims.email === "string" ? claims.email : "", emailVerified: !!claims.email_verified, name: typeof claims.name === "string" ? claims.name : "", picture };
}

async function customerFor(u, env) {
  const q = (s) => stripe(env, "customers/search?query=" + encodeURIComponent(s) + "&limit=10");
  const byUid = await q(`metadata['firebase_uid']:'${escStripeQuery(u.uid)}'`);
  if (!byUid.ok) return { error: true, customer: null };
  if (byUid.data && byUid.data.data && byUid.data.data.length) return { error: false, customer: byUid.data.data[0].id };
  if (u.email && u.emailVerified) {
    const byEmail = await q(`email:'${escStripeQuery(u.email)}'`);
    if (!byEmail.ok) return { error: true, customer: null };
    const list = (byEmail.data && byEmail.data.data) || [];
    const match = list.find((c) => !c.metadata || !c.metadata.firebase_uid || c.metadata.firebase_uid === u.uid);
    if (match) {
      if (!match.metadata || match.metadata.firebase_uid !== u.uid) {
        await stripe(env, "customers/" + encodeURIComponent(match.id), { "metadata[firebase_uid]": u.uid });
      }
      return { error: false, customer: match.id };
    }
  }
  return { error: false, customer: null };
}

// ---- /account: the website, for a signed-in Google account ----
async function account(req, env) {
  const body = await req.json().catch(() => ({}));
  const u = await verifyIdToken(body && body.idToken, env);
  if (!u) return json({ ok: false, status: "signed_out" }, 401);
  let linkedCustomer = null;
  const sid = String((body && body.session_id) || "");
  if (/^cs_[A-Za-z0-9_]+$/.test(sid)) {
    const res = await stripe(env, "checkout/sessions/" + encodeURIComponent(sid) + "?expand[]=line_items");
    if (res.ok && res.data) {
      const s = res.data;
      const cid = customerId(s.customer);
      const product = env.CHECK_PRODUCT_ID || CHECK_PRODUCT_ID;
      const items = (s.line_items && s.line_items.data) || [];
      const rightProduct = !items.length || items.some((li) => li.price && (typeof li.price.product === "string" ? li.price.product : li.price.product && li.price.product.id) === product);
      if (cid && s.status === "complete" && (!s.mode || s.mode === "subscription") && rightProduct && s.client_reference_id === u.uid) {
        linkedCustomer = cid;
        await stripe(env, "customers/" + encodeURIComponent(cid), { "metadata[firebase_uid]": u.uid });
      }
    }
  }
  let customer = linkedCustomer;
  if (!customer) {
    const found = await customerFor(u, env);
    if (found.error) return json({ error: "stripe_unavailable" }, 502);
    customer = found.customer;
  }
  if (!customer) return json({ ok: false, status: "none", email: u.email });
  const st = await subStatus(customer, env);
  if (st.error) return json({ error: "stripe_unavailable" }, 502);
  const out = { ok: st.ok, status: st.status, trial_end: st.trial_end, email: u.email };
  if (st.ok) out.key = await makeKey(customer, env);
  return json(out);
}

async function portalForAccount(req, env) {
  const body = await req.json().catch(() => ({}));
  const u = await verifyIdToken(body && body.idToken, env);
  if (!u) return json({ error: "signed_out" }, 401);
  const found = await customerFor(u, env);
  if (found.error) return json({ error: "stripe_unavailable" }, 502);
  if (!found.customer) return json({ error: "no_customer" }, 404);
  const res = await stripe(env, "billing_portal/sessions", { customer: found.customer, return_url: env.SITE_URL || env.DOWNLOAD_URL || "https://stripe.com" });
  if (!res.ok || !res.data || !res.data.url) return json({ error: "stripe_unavailable" }, 502);
  return json({ url: res.data.url });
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
.btn{display:inline-block;background:#f0a830;color:#0e0e0f;font:700 16px/1 system-ui,sans-serif;padding:14px 22px;border:0;text-decoration:none;cursor:pointer}
.small{color:#a8a49c;font-size:14px;margin-top:20px}</style></head><body><main><h1>${esc(title)}</h1>${body}</main></body></html>`, {
    status, headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
