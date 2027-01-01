"use strict";

var customUtils = require("./js/custom-utils");

var SHOPIFY_DEFAULTS = {
  domain: "littlemetalspaceships.com",
  quarter: "51274415145135",
  half: "51274415177903",
  full: "51274415210671"
};

var MAX_CUSTOM_BODY = 36 * 1024 * 1024;
var MAX_SHEET_COUNT = 50;
var SETUP = 0;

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

function money(n) {
  return "$" + n.toFixed(2);
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  if (bytes >= 1024) return Math.round(bytes / 1024) + " KB";
  return bytes + " B";
}

function customShopifyConfig(env) {
  var src = env || process.env;
  var domain = String(src.SHOPIFY_STORE_DOMAIN || SHOPIFY_DEFAULTS.domain)
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .trim();
  var ids = {
    quarter: String(src.CUSTOM_VARIANT_QUARTER || SHOPIFY_DEFAULTS.quarter).trim(),
    half: String(src.CUSTOM_VARIANT_HALF || SHOPIFY_DEFAULTS.half).trim(),
    full: String(src.CUSTOM_VARIANT_FULL || SHOPIFY_DEFAULTS.full).trim()
  };
  var ok = /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain) &&
    Object.keys(ids).every(function (k) { return /^[0-9]{6,20}$/.test(ids[k]); });
  return { domain: domain, ids: ids, ok: ok };
}

function itemSummary(order) {
  var bits = [];
  if (order.uploadedItems && order.uploadedItems.length) {
    order.uploadedItems.forEach(function (it) {
      bits.push(it.name + " (" + it.widthMm + "x" + it.heightMm + "mm x" + it.qty + ")");
    });
  }
  if (order.templateItems && order.templateItems.length) {
    order.templateItems.forEach(function (it) {
      bits.push(it.text + " (" + (it.widthMm ? it.widthMm + "mm wide x " : "") + it.heightMm + "mm x" + it.copies + ")");
    });
  }
  var text = bits.join(", ") || "custom decal sheet";
  if (text.length > 240) text = text.slice(0, 237).trim() + "...";
  return text;
}

function buildCustomCheckoutUrl(input, orderRef, env) {
  var cfg = customShopifyConfig(env);
  if (!cfg.ok) return null;
  var key = tierKey(input.order && input.order.tier);
  if (!key) return null;
  var count = input.sheetCount || 1;
  var note = "Custom Upload Decal Order " + orderRef + " | " + tierLabel(input.order.tier) + " x" + count + " | " + itemSummary(input.order);
  if (input.notes) {
    var extra = input.notes.replace(/\s+/g, " ").trim();
    if (extra.length > 300) extra = extra.slice(0, 297).trim() + "...";
    if (extra) note += " | Notes: " + extra;
  }
  var params = new URLSearchParams();
  params.set("checkout[email]", input.customerEmail);
  params.set("note", note);
  params.set("attributes[Decal_Order_Ref]", orderRef);
  params.set("attributes[Decal_Tool]", "Custom upload");
  return "https://" + cfg.domain + "/cart/" + cfg.ids[key] + ":" + count + "?" + params.toString();
}

function sanitizeFilename(raw, fallbackExt) {
  var base = String(raw || "file").replace(/^.*[\\/]/, "").replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^_+/, "");
  if (!base) base = "file" + (fallbackExt || "");
  if (base.length > 100) base = base.slice(0, 100);
  return base;
}

function isPngBuffer(buf) {
  return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}

function isFontBuffer(buf) {
  if (buf.length < 12) return false;
  var tag = buf.slice(0, 4).toString("latin1");
  return tag === "OTTO" || tag === "true" || tag === "typ1" ||
    (buf[0] === 0x00 && buf[1] === 0x01 && buf[2] === 0x00 && buf[3] === 0x00);
}

