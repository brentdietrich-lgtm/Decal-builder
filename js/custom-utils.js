/* Universal helpers for the Custom Decal Sheet tool (/custom).
   Works in both browser (window.LMSCustom) and Node.js (module.exports). */
(function (root) {
  "use strict";

  var MM_PER_IN = 25.4;

  var CUSTOM_LIMITS = {
    maxFileBytes: 5 * 1024 * 1024,          // 5 MB per SVG/PNG file
    maxFontBytes: 2 * 1024 * 1024,          // 2 MB per TTF/OTF font
    maxItems: 20,                           // max uploaded art items per sheet
    maxTemplateItems: 30,                   // max template text/marking items
    maxQty: 40,                             // max copies per item (matches LMSPack)
    minSizeMm: 0.1,
    maxSizeMm: 279.4,                       // 11 in max sheet dimension
    minPngDpi: 300,
    criticalPngDpi: 150,
    minStrokeMm: 0.15,
    maxResendAttachmentBytes: 24 * 1024 * 1024 // 24 MB raw (~32 MB base64, safely under Resend 40 MB payload cap)
  };

  // Scale presets: widths are millimeters. Default is the midpoint of each range.
  // Edit this object to change the options shown by the Custom Decal Sheet tool.
  var SCALE_PRESETS = {
    defaultId: "custom",
    custom: { id: "custom", label: "Custom size", description: "Choose your own size for each item." },
    options: [
      { id: "infantry", label: "Infantry", description: "28 mm tall figures", minWidthMm: 2, maxWidthMm: 3 },
      { id: "heavy", label: "Heavy troops", description: "36 mm tall figures", minWidthMm: 3, maxWidthMm: 5 },
      { id: "vehicles", label: "Light vehicles or mechs", description: "Light vehicles and mechs", minWidthMm: 5, maxWidthMm: 6, largestWidthMm: 20 },
      { id: "small-aircraft", label: "Small-scale aircraft or fighters", description: "Small-scale aircraft and fighters", minWidthMm: 4, maxWidthMm: 4 },
      { id: "large-aircraft", label: "Larger-scale aircraft", description: "Larger-scale aircraft", minWidthMm: 6, maxWidthMm: 10 }
    ]
  };

  function scalePreset(id) {
    for (var i = 0; i < SCALE_PRESETS.options.length; i++) {
      var p = SCALE_PRESETS.options[i];
      if (p.id === id) {
        return Object.assign({}, p, {
          defaultWidthMm: Math.round((p.minWidthMm + p.maxWidthMm) / 2 * 1000) / 1000,
          rangeLabel: p.minWidthMm === p.maxWidthMm ? p.minWidthMm + " mm" : p.minWidthMm + "–" + p.maxWidthMm + " mm"
        });
      }
    }
    return Object.assign({}, SCALE_PRESETS.custom, { defaultWidthMm: null, rangeLabel: "" });
  }

  // Preserve the requested dimensions closely; the smaller dimension may be below 1 mm.
  function sizedToWidth(aspectRatio, widthMm) {
    var aspect = aspectRatio > 0 && isFinite(aspectRatio) ? aspectRatio : 1;
    var w = Number(widthMm);
    if (!isFinite(w) || w <= 0) return null;
    return { widthMm: w, heightMm: w / aspect };
  }

  function round1(n) {
    return Math.round(n * 10) / 10;
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function parseSvgLengthToMm(raw) {
    if (raw == null) return null;
    var s = String(raw).trim();
    var m = /^([0-9]*\.?[0-9]+)\s*(mm|cm|in|pt|pc|px)?$/i.exec(s);
    if (!m) return null;
    var val = Number(m[1]);
    if (!isFinite(val) || val <= 0) return null;
    var unit = (m[2] || "px").toLowerCase();
    if (unit === "mm") return { mm: val, unit: unit, raw: val };
    if (unit === "cm") return { mm: val * 10, unit: unit, raw: val };
    if (unit === "in") return { mm: val * MM_PER_IN, unit: unit, raw: val };
    if (unit === "pt") return { mm: val * MM_PER_IN / 72, unit: unit, raw: val };
    if (unit === "pc") return { mm: val * MM_PER_IN / 6, unit: unit, raw: val };
    // CSS px = 96 dpi
    return { mm: val * MM_PER_IN / 96, unit: "px", raw: val };
  }

  function extractSvgMetrics(svgText) {
    var openMatch = /<svg\b([^>]*)>/i.exec(svgText);
    var attrs = openMatch ? openMatch[1] : "";
    var vbMatch = /\bviewBox\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(attrs);
    var wMatch = /\bwidth\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(attrs);
    var hMatch = /\bheight\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(attrs);

    var viewBox = null;
    if (vbMatch) {
      var parts = (vbMatch[1] || vbMatch[2] || "").trim().split(/[\s,]+/).map(Number);
      if (parts.length === 4 && parts.every(isFinite) && parts[2] > 0 && parts[3] > 0) {
        viewBox = { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
      }
    }

    var wParsed = wMatch ? parseSvgLengthToMm(wMatch[1] || wMatch[2]) : null;
    var hParsed = hMatch ? parseSvgLengthToMm(hMatch[1] || hMatch[2]) : null;

    var aspectRatio = 1;
    var defaultW = 20;
    var defaultH = 20;

    if (wParsed && hParsed && hParsed.mm > 0) {
      aspectRatio = wParsed.mm / hParsed.mm;
      defaultW = wParsed.mm;
      defaultH = hParsed.mm;
    } else if (viewBox) {
      aspectRatio = viewBox.w / viewBox.h;
      // Convert viewBox units assuming 96 DPI px if no explicit physical unit
      defaultW = viewBox.w * MM_PER_IN / 96;
      defaultH = viewBox.h * MM_PER_IN / 96;
    }

    if (!isFinite(aspectRatio) || aspectRatio <= 0) aspectRatio = 1;

    // Keep initial placement within sensible decal dimensions (5 mm .. 80 mm)
    if (defaultW > 80 || defaultH > 80) {
      var down = 40 / Math.max(defaultW, defaultH);
      defaultW *= down;
      defaultH *= down;
    } else if (defaultW < 4 && defaultH < 4) {
      var up = 15 / Math.max(defaultW, defaultH, 0.1);
      defaultW *= up;
      defaultH *= up;
    }

    return {
      viewBox: viewBox,
      aspectRatio: aspectRatio,
      defaultWidthMm: round1(clamp(defaultW, CUSTOM_LIMITS.minSizeMm, CUSTOM_LIMITS.maxSizeMm)),
      defaultHeightMm: round1(clamp(defaultH, CUSTOM_LIMITS.minSizeMm, CUSTOM_LIMITS.maxSizeMm))
    };
  }

  function sanitizeSvg(rawText) {
    if (typeof rawText !== "string" || !rawText.trim()) {
      return { ok: false, error: "SVG file was empty." };
    }
    if (rawText.length > CUSTOM_LIMITS.maxFileBytes) {
      return { ok: false, error: "SVG file exceeds the 5 MB limit." };
    }
    var svg = rawText.replace(/\u0000/g, "");
    if (!/<svg\b/i.test(svg)) {
      return { ok: false, error: "File does not contain a valid <svg> element." };
    }

    var stripped = [];
    function record(label) {
      if (stripped.indexOf(label) === -1) stripped.push(label);
    }

    // 1. Strip DOCTYPE / ENTITY declarations (prevents XXE / entity expansion)
    if (/<!(?:DOCTYPE|ENTITY)\b/i.test(svg)) {
      svg = svg.replace(/<!DOCTYPE\b[\s\S]*?(?:\]>|>)/gi, "");
      svg = svg.replace(/<!ENTITY\b[^>]*>/gi, "");
      record("DOCTYPE/entity declarations");
    }

    // 2. Strip dangerous elements with body and self-closing forms
    var dangerousTags = [
      "script", "foreignObject", "iframe", "object", "embed",
      "applet", "audio", "video", "meta", "link", "base"
    ];
    for (var i = 0; i < dangerousTags.length; i++) {
      var tag = dangerousTags[i];
      var pairRe = new RegExp("<" + tag + "\\b[^>]*>[\\s\\S]*?<\\/" + tag + "\\s*>", "gi");
      var selfRe = new RegExp("<" + tag + "\\b[^>]*\\/?>", "gi");
      if (pairRe.test(svg) || selfRe.test(svg)) {
        svg = svg.replace(pairRe, "").replace(selfRe, "");
        record("<" + tag + ">");
      }
    }

    // 3. Strip inline event handler attributes (onload, onclick, onmouseover, etc.)
    var eventRe = /\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
    if (eventRe.test(svg)) {
      svg = svg.replace(eventRe, "");
      record("event handlers");
    }

    // 4. Strip javascript:/vbscript:/data:text/html and external http(s):// or // references in href/xlink:href/src
    var badUriAttrRe = /\s+(?:xlink:)?(?:href|src|action|formaction)\s*=\s*(?:"\s*(?:javascript:|vbscript:|data:text\/html|data:application\/xhtml|https?:|ftp:|file:|\/\/)[^"]*"|'\s*(?:javascript:|vbscript:|data:text\/html|data:application\/xhtml|https?:|ftp:|file:|\/\/)[^']*')/gi;
    if (badUriAttrRe.test(svg)) {
      svg = svg.replace(badUriAttrRe, "");
      record("external or unsafe href/src references");
    }

    // 5. Strip external CSS @import and external/javascript url(...) inside <style> or style=""
    var cssImportRe = /@import\b[^;\n]*;?/gi;
    if (cssImportRe.test(svg)) {
      svg = svg.replace(cssImportRe, "");
      record("CSS @import");
    }
    var badCssUrlRe = /url\s*\(\s*["']?\s*(?:https?:|ftp:|file:|\/\/|javascript:|vbscript:|data:text\/html)[^)]*\)/gi;
    if (badCssUrlRe.test(svg)) {
      svg = svg.replace(badCssUrlRe, "none");
      record("external CSS url()");
    }
    var cssExprRe = /expression\s*\([^)]*\)/gi;
    if (cssExprRe.test(svg)) {
      svg = svg.replace(cssExprRe, "none");
      record("CSS expression()");
    }

    // 6. Strip <animate*> attributes targeting href/xlink:href with external/script values
    var animBadRe = /<(?:animate|set)\b[^>]*attributeName\s*=\s*["'](?:xlink:)?href["'][^>]*>/gi;
    if (animBadRe.test(svg)) {
      svg = svg.replace(animBadRe, "");
      record("animated href");
    }

    // Ensure xmlns is present on root <svg> so it renders cleanly in <img> / Blob URLs
    if (!/<svg\b[^>]*\bxmlns\s*=/i.test(svg)) {
      svg = svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    }

    var metrics = extractSvgMetrics(svg);
    return {
      ok: true,
      svg: svg,
      stripped: stripped,
      viewBox: metrics.viewBox,
      aspectRatio: metrics.aspectRatio,
      defaultWidthMm: metrics.defaultWidthMm,
      defaultHeightMm: metrics.defaultHeightMm
    };
  }

  function analyzeSvgStrokes(svgText, targetWidthMm, targetHeightMm, viewBox) {
    if (typeof svgText !== "string" || !svgText) {
      return { minStrokeMm: null, thinCount: 0, warning: null };
    }
    var metrics = extractSvgMetrics(svgText);
    var vb = viewBox || metrics.viewBox;
    var rootAttrsMatch = /<svg\b([^>]*)>/i.exec(svgText);
    var rootAttrs = rootAttrsMatch ? rootAttrsMatch[1] : "";
    function rootAttr(name) {
      var m = new RegExp("(?:^|\\s)" + name + "\\s*=\\s*(?:\"([^\"]+)\"|'([^']+)')", "i").exec(rootAttrs);
      return m ? parseSvgLengthToMm(m[1] || m[2]) : null;
    }
    var naturalW = rootAttr("width");
    var naturalH = rootAttr("height");
    var scale = MM_PER_IN / 96;
    if (vb && vb.w > 0 && vb.h > 0 && targetWidthMm > 0 && targetHeightMm > 0) {
      scale = Math.min(targetWidthMm / vb.w, targetHeightMm / vb.h);
    } else if (naturalW && targetWidthMm > 0) {
      scale = targetWidthMm / naturalW.mm * MM_PER_IN / 96;
      if (naturalH && targetHeightMm > 0) scale = Math.min(scale, targetHeightMm / naturalH.mm * MM_PER_IN / 96);
    }

    // SVG user units: absolute CSS lengths are absolute only in the source coordinate system.
    var userToMm = scale;
    var sourceMmPerUser = MM_PER_IN / 96;
    if (vb && naturalW) sourceMmPerUser = naturalW.mm / vb.w;
    else if (vb && naturalH) sourceMmPerUser = naturalH.mm / vb.h;
    var absoluteScale = userToMm / sourceMmPerUser;

    var minStrokeMm = null;
    var thinCount = 0;

    // Inspect each opening tag that declares stroke-width (attribute or style)
    var tagRe = /<[a-z][a-z0-9:-]*\b([^>]*)>/gi;
    var match;
    while ((match = tagRe.exec(svgText)) !== null) {
      var attrs = match[1];
      // Skip if explicitly stroke="none"
      if (/\bstroke\s*=\s*(?:"none"|'none')/i.test(attrs)) continue;
      if (/stroke\s*:\s*none\b/i.test(attrs)) continue;

      var swRaw = null;
      var attrMatch = /\bstroke-width\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(attrs);
      if (attrMatch) swRaw = (attrMatch[1] || attrMatch[2] || attrMatch[3] || "").trim();
      if (!swRaw) {
        var styleMatch = /stroke-width\s*:\s*([^;"']+)/i.exec(attrs);
        if (styleMatch) swRaw = styleMatch[1].trim();
      }
      if (!swRaw) {
        var strokeMatch = /(?:^|\s)stroke\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
        var styleStroke = /(?:^|[;\s"'])stroke\s*:\s*([^;"']+)/i.exec(attrs);
        var strokeVal = styleStroke ? styleStroke[1].trim() : strokeMatch ? (strokeMatch[1] || strokeMatch[2] || "").trim() : "";
        if (!strokeVal || strokeVal === "none" || strokeVal === "transparent") continue;
        swRaw = "1";
      }

      var numMatch = /^([0-9]*\.?[0-9]+)\s*(mm|cm|in|pt|pc|px|%)?$/i.exec(swRaw);
      if (!numMatch) continue;
      var val = Number(numMatch[1]);
      if (!isFinite(val) || val <= 0) continue;
      var unit = (numMatch[2] || "").toLowerCase();
      var mm;
      if (unit === "mm") mm = val * absoluteScale;
      else if (unit === "cm") mm = val * 10 * absoluteScale;
      else if (unit === "in") mm = val * MM_PER_IN * absoluteScale;
      else if (unit === "pt") mm = val * MM_PER_IN / 72 * absoluteScale;
      else if (unit === "pc") mm = val * MM_PER_IN / 6 * absoluteScale;
      else if (unit === "%") mm = (val / 100) * Math.min(targetWidthMm, targetHeightMm);
      else mm = val * scale; // unitless or px in SVG user units

      if (minStrokeMm === null || mm < minStrokeMm) minStrokeMm = mm;
      if (mm < CUSTOM_LIMITS.minStrokeMm) thinCount++;
    }

    var warning = null;
    if (minStrokeMm !== null && minStrokeMm < CUSTOM_LIMITS.minStrokeMm) {
      warning = "Very thin SVG stroke (" + (Math.round(minStrokeMm * 1000) / 1000) + " mm). Strokes under " +
        CUSTOM_LIMITS.minStrokeMm + " mm may not print cleanly — increase size or thicken lines.";
    }
    return {
      minStrokeMm: minStrokeMm !== null ? Math.round(minStrokeMm * 1000) / 1000 : null,
      thinCount: thinCount,
      warning: warning
    };
  }

  function analyzePngResolution(pxW, pxH, targetWidthMm, targetHeightMm) {
    if (!(pxW > 0) || !(pxH > 0) || !(targetWidthMm > 0) || !(targetHeightMm > 0)) {
      return { effectiveDpi: 0, level: "low", warning: "Could not read image resolution." };
    }
    var dpiX = pxW / (targetWidthMm / MM_PER_IN);
    var dpiY = pxH / (targetHeightMm / MM_PER_IN);
    var effectiveDpi = Math.round(Math.min(dpiX, dpiY));
    if (effectiveDpi < CUSTOM_LIMITS.criticalPngDpi) {
      return {
        effectiveDpi: effectiveDpi,
        dpiX: Math.round(dpiX),
        dpiY: Math.round(dpiY),
        level: "low",
        warning: "Low resolution (" + effectiveDpi + " DPI at this size). Reduce print size or upload a higher-resolution PNG (300+ DPI recommended)."
      };
    }
    if (effectiveDpi < CUSTOM_LIMITS.minPngDpi) {
      return {
        effectiveDpi: effectiveDpi,
        dpiX: Math.round(dpiX),
        dpiY: Math.round(dpiY),
        level: "warn",
        warning: "Below 300 DPI (" + effectiveDpi + " DPI at this size). Reducing the size slightly will print sharper."
      };
    }
    return {
      effectiveDpi: effectiveDpi,
      dpiX: Math.round(dpiX),
      dpiY: Math.round(dpiY),
      level: "ok",
      warning: null
    };
  }

  function resizeWithAspect(opts) {
    opts = opts || {};
    var aspect = opts.aspectRatio > 0 ? Number(opts.aspectRatio) : 1;
    var minMm = opts.minMm > 0 ? Number(opts.minMm) : CUSTOM_LIMITS.minSizeMm;
    var maxW = opts.maxWidthMm > 0 ? Number(opts.maxWidthMm) : CUSTOM_LIMITS.maxSizeMm;
    var maxH = opts.maxHeightMm > 0 ? Number(opts.maxHeightMm) : CUSTOM_LIMITS.maxSizeMm;
    var changed = opts.changed === "height" ? "height" : "width";
    var raw = Number(opts.value);
    if (!isFinite(raw) || raw <= 0) raw = minMm;

    var w = changed === "width" ? raw : raw * aspect;
    var h = changed === "width" ? raw / aspect : raw;

    // Apply one scale factor so every limit keeps the original proportions.
    var minFactor = 1;
    if (w < minMm || h < minMm) minFactor = Math.max(minMm / w, minMm / h);
    w *= minFactor;
    h *= minFactor;
    var maxFactor = Math.min(1, maxW / w, maxH / h);
    w *= maxFactor;
    h *= maxFactor;

    return {
      widthMm: Math.round(w * 1000000) / 1000000,
      heightMm: Math.round(h * 1000000) / 1000000
    };
  }

  function validateUploadFile(file, kind) {
    if (!file || !file.name) return { ok: false, error: "File was missing." };
    var name = String(file.name);
    var lower = name.toLowerCase();
    var size = Number(file.size || 0);
    if (kind === "font") {
      if (!/\.(ttf|otf)$/.test(lower)) {
        return { ok: false, error: "Upload a .ttf or .otf font file." };
      }
      if (size <= 0 || size > CUSTOM_LIMITS.maxFontBytes) {
        return { ok: false, error: "Font files must be under 2 MB." };
      }
      return { ok: true, ext: lower.endsWith(".otf") ? "otf" : "ttf" };
    }
    var isSvg = lower.endsWith(".svg") || String(file.type || "").toLowerCase() === "image/svg+xml";
    var isPng = lower.endsWith(".png") || String(file.type || "").toLowerCase() === "image/png";
    if (!isSvg && !isPng) {
      return { ok: false, error: "Only SVG and PNG files are supported." };
    }
    if (size <= 0 || size > CUSTOM_LIMITS.maxFileBytes) {
      return { ok: false, error: name + " exceeds the 5 MB per-file limit." };
    }
    return { ok: true, format: isSvg ? "svg" : "png" };
  }

  function packCustomSheet(opts) {
    var Pack = opts.packLib || (root.LMSPack);
    if (!Pack || typeof Pack.pack !== "function") {
      throw new Error("LMSPack is required.");
    }
    var built = (opts.templateItems || []).filter(function (item) {
      return item && item.pieces && item.pieces.length > 0;
    }).map(function (item) {
      return {
        ship: { id: item.id, name: item.label || "Template" },
        pieces: item.pieces,
        spacing: { rowGap: opts.gap || 1.5 }
      };
    });
    var images = (opts.uploadedItems || []).map(function (img) {
      return {
        id: img.id,
        name: img.name || "Artwork",
        widthMm: img.widthMm,
        heightMm: img.heightMm,
        qty: clamp(Math.round(Number(img.qty) || 1), 1, CUSTOM_LIMITS.maxQty),
        allowRotate: img.allowRotate !== false,
        imageEl: img.imageEl || null,
        pngBytes: img.pngBytes || null
      };
    });
    var res = Pack.pack({
      sheet: opts.sheet,
      gap: opts.gap != null ? opts.gap : 1.5,
      margin: opts.margin != null ? opts.margin : 4,
      reserve: opts.reserve || 0,
      keepGroups: false,
      built: built,
      images: images
    });
    var totalPlacements = 0;
    for (var i = 0; i < res.pages.length; i++) {
      totalPlacements += (res.pages[i].placements || []).length;
    }
    return {
      pages: res.pages,
      overflows: res.overflows,
      binW: res.binW,
      binH: res.binH,
      totalPlacements: totalPlacements,
      utilization: res.pages.length ? Pack.utilization(res.pages[0]) : 0
    };
  }

  var api = {
    CUSTOM_LIMITS: CUSTOM_LIMITS,
    SCALE_PRESETS: SCALE_PRESETS,
    scalePreset: scalePreset,
    sizedToWidth: sizedToWidth,
    sanitizeSvg: sanitizeSvg,
    analyzeSvgStrokes: analyzeSvgStrokes,
    analyzePngResolution: analyzePngResolution,
    resizeWithAspect: resizeWithAspect,
    validateUploadFile: validateUploadFile,
    packCustomSheet: packCustomSheet,
    extractSvgMetrics: extractSvgMetrics
  };

  root.LMSCustom = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
