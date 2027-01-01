"use strict";

var http = require("http");
var https = require("https");
var fs = require("fs");
var path = require("path");
var pdfDownloads = require("./pdf-download");
var customOrders = require("./custom-order");

// Single switch for the paid PDF download option. Off: color printing only.
var PDF_DOWNLOAD_ENABLED = false;

function pdfFeatureEnabled(opts) {
  if (opts && typeof opts.pdfDownloadEnabled === "boolean") return opts.pdfDownloadEnabled;
  return PDF_DOWNLOAD_ENABLED;
}

// Single switch for customer logo uploads. Off: only built-in markings are used.
var LOGO_UPLOAD_ENABLED = false;

function logoUploadEnabled(opts) {
  if (opts && typeof opts.logoUploadEnabled === "boolean") return opts.logoUploadEnabled;
  return LOGO_UPLOAD_ENABLED;
}

var ROOT = __dirname;
var MAX_BODY = 12 * 1024 * 1024;
var MAX_PDF = 9 * 1024 * 1024;
var TO = "brentdietrich@me.com";
var SETUP = 0; // Builder orders have no file setup fee.

var MAX_SHEET_COUNT = 50;

var SHOPIFY_DEFAULTS = {
  domain: "littlemetalspaceships.com",
  quarter: "51274415145135",
  half: "51274415177903",
  full: "51274415210671",
};

var MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".pdf": "application/pdf",
  ".ico": "image/x-icon",
  ".map": "application/json"
};

