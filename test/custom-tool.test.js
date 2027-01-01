"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var http = require("node:http");
var fs = require("node:fs");
var path = require("node:path");

var serverMod = require("../server");
var customUtils = require("../js/custom-utils");
require("../js/geometry");
require("../js/pack");

var LMSGeo = globalThis.LMSGeo;
var LMSPack = globalThis.LMSPack;

function makeMinimalPdfBase64() {
  var pdf = "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 288 432] >> endobj\n%%EOF\n";
  return Buffer.from(pdf, "latin1").toString("base64");
}

function makeMinimalPngBase64() {
  // Valid 1x1 transparent PNG
  return "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
}

function makeMinimalTtfBase64() {
  // Minimal valid TTF header bytes (0x00010000 + padding)
  var buf = Buffer.alloc(64, 0);
  buf[0] = 0x00; buf[1] = 0x01; buf[2] = 0x00; buf[3] = 0x00;
  return buf.toString("base64");
}

function request(port, method, urlPath, body) {
  return new Promise(function (resolve, reject) {
    var payload = body != null ? Buffer.from(typeof body === "string" ? body : JSON.stringify(body)) : null;
    var headers = {};
    if (payload) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = payload.length;
    }
    var req = http.request({ hostname: "127.0.0.1", port: port, path: urlPath, method: method, headers: headers }, function (res) {
      var chunks = [];
      res.on("data", function (c) { chunks.push(c); });
      res.on("end", function () {
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") });
      });
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test("SVG sanitizing strips scripts, event handlers, foreignObject, external refs, and keeps valid geometry", function () {
  var dirty = '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://evil.example/dtd">' +
    '<svg viewBox="0 0 100 50" onload="alert(1)">' +
    '<script>alert("xss")</script>' +
    '<foreignObject width="10" height="10"><body xmlns="http://www.w3.org/1999/xhtml"><img src="https://evil.example/x.png"/></body></foreignObject>' +
    '<defs><linearGradient id="g1"><stop offset="0%" stop-color="#fff"/></linearGradient></defs>' +
    '<style>@import url("https://evil.example/a.css"); .a { fill: url("https://evil.example/b.png"); }</style>' +
    '<a xlink:href="javascript:alert(2)"><rect x="2" y="2" width="96" height="46" fill="url(#g1)" onclick="steal()" stroke="#000" stroke-width="0.2"/></a>' +
    '<image href="https://evil.example/track.png" width="10" height="10"/>' +
    '</svg>';

  var res = customUtils.sanitizeSvg(dirty);
  assert.equal(res.ok, true);
  assert.doesNotMatch(res.svg, /<script/i);
  assert.doesNotMatch(res.svg, /<foreignObject/i);
  assert.doesNotMatch(res.svg, /onload=/i);
  assert.doesNotMatch(res.svg, /onclick=/i);
  assert.doesNotMatch(res.svg, /javascript:/i);
  assert.doesNotMatch(res.svg, /https:\/\/evil\.example/i);
  assert.doesNotMatch(res.svg, /@import/i);
  assert.doesNotMatch(res.svg, /<!DOCTYPE/i);
  assert.match(res.svg, /url\(#g1\)/);
  assert.match(res.svg, /<rect /);
  assert.equal(res.aspectRatio, 2);
  assert.ok(res.stripped.length >= 4);
});

test("SVG thin stroke analyzer detects strokes thinner than 0.15 mm", function () {
  var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M0 0 L100 100" stroke="#000" stroke-width="0.5"/></svg>';
  // At 20 mm wide over 100 viewBox units -> scale = 0.2 -> 0.5 * 0.2 = 0.10 mm (thin!)
  var thin = customUtils.analyzeSvgStrokes(svg, 20, 20, { x: 0, y: 0, w: 100, h: 100 });
  assert.equal(thin.minStrokeMm, 0.1);
  assert.equal(thin.thinCount, 1);
  assert.ok(thin.warning && /Very thin SVG stroke/.test(thin.warning));

  // At 50 mm wide -> scale = 0.5 -> 0.5 * 0.5 = 0.25 mm (ok!)
  var ok = customUtils.analyzeSvgStrokes(svg, 50, 50, { x: 0, y: 0, w: 100, h: 100 });
  assert.equal(ok.minStrokeMm, 0.25);
  assert.equal(ok.thinCount, 0);
  assert.equal(ok.warning, null);
});

test("PNG resolution analyzer flags low DPI and accepts 300+ DPI", function () {
  // 254 px at 25.4 mm (1 in) = 254 DPI -> warn
  var warn = customUtils.analyzePngResolution(254, 254, 25.4, 25.4);
  assert.equal(warn.effectiveDpi, 254);
  assert.equal(warn.level, "warn");
  assert.ok(warn.warning);

  // 100 px at 25.4 mm = 100 DPI -> low
  var low = customUtils.analyzePngResolution(100, 100, 25.4, 25.4);
  assert.equal(low.effectiveDpi, 100);
  assert.equal(low.level, "low");
  assert.ok(low.warning);

  // 600 px at 25.4 mm = 600 DPI -> ok
  var ok = customUtils.analyzePngResolution(600, 600, 25.4, 25.4);
  assert.equal(ok.effectiveDpi, 600);
  assert.equal(ok.level, "ok");
  assert.equal(ok.warning, null);
});

test("Size & aspect ratio math keeps proportions locked and clamps to sheet bounds", function () {
  var r1 = customUtils.resizeWithAspect({ aspectRatio: 2, changed: "width", value: 30, maxWidthMm: 100, maxHeightMm: 100 });
  assert.deepEqual(r1, { widthMm: 30, heightMm: 15 });

  var r2 = customUtils.resizeWithAspect({ aspectRatio: 2, changed: "height", value: 25, maxWidthMm: 100, maxHeightMm: 100 });
  assert.deepEqual(r2, { widthMm: 50, heightMm: 25 });

  // Clamp when derived dimension would exceed maxWidthMm
  var r3 = customUtils.resizeWithAspect({ aspectRatio: 4, changed: "height", value: 40, maxWidthMm: 80, maxHeightMm: 100 });
  assert.deepEqual(r3, { widthMm: 80, heightMm: 20 });
});

test("File upload validation enforces extensions and byte limits", function () {
  assert.equal(customUtils.validateUploadFile({ name: "logo.svg", size: 1024 }, "art").ok, true);
  assert.equal(customUtils.validateUploadFile({ name: "badge.png", size: 1024 }, "art").ok, true);
  assert.equal(customUtils.validateUploadFile({ name: "photo.jpg", size: 1024 }, "art").ok, false);
  assert.equal(customUtils.validateUploadFile({ name: "huge.png", size: 6 * 1024 * 1024 }, "art").ok, false);
  assert.equal(customUtils.validateUploadFile({ name: "Custom.ttf", size: 50000 }, "font").ok, true);
  assert.equal(customUtils.validateUploadFile({ name: "Custom.otf", size: 50000 }, "font").ok, true);
  assert.equal(customUtils.validateUploadFile({ name: "Custom.woff2", size: 50000 }, "font").ok, false);
  assert.equal(customUtils.validateUploadFile({ name: "Huge.ttf", size: 3 * 1024 * 1024 }, "font").ok, false);
});

test("Auto-packing packs template pieces and multiple uploaded art copies without overlap", function () {
  var sheet = LMSGeo.resolveSheet({ presetId: "4x6", landscape: false });
  var packed = customUtils.packCustomSheet({
    packLib: LMSPack,
    sheet: sheet,
    gap: 1.5,
    margin: 4,
    reserve: LMSGeo.CALIB_RESERVE,
    templateItems: [
      {
        id: "t1",
        label: "SQUADRON 01",
        pieces: [
          { id: "t1:0", kind: "custom-text", label: "SQUADRON 01 (1)", w: 28, h: 5, paths: [] },
          { id: "t1:1", kind: "custom-text", label: "SQUADRON 01 (2)", w: 28, h: 5, paths: [] }
        ]
      }
    ],
    uploadedItems: [
      { id: "u1", name: "emblem.svg", widthMm: 18, heightMm: 18, qty: 4, allowRotate: true },
      { id: "u2", name: "patch.png", widthMm: 22, heightMm: 12, qty: 3, allowRotate: true }
    ]
  });

  assert.equal(packed.pages.length, 1);
  assert.equal(packed.overflows.length, 0);
  assert.equal(packed.totalPlacements, 9); // 2 template + 4 svg + 3 png
  assert.ok(packed.utilization > 0.05);
  var list = packed.pages[0].placements;
  for (var i = 0; i < list.length; i++) {
    assert.ok(!list[i].overlap, "Placement " + list[i].id + " should not overlap");
    assert.ok(!list[i].overflow, "Placement " + list[i].id + " should not overflow");
  }
});

test("Custom checkout URL uses default Trek variants, supports CUSTOM_VARIANT_* overrides, and sets Decal_Tool=Custom upload", function () {
  var sampleInput = {
    customerEmail: "pilot@example.com",
    sheetCount: 2,
    notes: "White underbase please",
    order: {
      tier: "Half sheet",
      uploadedItems: [{ name: "logo.svg", widthMm: 20, heightMm: 20, qty: 3 }],
      templateItems: []
    }
  };

  var urlDefault = serverMod.buildCustomCheckoutUrl(sampleInput, "LMS-20261231-ABCD", {});
  var parsedDefault = new URL(urlDefault);
  assert.equal(parsedDefault.origin, "https://littlemetalspaceships.com");
  assert.equal(parsedDefault.pathname, "/cart/51274415177903:2");
  assert.equal(parsedDefault.searchParams.get("checkout[email]"), "pilot@example.com");
  assert.equal(parsedDefault.searchParams.get("attributes[Decal_Order_Ref]"), "LMS-20261231-ABCD");
  assert.equal(parsedDefault.searchParams.get("attributes[Decal_Tool]"), "Custom upload");

  var urlOverride = serverMod.buildCustomCheckoutUrl(sampleInput, "LMS-20261231-EFGH", {
    CUSTOM_VARIANT_QUARTER: "999000111222",
    CUSTOM_VARIANT_HALF: "999000333444",
    CUSTOM_VARIANT_FULL: "999000555666"
  });
  var parsedOverride = new URL(urlOverride);
  assert.equal(parsedOverride.pathname, "/cart/999000333444:2");
  assert.equal(parsedOverride.searchParams.get("attributes[Decal_Tool]"), "Custom upload");
});

test("Routes: / serves Trek tool unchanged with flags off, /custom serves Custom Decal Sheet tool", async function () {
  var srv = serverMod.createServer({ apiKey: "test-key" });
  await new Promise(function (resolve) { srv.listen(0, "127.0.0.1", resolve); });
  var port = srv.address().port;
  try {
    var rootRes = await request(port, "GET", "/");
    assert.equal(rootRes.status, 200);
    assert.match(rootRes.body, /Decal Sheet Builder/);
    assert.doesNotMatch(rootRes.body, /id="panel-images"/); // LOGO_UPLOAD_ENABLED=false
    assert.doesNotMatch(rootRes.body, /fulfillment-pdf/);   // PDF_DOWNLOAD_ENABLED=false

    var customRes = await request(port, "GET", "/custom");
    assert.equal(customRes.status, 200);
    assert.match(customRes.body, /Custom Decal Sheet/);
    assert.match(customRes.body, /id="mode-upload"/);
    assert.match(customRes.body, /id="rights-confirm"/);

    var customSlash = await request(port, "GET", "/custom/");
    assert.equal(customSlash.status, 200);
    assert.match(customSlash.body, /Custom Decal Sheet/);

    var secretRes = await request(port, "GET", "/custom-order.js");
    assert.equal(secretRes.status, 400);
  } finally {
    srv.close();
  }
});

test("POST /api/submit-custom-order enforces rights confirmation, attaches PDF + originals + font, and handles Resend size limits", async function () {
  var sentEmails = [];
  var mailSrv = http.createServer(function (req, res) {
    var chunks = [];
    req.on("data", function (c) { chunks.push(c); });
    req.on("end", function () {
      sentEmails.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ id: "email_123" }));
    });
  });
  await new Promise(function (resolve) { mailSrv.listen(0, "127.0.0.1", resolve); });
  var mailUrl = "http://127.0.0.1:" + mailSrv.address().port + "/emails";

  var appSrv = serverMod.createServer({
    apiKey: "test-resend-key",
    mailUrl: mailUrl,
    logoUploadEnabled: false // Verify /custom works even when Trek logo upload is false
  });
  await new Promise(function (resolve) { appSrv.listen(0, "127.0.0.1", resolve); });
  var port = appSrv.address().port;

  try {
    var svgB64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><script>bad()</script><circle cx="10" cy="10" r="8"/></svg>', "utf8").toString("base64");
    var basePayload = {
      customerName: "Alex Rivera",
      customerEmail: "alex@example.com",
      notes: "Test custom order",
      sheetCount: 1,
      pdfBase64: makeMinimalPdfBase64(),
      attachments: [
        { filename: "emblem.svg", kind: "art", contentBase64: svgB64 },
        { filename: "badge.png", kind: "art", contentBase64: makeMinimalPngBase64() },
        { filename: "MyFont.ttf", kind: "font", contentBase64: makeMinimalTtfBase64() }
      ],
      order: {
        sheetLabel: "4×6 in",
        dimensionsIn: "4.00 in × 6.00 in",
        dimensionsMm: "101.6 mm × 152.4 mm",
        tier: "Quarter sheet",
        mode: "upload",
        fontName: "MyFont.ttf",
        underbase: true,
        uploadedItems: [
          { name: "emblem.svg", format: "svg", widthMm: 20, heightMm: 20, qty: 2 },
          { name: "badge.png", format: "png", widthMm: 15, heightMm: 15, qty: 1 }
        ],
        templateItems: [
          { text: "SQUADRON 01", style: "text", heightMm: 4, copies: 2, color: "black", fontName: "MyFont.ttf" }
        ]
      }
    };

    // 1. Missing rights confirmation -> 400
    var noRights = await request(port, "POST", "/api/submit-custom-order", Object.assign({}, basePayload, { rightsConfirmed: false }));
    assert.equal(noRights.status, 400);
    assert.match(noRights.body, /permission to print/i);

    // 2. Valid order -> 200, Resend receives PDF + sanitized SVG + PNG + TTF
    var okRes = await request(port, "POST", "/api/submit-custom-order", Object.assign({}, basePayload, { rightsConfirmed: true }));
    assert.equal(okRes.status, 200, okRes.body);
    var okJson = JSON.parse(okRes.body);
    assert.equal(okJson.ok, true);
    assert.match(okJson.checkoutUrl, /attributes%5BDecal_Tool%5D=Custom\+upload/);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].attachments.length, 4); // PDF + svg + png + ttf
    var attachedSvg = Buffer.from(sentEmails[0].attachments[1].content, "base64").toString("utf8");
    assert.doesNotMatch(attachedSvg, /<script/i);

    // 3. Size-limit fallback: when maxAttachmentBytes only fits the PDF, originals are omitted & noted in email
    var validated = serverMod.validateCustomOrder(Object.assign({}, basePayload, { rightsConfirmed: true }));
    assert.ok(!validated.error);
    validated.value.orderRef = "LMS-TEST-LIMIT";
    var limitedMail = serverMod.buildCustomEmail(validated.value, { maxAttachmentBytes: 250 });
    assert.equal(limitedMail.attachments.length, 1); // Only the PDF
    assert.equal(limitedMail.omittedAttachments.length, 3);
    assert.match(limitedMail.text, /omitted to stay within the email attachment size limit/i);

    // 4. Existing Trek /api/submit-order still rejects uploads when LOGO_UPLOAD_ENABLED=false
    var trekBlocked = await request(port, "POST", "/api/submit-order", {
      customerName: "Kirk",
      customerEmail: "kirk@example.com",
      pdfBase64: makeMinimalPdfBase64(),
      order: {
        sheetLabel: "4×6 in",
        dimensionsIn: "4 in × 6 in",
        dimensionsMm: "101.6 mm × 152.4 mm",
        tier: "Quarter sheet",
        era: "Original Series (TOS)",
        scale: "1/3800",
        ships: [],
        imageNames: ["illegal.png"],
        imageCount: 1
      }
    });
    assert.equal(trekBlocked.status, 400);
  } finally {
    appSrv.close();
    mailSrv.close();
  }
});
