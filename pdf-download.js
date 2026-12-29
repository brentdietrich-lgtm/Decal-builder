"use strict";

// Paid PDF-download option for the Custom Decal Builder.
// Pending PDFs are held on the local filesystem. On Render's free plan that
// filesystem is ephemeral, so a restart, redeploy, or spin-down loses them.
// Brent always receives the PDF by email before checkout, which is the fallback.

var fs = require("fs");
var os = require("os");
var path = require("path");
var crypto = require("crypto");

var PDF_PRICE = 10;
var DEFAULT_TTL_HOURS = 72;
var TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
var REF_RE = /^LMS-[0-9]{8}-[A-Z0-9]{4}$/;
var MAX_WEBHOOK_BODY = 2 * 1024 * 1024;
var DEFAULT_PUBLIC_URL = "https://lms-decal-builder.onrender.com";
var SHOP_DOMAINS = ["little-metal-ships.myshopify.com", "littlemetalspaceships.com", "www.littlemetalspaceships.com"];

function pdfVariantId() {
  var id = String(process.env.SHOPIFY_VARIANT_PDF || "51431194951855").trim();
  return /^[0-9]{6,20}$/.test(id) ? id : null;
}

function webhookSecret(opts) {
  var s = opts && opts.webhookSecret != null ? opts.webhookSecret : process.env.SHOPIFY_WEBHOOK_SECRET;
  s = String(s || "").trim();
  return s ? s : null;
}

function automaticReleaseOn(opts) {
  return !!webhookSecret(opts);
}

function storeDir(opts) {
  return (opts && opts.pdfStoreDir) || process.env.PDF_STORE_DIR || path.join(os.tmpdir(), "lms-pdf-downloads");
}

function ttlMs() {
  var h = Number(process.env.PDF_DOWNLOAD_TTL_HOURS);
  if (!isFinite(h) || h <= 0 || h > 24 * 30) h = DEFAULT_TTL_HOURS;
  return h * 60 * 60 * 1000;
}

function publicBase(opts) {
  var base = (opts && opts.publicUrl) || process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL || DEFAULT_PUBLIC_URL;
  return String(base).replace(/\/+$/, "");
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

function metaPath(dir, token) { return path.join(dir, token + ".json"); }
function pdfPath(dir, token) { return path.join(dir, token + ".pdf"); }

function writeMeta(dir, meta) {
  var tmp = metaPath(dir, meta.token) + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(meta), { mode: 0o600 });
  fs.renameSync(tmp, metaPath(dir, meta.token));
}

function readMeta(dir, token) {
  if (!TOKEN_RE.test(String(token || ""))) return null;
  try {
    var meta = JSON.parse(fs.readFileSync(metaPath(dir, token), "utf8"));
    return meta && meta.token === token ? meta : null;
  } catch (err) {
    return null;
  }
}

function removeEntry(dir, token) {
  [metaPath(dir, token), pdfPath(dir, token)].forEach(function (f) {
    try { fs.unlinkSync(f); } catch (err) { /* already gone */ }
  });
}

function sweep(dir, now) {
  var names;
  try { names = fs.readdirSync(dir); } catch (err) { return; }
  names.forEach(function (name) {
    var m = /^([A-Za-z0-9_-]{43})\.json$/.exec(name);
    if (!m) return;
    var meta = readMeta(dir, m[1]);
    if (!meta || !(meta.expiresAt > now)) removeEntry(dir, m[1]);
  });
}

// Store a pending PDF. Returns the token, or null if it could not be stored.
function storePending(opts, input, orderRef) {
  var dir = storeDir(opts);
  try {
    ensureDir(dir);
    var now = Date.now();
    sweep(dir, now);
    var token = crypto.randomBytes(32).toString("base64url");
    fs.writeFileSync(pdfPath(dir, token), input.pdfBuffer, { mode: 0o600 });
    writeMeta(dir, {
      token: token,
      orderRef: orderRef,
      customerEmail: input.customerEmail,
      createdAt: now,
      expiresAt: now + ttlMs(),
      released: false,
      releasedAt: null,
      shopifyOrder: null
    });
    return token;
  } catch (err) {
    console.error("Could not store pending PDF");
    return null;
  }
}

