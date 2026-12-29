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
        if (p.klingonLogo) o.klingonLogo = p.klingonLogo;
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
  // Movie emblem redrawn from Brent's reference. Drawn pointing forward (left).
  function movieEmblemPaths(x, cy, diameter) {
    var scale = diameter / 180;
    var black = "#141414", red = "#d34330", gray = "#a2a39d";
    function arc(cx, y, r) {
      var p = new Path();
      p.m(cx + r, y);
      var k = r * 0.5522847498;
      p.c(cx + r, y + k, cx + k, y + r, cx, y + r);
      p.c(cx - k, y + r, cx - r, y + k, cx - r, y);
      p.c(cx - r, y - k, cx - k, y - r, cx, y - r);
      p.c(cx + k, y - r, cx + r, y - k, cx + r, y);
      p.z();
      return p.cmds;
    }
    var outer = new Path();
    outer.m(14, 64);
    outer.c(76, 72, 169, 91, 243, 132);
    outer.c(178, 169, 91, 198, 6, 211);
    outer.c(39, 184, 87, 143, 98, 115);
    outer.c(106, 94, 57, 81, 14, 64);
    outer.z();

    var inner = new Path();
    inner.m(65, 77);
    inner.c(120, 84, 178, 104, 225, 133);
    inner.c(177, 162, 99, 190, 32, 200);
    inner.c(58, 175, 96, 145, 104, 123);
    inner.c(112, 101, 91, 88, 65, 77);
    inner.z();

    return [
      { cmds: arc(120, 134.5, 90), fill: black },
      { cmds: arc(120, 134.5, 82), fill: red },
      { cmds: outer.cmds, fill: black },
      { cmds: inner.cmds, fill: gray }
    ].map(function (p) {
      return {
        fill: p.fill,
        cmds: mapCmds(p.cmds, function (px, py) {
          return [x + (243 - px) * scale, cy + (py - 134.5) * scale];
        })
      };
    });
  }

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
    var pxEnd = 0;
    function poly(pts) {
      var p = new Path();
      p.m(pts[0][0], pts[0][1]);
      for (var i = 1; i < pts.length; i++) p.l(pts[i][0], pts[i][1]);
      p.z();
      return p.cmds;
    }
    // Gold arrowhead pointing forward (left), dark outline.
    var ax = x0 + arrowL;
    if (opts.movie) {
      var emblemH = H * 2.5;
      paths = paths.concat(movieEmblemPaths(x0, cy, emblemH));
      // Leave room behind the two aft tips as well as the circle.
      ax = x0 + emblemH * (243 - 6) / 180;
    } else {
    paths.push({ cmds: poly([[x0, cy], [ax, top - ow], [ax - H * 0.28, cy], [ax, bot + ow]]), fill: "#1d1d1d" });
    paths.push({ cmds: poly([[x0 + ow * 2.2, cy], [ax - ow * 1.2, top + ow * 0.6], [ax - H * 0.28 - ow * 0.6, cy], [ax - ow * 1.2, bot - ow * 0.6]]), fill: CRESCENT });
    }
    // Solid forward head: front edge notched to nest behind the arrowhead.
    var hx0 = ax + gapTip;
    var hx1 = hx0 + headL;
    if (opts.movie) {
      paths.push({ cmds: poly([[hx0 + H * 0.25, top], [hx1, top], [hx1, bot], [hx0, bot]]), fill: stripe });
      // Keep the same stripe length behind the larger emblem.
      pxEnd = x0 + length + (ax - (x0 + arrowL));
    } else {
      paths.push({ cmds: poly([[hx0 + notch, top], [hx1, top], [hx1, bot], [hx0 + notch, bot], [hx0, cy]]), fill: stripe });
    }
    // Twin pinstripes.
    var px0 = hx1;
    var px1 = opts.movie ? pxEnd : x0 + length;
    paths.push({ cmds: poly([[px0, top], [px1, top], [px1 - aftBevel, top + lineW], [px0, top + lineW]]), fill: stripe });
    paths.push({ cmds: poly([[px0, bot - lineW], [px1 - aftBevel, bot - lineW], [px1, bot], [px0, bot]]), fill: stripe });
    var out = paths;
    if (opts.mirror) {
      var w = px1 + ow * 2;
      out = paths.map(function (pth) {
        return { cmds: mapCmds(pth.cmds, function (x, y) { return [w - x, y]; }), fill: pth.fill };
      });
    }
    return { paths: out, length: opts.movie ? px1 - x0 : length, thickness: H, chevron: hx1 };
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

  // TOS side hull marking, traced from the upper right of the Constitution sheet.
  // Coordinates use a stripe height of 21, matching the thickness of its pennants.
  function buildSideHull(thickness, stripe, flip) {
    var u = Math.max(thickness, 0.15) / 21;
    var paths = [];
    function finish(p, fill) {
      if (!fill) return;
      paths.push({ fill: fill, cmds: mapCmds(p.cmds, function (x, y) { return [x * u, (flip ? 21 - y : y) * u]; }) });
    }
    function poly(pts, fill) {
      var p = new Path();
      p.m(pts[0][0], pts[0][1]);
      for (var i = 1; i < pts.length; i++) p.l(pts[i][0], pts[i][1]);
      p.z();
      finish(p, fill);
    }
    var gray = "#777777";
    poly([[0, 0.5], [44.5, 0.5], [55.5, 15.5], [0, 15.5]], gray);
    poly([[0, 18], [58, 18], [56.8, 20.8], [0, 20.8]], gray);
    poly([[53, 0], [114, 0], [125.2, 21], [64.2, 21]], stripe);

    function left(y) { return 118.5 + y * 0.53; }
    poly([
      [left(0), 0], [196, 0], [198.7, 5],
      [135.3, 5], [136.6, 7.6], [281.8, 7.6],
      [286, 12.6], [139.3, 12.6], [140.4, 15.2],
      [205.1, 15.2], [208.2, 21], [left(21), 21]
    ], stripe);

    var c = new Path();
    c.m(87, -5);
    c.c(77.5, -4.5, 70.5, 2, 70.5, 10.5);
    c.c(70.5, 19, 77.5, 25.5, 87, 26);
    c.c(81.5, 17.5, 81.5, 3.5, 87, -5);
    c.z();
    finish(c, CRESCENT);
    return paths;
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
        var tngOpp = buildTngPennant({ length: stripeMin, thickness: stripeThk, stripe: stripe, mirror: true, movie: movie });
        pieces.push(piece(sid + ":pennant-opposite", "pennant-opposite", who + " · port nacelle pennant", tngOpp.paths, 0.1));
      }
      var tngPen = buildTngPennant({ length: stripeMin, thickness: stripeThk, stripe: stripe, movie: movie });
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

    if (era === "tos" && marks.sideHull !== false) {
      for (var side = 0; side < 2; side++) {
        pieces.push(piece(sid + ":side-hull:" + (side + 1), "side-hull", who + " · side hull emblem and stripe " + (side + 1) + " of 2",
          buildSideHull(stripeThk, stripe, side === 1), 0.1));
      }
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

  // Supplied Klingon logo, traced as vectors in its original colors.
  // The first layer is the complete silhouette, which also forms the underbase.
  var KLINGON_LOGO_LAYERS = [
    {"fill":"#ece084","cmds":[["M",0.33875,0.0],["C",0.33825,0.00079,0.33734,0.00144,0.33724,0.00238],["C",0.33677,0.00677,0.33748,0.01123,0.33707,0.01563],["C",0.33683,0.01814,0.33554,0.02048,0.33529,0.02299],["C",0.3343,0.03278,0.33428,0.04265,0.33335,0.05244],["C",0.33314,0.0547,0.33206,0.05681,0.33186,0.05907],["C",0.33151,0.06298,0.33205,0.06694,0.33171,0.07085],["C",0.33153,0.07286,0.3305,0.07473,0.3303,0.07674],["C",0.32994,0.0804,0.33042,0.08412,0.33002,0.08778],["C",0.32927,0.09469,0.32767,0.10149,0.32688,0.1084],["C",0.32598,0.11623,0.32596,0.12415,0.32494,0.13196],["C",0.32256,0.15017,0.31922,0.16825,0.31669,0.18644],["C",0.31635,0.18888,0.31675,0.19138,0.31635,0.19381],["C",0.31156,0.2233,0.30669,0.25279,0.30113,0.28216],["C",0.29762,0.30066,0.29347,0.31904,0.28916,0.33738],["C",0.28707,0.34629,0.28511,0.3553,0.28191,0.36388],["C",0.2812,0.3658,0.27906,0.36682,0.27764,0.36829],["C",0.27494,0.36851,0.27218,0.36834,0.26954,0.36896],["C",0.26183,0.37077,0.2542,0.37297,0.24671,0.37554],["C",0.2375,0.3787,0.22843,0.3823,0.21947,0.38615],["C",0.21344,0.38874,0.20758,0.39172,0.2018,0.39482],["C",0.19457,0.3987,0.18734,0.40262,0.18045,0.40707],["C",0.17333,0.41167,0.16654,0.41677,0.15984,0.42195],["C",0.15426,0.42626,0.1488,0.43072,0.14364,0.43551],["C",0.137,0.44168,0.13043,0.44796,0.12449,0.4548],["C",0.11449,0.46632,0.10491,0.47823,0.09586,0.49052],["C",0.09188,0.49593,0.08873,0.50192,0.08547,0.5078],["C",0.08221,0.51371,0.07899,0.51966,0.07632,0.52586],["C",0.0704,0.53961,0.06446,0.5534,0.0597,0.56759],["C",0.05655,0.57701,0.05462,0.58681,0.05265,0.59654],["C",0.05107,0.60433,0.04978,0.61219,0.04908,0.6201],["C",0.04851,0.62646,0.04919,0.63287,0.04886,0.63925],["C",0.04867,0.64295,0.04752,0.64658,0.04752,0.65029],["C",0.04752,0.65424,0.04867,0.65812,0.04886,0.66207],["C",0.04916,0.6682,0.04861,0.67435,0.049,0.68048],["C",0.04914,0.68273,0.0502,0.68486,0.05046,0.6871],["C",0.05081,0.69003,0.05038,0.69303,0.05084,0.69594],["C",0.05223,0.70483,0.05406,0.71365,0.05599,0.72244],["C",0.05697,0.72691,0.05812,0.73135,0.05955,0.7357],["C",0.06059,0.73884,0.06238,0.74171,0.06338,0.74486],["C",0.06372,0.74593,0.06349,0.7471,0.06355,0.74821],["C",0.05357,0.76098,0.04292,0.77325,0.0336,0.7865],["C",0.02805,0.7944,0.0233,0.80287,0.01904,0.81153],["C",0.01495,0.81985,0.01124,0.82841,0.00862,0.8373],["C",0.00487,0.85008,0.00124,0.86306,0.0,0.87632],["C",-0.00163,0.89366,-0.00148,0.91122,7e-05,0.92857],["C",0.0014,0.94352,0.00535,0.95812,0.00858,0.97277],["C",0.01045,0.98122,0.01281,0.98955,0.01536,0.99781],["C",0.01563,0.99868,0.01645,0.99927,0.017,1.0],["C",0.01749,0.99998,0.01798,0.99996,0.01847,0.99995],["C",0.01921,0.99921,0.0202,0.99867,0.02068,0.99775],["C",0.02383,0.99177,0.0261,0.98535,0.0293,0.9794],["C",0.0327,0.97308,0.03617,0.96675,0.04045,0.96099],["C",0.05051,0.94746,0.06135,0.93452,0.07222,0.92163],["C",0.0749,0.91846,0.0779,0.91556,0.08106,0.91287],["C",0.08901,0.90609,0.09718,0.89956,0.10552,0.89326],["C",0.11044,0.88954,0.1155,0.88596,0.12081,0.88284],["C",0.12871,0.87819,0.13701,0.87425,0.14511,0.86996],["C",0.14634,0.87022,0.1478,0.86998,0.14879,0.87075],["C",0.15283,0.87388,0.15577,0.87829,0.15984,0.88139],["C",0.16984,0.88901,0.1801,0.89634,0.19087,0.90283],["C",0.20003,0.90834,0.20965,0.91309,0.21947,0.91729],["C",0.23247,0.92285,0.24576,0.9278,0.25923,0.93208],["C",0.26813,0.93491,0.2773,0.93684,0.28647,0.93858],["C",0.28937,0.93913,0.29239,0.93851,0.29531,0.93894],["C",0.29758,0.93927,0.29965,0.9406,0.30193,0.94086],["C",0.30608,0.94132,0.3103,0.94063,0.31445,0.94108],["C",0.31673,0.94133,0.31879,0.94285,0.32108,0.94296],["C",0.33235,0.9435,0.34367,0.94353,0.35495,0.94302],["C",0.35772,0.94289,0.36029,0.94139,0.36304,0.94106],["C",0.36646,0.94066,0.36994,0.94126,0.37335,0.94084],["C",0.37563,0.94055,0.3777,0.93924,0.37998,0.93894],["C",0.38314,0.93852,0.3864,0.93917,0.38955,0.93867],["C",0.3965,0.93757,0.40337,0.93594,0.41017,0.93413],["C",0.41712,0.93228,0.42404,0.93024,0.43078,0.92771],["C",0.44271,0.92322,0.45443,0.91817,0.46612,0.9131],["C",0.46965,0.91157,0.47312,0.90987,0.47643,0.90792],["C",0.48561,0.90252,0.49486,0.89717,0.50357,0.89105],["C",0.51403,0.88371,0.52376,0.8754,0.53386,0.86757],["C",0.53607,0.86751,0.5383,0.86709,0.54049,0.86739],["C",0.54253,0.86767,0.54433,0.86898,0.54638,0.86927],["C",0.54978,0.86974,0.55328,0.86919,0.55668,0.86966],["C",0.55848,0.86992,0.56003,0.87124,0.56184,0.87143],["C",0.56598,0.87189,0.57021,0.87114,0.57435,0.87159],["C",0.57664,0.87184,0.57868,0.87346,0.58098,0.87354],["C",0.59668,0.87412,0.6124,0.87413,0.6281,0.87358],["C",0.63016,0.87351,0.63195,0.87202,0.63399,0.87172],["C",0.63691,0.87129,0.63991,0.87183,0.64283,0.87142],["C",0.64486,0.87113,0.6467,0.87,0.64872,0.86962],["C",0.65089,0.86921,0.65319,0.86961,0.65534,0.86906],["C",0.66526,0.86653,0.67523,0.86406,0.68479,0.86042],["C",0.696,0.85616,0.70687,0.85097,0.71749,0.8454],["C",0.72535,0.84128,0.73291,0.83656,0.74014,0.83141],["C",0.7488,0.82525,0.75708,0.81855,0.76505,0.81152],["C",0.7735,0.80404,0.78124,0.79579,0.78934,0.78793],["C",0.78933,0.78696,0.78932,0.786,0.78931,0.78503],["C",0.7881,0.78444,0.78701,0.78332,0.78566,0.78326],["C",0.77267,0.78267,0.75963,0.78369,0.74664,0.78309],["C",0.74458,0.78299,0.7428,0.78146,0.74075,0.7812],["C",0.73685,0.78071,0.73285,0.78147,0.72897,0.78088],["C",0.72372,0.78008,0.71872,0.77806,0.71351,0.77707],["C",0.71109,0.77662,0.70856,0.77706,0.70614,0.77658],["C",0.70043,0.77545,0.69479,0.77395,0.68921,0.77227],["C",0.68055,0.76966,0.67194,0.76685,0.66344,0.76373],["C",0.65646,0.76117,0.64963,0.75823,0.64283,0.75523],["C",0.63954,0.75379,0.63629,0.75224,0.63319,0.75042],["C",0.62793,0.74734,0.62293,0.74385,0.61779,0.74057],["C",0.6174,0.7387,0.61627,0.73684,0.61663,0.73496],["C",0.61803,0.72767,0.62149,0.72089,0.62296,0.71361],["C",0.62536,0.7017,0.62747,0.68966,0.62819,0.67753],["C",0.62923,0.66014,0.62866,0.64268,0.62823,0.62526],["C",0.62817,0.62299,0.62698,0.62088,0.62672,0.61863],["C",0.62636,0.61546,0.62685,0.61222,0.62637,0.60906],["C",0.62493,0.59967,0.62324,0.59031,0.62099,0.58108],["C",0.61916,0.57359,0.6168,0.56623,0.61416,0.55899],["C",0.61009,0.54781,0.60586,0.53666,0.60087,0.52586],["C",0.59666,0.51675,0.59167,0.50802,0.58661,0.49936],["C",0.58362,0.49426,0.58034,0.48932,0.57675,0.48463],["C",0.56889,0.47434,0.56084,0.46416,0.55228,0.45444],["C",0.54699,0.44844,0.54119,0.44287,0.53525,0.43751],["C",0.52841,0.43133,0.52123,0.42555,0.51398,0.41985],["C",0.50996,0.41669,0.50574,0.41377,0.50146,0.41097],["C",0.49519,0.40685,0.48897,0.4026,0.48232,0.39912],["C",0.47053,0.39294,0.4585,0.38722,0.44624,0.38203],["C",0.43638,0.37786,0.42617,0.37457,0.41606,0.37106],["C",0.41365,0.37022,0.41121,0.36939,0.40869,0.36898],["C",0.40554,0.36847,0.40231,0.36853,0.39912,0.36831],["C",0.39806,0.36733,0.39646,0.36671,0.39594,0.36536],["C",0.39327,0.35844,0.39152,0.3512,0.38977,0.344],["C",0.38548,0.3264,0.38154,0.30872,0.37782,0.29099],["C",0.37474,0.27632,0.37193,0.26159,0.36936,0.24682],["C",0.36571,0.22575,0.36228,0.20465,0.35915,0.1835],["C",0.356,0.16219,0.35303,0.14084,0.35054,0.11944],["C",0.34951,0.11064,0.34954,0.10175,0.34862,0.09294],["C",0.34785,0.08554,0.34623,0.07825,0.34546,0.07085],["C",0.34508,0.06719,0.34554,0.06347,0.34517,0.0598],["C",0.34496,0.0578,0.34392,0.05593,0.34374,0.05391],["C",0.34283,0.04387,0.34283,0.03376,0.34188,0.02373],["C",0.34162,0.02098,0.34035,0.01838,0.34009,0.01563],["C",0.33969,0.01123,0.34029,0.00678,0.33991,0.00238],["C",0.33984,0.0015,0.33914,0.00079,0.33875,0.0],["Z"]]},
    {"fill":"#ba261a","cmds":[["M",0.33728,0.00216],["C",0.33721,0.00665,0.33749,0.01116,0.33707,0.01563],["C",0.33685,0.0179,0.33563,0.01999,0.33538,0.02226],["C",0.33497,0.02592,0.33547,0.02964,0.3351,0.0333],["C",0.33486,0.03555,0.33377,0.03767,0.33357,0.03993],["C",0.33321,0.04384,0.33376,0.04779,0.33341,0.05171],["C",0.33321,0.05396,0.33213,0.05608,0.33192,0.05833],["C",0.331,0.06813,0.33094,0.07799,0.33002,0.08778],["C",0.32983,0.08979,0.32882,0.09167,0.32859,0.09367],["C",0.32713,0.10641,0.32647,0.11923,0.32494,0.13196],["C",0.3242,0.13814,0.32263,0.1442,0.3218,0.15037],["C",0.32092,0.15697,0.32076,0.16365,0.31981,0.17024],["C",0.3161,0.19581,0.31236,0.22138,0.30781,0.24682],["C",0.30328,0.2722,0.29801,0.29745,0.29255,0.32265],["C",0.29009,0.33403,0.28715,0.3453,0.28406,0.35652],["C",0.28315,0.35979,0.28136,0.36279,0.28055,0.36609],["C",0.27991,0.36873,0.28031,0.37154,0.27973,0.37419],["C",0.27843,0.38015,0.27671,0.38602,0.27494,0.39186],["C",0.26869,0.41253,0.26267,0.43328,0.25568,0.45371],["C",0.24965,0.47133,0.24291,0.48872,0.2359,0.50598],["C",0.22786,0.52579,0.21899,0.54525,0.21053,0.56488],["C",0.21179,0.56755,0.21279,0.57035,0.21432,0.57287],["C",0.25249,0.63589,0.29112,0.69863,0.3296,0.76147],["C",0.33142,0.76444,0.33306,0.76755,0.3352,0.7703],["C",0.33591,0.77121,0.33707,0.77165,0.33801,0.77232],["C",0.33875,0.77196,0.33962,0.7718,0.34022,0.77124],["C",0.34116,0.77035,0.34182,0.7692,0.3425,0.76809],["C",0.38329,0.7018,0.42418,0.63556,0.46465,0.56906],["C",0.46542,0.5678,0.46566,0.56628,0.46616,0.56488],["C",0.45704,0.54378,0.44725,0.52295,0.43882,0.50156],["C",0.42944,0.47777,0.42081,0.45368,0.41274,0.42941],["C",0.40693,0.41194,0.40195,0.39419,0.39721,0.3764],["C",0.39618,0.37256,0.39637,0.36849,0.39548,0.36462],["C",0.39163,0.34786,0.38685,0.33132,0.383,0.31455],["C",0.37923,0.29818,0.37563,0.28175,0.37263,0.26522],["C",0.36765,0.23781,0.36322,0.2103,0.35904,0.18276],["C",0.35585,0.16171,0.35296,0.1406,0.35054,0.11944],["C",0.34894,0.10549,0.34843,0.09144,0.34697,0.07748],["C",0.34674,0.07522,0.34569,0.0731,0.34546,0.07085],["C",0.34509,0.06719,0.34553,0.06347,0.34516,0.0598],["C",0.34495,0.0578,0.34392,0.05593,0.34374,0.05391],["C",0.3428,0.04363,0.34278,0.03327,0.3418,0.02299],["C",0.34122,0.01682,0.34039,0.01065,0.33908,0.00458],["C",0.33886,0.0036,0.33788,0.00297,0.33728,0.00216],["Z"]]},
    {"fill":"#689495","cmds":[["M",0.48674,0.60757],["C",0.44471,0.67899,0.40258,0.75035,0.36067,0.82184],["C",0.35955,0.82374,0.35866,0.82577,0.35766,0.82773],["C",0.35816,0.82871,0.35866,0.82969,0.35917,0.83068],["C",0.36929,0.83206,0.37947,0.83314,0.38955,0.83483],["C",0.40286,0.83706,0.41612,0.83956,0.42931,0.84242],["C",0.46742,0.8507,0.50516,0.86076,0.54343,0.86826],["C",0.55798,0.87112,0.5728,0.87273,0.58761,0.87347],["C",0.60207,0.87419,0.61661,0.87378,0.63105,0.87264],["C",0.63999,0.87194,0.64878,0.86982,0.65755,0.86796],["C",0.66382,0.86663,0.67004,0.86502,0.67614,0.86307],["C",0.68283,0.86093,0.68943,0.8585,0.69587,0.85571],["C",0.70264,0.85277,0.70925,0.84947,0.71572,0.84591],["C",0.723,0.84191,0.7302,0.83772,0.73707,0.83305],["C",0.74491,0.82772,0.75263,0.82215,0.75981,0.81595],["C",0.77008,0.80708,0.7795,0.79727,0.78934,0.78793],["C",0.78933,0.78696,0.78932,0.786,0.78931,0.78503],["C",0.7881,0.78444,0.78701,0.78332,0.78566,0.78326],["C",0.77267,0.78267,0.75963,0.78369,0.74664,0.78309],["C",0.74458,0.78299,0.7428,0.78146,0.74075,0.7812],["C",0.73685,0.78071,0.73285,0.78147,0.72897,0.78088],["C",0.72372,0.78008,0.71872,0.77806,0.71351,0.77707],["C",0.71109,0.77662,0.70856,0.77706,0.70614,0.77658],["C",0.70043,0.77545,0.69479,0.77395,0.68921,0.77227],["C",0.68055,0.76966,0.67194,0.76685,0.66344,0.76373],["C",0.65646,0.76117,0.64963,0.75823,0.64283,0.75523],["C",0.63954,0.75379,0.63628,0.75226,0.63319,0.75042],["C",0.62767,0.74714,0.62258,0.74316,0.61706,0.73988],["C",0.61473,0.73851,0.61195,0.73797,0.60969,0.73649],["C",0.59937,0.72969,0.58928,0.72254,0.57942,0.71508],["C",0.5738,0.71083,0.56847,0.7062,0.56331,0.70141],["C",0.55734,0.69589,0.55165,0.69006,0.54605,0.68416],["C",0.54109,0.67892,0.53621,0.6736,0.53165,0.66801],["C",0.52598,0.66107,0.52044,0.654,0.51538,0.64661],["C",0.50694,0.63426,0.49945,0.62128,0.49116,0.60883],["C",0.49062,0.60803,0.48968,0.60759,0.48895,0.60696],["C",0.48821,0.60716,0.48747,0.60737,0.48674,0.60757],["Z"]]},
    {"fill":"#1a264c","cmds":[["M",0.18781,0.60724],["C",0.18719,0.60784,0.18639,0.60831,0.18595,0.60906],["C",0.18072,0.61803,0.17646,0.62757,0.17085,0.6363],["C",0.16572,0.64429,0.16009,0.65201,0.1538,0.65913],["C",0.14117,0.6734,0.12776,0.68697,0.11419,0.70036],["C",0.09786,0.71646,0.07979,0.73082,0.06412,0.74757],["C",0.05286,0.75961,0.04297,0.77293,0.0336,0.7865],["C",0.02736,0.79554,0.02226,0.80536,0.01739,0.81521],["C",0.01401,0.82204,0.01142,0.82923,0.0089,0.83641],["C",0.00737,0.84078,0.00629,0.8453,0.00527,0.84982],["C",0.00334,0.85839,0.00152,0.867,7e-05,0.87567],["C",-0.0003,0.87782,-0.00017,0.88003,-0.00017,0.88221],["C",-0.00017,0.89767,-0.00142,0.91319,7e-05,0.92857],["C",0.00151,0.94351,0.00535,0.95812,0.00858,0.97277],["C",0.01045,0.98122,0.01281,0.98955,0.01536,0.99781],["C",0.01563,0.99867,0.01645,0.99925,0.017,0.99997],["C",0.01774,0.99966,0.0186,0.99955,0.01921,0.99903],["C",0.02007,0.9983,0.02076,0.99734,0.02128,0.99634],["C",0.02414,0.99078,0.02632,0.98489,0.0293,0.9794],["C",0.03272,0.9731,0.03642,0.96693,0.04045,0.96099],["C",0.04509,0.95416,0.05006,0.94755,0.05529,0.94116],["C",0.06188,0.93309,0.06852,0.92502,0.0759,0.91767],["C",0.08254,0.91105,0.08994,0.90522,0.09725,0.89936],["C",0.10286,0.89487,0.10858,0.89049,0.11464,0.88663],["C",0.12627,0.87921,0.13807,0.87201,0.15026,0.86554],["C",0.15637,0.8623,0.16294,0.86002,0.16941,0.85759],["C",0.17718,0.85466,0.18501,0.85184,0.19297,0.84945],["C",0.20245,0.8466,0.21198,0.84384,0.22168,0.84189],["C",0.23728,0.83874,0.253,0.83606,0.2688,0.83418],["C",0.28395,0.83238,0.29927,0.83238,0.31445,0.83086],["C",0.31591,0.83072,0.31717,0.82976,0.31853,0.8292],["C",0.31815,0.82757,0.31824,0.82575,0.3174,0.8243],["C",0.27757,0.75538,0.23695,0.68691,0.19665,0.61826],["C",0.19474,0.61501,0.19272,0.61181,0.19076,0.60858],["C",0.18978,0.60813,0.1888,0.60768,0.18781,0.60724],["Z"]]}
  ];

  function klingonLogoPaths() {
    var all = [];
    KLINGON_LOGO_LAYERS.forEach(function (l) { all = all.concat(l.cmds); });
    var b = boundsOf(all);
    var scale = 3 / (b.maxY - b.minY);
    return KLINGON_LOGO_LAYERS.map(function (l, i) {
      return {
        fill: l.fill,
        cmds: mapCmds(l.cmds, function (x, y) { return [(x - b.minX) * scale, (y - b.minY) * scale]; }),
        klingonLogo: i === 0 ? "base" : "detail"
      };
    });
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
    if (ship.klingonLogos !== false) {
      for (var k = 0; k < 4; k++) {
        pieces.push(piece(ship.id + ":klingon-logo:" + (k + 1), "klingon-logo", "Klingon logo " + (k + 1) + " of 4", klingonLogoPaths(), 0.1));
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