function cleanText(value, max) {
  return String(value == null ? "" : value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
}

function oneLine(value, max) {
  return cleanText(value, max).replace(/[\r\n]+/g, " ");
}

function priceFromTier(tier) {
  var text = String(tier || "");
  if (/quarter/i.test(text)) return 10.95;
  if (/half/i.test(text)) return 19.95;
  if (/full/i.test(text)) return 29.95;
  return null;
}

function tierKey(tier) {
  var text = String(tier || "");
  if (/quarter/i.test(text)) return "quarter";
  if (/half/i.test(text)) return "half";
  if (/full/i.test(text)) return "full";
  return null;
}

function tierLabel(tier) {
  var key = tierKey(tier);
  return key === "quarter" ? "Quarter Sheet" : key === "half" ? "Half Sheet" : key === "full" ? "Full Sheet" : String(tier || "Sheet");
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function makeOrderRef() {
  var parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Vancouver", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  var get = function (t) { return (parts.filter(function (p) { return p.type === t; })[0] || {}).value || ""; };
  var alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  var suffix = "";
  for (var i = 0; i < 4; i++) suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  return "LMS-" + get("year") + get("month") + get("day") + "-" + suffix;
}

function shopifyConfig() {
  var domain = String(process.env.SHOPIFY_STORE_DOMAIN || SHOPIFY_DEFAULTS.domain).replace(/^https?:\/\//, "").replace(/\/.*$/, "").trim();
  var ids = {
    quarter: String(process.env.SHOPIFY_VARIANT_QUARTER || SHOPIFY_DEFAULTS.quarter).trim(),
    half: String(process.env.SHOPIFY_VARIANT_HALF || SHOPIFY_DEFAULTS.half).trim(),
    full: String(process.env.SHOPIFY_VARIANT_FULL || SHOPIFY_DEFAULTS.full).trim(),
  };
  var ok = /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain) && Object.keys(ids).every(function (k) { return /^[0-9]{6,20}$/.test(ids[k]); });
  return { domain: domain, ids: ids, ok: ok };
}

function shipSummary(order) {
  var bits = order.ships.map(function (ship) { return ship.name + " " + ship.registry; });
  if (order.imageCount) bits.push(order.imageCount + " custom image" + (order.imageCount === 1 ? "" : "s"));
  var text = bits.join(", ") || "no ships listed";
  if (text.length > 240) text = text.slice(0, 237).trim() + "...";
  return text;
}

function buildCheckoutUrl(input, orderRef, downloadPageUrl) {
  var cfg = shopifyConfig();
  if (!cfg.ok) return null;
  var pdf = input.fulfillment === "pdf";
  var pdfId = pdfDownloads.pdfVariantId();
  if (pdf && !pdfId) return null;
  var key = tierKey(input.order.tier);
  if (!key) return null;
  var count = pdf ? 1 : input.sheetCount;
  var note = pdf
    ? "PDF Download Order " + orderRef + " | PDF download $10.00 | " + tierLabel(input.order.tier) + " | " + shipSummary(input.order)
    : "Custom Decal Order " + orderRef + " | " + tierLabel(input.order.tier) + " x" + count + " | " + shipSummary(input.order);
  if (input.notes) {
    var extra = input.notes.replace(/\s+/g, " ").trim();
    if (extra.length > 300) extra = extra.slice(0, 297).trim() + "...";
    if (extra) note += " | Notes: " + extra;
  }
  var params = new URLSearchParams();
  params.set("checkout[email]", input.customerEmail);
  params.set("note", note);
  params.set("attributes[Decal_Order_Ref]", orderRef);
  if (pdf) {
    params.set("attributes[Decal_Fulfillment]", "PDF download");
    if (downloadPageUrl) params.set("attributes[Decal_Download_Page]", downloadPageUrl);
  }
  return "https://" + cfg.domain + "/cart/" + (pdf ? pdfId : cfg.ids[key]) + ":" + count + "?" + params.toString();
}

function money(n) {
  return "$" + n.toFixed(2);
}

function decodePdf(b64) {
  var text = String(b64 || "").replace(/^data:application\/pdf;base64,/i, "").replace(/\s+/g, "");
  if (!text || text.length > Math.ceil(MAX_PDF * 4 / 3) + 64) return null;
  var buf;
  try { buf = Buffer.from(text, "base64"); } catch (err) { return null; }
  if (!buf || buf.length < 80 || buf.length > MAX_PDF) return null;
  if (buf.slice(0, 5).toString("latin1") !== "%PDF-") return null;
  return { base64: buf.toString("base64"), buffer: buf };
}

function pdfInfo(buf) {
  var raw = buf.toString("latin1");
  var box = /\/MediaBox\s*\[\s*[0-9.]+\s+[0-9.]+\s+([0-9.]+)\s+([0-9.]+)\s*\]/.exec(raw);
  var pages = raw.split("/Type /Page").length - 1;
  var pagesNodes = raw.split("/Type /Pages").length - 1;
  return {
    pages: Math.max(0, pages - pagesNodes),
    w: box ? Number(box[1]) : null,
    h: box ? Number(box[2]) : null
  };
}

function validateOrder(body) {
  if (!body || typeof body !== "object") return { error: "The order was empty." };
  var fulfillment = body.fulfillment == null || body.fulfillment === "" ? "print" : String(body.fulfillment);
  if (fulfillment !== "print" && fulfillment !== "pdf") return { error: "Reload the page and submit your order again." };
  var name = oneLine(body.customerName, 80);
  var email = oneLine(body.customerEmail, 120);
  var notes = cleanText(body.notes, 2000);
  var sheetCount = 1;
  var rawCount = body.sheetCount != null ? body.sheetCount : (body.order && typeof body.order === "object" ? body.order.sheetCount : null);
  if (rawCount != null && rawCount !== "") {
    sheetCount = Number(rawCount);
    if (!Number.isInteger(sheetCount) || sheetCount < 1 || sheetCount > MAX_SHEET_COUNT) return { error: "The number of sheets must be a whole number from 1 to " + MAX_SHEET_COUNT + "." };
  }
  if (!name) return { error: "Add your name so Brent knows who the sheet is for." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Add an email address so Brent can reply." };
  var order = body.order;
  if (!order || typeof order !== "object") return { error: "The sheet details were missing." };
  var sheetLabel = oneLine(order.sheetLabel, 80);
  var dimensionsIn = oneLine(order.dimensionsIn, 80);
  var dimensionsMm = oneLine(order.dimensionsMm, 80);
  var tier = oneLine(order.tier, 60);
  if (!sheetLabel || !dimensionsIn || !dimensionsMm) return { error: "The sheet size was missing." };
  if (priceFromTier(tier) == null) return { error: "The sheet price could not be confirmed." };
  var ships = Array.isArray(order.ships) ? order.ships : null;
  if (!ships || ships.length > 40) return { error: "The ship list could not be read." };
  var cleanShips = [];
  for (var i = 0; i < ships.length; i++) {
    var ship = ships[i] || {};
    var scale = oneLine(ship.scale, 20);
    if (!/^1\/[0-9]{2,6}$/.test(scale) && !/^[0-9]{1,3}(\.[0-9])? mm$/.test(scale)) return { error: "A ship scale could not be read." };
    if (/^1\/[0-9]+$/.test(scale) && Number(scale.slice(2)) < 1400) return { error: "Scales larger than 1/1400 are not available." };
    cleanShips.push({
      name: oneLine(ship.name, 80) || "(unnamed)",
      registry: oneLine(ship.registry, 80) || "(no registry)",
      className: oneLine(ship.className, 80) || "Custom",
      scale: scale
    });
  }
  var era = oneLine(order.era, 40);
  var scaleLine = oneLine(order.scale, 40);
  if (cleanShips.length) {
    if (era !== "Original Series (TOS)" && era !== "Next Generation (TNG)" && era !== "Movie" && era !== "Klingon") return { error: "The era could not be read." };
    if (scaleLine !== "varies by ship" && !/^1\/[0-9]{2,6}$/.test(scaleLine) && !/^[0-9]{1,3}(\.[0-9])? mm$/.test(scaleLine)) return { error: "The scale could not be read." };
    if (/^1\/[0-9]+$/.test(scaleLine) && Number(scaleLine.slice(2)) < 1400) return { error: "Scales larger than 1/1400 are not available." };
  } else {
    era = "";
    scaleLine = "";
  }
  var names = Array.isArray(order.imageNames) ? order.imageNames.slice(0, 40).map(function (n) { return oneLine(n, 120); }).filter(Boolean) : [];
  var pdf = decodePdf(body.pdfBase64);
  if (!pdf) return { error: "The print file was missing or too large to send." };
  return {
    value: {
      fulfillment: fulfillment,
      sheetCount: sheetCount,
      customerName: name,
      customerEmail: email,
      notes: notes,
      pdfBase64: pdf.base64,
      pdfBuffer: pdf.buffer,
      order: {
        sheetLabel: sheetLabel,
        dimensionsIn: dimensionsIn,
        dimensionsMm: dimensionsMm,
        tier: tier,
        era: era,
        scale: scaleLine,
        ships: cleanShips,
        imageNames: names,
        imageCount: names.length,
        underbase: !!order.underbase
      }
    }
  };
}

function buildMessage(input, info) {
  var order = input.order;
  var print = priceFromTier(order.tier);
  var count = input.sheetCount || 1;
  var pdf = input.fulfillment === "pdf";
  var lines = [];
  if (pdf) {
    lines.push("PDF-DOWNLOAD ORDER - the customer chose to download the PDF for $10.00. Do not print or ship this unless they also order printing.");
    lines.push("Customer email: " + input.customerEmail);
    lines.push(input.automaticDelivery
      ? "Automatic release is on: the customer can download the PDF from the builder download page once Shopify confirms payment."
      : "Automatic release is off: after payment, email the attached PDF to the customer yourself.");
    lines.push("");
  }
  lines.push("Print-ready PDF attached. It has no watermark.");
  lines.push("Order reference: " + (input.orderRef || "(none)"));
  lines.push("Print at Actual size / 100%. Fit-to-page will change the decal size.");
  lines.push("");
  lines.push("Customer: " + input.customerName);
  lines.push("Email: " + input.customerEmail);
  if (input.notes) {
    lines.push("Notes:");
    lines.push(input.notes);
  }
  lines.push("");
  lines.push("Sheet size: " + order.sheetLabel);
  lines.push("Dimensions: " + order.dimensionsIn + " (" + order.dimensionsMm + ")");
  lines.push("Tier: " + order.tier);
  if (order.era) lines.push("Era: " + order.era);
  if (order.scale) lines.push("Scale: " + order.scale);
  if (order.ships.length) {
    lines.push("");
    lines.push("Ships:");
    order.ships.forEach(function (ship) {
      lines.push("- " + ship.name + ", " + ship.registry + ", " + ship.className + ", " + ship.scale);
    });
  }
  if (order.imageCount) {
    lines.push("");
    lines.push("Custom images: " + order.imageCount + " (" + order.imageNames.join(", ") + ")");
  }
  if (!order.ships.length && !order.imageCount) {
    lines.push("");
    lines.push("No ships were listed.");
  }
  lines.push("");
  lines.push("Estimated price:");
  if (pdf) {
    lines.push("Fulfillment: PDF download");
    lines.push("PDF download: " + money(pdfDownloads.PDF_PRICE) + " (flat, quantity 1, no printed sheets, no shipping)");
    lines.push("Estimated total: " + money(pdfDownloads.PDF_PRICE));
  } else {
    lines.push("Fulfillment: Color print");
    lines.push("Sheets: " + count);
    lines.push("Sheet price: " + money(print) + (count > 1 ? " × " + count + " = " + money(round2(print * count)) : ""));
    lines.push("Estimated total: " + money(round2(print * count + SETUP)) + " (before shipping, no setup fee)");
  }
  lines.push("The customer was sent to Shopify checkout for this amount. Match the Shopify order by the Decal_Order_Ref attribute.");
  if (info && info.pages) {
    lines.push("");
    lines.push("PDF pages: " + info.pages + (info.w ? ". Media box: " + info.w.toFixed(2) + " × " + info.h.toFixed(2) + " pt." : "."));
    lines.push(order.underbase ? "The file includes the white underbase page." : "The white underbase page was turned off.");
  }
  return lines.join("\n");
}

function buildEmail(input) {
  var info = pdfInfo(input.pdfBuffer);
  var print = priceFromTier(input.order.tier);
  var count = input.sheetCount || 1;
  var total = money(round2(print * count + SETUP));
  var ref = input.orderRef || "";
  var pdf = input.fulfillment === "pdf";
  return {
    from: process.env.ORDER_FROM_EMAIL || "Little Metal Spaceships <onboarding@resend.dev>",
    to: [TO],
    reply_to: input.customerEmail,
    subject: pdf
      ? "PDF DOWNLOAD order " + ref + " - " + input.customerEmail + " ($10.00)"
      : "Custom Decal Order " + ref + " - " + tierLabel(input.order.tier) + " (" + total + ")",
    text: buildMessage(input, info),
    attachments: [{ filename: (pdf ? "PDF-DOWNLOAD-" : "") + (ref || "LMS-decal-sheet") + ".pdf", content: input.pdfBase64 }]
  };
}

function postJson(url, headers, payload) {
  return new Promise(function (resolve, reject) {
    var body = Buffer.from(JSON.stringify(payload));
    var target = new URL(url);
    var lib = target.protocol === "http:" ? http : https;
    var req = lib.request({
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || undefined,
      path: target.pathname + target.search,
      method: "POST",
      headers: Object.assign({
        "Content-Type": "application/json",
        "Content-Length": body.length,
        "User-Agent": "lms-decal-order"
      }, headers)
    }, function (res) {
      var chunks = [];
      res.on("data", function (chunk) { chunks.push(chunk); });
      res.on("end", function () {
        resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") });
      });
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

function sendJson(res, status, obj) {
  var body = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function readBody(req, maxBytes) {
  var limit = maxBytes || MAX_BODY;
  return new Promise(function (resolve, reject) {
    var chunks = [];
    var size = 0;
    var failed = false;
    req.on("data", function (chunk) {
      if (failed) return;
      size += chunk.length;
      if (size > limit) {
        failed = true;
        var err = new Error("too-large");
        err.status = 413;
        reject(err);
        req.pause();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", function () { if (!failed) resolve(Buffer.concat(chunks)); });
    req.on("error", function (err) { if (!failed) reject(err); });
  });
}

function safeFile(urlPath) {
  var pathname = decodeURIComponent(urlPath.split("?")[0]);
  if (pathname === "/") pathname = "/index.html";
  else if (pathname === "/custom" || pathname === "/custom/") pathname = "/custom.html";
  if (pathname.indexOf("\0") >= 0) return null;
  var full = path.normalize(path.join(ROOT, pathname));
  if (full !== ROOT && full.indexOf(ROOT + path.sep) !== 0) return null;
  var base = path.basename(full);
  if (base === "server.js" || base === "pdf-download.js" || base === "custom-order.js") return null;
  return full;
}

function serveStatic(req, res, opts) {
  var full = safeFile(req.url || "/");
  if (!full) {
    res.writeHead(400);
    res.end("Bad path");
    return;
  }
  fs.stat(full, function (err, stat) {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    var type = MIME[path.extname(full).toLowerCase()] || "application/octet-stream";
    var base = path.basename(full);
    if (base === "index.html" && (!pdfFeatureEnabled(opts) || !logoUploadEnabled(opts))) {
      fs.readFile(full, "utf8", function (readErr, html) {
        if (readErr) {
          res.writeHead(500);
          res.end("Could not load the page");
          return;
        }
        if (!pdfFeatureEnabled(opts)) html = html.replace(/[ \t]*<!-- fulfillment:start -->[\s\S]*?<!-- fulfillment:end -->\n/g, "");
        if (!logoUploadEnabled(opts)) html = html.replace(/[ \t]*<!-- logo-upload:start -->[\s\S]*?<!-- logo-upload:end -->\n/g, "");
        var buf = Buffer.from(html);
        res.writeHead(200, {
          "Content-Type": type,
          "Content-Length": buf.length,
          "Cache-Control": "no-cache",
          "X-Content-Type-Options": "nosniff"
        });
        res.end(req.method === "HEAD" ? undefined : buf);
      });
      return;
    }
    res.writeHead(req.method === "HEAD" ? 200 : 200, {
      "Content-Type": type,
      "Content-Length": stat.size,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff"
    });
    if (req.method === "HEAD") { res.end(); return; }
    fs.createReadStream(full).pipe(res);
  });
}

function clientIp(req) {
  return req.socket && req.socket.remoteAddress || "unknown";
}

function createServer(options) {
  var opts = options || {};
  var hits = new Map();
  return http.createServer(function (req, res) {
    var urlPath = (req.url || "/").split("?")[0];
    if (req.method === "POST" && urlPath === "/api/submit-order") {
      handleOrder(req, res, opts, hits).catch(function () {
        if (!res.headersSent) sendJson(res, 500, { ok: false, error: "The order was not sent." });
      });
      return;
    }
    if (req.method === "POST" && urlPath === "/api/submit-custom-order") {
      handleCustomOrder(req, res, opts, hits).catch(function () {
        if (!res.headersSent) sendJson(res, 500, { ok: false, error: "The order was not sent." });
      });
      return;
    }
    if (!pdfFeatureEnabled(opts)) {
      var requested;
      try { requested = decodeURIComponent(new URL(req.url || "/", "http://localhost").pathname); }
      catch (err) { requested = urlPath; }
      if (requested === "/download" || requested.indexOf("/download/") === 0 || requested === "/api/shopify/orders-paid") {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
        res.end("Not found");
        return;
      }
    }
    if (pdfDownloads.route(req, res, opts)) return;
    if (req.method === "GET" || req.method === "HEAD") {
      serveStatic(req, res, opts);
      return;
    }
    res.writeHead(405, { Allow: "GET, HEAD, POST" });
    res.end("Method not allowed");
  });
}

function allowRate(hits, ip) {
  var now = Date.now();
  var recent = (hits.get(ip) || []).filter(function (t) { return now - t < 10 * 60 * 1000; });
  if (recent.length >= 8) {
    hits.set(ip, recent);
    return false;
  }
  recent.push(now);
  hits.set(ip, recent);
  return true;
}

async function handleOrder(req, res, opts, hits) {
  if (!allowRate(hits, clientIp(req))) {
    sendJson(res, 429, { ok: false, error: "Too many orders from this network. Wait a few minutes and try again." });
    return;
  }
  var raw;
  try {
    raw = await readBody(req);
  } catch (err) {
    var status = err && err.status === 413 ? 413 : 400;
    sendJson(res, status, { ok: false, error: status === 413 ? "That sheet is too large to send. Use fewer ships or decals." : "The order could not be read." });
    req.destroy();
    return;
  }
  var parsed;
  try { parsed = JSON.parse(raw.toString("utf8")); } catch (err) {
    sendJson(res, 400, { ok: false, error: "The order could not be read." });
    return;
  }
  if (!pdfFeatureEnabled(opts) && parsed && typeof parsed === "object") {
    var choices = [parsed.fulfillment, parsed.order && typeof parsed.order === "object" ? parsed.order.fulfillment : null];
    var unsupported = choices.some(function (c) { return c != null && c !== "" && c !== "print"; });
    if (unsupported) {
      sendJson(res, 400, { ok: false, error: "This order could not be submitted. Reload the page and try again. Nothing was sent and you have not been charged." });
      return;
    }
  }
  // Reject orders from an older page that still contains customer uploads.
  if (!logoUploadEnabled(opts) && parsed && parsed.order && typeof parsed.order === "object") {
    var old = parsed.order;
    if (Number(old.imageCount) > 0 || (Array.isArray(old.imageNames) && old.imageNames.length > 0)) {
      sendJson(res, 400, { ok: false, error: "This order could not be submitted. Reload the page and try again. Nothing was sent and you have not been charged." });
      return;
    }
  }
  var checked = validateOrder(parsed);
  if (checked.error) {
    sendJson(res, 400, { ok: false, error: checked.error });
    return;
  }
  var orderRef = makeOrderRef();
  checked.value.orderRef = orderRef;
  var isPdf = checked.value.fulfillment === "pdf";
  var pdfToken = null;
  var checkoutUrl;
  if (isPdf) {
    // Hold the PDF before emailing so the email can say whether automatic release will work.
    pdfToken = pdfDownloads.storePending(opts, checked.value, orderRef);
    checked.value.automaticDelivery = !!pdfToken && pdfDownloads.automaticReleaseOn(opts);
    var pendingPage = pdfToken ? pdfDownloads.publicBase(opts) + "/download/" + pdfToken : null;
    checkoutUrl = buildCheckoutUrl(checked.value, orderRef, pendingPage);
  } else {
    checkoutUrl = buildCheckoutUrl(checked.value, orderRef);
  }
  if (!checkoutUrl) {
    sendJson(res, 503, { ok: false, error: "Shopify checkout is not configured on the server yet. Nothing was sent and you have not been charged." });
    return;
  }
  var apiKey = opts.apiKey != null ? opts.apiKey : process.env.RESEND_API_KEY;
  if (!apiKey) {
    sendJson(res, 503, { ok: false, error: "Online ordering is not open yet because order email delivery (RESEND_API_KEY) is not configured on the server. Nothing was emailed and you have not been charged." });
    return;
  }
  var from = opts.from || process.env.ORDER_FROM_EMAIL || "Little Metal Spaceships <onboarding@resend.dev>";
  var mail = buildEmail(checked.value);
  mail.from = from;
  var mailUrl = opts.mailUrl || process.env.RESEND_API_URL || "https://api.resend.com/emails";
  try {
    var sent = await postJson(mailUrl, { Authorization: "Bearer " + apiKey }, mail);
    if (sent.status < 200 || sent.status >= 300) {
      console.error("Resend rejected the order", sent.status);
      sendJson(res, 502, { ok: false, error: "The mail service did not accept the order. Nothing was sent. Try again in a moment." });
      return;
    }
  } catch (err) {
    console.error("Resend request failed");
    sendJson(res, 502, { ok: false, error: "The mail service could not be reached. Nothing was sent. Try again in a moment." });
    return;
  }
  if (isPdf) {
    var token = pdfToken;
    sendJson(res, 200, {
      ok: true,
      orderRef: orderRef,
      fulfillment: "pdf",
      checkoutUrl: checkoutUrl,
      downloadUrl: token ? pdfDownloads.downloadUrl(opts, token, checkoutUrl) : null,
      automaticDelivery: !!token && pdfDownloads.automaticReleaseOn(opts),
      message: "PDF download order " + orderRef + " sent. Taking you to Shopify checkout…"
    });
    return;
  }
  sendJson(res, 200, {
    ok: true,
    orderRef: orderRef,
    checkoutUrl: checkoutUrl,
    message: "Order " + orderRef + " sent. Taking you to Shopify checkout…"
  });
}

async function handleCustomOrder(req, res, opts, hits) {
  if (!allowRate(hits, clientIp(req))) {
    sendJson(res, 429, { ok: false, error: "Too many orders from this network. Wait a few minutes and try again." });
    return;
  }
  var raw;
  try {
    raw = await readBody(req, customOrders.MAX_CUSTOM_BODY);
  } catch (err) {
    var status = err && err.status === 413 ? 413 : 400;
    sendJson(res, status, { ok: false, error: status === 413 ? "That order payload is too large to send. Reduce file sizes or remove extra images." : "The order could not be read." });
    req.destroy();
    return;
  }
  var parsed;
  try { parsed = JSON.parse(raw.toString("utf8")); } catch (err) {
    sendJson(res, 400, { ok: false, error: "The order could not be read." });
    return;
  }
  var checked = customOrders.validateCustomOrder(parsed, decodePdf);
  if (checked.error) {
    sendJson(res, 400, { ok: false, error: checked.error });
    return;
  }
  var orderRef = makeOrderRef();
  checked.value.orderRef = orderRef;
  var checkoutUrl = customOrders.buildCustomCheckoutUrl(checked.value, orderRef, opts.env);
  if (!checkoutUrl) {
    sendJson(res, 503, { ok: false, error: "Shopify checkout is not configured on the server yet. Nothing was sent and you have not been charged." });
    return;
  }
  var apiKey = opts.apiKey != null ? opts.apiKey : process.env.RESEND_API_KEY;
  if (!apiKey) {
    sendJson(res, 503, { ok: false, error: "Online ordering is not open yet because order email delivery (RESEND_API_KEY) is not configured on the server. Nothing was emailed and you have not been charged." });
    return;
  }
  var from = opts.from || process.env.ORDER_FROM_EMAIL || "Little Metal Spaceships <onboarding@resend.dev>";
  var mail = customOrders.buildCustomEmail(checked.value, {
    to: TO,
    pdfInfoFn: pdfInfo,
    maxAttachmentBytes: opts.maxAttachmentBytes
  });
  var omitted = mail.omittedAttachments || [];
  delete mail.omittedAttachments;
  mail.from = from;
  var mailUrl = opts.mailUrl || process.env.RESEND_API_URL || "https://api.resend.com/emails";
  try {
    var sent = await postJson(mailUrl, { Authorization: "Bearer " + apiKey }, mail);
    if (sent.status < 200 || sent.status >= 300) {
      console.error("Resend rejected the custom order", sent.status);
      sendJson(res, 502, { ok: false, error: "The mail service did not accept the order. Nothing was sent. Try again in a moment." });
      return;
    }
  } catch (err) {
    console.error("Resend request failed");
    sendJson(res, 502, { ok: false, error: "The mail service could not be reached. Nothing was sent. Try again in a moment." });
    return;
  }
  sendJson(res, 200, {
    ok: true,
    orderRef: orderRef,
    checkoutUrl: checkoutUrl,
    omittedAttachments: omitted,
    message: "Custom order " + orderRef + " sent. Taking you to Shopify checkout…"
  });
}

function listen(port) {
  var server = createServer();
  var host = "0.0.0.0";
  server.listen(port, host, function () {
    console.log("Decal sheet builder listening on http://" + host + ":" + port);
  });
  return server;
}

if (require.main === module) {
  var port = Number(process.env.PORT) || 8780;
  listen(port);
}

module.exports = {
  createServer: createServer,
  validateOrder: validateOrder,
  buildEmail: buildEmail,
  priceFromTier: priceFromTier,
  makeOrderRef: makeOrderRef,
  buildCheckoutUrl: buildCheckoutUrl,
  customShopifyConfig: customOrders.customShopifyConfig,
  buildCustomCheckoutUrl: customOrders.buildCustomCheckoutUrl,
  validateCustomOrder: function (body) { return customOrders.validateCustomOrder(body, decodePdf); },
  buildCustomEmail: function (input, opts) { return customOrders.buildCustomEmail(input, Object.assign({ to: TO, pdfInfoFn: pdfInfo }, opts || {})); },
  TO: TO
};