function findByRef(dir, orderRef) {
  var names;
  try { names = fs.readdirSync(dir); } catch (err) { return null; }
  for (var i = 0; i < names.length; i++) {
    var m = /^([A-Za-z0-9_-]{43})\.json$/.exec(names[i]);
    if (!m) continue;
    var meta = readMeta(dir, m[1]);
    if (meta && meta.orderRef === orderRef) return meta;
  }
  return null;
}

function verifyHmac(rawBody, header, secret) {
  if (!header || typeof header !== "string") return false;
  var expected = crypto.createHmac("sha256", secret).update(rawBody).digest();
  var given;
  try { given = Buffer.from(header.trim(), "base64"); } catch (err) { return false; }
  if (given.length !== expected.length) return false;
  return crypto.timingSafeEqual(given, expected);
}

function orderRefFromPayload(order) {
  var attrs = Array.isArray(order.note_attributes) ? order.note_attributes : [];
  for (var i = 0; i < attrs.length; i++) {
    var a = attrs[i] || {};
    if (String(a.name || "") === "Decal_Order_Ref") {
      var v = String(a.value || "").trim();
      if (REF_RE.test(v)) return v;
    }
  }
  var note = String(order.note || "");
  var m = /PDF Download Order (LMS-[0-9]{8}-[A-Z0-9]{4})\b/.exec(note);
  return m ? m[1] : null;
}

function includesPdfProduct(order) {
  var want = pdfVariantId();
  if (!want) return false;
  var items = Array.isArray(order.line_items) ? order.line_items : [];
  return items.some(function (li) {
    return li && String(li.variant_id || "") === want && Number(li.quantity) >= 1;
  });
}

function isPaid(order) {
  if (String(order.financial_status || "").toLowerCase() !== "paid") return false;
  if (order.cancelled_at) return false;
  return true;
}

// Returns { status, result } for logging/testing. Never releases unless every check passes.
function processPaidWebhook(opts, headers, rawBody) {
  var secret = webhookSecret(opts);
  if (!secret) return { status: 503, result: "automatic-release-off" };
  if (!verifyHmac(rawBody, headers["x-shopify-hmac-sha256"], secret)) return { status: 401, result: "bad-hmac" };
  var topic = String(headers["x-shopify-topic"] || "");
  if (topic !== "orders/paid") return { status: 200, result: "ignored-topic" };
  var shop = String(headers["x-shopify-shop-domain"] || "").toLowerCase();
  if (shop && SHOP_DOMAINS.indexOf(shop) < 0) return { status: 200, result: "ignored-shop" };
  var order;
  try { order = JSON.parse(rawBody.toString("utf8")); } catch (err) { return { status: 400, result: "bad-json" }; }
  if (!order || typeof order !== "object") return { status: 400, result: "bad-json" };
  if (!isPaid(order)) return { status: 200, result: "not-paid" };
  if (!includesPdfProduct(order)) return { status: 200, result: "no-pdf-product" };
  var ref = orderRefFromPayload(order);
  if (!ref) return { status: 200, result: "no-reference" };
  var dir = storeDir(opts);
  var meta = findByRef(dir, ref);
  if (!meta) return { status: 200, result: "unknown-reference" };
  if (!(meta.expiresAt > Date.now())) { removeEntry(dir, meta.token); return { status: 200, result: "expired" }; }
  if (!meta.released) {
    meta.released = true;
    meta.releasedAt = Date.now();
    meta.shopifyOrder = order.name ? String(order.name).slice(0, 40) : null;
    try { writeMeta(dir, meta); } catch (err) { return { status: 500, result: "store-failed" }; }
  }
  console.log("PDF download released for " + ref);
  return { status: 200, result: "released" };
}

function escapeHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

function safeCheckout(url) {
  return typeof url === "string" && /^https:\/\/(www\.)?littlemetalspaceships\.com\/cart\/[0-9]+:1\?/.test(url) ? url : null;
}