function decodeAttachment(item) {
  if (!item || typeof item !== "object") return { error: "An attachment entry was invalid." };
  var kind = item.kind === "font" ? "font" : "art";
  var rawName = oneLine(item.filename || item.name, 120);
  var lower = rawName.toLowerCase();
  var extMatch = /\.(svg|png|ttf|otf)$/.exec(lower);
  if (!extMatch) return { error: "Unsupported attachment type: " + (rawName || "(unnamed)") };
  var ext = extMatch[1];
  if (kind === "font" && ext !== "ttf" && ext !== "otf") {
    return { error: "Custom fonts must be .ttf or .otf files." };
  }
  if (kind === "art" && ext !== "svg" && ext !== "png") {
    return { error: "Uploaded artwork must be .svg or .png files." };
  }
  var b64 = String(item.contentBase64 || "").replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
  var maxBytes = kind === "font" ? customUtils.CUSTOM_LIMITS.maxFontBytes : customUtils.CUSTOM_LIMITS.maxFileBytes;
  if (!b64 || b64.length > Math.ceil(maxBytes * 4 / 3) + 64) {
    return { error: rawName + " exceeds the file size limit." };
  }
  var buf;
  try { buf = Buffer.from(b64, "base64"); } catch (err) {
    return { error: rawName + " could not be decoded." };
  }
  if (!buf || buf.length === 0 || buf.length > maxBytes) {
    return { error: rawName + " exceeds the file size limit." };
  }
  if (ext === "png") {
    if (!isPngBuffer(buf)) return { error: rawName + " is not a valid PNG file." };
  } else if (ext === "svg") {
    var sanitized = customUtils.sanitizeSvg(buf.toString("utf8"));
    if (!sanitized.ok) return { error: rawName + ": " + sanitized.error };
    buf = Buffer.from(sanitized.svg, "utf8");
  } else {
    if (!isFontBuffer(buf)) return { error: rawName + " is not a valid TTF or OTF font file." };
  }
  return {
    value: {
      filename: sanitizeFilename(rawName, "." + ext),
      kind: kind,
      ext: ext,
      bytes: buf.length,
      base64: buf.toString("base64")
    }
  };
}

