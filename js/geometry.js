/* True-scale decal geometry. Lengths are millimeters on the printed sheet. */
(function (root) {
  "use strict";

  var MM_PER_IN = 25.4;
  var PT_PER_IN = 72;
  var MAX_SHORT_IN = 8;
  var MAX_LONG_IN = 11;

  var CLASSES = [
    { id: "constitution", name: "TOS Constitution Class", saucerM: 144.4, nacelles: 2, note: "144.4 m saucer, twin nacelles" },
    { id: "saladin", name: "Saladin / Hermes Class", saucerM: 144.4, nacelles: 1, note: "144.4 m saucer, single nacelle" },
    { id: "miranda", name: "Miranda / Reliant", saucerM: 131, nacelles: 2, note: "131 m saucer, twin nacelles" },
    { id: "custom", name: "Custom", saucerM: null, nacelles: null, note: "Type the real saucer diameter" }
  ];

  var MIN_SCALE_N = 1400;

  var SCALES = [
    { id: "3800", n: 3800 },
    { id: "4000", n: 4000 },
    { id: "2500", n: 2500 },
    { id: "1400", n: 1400 },
    { id: "custom", n: null }
  ];

  var PRESETS = [
    { id: "4x6", name: "4×6 in", wIn: 4, hIn: 6 },
    { id: "a6", name: "A6", wMm: 105, hMm: 148 },
    { id: "a5", name: "A5", wMm: 148, hMm: 210 },
    { id: "5x7", name: "5×7 in", wIn: 5, hIn: 7 },
    { id: "letter", name: "8.5×11 in (Letter)", wIn: 8.5, hIn: 11 },
    { id: "full", name: "8×11 in (Full / Max Sheet)", wIn: 8, hIn: 11, max: true },
    { id: "custom", name: "Custom" }
  ];

  var INKS = [
    { id: "black", label: "Black", hex: "#141414" },
    { id: "white", label: "White", hex: "#ffffff" },
    { id: "red", label: "Red", hex: "#a92f2b" },
    { id: "gold", label: "Gold", hex: "#e2b340" },
    { id: "custom", label: "Custom", hex: null }
  ];

  var STRIPES = [
    { id: "red", label: "Red", hex: "#a92f2b" },
    { id: "black", label: "Black", hex: "#161616" },
    { id: "none", label: "None", hex: null }
  ];

  var CRESCENT = "#f9db4a";

  /* Proportions of the model saucer diameter D, measured on the painted
     1/3800 Constitution (saucer rim 594 px = 38.0 mm) and the Federation
     sheet. Name cap is 16 px on that saucer, registry cap 33 px.
     widthScale is 1 so Amarillo USAF, Helvetica, and Federation Starfleet
     keep their own glyph widths. sagWidth is the smile depth as a fraction
     of the registry's chord (27 px over a 223 px chord). */
  var RATIOS = {
    nameCap: 16 / 594,
    registryCap: (33 / 594) * 1.18, // saucer registry ~18% larger
    nacelleCap: (33 / 594) * (33 / 54),
    secondaryCap: (33 / 594) * (33 / 54) * 0.8,
    curves: {
      hull: { sag: 0.9, sagWidth: 0.12 },
      gentle: { sag: 0.42 },
      deep: { sag: 1.5 }
    },
    stripeLen: (770 / 54) * (33 / 594),
    stripeToCap: 28 / 33,
    letterSpacing: 0.028,
    widthScale: 1,
    spaceToCap: 0,
    nameGap: 25 / 16,
    stripePairGap: 2,
    columnGap: 0.1,
    rowGap: 0.095
  };

  function classById(id) {
    for (var i = 0; i < CLASSES.length; i++) if (CLASSES[i].id === id) return CLASSES[i];
    return CLASSES[0];
  }

  function presetById(id) {
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i];
    return PRESETS[0];
  }

  function clamp(n, a, b) {
    return Math.max(a, Math.min(b, n));
  }

  function round3(n) {
    return Math.round(n * 1000) / 1000;
  }

  function fmtMm(n) {
    if (!isFinite(n)) return "—";
    return (Math.round(n * 100) / 100).toFixed(2) + " mm";
  }

  function fmtIn(mm) {
    if (!isFinite(mm)) return "—";
    return (mm / MM_PER_IN).toFixed(3) + " in";
  }

  function fmtBoth(mm) {
    return fmtMm(mm) + " (" + fmtIn(mm) + ")";
  }

  function realSaucerM(ship) {
    var cls = classById(ship.classId);
    if (cls.saucerM) return cls.saucerM;
    var v = Number(ship.customDiameter);
    if (!isFinite(v) || v <= 0) v = 144.4;
    if (ship.customUnit === "mm") return v / 1000;
    return v;
  }

  function scaleOf(ship) {
    // Largest allowed scale is 1/1400 (Brent): smaller denominators clamp up.
    if (ship.scaleId === "custom") {
      var n = Number(ship.customScale);
      if (!isFinite(n) || n < 1) n = 3800;
      return Math.max(MIN_SCALE_N, n);
    }
    for (var i = 0; i < SCALES.length; i++) if (SCALES[i].id === ship.scaleId && SCALES[i].n) return SCALES[i].n;
    var legacy = Number(ship.scaleId);
    if (isFinite(legacy) && legacy > 0) return Math.max(MIN_SCALE_N, legacy);
    return 3800;
  }

  function nacelleCount(ship) {
    var cls = classById(ship.classId);
    if (cls.nacelles) return cls.nacelles;
    return Number(ship.customNacelles) === 1 ? 1 : 2;
  }

  function inkHex(ship) {
    if (ship.ink === "custom") return normalizeHex(ship.inkHex) || "#141414";
    for (var i = 0; i < INKS.length; i++) if (INKS[i].id === ship.ink && INKS[i].hex) return INKS[i].hex;
    return "#141414";
  }

  function stripeHex(ship) {
    for (var i = 0; i < STRIPES.length; i++) if (STRIPES[i].id === ship.stripe) return STRIPES[i].hex;
    return "#a92f2b";
  }

  function normalizeHex(hex) {
    if (!hex) return null;
    var h = String(hex).trim().replace("#", "");
    if (/^[0-9a-fA-F]{3}$/.test(h)) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
    return "#" + h.toLowerCase();
  }

  function capInches(wIn, hIn) {
    var w = wIn;
    var h = hIn;
    var longSide = Math.max(w, h);
    var shortSide = Math.min(w, h);
    var scale = 1;
    if (longSide > MAX_LONG_IN) scale = Math.min(scale, MAX_LONG_IN / longSide);
    if (shortSide > MAX_SHORT_IN) scale = Math.min(scale, MAX_SHORT_IN / shortSide);
    w *= scale;
    h *= scale;
    var clamped = scale < 0.9999;
    if (w < 1) { w = 1; clamped = true; }
    if (h < 1) { h = 1; clamped = true; }
    return { w: w, h: h, clamped: clamped };
  }

  function resolveSheet(spec) {
    var preset = presetById(spec.presetId || "4x6");
    var landscape = !!spec.landscape;
    var wMm, hMm, wPt, hPt, clamped = false, note = "";
    if (preset.id === "custom") {
      var cw = Number(spec.customW);
      var ch = Number(spec.customH);
      if (!isFinite(cw) || cw <= 0) cw = 8;
      if (!isFinite(ch) || ch <= 0) ch = 11;
      var wIn, hIn;
      if (spec.customUnit === "mm") {
        wIn = cw / MM_PER_IN;
        hIn = ch / MM_PER_IN;
      } else {
        wIn = cw;
        hIn = ch;
      }
      var capped = capInches(wIn, hIn);
      clamped = capped.clamped;
      wIn = capped.w;
      hIn = capped.h;
      wPt = wIn * PT_PER_IN;
      hPt = hIn * PT_PER_IN;
      wMm = wIn * MM_PER_IN;
      hMm = hIn * MM_PER_IN;
      if (clamped) note = "Custom size reduced to fit the 8×11 in full sheet.";
    } else if (preset.wIn != null) {
      var pw = preset.wIn;
      var ph = preset.hIn;
      if (landscape) { var tmp = pw; pw = ph; ph = tmp; }
      wPt = pw * PT_PER_IN;
      hPt = ph * PT_PER_IN;
      wMm = pw * MM_PER_IN;
      hMm = ph * MM_PER_IN;
    } else {
      wMm = preset.wMm;
      hMm = preset.hMm;
      if (landscape) { var swap = wMm; wMm = hMm; hMm = swap; }
      wPt = wMm * PT_PER_IN / MM_PER_IN;
      hPt = hMm * PT_PER_IN / MM_PER_IN;
    }
    var name = preset.name;
    if (landscape && preset.id !== "custom") name += " landscape";
    return {
      id: preset.id,
      name: name,
      wMm: wMm,
      hMm: hMm,
      wPt: wPt,
      hPt: hPt,
      clamped: clamped,
      note: note,
      max: !!preset.max
    };
  }

  function Path() {
    this.cmds = [];
    this.x = 0;
    this.y = 0;
    this.sx = 0;
    this.sy = 0;
  }
  Path.prototype.m = function (x, y) {
    this.cmds.push(["M", x, y]);
    this.x = x; this.y = y; this.sx = x; this.sy = y;
    return this;
  };
  Path.prototype.l = function (x, y) {
    this.cmds.push(["L", x, y]);
    this.x = x; this.y = y;
    return this;
  };
  Path.prototype.c = function (x1, y1, x2, y2, x, y) {
    this.cmds.push(["C", x1, y1, x2, y2, x, y]);
    this.x = x; this.y = y;
    return this;
  };
  Path.prototype.z = function () {
    this.cmds.push(["Z"]);
    this.x = this.sx; this.y = this.sy;
    return this;
  };
  Path.prototype.arc = function (cx, cy, r, a0, a1) {
    var sweep = a1 - a0;
    if (Math.abs(sweep) < 1e-6 || r <= 0) return this;
    var steps = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2)));
    var da = sweep / steps;
    for (var i = 0; i < steps; i++) {
      var t0 = a0 + da * i;
      var t1 = t0 + da;
      var p0 = polar(cx, cy, r, t0);
      var p1 = polar(cx, cy, r, t1);
      var k = (4 / 3) * Math.tan(da / 4);
      var c1x = p0.x + k * r * Math.cos(t0);
      var c1y = p0.y + k * r * Math.sin(t0);
      var c2x = p1.x - k * r * Math.cos(t1);
      var c2y = p1.y - k * r * Math.sin(t1);
      if (i === 0 && (this.cmds.length === 0 || Math.hypot(this.x - p0.x, this.y - p0.y) > 1e-4)) this.m(p0.x, p0.y);
      this.c(c1x, c1y, c2x, c2y, p1.x, p1.y);
    }
    return this;
  };

  function polar(cx, cy, r, a) {
    return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) };
  }

  function crescentCmds(cx, cy, rOut, rIn, a0, a1) {
    var p = new Path();
    var start = polar(cx, cy, rOut, a0);
    p.m(start.x, start.y);
    p.arc(cx, cy, rOut, a0, a1);
    var inner = polar(cx, cy, rIn, a1);
    p.l(inner.x, inner.y);
    p.arc(cx, cy, rIn, a1, a0);
    p.z();
    return p.cmds;
  }

  function translateCmds(cmds, dx, dy) {
    return cmds.map(function (c) {
      if (c[0] === "Z") return ["Z"];
      if (c[0] === "M" || c[0] === "L") return [c[0], c[1] + dx, c[2] + dy];
      return ["C", c[1] + dx, c[2] + dy, c[3] + dx, c[4] + dy, c[5] + dx, c[6] + dy];
    });
  }

  function mapCmds(cmds, fn) {
    return cmds.map(function (c) {
      if (c[0] === "Z") return ["Z"];
      if (c[0] === "M" || c[0] === "L") {
        var p = fn(c[1], c[2]);
        return [c[0], p[0], p[1]];
      }
      var p1 = fn(c[1], c[2]);
      var p2 = fn(c[3], c[4]);
      var p3 = fn(c[5], c[6]);
      return ["C", p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]];
    });
  }

  function rotate180Cmds(cmds, width, cap) {
    return mapCmds(cmds, function (x, y) { return [width - x, -cap - y]; });
  }

  function boundsOf(cmds) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    var cx = 0, cy = 0, sx = 0, sy = 0;
    function add(x, y) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    for (var i = 0; i < cmds.length; i++) {
      var c = cmds[i];
      if (c[0] === "M") {
        cx = c[1]; cy = c[2]; sx = cx; sy = cy; add(cx, cy);
      } else if (c[0] === "L") {
        cx = c[1]; cy = c[2]; add(cx, cy);
      } else if (c[0] === "C") {
        for (var s = 1; s <= 14; s++) {
          var t = s / 14, mt = 1 - t;
          var x = mt * mt * mt * cx + 3 * mt * mt * t * c[1] + 3 * mt * t * t * c[3] + t * t * t * c[5];
          var y = mt * mt * mt * cy + 3 * mt * mt * t * c[2] + 3 * mt * t * t * c[4] + t * t * t * c[6];
          add(x, y);
        }
        cx = c[5]; cy = c[6];
      } else if (c[0] === "Z") {
        cx = sx; cy = sy;
      }
    }
    if (!isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0, empty: true };
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY, empty: false };
  }

  function finalize(paths, pad) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    var boxes = paths.map(function (p) { return boundsOf(p.cmds); });
    for (var i = 0; i < boxes.length; i++) {
      if (boxes[i].empty) continue;
      if (boxes[i].minX < minX) minX = boxes[i].minX;
      if (boxes[i].minY < minY) minY = boxes[i].minY;
      if (boxes[i].maxX > maxX) maxX = boxes[i].maxX;
      if (boxes[i].maxY > maxY) maxY = boxes[i].maxY;
    }
    if (!isFinite(minX)) return { paths: [], w: 0, h: 0 };
    var dx = pad - minX;
    var dy = pad - minY;
    return {
      paths: paths.map(function (p) {
        var o = { fill: p.fill, cmds: translateCmds(p.cmds, dx, dy) };
        if (p.stroke) { o.stroke = p.stroke; o.strokeWidth = p.strokeWidth; }
        if (p.outlineOnly) o.outlineOnly = true;
        return o;
      }),
      w: maxX - minX + pad * 2,
      h: maxY - minY + pad * 2
    };
  }

  function cmdsToD(cmds) {
    var parts = [];
    for (var i = 0; i < cmds.length; i++) {
      var c = cmds[i];
      if (c[0] === "Z") { parts.push("Z"); continue; }
      var bits = [c[0]];
      for (var k = 1; k < c.length; k++) bits.push(String(round3(c[k])));
      parts.push(bits.join(" "));
    }
    return parts.join("");
  }

  function fontSizeForCap(font, capMm) {
    var capUnits = 688;
    if (font.tables && font.tables.os2 && font.tables.os2.sCapHeight) capUnits = font.tables.os2.sCapHeight;
    else {
      var H = font.charToGlyph("H");
      if (H && H.yMax) capUnits = H.yMax;
    }
    return capMm * font.unitsPerEm / capUnits;
  }

  function glyphCmds(glyph, fontSize) {
    var path = glyph.getPath(0, 0, fontSize);
    var cmds = [];
    var cx = 0, cy = 0;
    var list = path.commands;
    for (var i = 0; i < list.length; i++) {
      var cmd = list[i];
      if (cmd.type === "M") {
        cmds.push(["M", cmd.x, cmd.y]); cx = cmd.x; cy = cmd.y;
      } else if (cmd.type === "L") {
        cmds.push(["L", cmd.x, cmd.y]); cx = cmd.x; cy = cmd.y;
      } else if (cmd.type === "C") {
        cmds.push(["C", cmd.x1, cmd.y1, cmd.x2, cmd.y2, cmd.x, cmd.y]);
        cx = cmd.x; cy = cmd.y;
      } else if (cmd.type === "Q") {
        var x1 = cx + (2 / 3) * (cmd.x1 - cx);
        var y1 = cy + (2 / 3) * (cmd.y1 - cy);
        var x2 = cmd.x + (2 / 3) * (cmd.x1 - cmd.x);
        var y2 = cmd.y + (2 / 3) * (cmd.y1 - cmd.y);
        cmds.push(["C", x1, y1, x2, y2, cmd.x, cmd.y]);
        cx = cmd.x; cy = cmd.y;
      } else if (cmd.type === "Z") {
        cmds.push(["Z"]);
      }
    }
    return cmds;
  }

  function layoutText(font, text, fontSize) {
    var glyphs = font.stringToGlyphs(text);
    var scale = fontSize / font.unitsPerEm;
    var xScale = RATIOS.widthScale || 1;
    var spacing = RATIOS.letterSpacing * fontSize * xScale;
    var capUnits = 688;
    if (font.tables && font.tables.os2 && font.tables.os2.sCapHeight) capUnits = font.tables.os2.sCapHeight;
    var capMm = fontSize * capUnits / font.unitsPerEm;
    var spaceMm = (RATIOS.spaceToCap || 0) * capMm;
    var items = [];
    var x = 0;
    for (var i = 0; i < glyphs.length; i++) {
      var g = glyphs[i];
      items.push({ glyph: g, x: x });
      var adv = (g.advanceWidth || 0) * scale * xScale;
      if (g.unicode === 32 && adv < spaceMm) adv = spaceMm;
      x += adv;
      if (i < glyphs.length - 1) {
        var kern = 0;
        try { kern = font.getKerningValue(g, glyphs[i + 1]) || 0; } catch (err) { kern = 0; }
        x += kern * scale * xScale + spacing;
      }
    }
    return { items: items, width: x, fontSize: fontSize, xScale: xScale };
  }

  function straightCmds(font, text, fontSize) {
    var laid = layoutText(font, text, fontSize);
    var xScale = laid.xScale || 1;
    var cmds = [];
    for (var i = 0; i < laid.items.length; i++) {
      var it = laid.items[i];
      var gcmds = glyphCmds(it.glyph, fontSize);
      if (xScale !== 1) gcmds = mapCmds(gcmds, function (x, y) { return [x * xScale, y]; });
      cmds = cmds.concat(translateCmds(gcmds, it.x, 0));
    }
    return { cmds: cmds, width: laid.width };
  }

  function smileCmds(font, text, fontSize, capMm, sagFactor, sagWidth) {
    var laid = layoutText(font, text, fontSize);
    var width = Math.max(laid.width, 0.2);
    var xScale = laid.xScale || 1;
    var s = sagWidth ? width * sagWidth : capMm * (sagFactor || 0.9);
    var maxS = width * 0.18;
    var minS = Math.min(width * 0.055, Math.max(capMm * 0.3, 0.08));
    if (!(s > 0)) s = minS;
    if (s > maxS) s = maxS;
    if (s < minS) s = minS;
    var used = (width * width) / (8 * s) + s / 2;
    var angle = width / used;
    var maxAngle = 80 * Math.PI / 180;
    var adjusted = false;
    if (angle > maxAngle) {
      used = width / maxAngle;
      angle = maxAngle;
      s = used - Math.sqrt(Math.max(0, used * used - (width / 2) * (width / 2)));
      adjusted = true;
    }
    var cmds = [];
    for (var i = 0; i < laid.items.length; i++) {
      var it = laid.items[i];
      var gcmds = glyphCmds(it.glyph, fontSize);
      var theta0 = (it.x - width / 2) / used;
      var mapped = mapCmds(gcmds, function (x, y) {
        var ang = theta0 + (x * xScale) / used;
        var rad = used + y;
        return [Math.sin(ang) * rad, Math.cos(ang) * rad];
      });
      cmds = cmds.concat(mapped);
    }
    return { cmds: cmds, width: width, radius: used, angle: angle, sagitta: s, adjusted: adjusted };
  }

  // Movie: the name follows a curve parallel to the registry, sharing its center.
  function movieNameCmds(font, text, fontSize, capMm, regLayout, regCap, sag, sagWidth) {
    var fallback = smileCmds(font, text, fontSize, capMm, sag, sagWidth);
    if (!regLayout) return fallback;
    var laid = layoutText(font, text, fontSize);
    var width = Math.max(laid.width, 0.2);
    var gap = Math.max(0.45, capMm * (RATIOS.nameGap || 1.56));
    var radius = regLayout.radius - regCap - gap;
    if (radius <= capMm || width / radius > 120 * Math.PI / 180) return fallback;
    var cmds = [];
    for (var i = 0; i < laid.items.length; i++) {
      var it = laid.items[i];
      var theta0 = (it.x - width / 2) / radius;
      cmds = cmds.concat(mapCmds(glyphCmds(it.glyph, fontSize), function (x, y) {
        var ang = theta0 + (x * (laid.xScale || 1)) / radius;
        var rad = radius + y;
        return [Math.sin(ang) * rad, Math.cos(ang) * rad];
      }));
    }
    return { cmds: cmds, width: width, radius: radius, angle: width / radius, concentric: true };
  }

  function saucerPaths(nameLayout, regLayout, nameCap, ink) {
    if (nameLayout && regLayout && nameLayout.concentric) {
      return [
        { cmds: nameLayout.cmds, fill: ink },
        { cmds: regLayout.cmds, fill: ink }
      ];
    }
    if (nameLayout && regLayout) {
      var nb = boundsOf(nameLayout.cmds);
      var rb = boundsOf(regLayout.cmds);
      var regCx = (rb.minX + rb.maxX) / 2;
      var nameCx = (nb.minX + nb.maxX) / 2;
      var gap = Math.max(0.45, nameCap * (RATIOS.nameGap || 1.56));
      var dy = rb.minY - gap - nb.maxY;
      return [
        { cmds: translateCmds(nameLayout.cmds, regCx - nameCx, dy), fill: ink },
        { cmds: regLayout.cmds, fill: ink }
      ];
    }
    if (nameLayout) return [{ cmds: nameLayout.cmds, fill: ink }];
    if (regLayout) return [{ cmds: regLayout.cmds, fill: ink }];
    return [];
  }

  function piece(id, kind, label, paths, pad) {
    var fin = finalize(paths, pad == null ? 0.12 : pad);
    return {
      id: id,
      kind: kind,
      label: label,
      w: fin.w,
      h: fin.h,
      paths: fin.paths
    };
  }

  function barSeg(x0, x1, top, bot, shearL, shearR) {
    var p = new Path();
    p.m(x0 + shearL, top);
    p.l(x1 + shearR, top);
    p.l(x1, bot);
    p.l(x0, bot);
    p.z();
    return p.cmds;
  }

  function buildPennant(opts) {
    var t = Math.max(opts.thickness, 0.15);
    var cap = opts.cap || t;
    var textW = opts.textWidth || 0;
    var shear = t * 0.92;
    var tipW = t * 1.45;
    var notch = t * 0.48;
    var cresR = t * 0.92;
    var minTail = Math.max(t * 2.2, textW * 0.55);
    var length = Math.max(opts.length, tipW + notch + textW + minTail * 2);
    var overhang = Math.max(cresR * 0.15, (cap - t) / 2) + cresR * 0.55;
    var cy = overhang + t / 2;
    var top = cy - t / 2;
    var bot = cy + t / 2;
    var paths = [
      { cmds: barSeg(0, tipW, top, bot, shear, shear), fill: opts.stripe }
    ];
    var textCmds = null;
    var ink = null;
    if (opts.textCmds && textW > 0) {
      textCmds = opts.turn ? rotate180Cmds(opts.textCmds, textW, cap) : opts.textCmds;
      ink = boundsOf(textCmds);
    }
    var body0 = tipW + notch;
    var body1 = length;
    // Pennant narrows evenly from full thickness at the front of the body to
    // about 1/3 of that thickness at the aft end (Brent's reference sheet).
    var aftFrac = 1 / 3;
    function halfAt(x) {
      var f = (x - body0) / Math.max(0.01, body1 - body0);
      f = Math.max(0, Math.min(1, f));
      return (t / 2) * (1 - (1 - aftFrac) * f);
    }
    // Segment from x0 to x1. slantL / slantR shift the top edge right, keeping
    // the forward bevel angle; the aft end is cut square.
    function taperPoly(x0, x1, slantL, slantR) {
      var p = new Path();
      p.m(x0 + slantL, cy - halfAt(x0));
      p.l(x1 + slantR, cy - halfAt(x1));
      p.l(x1, cy + halfAt(x1));
      p.l(x0, cy + halfAt(x0));
      p.z();
      return p.cmds;
    }
    if (ink && !ink.empty) {
      var pad = Math.max(t * 0.34, 0.08);
      var inkW = Math.max(0.2, ink.maxX - ink.minX);
      var gapW = inkW + pad * 2;
      var room = Math.max(0.2, body1 - body0);
      var gapL = body0 + Math.max(0, (room - gapW) / 2);
      var gapR = Math.min(body1, gapL + gapW);
      if (gapL - body0 > 0.12) paths.push({ cmds: taperPoly(body0, gapL, shear, 0), fill: opts.stripe });
      if (body1 - gapR > 0.12) paths.push({ cmds: taperPoly(gapR, body1, 0, 0), fill: opts.stripe });
      var textX = gapL + Math.max(0, (gapR - gapL - inkW) / 2) - ink.minX;
      var baseline = cy + cap / 2;
      paths.push({ cmds: translateCmds(textCmds, textX, baseline), fill: opts.ink });
    } else {
      paths.push({ cmds: taperPoly(body0, body1, shear, 0), fill: opts.stripe });
    }
    var ccx = tipW + notch * 0.5 + shear * 0.42;
    var cres = crescentCmds(ccx, cy, cresR, cresR * 0.58, -Math.PI / 2 - 1.15, -Math.PI / 2 + 1.15);
    paths.push({ cmds: cres, fill: CRESCENT });
    return { paths: paths, length: length, thickness: t, chevron: tipW + notch };
  }

  // TNG nacelle pennant, after Brent's reference "33 (A)": gold arrowhead tip
  // with a dark outline, a short solid red head with a chevron-notched front,
  // then two thin parallel red pinstripes running aft with an open gap between
  // them, ending in matching slanted tips. Drawn with the forward end on the
  // left; opts.mirror flips it for the port nacelle.
  function buildTngPennant(opts) {
    var t = Math.max(opts.thickness, 0.15);
    var H = t * 1.7;
    var stripe = opts.stripe;
    var length = Math.max(opts.length, H * 8);
    var ow = Math.max(0.05, H * 0.07);
    var headL = H * 1.15;
    var notch = H * 0.42;
    var gapTip = H * 0.16;
    var arrowL = H * 1.2;
    var lineW = H * 0.2;
    var aftBevel = H * 0.45;
    var cy = H / 2 + ow * 2;
    var top = cy - H / 2;
    var bot = cy + H / 2;
    var x0 = ow * 2;
    var paths = [];
    function poly(pts) {
      var p = new Path();
      p.m(pts[0][0], pts[0][1]);
      for (var i = 1; i < pts.length; i++) p.l(pts[i][0], pts[i][1]);
      p.z();
      return p.cmds;
    }
    // Gold arrowhead pointing forward (left), dark outline.
    var ax = x0 + arrowL;
    paths.push({ cmds: poly([[x0, cy], [ax, top - ow], [ax - H * 0.28, cy], [ax, bot + ow]]), fill: "#1d1d1d" });
    paths.push({ cmds: poly([[x0 + ow * 2.2, cy], [ax - ow * 1.2, top + ow * 0.6], [ax - H * 0.28 - ow * 0.6, cy], [ax - ow * 1.2, bot - ow * 0.6]]), fill: CRESCENT });
    // Solid forward head: front edge notched to nest behind the arrowhead.
    var hx0 = ax + gapTip;
    var hx1 = hx0 + headL;
    paths.push({ cmds: poly([[hx0 + notch, top], [hx1, top], [hx1, bot], [hx0 + notch, bot], [hx0, cy]]), fill: stripe });
    // Twin pinstripes.
    var px0 = hx1;
    var px1 = x0 + length;
    paths.push({ cmds: poly([[px0, top], [px1, top], [px1 - aftBevel, top + lineW], [px0, top + lineW]]), fill: stripe });
    paths.push({ cmds: poly([[px0, bot - lineW], [px1 - aftBevel, bot - lineW], [px1, bot], [px0, bot]]), fill: stripe });
    var out = paths;
    if (opts.mirror) {
      var w = px1 + ow * 2;
      out = paths.map(function (pth) {
        return { cmds: mapCmds(pth.cmds, function (x, y) { return [w - x, y]; }), fill: pth.fill };
      });
    }
    return { paths: out, length: length, thickness: H, chevron: hx1 };
  }

  function facePair(fontOrFonts) {
    if (fontOrFonts && fontOrFonts.name && fontOrFonts.registry) {
      return { name: fontOrFonts.name, registry: fontOrFonts.registry };
    }
    return { name: fontOrFonts, registry: fontOrFonts };
  }

  function missingChars(font, text) {
    var missing = "";
    if (!font || !text) return missing;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (ch === " ") continue;
      var g = null;
      try { g = font.charToGlyph(ch); } catch (err) { g = null; }
      if (!g || g.name === ".notdef" || g.index === 0) {
        if (missing.indexOf(ch) < 0) missing += ch;
      }
    }
    return missing;
  }

  var TNG_BLUE = "#141414"; // black fill (standard Black ink); saucer registries add the red outline
  var TNG_OUTLINE = "#c5413c";

  // Red outline drawn behind the fill: a same-shape copy with a stroke, then the fill.
  function outlinePaths(paths, stroke, width) {
    var out = [];
    for (var i = 0; i < paths.length; i++) {
      out.push({ cmds: paths[i].cmds, fill: stroke, stroke: stroke, strokeWidth: width, outlineOnly: true });
    }
    for (var j = 0; j < paths.length; j++) out.push(paths[j]);
    return out;
  }

  function buildShip(ship, fontOrFonts) {
    if (ship && ship.kind === "klingon") {
      var kf = fontOrFonts && fontOrFonts.klingon ? fontOrFonts.klingon : null;
      return buildKlingon(ship, kf);
    }
    var faces = facePair(fontOrFonts);
    var nameFont = faces.name;
    var regFont = faces.registry;
    var Dreal = realSaucerM(ship);
    var scale = scaleOf(ship);
    var artwork = clamp(Number(ship.artwork) || 100, 25, 250) / 100;
    var D = Dreal * 1000 / scale;
    var curveKey = RATIOS.curves[ship.curve] ? ship.curve : "hull";
    var curve = RATIOS.curves[curveKey];
    var ink = inkHex(ship);
    var era = (fontOrFonts && fontOrFonts.era) || ship.era || "tos";
    // TNG default look: saucer name in plain black with no outline, and saucer
    // registries in black with a red outline. Choosing another ink swatch overrides it.
    var movie = era === "movie";
    // Movie keeps TNG colors, outlines, and pennants.
    if (movie) era = "tng";
    var tngStyle = era === "tng" && (!ship.ink || ship.ink === "black");
    var saucerInk = tngStyle ? TNG_BLUE : ink;
    var stripe = stripeHex(ship);
    var marks = ship.marks || {};
    var name = (ship.name || "").trim().toUpperCase();
    var registry = (ship.registry || "").trim().toUpperCase();
    var nacelles = nacelleCount(ship);

    var nameCap = RATIOS.nameCap * D * artwork;
    var regCap = RATIOS.registryCap * D * artwork;
    var nacCap = RATIOS.nacelleCap * D * artwork;
    var secCap = RATIOS.secondaryCap * D * artwork;
    var nameFs = fontSizeForCap(nameFont, nameCap);
    var regFs = fontSizeForCap(regFont, regCap);
    var nacFs = fontSizeForCap(regFont, nacCap);
    var secFs = fontSizeForCap(regFont, secCap);

    var sag = curve.sag || 0.9;
    var sagWidth = curve.sagWidth || 0;
    var nameLayout = name ? straightCmds(nameFont, name, nameFs) : null;
    var regLayout = registry ? smileCmds(regFont, registry, regFs, regCap, sag, sagWidth) : null;
    var botLayout = registry ? smileCmds(regFont, registry, regFs, regCap, sag, sagWidth) : null;
    if (movie && name) nameLayout = movieNameCmds(nameFont, name, nameFs, nameCap, regLayout, regCap, sag, sagWidth);
    var nacStraight = registry ? straightCmds(regFont, registry, nacFs) : null;
    var secStraight = registry ? straightCmds(regFont, registry, secFs) : null;

    var stripeThk = nacCap * RATIOS.stripeToCap;
    var stripeMin = RATIOS.stripeLen * D * artwork;
    var pennant = null;
    if (stripe && nacStraight) {
      pennant = buildPennant({
        length: stripeMin,
        thickness: stripeThk,
        cap: nacCap,
        textWidth: nacStraight.width,
        textCmds: nacStraight.cmds,
        stripe: stripe,
        ink: ink
      });
    } else if (stripe) {
      pennant = buildPennant({
        length: stripeMin,
        thickness: stripeThk,
        cap: nacCap,
        textWidth: 0,
        stripe: stripe,
        ink: ink
      });
    }

    var metrics = {
      saucerM: Dreal,
      scale: scale,
      saucerMm: D,
      artwork: artwork,
      curve: curveKey,
      nacelles: nacelles,
      ink: ink,
      stripe: stripe,
      nameCapMm: nameCap,
      nameWidthMm: nameLayout ? nameLayout.width : 0,
      regCapMm: regCap,
      regInnerMm: regLayout ? regLayout.radius - regCap : 0,
      regOuterMm: regLayout ? regLayout.radius : 0,
      regWidthMm: regLayout ? regLayout.width : 0,
      regAngleDeg: regLayout ? regLayout.angle * 180 / Math.PI : 0,
      regSagittaMm: regLayout ? regLayout.sagitta : 0,
      bottomInnerMm: botLayout ? botLayout.radius - regCap : 0,
      bottomOuterMm: botLayout ? botLayout.radius : 0,
      nacelleCapMm: nacCap,
      nacelleLenMm: nacStraight ? nacStraight.width : 0,
      secondaryCapMm: secCap,
      stripeLenMm: pennant ? pennant.length : stripeMin,
      stripeThkMm: stripe ? stripeThk : 0,
      chevronMm: pennant ? pennant.chevron : stripeThk * 1.7,
      warnings: []
    };
    if (D < 1) metrics.warnings.push("Saucer is under 1 mm. Check the diameter unit (meters or millimeters).");
    if (nameCap < 0.35 || (registry && nacCap < 0.35)) {
      metrics.warnings.push("Some lettering is under 0.35 mm and may not hold on a desktop printer.");
    }
    var missName = missingChars(nameFont, name);
    var missReg = missingChars(regFont, registry);
    if (missName) metrics.warnings.push("The ship-name font has no glyph for " + missName + ".");
    if (missReg) metrics.warnings.push("The registry font has no glyph for " + missReg + ".");

    var pieces = [];
    var sid = ship.id;
    var who = name || registry || "Ship";

    if (marks.top && (nameLayout || regLayout)) {
      var topKind = nameLayout && regLayout ? "saucer" : (nameLayout ? "name" : "registry-top");
      var topLabel = nameLayout && regLayout ? who + " · saucer name and registry" : (nameLayout ? who + " · saucer name" : who + " · saucer registry");
      var topPaths = saucerPaths(nameLayout, regLayout, nameCap, saucerInk);
      // Only the curved top saucer registry gets the red outline; the ship name stays plain.
      var topOutlined = tngStyle && !!regLayout;
      if (topOutlined) {
        if (nameLayout) {
          // saucerPaths returns [name, registry]: outline only the registry, drawn behind both fills.
          var regOutlined = outlinePaths([topPaths[1]], TNG_OUTLINE, nameCap * 0.2);
          topPaths = [regOutlined[0], topPaths[0], regOutlined[1]];
        } else {
          topPaths = outlinePaths(topPaths, TNG_OUTLINE, nameCap * 0.2);
        }
      }
      pieces.push(piece(sid + ":" + topKind, topKind, topLabel, topPaths, 0.1 + (topOutlined ? nameCap * 0.1 : 0)));
    }
    if (marks.bottom && botLayout) {
      var botPaths = [{ cmds: botLayout.cmds, fill: saucerInk }];
      if (tngStyle) botPaths = outlinePaths(botPaths, TNG_OUTLINE, nameCap * 0.2);
      pieces.push(piece(sid + ":registry-bottom", "registry-bottom", who + " · bottom saucer registry", botPaths, 0.1 + (tngStyle ? nameCap * 0.1 : 0)));
    }

    var wantPennant = !!(marks.pennants && stripe && pennant);
    var wantNacelle = !!(marks.nacelles && nacStraight);
    if (wantPennant && era === "tng") {
      // TNG: twin-pinstripe pennants (reference 33 (A)). The nacelle registry
      // is not cut into the stripes; it prints as its own line beside them.
      if (nacelles === 2) {
        var tngOpp = buildTngPennant({ length: stripeMin, thickness: stripeThk, stripe: stripe, mirror: true });
        pieces.push(piece(sid + ":pennant-opposite", "pennant-opposite", who + " · port nacelle pennant", tngOpp.paths, 0.1));
      }
      var tngPen = buildTngPennant({ length: stripeMin, thickness: stripeThk, stripe: stripe });
      pieces.push(piece(sid + ":pennant", "pennant", who + " · nacelle pennant", tngPen.paths, 0.1));
      metrics.stripeLenMm = tngPen.length;
      metrics.chevronMm = tngPen.chevron;
      if (wantNacelle) {
        if (nacelles === 2) {
          var tngTurn = rotate180Cmds(nacStraight.cmds, nacStraight.width, nacCap);
          pieces.push(piece(sid + ":nacelle-opposite", "nacelle-opposite", who + " · nacelle registry, rotated 180°", [{ cmds: tngTurn, fill: ink }], 0.1));
        }
        pieces.push(piece(sid + ":nacelle", "nacelle", who + " · nacelle registry", [{ cmds: nacStraight.cmds, fill: ink }], 0.1));
      }
    } else if (wantPennant) {
      if (nacelles === 2) {
        var turned = buildPennant({
          length: stripeMin,
          thickness: stripeThk,
          cap: nacCap,
          textWidth: wantNacelle ? nacStraight.width : 0,
          textCmds: wantNacelle ? nacStraight.cmds : null,
          turn: true,
          stripe: stripe,
          ink: ink
        });
        pieces.push(piece(sid + ":pennant-opposite", "pennant-opposite", who + " · nacelle registry, rotated 180°", turned.paths, 0.1));
      }
      var normal = buildPennant({
        length: stripeMin,
        thickness: stripeThk,
        cap: nacCap,
        textWidth: wantNacelle ? nacStraight.width : 0,
        textCmds: wantNacelle ? nacStraight.cmds : null,
        turn: false,
        stripe: stripe,
        ink: ink
      });
      pieces.push(piece(sid + ":pennant", "pennant", who + " · nacelle registry", normal.paths, 0.1));
      metrics.stripeLenMm = normal.length;
      metrics.chevronMm = normal.chevron;
    } else if (wantNacelle) {
      if (nacelles === 2) {
        var turnedCmds = rotate180Cmds(nacStraight.cmds, nacStraight.width, nacCap);
        pieces.push(piece(sid + ":nacelle-opposite", "nacelle-opposite", who + " · nacelle registry, rotated 180°", [{ cmds: turnedCmds, fill: ink }], 0.1));
      }
      pieces.push(piece(sid + ":nacelle", "nacelle", who + " · nacelle registry", [{ cmds: nacStraight.cmds, fill: ink }], 0.1));
    }

    if (marks.secondary && secStraight) {
      pieces.push(piece(sid + ":secondary-opposite", "secondary-opposite", who + " · secondary hull, rotated 180°", [{ cmds: rotate180Cmds(secStraight.cmds, secStraight.width, secCap), fill: ink }], 0.08));
      pieces.push(piece(sid + ":secondary", "secondary", who + " · secondary hull", [{ cmds: secStraight.cmds, fill: ink }], 0.08));
    }

    pieces = pieces.filter(function (p) { return p.w > 0.05 && p.h > 0.05; });
    var printedD = D * artwork;
    var spacing = {
      rightGap: stripe ? stripeThk * (RATIOS.stripePairGap || 2) : 0,
      colGap: printedD * (RATIOS.columnGap || 0),
      rowGap: printedD * (RATIOS.rowGap || 0)
    };
    return { ship: ship, metrics: metrics, pieces: pieces, spacing: spacing };
  }

  // Klingon markings: straight text in Klingon.ttf, scaled so the printed ink
  // (top of the tallest glyph to the bottom of the lowest) is exactly heightMm tall.
  function klingonHeight(ship) {
    var h = Number(ship.klingonHeightMm);
    if (!isFinite(h) || h <= 0) h = 2.2;
    return clamp(h, 0.5, 40);
  }

  function klingonCopies(ship) {
    var n = Math.round(Number(ship.copies));
    if (!isFinite(n) || n < 1) n = 1;
    return Math.min(50, n);
  }

  function klingonCmds(font, text, heightMm) {
    var fs = heightMm * font.unitsPerEm / 700;
    var laid = null;
    for (var pass = 0; pass < 4; pass++) {
      laid = straightCmds(font, text, fs);
      var b = boundsOf(laid.cmds);
      var h = b.maxY - b.minY;
      if (!(h > 0)) break;
      if (Math.abs(h - heightMm) < 1e-6) break;
      fs = fs * heightMm / h;
    }
    return straightCmds(font, text, fs);
  }

  function klingonOrientation(ship) {
    return ship && ship.klingonOrientation === "sideways" ? "sideways" : "horizontal";
  }

  // Sideways: rotate the text 90 degrees clockwise, so it reads bottom to top.
  function rotate90Cmds(cmds) {
    return mapCmds(cmds, function (x, y) { return [-y, x]; });
  }

  function buildKlingon(ship, font) {
    var text = String(ship.name == null ? "" : ship.name).trim();
    var heightMm = klingonHeight(ship);
    var copies = klingonCopies(ship);
    var ink = inkHex(ship);
    var pieces = [];
    var metrics = { klingon: true, textHeightMm: heightMm, copies: copies, widthMm: null, missing: font ? missingChars(font, text) : "" };
    if (font && text) {
      var laid = klingonCmds(font, text, heightMm);
      var cmds = klingonOrientation(ship) === "sideways" ? rotate90Cmds(laid.cmds) : laid.cmds;
      var bb = boundsOf(cmds);
      metrics.widthMm = bb.maxX - bb.minX;
      metrics.actualHeightMm = bb.maxY - bb.minY;
      for (var c = 0; c < copies; c++) {
        pieces.push(piece(ship.id + ":klingon:" + (c + 1), "klingon", text + " - Klingon marking " + (c + 1) + " of " + copies, [{ cmds: cmds, fill: ink }], 0.1));
      }
    }
    pieces = pieces.filter(function (p) { return p.w > 0.05 && p.h > 0.05; });
    return { ship: ship, metrics: metrics, pieces: pieces, spacing: { rightGap: 0, colGap: 0, rowGap: 0 } };
  }

  function calibration(pageW, pageH, margin, font) {
    var avail = pageW - margin * 2;
    var length = 0;
    var inches = 0;
    if (avail >= 54) { length = 50.8; inches = 2; }
    else if (avail >= 28) { length = 25.4; inches = 1; }
    else return null;
    var cap = 1.7;
    var fs = fontSizeForCap(font, cap);
    var label = inches === 2 ? "2 in  ·  50.8 mm" : "1 in  ·  25.4 mm";
    var laid = straightCmds(font, label, fs);
    var reserve = 10.5;
    var yBase = pageH - margin - 2.4;
    var x0 = margin;
    var paths = [];
    var ink = "#141414";
    function rect(x, y, w, h) {
      var p = new Path();
      p.m(x, y); p.l(x + w, y); p.l(x + w, y + h); p.l(x, y + h); p.z();
      paths.push({ cmds: p.cmds, fill: ink });
    }
    rect(x0, yBase, length, 0.18);
    var i, x;
    for (i = 0; i <= inches * 8; i++) {
      x = x0 + (i / 8) * MM_PER_IN;
      if (x > x0 + length + 0.01) break;
      var major = i % 8 === 0;
      var mid = i % 4 === 0;
      var th = major ? 2.3 : mid ? 1.5 : 0.85;
      rect(x - 0.07, yBase - th, major ? 0.18 : 0.12, th);
    }
    for (i = 0; i <= Math.round(length); i += 5) {
      x = x0 + i;
      if (x > x0 + length + 0.01) break;
      var tall = i % 10 === 0;
      rect(x - 0.06, yBase + 0.18, 0.12, tall ? 1.5 : 0.8);
    }
    var text = finalize([{ cmds: laid.cmds, fill: ink }], 0);
    var tx = x0;
    var ty = yBase - 2.7 - cap;
    if (ty < 0.4) ty = yBase + 1.8;
    paths.push({ cmds: translateCmds(text.paths[0].cmds, tx - 0.1, ty), fill: ink });
    return { paths: paths, reserve: reserve, length: length };
  }

  function cropMarks(pageW, pageH) {
    var len = 3.2;
    var t = 0.14;
    var paths = [];
    var ink = "#1a1a1a";
    function arm(x, y, w, h) {
      var p = new Path();
      p.m(x, y); p.l(x + w, y); p.l(x + w, y + h); p.l(x, y + h); p.z();
      paths.push({ cmds: p.cmds, fill: ink });
    }
    var corners = [
      [0, 0, 1, 1],
      [pageW, 0, -1, 1],
      [0, pageH, 1, -1],
      [pageW, pageH, -1, -1]
    ];
    for (var i = 0; i < corners.length; i++) {
      var c = corners[i];
      if (c[2] > 0) arm(0, c[1] === 0 ? 0 : pageH - t, len, t);
      else arm(pageW - len, c[1] === 0 ? 0 : pageH - t, len, t);
      if (c[3] > 0) arm(c[0] === 0 ? 0 : pageW - t, 0, t, len);
      else arm(c[0] === 0 ? 0 : pageW - t, pageH - len, t, len);
    }
    return paths;
  }

  function sheetPrice(sheet) {
    var id = sheet && sheet.id;
    var tier;
    var print;
    if (id === "4x6" || id === "a6") { tier = "Quarter sheet"; print = 10.95; }
    else if (id === "a5" || id === "5x7") { tier = "Half sheet"; print = 19.95; }
    else if (id === "full" || id === "letter") { tier = "Full sheet"; print = 29.95; }
    else {
      var wIn = (sheet.wMm || 0) / MM_PER_IN;
      var hIn = (sheet.hMm || 0) / MM_PER_IN;
      var longSide = Math.max(wIn, hIn);
      var shortSide = Math.min(wIn, hIn);
      if (shortSide <= 4.25 && longSide <= 6.1) { tier = "Quarter sheet"; print = 10.95; }
      else if (shortSide <= 5.95 && longSide <= 8.35) { tier = "Half sheet"; print = 19.95; }
      else { tier = "Full sheet"; print = 29.95; }
      tier += " · custom";
    }
    var setup = 0; // Custom Decal Builder orders have no file setup fee.
    return { tier: tier, print: print, setup: setup, total: Math.round((print + setup) * 100) / 100 };
  }

  root.LMSGeo = {
    CALIB_RESERVE: 10.5,
    CLASSES: CLASSES,
    SCALES: SCALES,
    MIN_SCALE_N: MIN_SCALE_N,
    PRESETS: PRESETS,
    INKS: INKS,
    STRIPES: STRIPES,
    RATIOS: RATIOS,
    CRESCENT: CRESCENT,
    MM_PER_IN: MM_PER_IN,
    PT_PER_IN: PT_PER_IN,
    classById: classById,
    presetById: presetById,
    resolveSheet: resolveSheet,
    sheetPrice: sheetPrice,
    realSaucerM: realSaucerM,
    scaleOf: scaleOf,
    nacelleCount: nacelleCount,
    inkHex: inkHex,
    stripeHex: stripeHex,
    normalizeHex: normalizeHex,
    buildShip: buildShip,
    klingonHeight: klingonHeight,
    klingonCopies: klingonCopies,
    klingonOrientation: klingonOrientation,
    calibration: calibration,
    cropMarks: cropMarks,
    cmdsToD: cmdsToD,
    fmtMm: fmtMm,
    fmtIn: fmtIn,
    fmtBoth: fmtBoth,
    boundsOf: boundsOf
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