function pageShell(title, body, script) {
  return "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
    "<meta name=\"robots\" content=\"noindex, nofollow\"><meta name=\"referrer\" content=\"no-referrer\"><title>" + escapeHtml(title) + "</title>" +
    "<style>body{margin:0;background:#0c1014;color:#e7eef4;font-family:\"Avenir Next\",\"Segoe UI\",Helvetica,sans-serif;font-size:16px;line-height:1.5}" +
    "main{max-width:520px;margin:8vh auto;padding:24px;background:#172028;border:1px solid rgba(224,170,106,.5);border-radius:14px}" +
    "h1{font-size:22px;margin:0 0 12px;color:#f3d7b0}p{margin:0 0 12px}.ref{color:#93a4b3;font-size:14px}" +
    "a.btn,button.btn{display:inline-block;margin:6px 8px 6px 0;padding:10px 16px;border-radius:10px;border:1px solid #e0aa6a;background:#e0aa6a;color:#1a120a;font-weight:700;text-decoration:none;cursor:pointer;font-size:15px}" +
    "a.secondary{background:transparent;color:#f3d7b0}.ok{color:#9dcf86}</style></head><body><main>" + body + "</main>" + (script || "") + "</body></html>";
}

function sendHtml(res, status, html) {
  var buf = Buffer.from(html);
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Length": buf.length,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow"
  });
  res.end(buf);
}

function sendJson(res, status, obj) {
  var body = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": body.length, "Cache-Control": "no-store" });
  res.end(body);
}

function gonePage(res) {
  sendHtml(res, 404, pageShell("PDF download", "<h1>PDF download</h1><p>This download link is not available or has expired. If you paid, reply to your Shopify order confirmation and Brent will email your PDF.</p><p><a class=\"btn secondary\" href=\"/\">Back to the builder</a></p>"));
}

function stateOf(opts, token) {
  var dir = storeDir(opts);
  var meta = readMeta(dir, token);
  if (!meta) return { state: "missing" };
  if (!(meta.expiresAt > Date.now())) { removeEntry(dir, token); return { state: "missing" }; }
  var hasFile = fs.existsSync(pdfPath(dir, token));
  if (!automaticReleaseOn(opts)) return { state: "manual", meta: meta };
  if (meta.released && hasFile) return { state: "ready", meta: meta };
  if (meta.released && !hasFile) return { state: "lost", meta: meta };
  return { state: "waiting", meta: meta };
}

function downloadPage(req, res, opts, token, query) {
  var s = stateOf(opts, token);
  if (s.state === "missing") { gonePage(res); return; }
  var ref = escapeHtml(s.meta.orderRef);
  var checkout = safeCheckout(query.get("checkout"));
  if (checkout && pdfVariantId() && checkout.indexOf("/cart/" + pdfVariantId() + ":1?") < 0) checkout = null;
  var body = "<h1>PDF download</h1><p class=\"ref\">Order " + ref + "</p>";
  var script = "";
  if (s.state === "ready") {
    body += "<p class=\"ok\">Payment confirmed.</p><p><a class=\"btn\" target=\"_blank\" rel=\"noopener\" href=\"/download/" + token + "/file\">Download PDF</a></p>";
  } else if (s.state === "manual") {
    body += "<p>Your PDF will be emailed to you after payment.</p>";
    if (checkout) body += "<p><a class=\"btn\" target=\"_blank\" rel=\"noopener\" href=\"" + escapeHtml(checkout) + "\">Pay $10.00</a></p>";
  } else if (s.state === "lost") {
    body += "<p>Payment confirmed, but the file is no longer on the server. Brent has a copy and will email it to you.</p>";
  } else {
    body += "<p id=\"dl-status\">Waiting for payment confirmation…</p>";
    if (checkout) body += "<p><a class=\"btn\" id=\"pay\" target=\"_blank\" rel=\"noopener\" href=\"" + escapeHtml(checkout) + "\">Pay $10.00</a></p>";
    body += "<p class=\"ref\">Keep this page open, or return to it after checkout.</p>";
    script = "<script>(function(){var t=" + JSON.stringify(token) + ";function poll(){fetch('/download/'+t+'/status',{cache:'no-store'}).then(function(r){return r.json()}).then(function(d){if(d.state==='ready'||d.state==='lost'||d.state==='missing'){location.reload();return}setTimeout(poll,5000)}).catch(function(){setTimeout(poll,8000)})}setTimeout(poll,4000)})();<\/script>";
  }
  sendHtml(res, 200, pageShell("PDF download " + s.meta.orderRef, body, script));
}