function validateCustomOrder(body, decodePdfFn) {
  if (!body || typeof body !== "object") return { error: "The order was empty." };
  var name = oneLine(body.customerName, 80);
  var email = oneLine(body.customerEmail, 120);
  var notes = cleanText(body.notes, 2000);
  var sheetCount = 1;
  var rawCount = body.sheetCount != null ? body.sheetCount : (body.order && typeof body.order === "object" ? body.order.sheetCount : null);
  if (rawCount != null && rawCount !== "") {
    sheetCount = Number(rawCount);
    if (!Number.isInteger(sheetCount) || sheetCount < 1 || sheetCount > MAX_SHEET_COUNT) {
      return { error: "The number of sheets must be a whole number from 1 to " + MAX_SHEET_COUNT + "." };
    }
  }
  if (!name) return { error: "Add your name so Brent knows who the sheet is for." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Add an email address so Brent can reply." };
  if (body.rightsConfirmed !== true) {
    return { error: "Please confirm you own or have permission to print the uploaded artwork and font before ordering." };
  }

  var order = body.order;
  if (!order || typeof order !== "object") return { error: "The sheet details were missing." };
  var sheetLabel = oneLine(order.sheetLabel, 80);
  var dimensionsIn = oneLine(order.dimensionsIn, 80);
  var dimensionsMm = oneLine(order.dimensionsMm, 80);
  var tier = oneLine(order.tier, 60);
  if (!sheetLabel || !dimensionsIn || !dimensionsMm) return { error: "The sheet size was missing." };
  if (priceFromTier(tier) == null) return { error: "The sheet price could not be confirmed." };

  var rawTemplates = Array.isArray(order.templateItems) ? order.templateItems.slice(0, customUtils.CUSTOM_LIMITS.maxTemplateItems) : [];
  var templateItems = rawTemplates.map(function (it) {
    it = it || {};
    return {
      text: oneLine(it.text, 120) || "(marking)",
      style: oneLine(it.style, 40) || "text",
      widthMm: Number(it.widthMm) > 0 ? round2(Number(it.widthMm)) : 0,
      heightMm: Number(it.heightMm) > 0 ? round2(Number(it.heightMm)) : 0,
      copies: Math.max(1, Math.min(customUtils.CUSTOM_LIMITS.maxQty, Math.round(Number(it.copies) || 1))),
      color: oneLine(it.color, 20) || "#141414",
      fontName: oneLine(it.fontName, 80) || "Liberation Sans"
    };
  });

  var rawUploads = Array.isArray(order.uploadedItems) ? order.uploadedItems.slice(0, customUtils.CUSTOM_LIMITS.maxItems) : [];
  var uploadedItems = rawUploads.map(function (it) {
    it = it || {};
    return {
      name: oneLine(it.name, 120) || "artwork",
      format: oneLine(it.format, 10).toUpperCase() || "ART",
      widthMm: Number(it.widthMm) > 0 ? round2(Number(it.widthMm)) : 0,
      heightMm: Number(it.heightMm) > 0 ? round2(Number(it.heightMm)) : 0,
      qty: Math.max(1, Math.min(customUtils.CUSTOM_LIMITS.maxQty, Math.round(Number(it.qty) || 1))),
      warnings: Array.isArray(it.warnings) ? it.warnings.slice(0, 5).map(function (w) { return oneLine(w, 200); }).filter(Boolean) : []
    };
  });

  if (!templateItems.length && !uploadedItems.length) {
    return { error: "Add at least one template marking or uploaded artwork file before ordering." };
  }

  var pdf = decodePdfFn(body.pdfBase64);
  if (!pdf) return { error: "The print file was missing or too large to send." };

  var rawAttachments = Array.isArray(body.attachments) ? body.attachments.slice(0, customUtils.CUSTOM_LIMITS.maxItems + 2) : [];
  var decodedAttachments = [];
  for (var i = 0; i < rawAttachments.length; i++) {
    var dec = decodeAttachment(rawAttachments[i]);
    if (dec.error) return { error: dec.error };
    decodedAttachments.push(dec.value);
  }

  return {
    value: {
      sheetCount: sheetCount,
      customerName: name,
      customerEmail: email,
      notes: notes,
      rightsConfirmed: true,
      pdfBase64: pdf.base64,
      pdfBuffer: pdf.buffer,
      sourceAttachments: decodedAttachments,
      order: {
        sheetLabel: sheetLabel,
        dimensionsIn: dimensionsIn,
        dimensionsMm: dimensionsMm,
        tier: tier,
        mode: oneLine(order.mode, 30) || "upload",
        fontName: oneLine(order.fontName, 80) || "Liberation Sans",
        templateItems: templateItems,
        uploadedItems: uploadedItems,
        underbase: !!order.underbase
      }
    }
  };
}

function buildCustomEmail(input, opts) {
  opts = opts || {};
  var maxAttachmentBytes = opts.maxAttachmentBytes > 0
    ? opts.maxAttachmentBytes
    : customUtils.CUSTOM_LIMITS.maxResendAttachmentBytes;
  var to = opts.to || "brentdietrich@me.com";
  var info = opts.pdfInfoFn ? opts.pdfInfoFn(input.pdfBuffer) : null;
  var order = input.order;
  var print = priceFromTier(order.tier);
  var count = input.sheetCount || 1;
  var total = money(round2(print * count + SETUP));
  var ref = input.orderRef || "";

  var attachments = [
    { filename: (ref || "LMS-custom-sheet") + ".pdf", content: input.pdfBase64 }
  ];
  var usedBytes = input.pdfBuffer ? input.pdfBuffer.length : 0;
  var includedSource = [];
  var omittedSource = [];
  var usedNames = {};
  usedNames[attachments[0].filename.toLowerCase()] = 1;

  var extras = input.sourceAttachments || [];
  for (var i = 0; i < extras.length; i++) {
    var att = extras[i];
    var fname = (att.kind === "font" ? "font-" : "art-") + att.filename;
    if (usedNames[fname.toLowerCase()]) {
      fname = (att.kind === "font" ? "font-" : "art-") + (i + 1) + "-" + att.filename;
    }
    if (usedBytes + att.bytes <= maxAttachmentBytes) {
      usedNames[fname.toLowerCase()] = 1;
      usedBytes += att.bytes;
      attachments.push({ filename: fname, content: att.base64 });
      includedSource.push(fname + " (" + formatBytes(att.bytes) + ")");
    } else {
      omittedSource.push(att.filename + " (" + formatBytes(att.bytes) + ")");
    }
  }

  var lines = [];
  lines.push("CUSTOM UPLOAD DECAL ORDER — Print-ready PDF attached (no watermark).");
  lines.push("Order reference: " + (ref || "(none)"));
  lines.push("Tool: Custom upload (/custom)");
  lines.push("Rights confirmation: Customer confirmed ownership / permission to print uploaded artwork and fonts.");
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
  lines.push("Active font: " + order.fontName);

  if (order.uploadedItems && order.uploadedItems.length) {
    lines.push("");
    lines.push("Uploaded artwork (" + order.uploadedItems.length + "):");
    order.uploadedItems.forEach(function (it) {
      var line = "- " + it.name + " [" + it.format + "] — " + it.widthMm + " × " + (it.widthMm ? it.widthMm + " × " : "") + it.heightMm + " mm, qty " + it.qty;
      if (it.warnings && it.warnings.length) line += " | Warnings: " + it.warnings.join("; ");
      lines.push(line);
    });
  }

  if (order.templateItems && order.templateItems.length) {
    lines.push("");
    lines.push("Template text / markings (" + order.templateItems.length + "):");
    order.templateItems.forEach(function (it) {
      lines.push("- [" + it.style + "] \"" + it.text + "\" — " + it.heightMm + " mm, qty " + it.copies + ", color " + it.color + ", font " + it.fontName);
    });
  }

  if (includedSource.length) {
    lines.push("");
    lines.push("Original source files attached (" + includedSource.length + "): " + includedSource.join(", "));
  }
  if (omittedSource.length) {
    lines.push("");
    lines.push("NOTICE — Some original source files were omitted to stay within the email attachment size limit (" + formatBytes(maxAttachmentBytes) + "):");
    omittedSource.forEach(function (entry) { lines.push("- " + entry); });
    lines.push("The print-ready sheet PDF is still attached. Reply to the customer if you need the omitted originals.");
  }

  lines.push("");
  lines.push("Estimated price:");
  lines.push("Fulfillment: Color print");
  lines.push("Sheets: " + count);
  lines.push("Sheet price: " + money(print) + (count > 1 ? " × " + count + " = " + money(round2(print * count)) : ""));
  lines.push("Estimated total: " + total + " (before shipping, no setup fee)");
  lines.push("The customer was sent to Shopify checkout for this amount. Match the Shopify order by Decal_Order_Ref and Decal_Tool=Custom upload.");

  if (info && info.pages) {
    lines.push("");
    lines.push("PDF pages: " + info.pages + (info.w ? ". Media box: " + info.w.toFixed(2) + " × " + info.h.toFixed(2) + " pt." : "."));
    lines.push(order.underbase ? "The file includes the white underbase page." : "The white underbase page was turned off.");
  }

  return {
    from: process.env.ORDER_FROM_EMAIL || "Little Metal Spaceships <onboarding@resend.dev>",
    to: [to],
    reply_to: input.customerEmail,
    subject: "Custom Upload Decal Order " + ref + " - " + tierLabel(order.tier) + " (" + total + ")",
    text: lines.join("\n"),
    attachments: attachments,
    omittedAttachments: omittedSource
  };
}

module.exports = {
  MAX_CUSTOM_BODY: MAX_CUSTOM_BODY,
  SHOPIFY_DEFAULTS: SHOPIFY_DEFAULTS,
  customShopifyConfig: customShopifyConfig,
  buildCustomCheckoutUrl: buildCustomCheckoutUrl,
  validateCustomOrder: validateCustomOrder,
  buildCustomEmail: buildCustomEmail
};