function downloadStatus(res, opts, token) {
  var s = stateOf(opts, token);
  sendJson(res, 200, { state: s.state });
}

function downloadFile(res, opts, token) {
  var s = stateOf(opts, token);
  if (s.state !== "ready") {
    sendJson(res, s.state === "missing" ? 404 : 403, { ok: false, state: s.state, error: "This PDF is not available for download." });
    return;
  }
  var file = pdfPath(storeDir(opts), token);
  var buf;
  try { buf = fs.readFileSync(file); } catch (err) {
    sendJson(res, 404, { ok: false, error: "This PDF is not available for download." });
    return;
  }
  res.writeHead(200, {
    "Content-Type": "application/pdf",
    "Content-Length": buf.length,
    "Content-Disposition": "attachment; filename=\"" + s.meta.orderRef + ".pdf\"",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer"
  });
  res.end(buf);
}

function readRaw(req, limit) {
  return new Promise(function (resolve, reject) {
    var chunks = [];
    var size = 0;
    var failed = false;
    req.on("data", function (chunk) {
      if (failed) return;
      size += chunk.length;
      if (size > limit) { failed = true; var e = new Error("too-large"); e.status = 413; reject(e); req.pause(); return; }
      chunks.push(chunk);
    });
    req.on("end", function () { if (!failed) resolve(Buffer.concat(chunks)); });
    req.on("error", function (err) { if (!failed) reject(err); });
  });
}

async function handleWebhook(req, res, opts) {
  var raw;
  try { raw = await readRaw(req, MAX_WEBHOOK_BODY); } catch (err) {
    sendJson(res, 413, { ok: false });
    req.destroy();
    return;
  }
  var out = processPaidWebhook(opts, req.headers, raw);
  if (out.result !== "released") console.log("Shopify webhook: " + out.result);
  res.writeHead(out.status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
  res.end(out.result === "released" ? "ok" : out.result);
}

// Returns true if the request was handled.
function route(req, res, opts) {
  var url = new URL(req.url || "/", "http://localhost");
  var p = url.pathname;
  if (p === "/api/shopify/orders-paid") {
    if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }); res.end("Method not allowed"); return true; }
    handleWebhook(req, res, opts).catch(function () { if (!res.headersSent) sendJson(res, 500, { ok: false }); });
    return true;
  }
  var m = /^\/download\/([^\/]+)(\/file|\/status)?$/.exec(p);
  if (!m) return false;
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405, { Allow: "GET, HEAD" }); res.end("Method not allowed"); return true; }
  var token = m[1];
  if (!TOKEN_RE.test(token)) { if (m[2]) sendJson(res, 404, { ok: false, state: "missing" }); else gonePage(res); return true; }
  if (m[2] === "/file") downloadFile(res, opts, token);
  else if (m[2] === "/status") downloadStatus(res, opts, token);
  else downloadPage(req, res, opts, token, url.searchParams);
  return true;
}

function downloadUrl(opts, token, checkoutUrl) {
  var u = "/download/" + token;
  if (checkoutUrl) u += "?checkout=" + encodeURIComponent(checkoutUrl);
  return u;
}

module.exports = {
  route: route,
  storePending: storePending,
  automaticReleaseOn: automaticReleaseOn,
  downloadUrl: downloadUrl,
  publicBase: publicBase,
  pdfVariantId: pdfVariantId,
  processPaidWebhook: processPaidWebhook,
  PDF_PRICE: PDF_PRICE
};
