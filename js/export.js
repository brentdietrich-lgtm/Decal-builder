/* Print-ready PDF and SVG. Page size is exact: 1 in = 72 pt, 1 mm = 72/25.4 pt. */
(function (root) {
  "use strict";

  var PT_PER_MM = 72 / 25.4;

  function rgbOf(hex) {
    var h = String(hex || "#000000").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [
      parseInt(h.slice(0, 2), 16) / 255,
      parseInt(h.slice(2, 4), 16) / 255,
      parseInt(h.slice(4, 6), 16) / 255
    ];
  }

  // Black / near-black ink needs no white underbase. A color counts as black
  // when it is dark and neutral (no strong hue), so reds, golds and whites
  // are never treated as black. Known blacks: #141414 (Black ink), #161616
  // (black stripes), #1d1d1d (TNG arrowhead outline), #1a1a1a, #000.
  function isBlackColor(hex) {
    if (hex == null) return true; // missing fill defaults to black
    var h = String(hex).trim().toLowerCase();
    if (h === "black") return true;
    if (h === "none" || h === "transparent") return false;
    h = h.replace("#", "");
    if (h.length === 3 || h.length === 4) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(h)) return false;
    var r = parseInt(h.slice(0, 2), 16);
    var g = parseInt(h.slice(2, 4), 16);
    var b = parseInt(h.slice(4, 6), 16);
    var hi = Math.max(r, g, b);
    var lo = Math.min(r, g, b);
    return hi <= 64 && hi - lo <= 24;
  }

  function pathOps(cmds) {
    var PDFLib = root.PDFLib;
    var ops = [];
    for (var i = 0; i < cmds.length; i++) {
      var c = cmds[i];
      if (c[0] === "M") ops.push(PDFLib.moveTo(c[1], c[2]));
      else if (c[0] === "L") ops.push(PDFLib.lineTo(c[1], c[2]));
      else if (c[0] === "C") ops.push(PDFLib.appendBezierCurve(c[1], c[2], c[3], c[4], c[5], c[6]));
      else if (c[0] === "Z") ops.push(PDFLib.closePath());
    }
    return ops;
  }

  function pushAll(page, ops) {
    var step = 350;
    for (var i = 0; i < ops.length; i += step) {
      page.pushOperators.apply(page, ops.slice(i, i + step));
    }
  }

  function fillOp(evenOdd) {
    var PDFLib = root.PDFLib;
    if (!evenOdd) return PDFLib.fill();
    return PDFLib.PDFOperator.of(PDFLib.PDFOperatorNames.FillEvenOdd, []);
  }

  function fillStrokeOp() {
    var PDFLib = root.PDFLib;
    return PDFLib.PDFOperator.of(PDFLib.PDFOperatorNames.FillEvenOddAndStroke, []);
  }

  function walk(page, fn) {
    var list = page.placements || [];
    for (var i = 0; i < list.length; i++) {
      var pl = list[i];
      if (pl.type === "group" && pl.children) {
        for (var c = 0; c < pl.children.length; c++) {
          var ch = pl.children[c];
          fn({
            kind: "paths",
            x: pl.x + ch.x,
            y: pl.y + ch.y,
            paths: ch.piece.paths
          });
        }
      } else if (pl.type === "piece" && pl.piece) {
        fn({ kind: "paths", x: pl.x, y: pl.y, paths: pl.piece.paths });
      } else if (pl.type === "image" && pl.image) {
        fn({
          kind: "image",
          x: pl.x,
          y: pl.y,
          w: pl.w,
          h: pl.h,
          rotated: !!pl.rotated,
          image: pl.image
        });
      }
    }
  }

  function canvasFromImage(imageEl, pxW, pxH, rotate, mask, bleedPx) {
    var canvas = document.createElement("canvas");
    canvas.width = pxW;
    canvas.height = pxH;
    var ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, pxW, pxH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (rotate) {
      ctx.save();
      ctx.translate(pxW, 0);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(imageEl, 0, 0, pxH, pxW);
      ctx.restore();
    } else {
      ctx.drawImage(imageEl, 0, 0, pxW, pxH);
    }
    if (mask) {
      var img = ctx.getImageData(0, 0, pxW, pxH);
      var d = img.data;
      var alpha = new Uint8Array(pxW * pxH);
      for (var i = 0; i < alpha.length; i++) alpha[i] = d[i * 4 + 3] > 20 ? 1 : 0;
      if (bleedPx > 0) alpha = dilate(alpha, pxW, pxH, bleedPx);
      for (var p = 0; p < alpha.length; p++) {
        var o = p * 4;
        if (alpha[p]) {
          d[o] = 0; d[o + 1] = 0; d[o + 2] = 0; d[o + 3] = 255;
        } else {
          d[o] = 0; d[o + 1] = 0; d[o + 2] = 0; d[o + 3] = 0;
        }
      }
      ctx.putImageData(img, 0, 0);
    }
    return canvas;
  }

  function dilate(alpha, w, h, r) {
    r = Math.max(1, Math.round(r));
    var tmp = new Uint8Array(alpha.length);
    var out = new Uint8Array(alpha.length);
    var x, y, k;
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        var on = 0;
        var x0 = Math.max(0, x - r);
        var x1 = Math.min(w - 1, x + r);
        for (k = x0; k <= x1; k++) if (alpha[y * w + k]) { on = 1; break; }
        tmp[y * w + x] = on;
      }
    }
    for (x = 0; x < w; x++) {
      for (y = 0; y < h; y++) {
        var on2 = 0;
        var y0 = Math.max(0, y - r);
        var y1 = Math.min(h - 1, y + r);
        for (k = y0; k <= y1; k++) if (tmp[k * w + x]) { on2 = 1; break; }
        out[y * w + x] = on2;
      }
    }
    return out;
  }

  function canvasPng(canvas) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (!blob) { reject(new Error("Could not encode an image for the PDF.")); return; }
        blob.arrayBuffer().then(function (buf) { resolve(new Uint8Array(buf)); }, reject);
      }, "image/png");
    });
  }

  function targetPixels(mmW, mmH) {
    var dpi = 600;
    var pxW = Math.max(1, Math.round(mmW / 25.4 * dpi));
    var pxH = Math.max(1, Math.round(mmH / 25.4 * dpi));
    var maxPx = 2800;
    var scale = Math.min(1, maxPx / Math.max(pxW, pxH));
    return {
      pxW: Math.max(1, Math.round(pxW * scale)),
      pxH: Math.max(1, Math.round(pxH * scale)),
      scale: scale,
      dpi: dpi
    };
  }

  async function imagePngBytes(graphic, mask, bleedMm) {
    var image = graphic.image;
    if (!mask && !graphic.rotated && image.pngBytes) return image.pngBytes;
    if (!image.imageEl) throw new Error("An uploaded image is not ready yet.");
    var size = targetPixels(graphic.w, graphic.h);
    var bleedPx = mask ? (bleedMm || 0) / 25.4 * size.dpi * size.scale : 0;
    var canvas = canvasFromImage(image.imageEl, size.pxW, size.pxH, graphic.rotated, mask, bleedPx);
    return canvasPng(canvas);
  }

  function drawVectorPage(page, graphics, mask, bleedMm) {
    var PDFLib = root.PDFLib;
    var hPt = page.getHeight();
    var ops = [
      PDFLib.pushGraphicsState(),
      PDFLib.concatTransformationMatrix(PT_PER_MM, 0, 0, -PT_PER_MM, 0, hPt)
    ];
    if (mask) {
      ops.push(PDFLib.setFillingRgbColor(0, 0, 0));
      ops.push(PDFLib.setStrokingRgbColor(0, 0, 0));
      ops.push(PDFLib.setLineWidth(Math.max(0, bleedMm || 0) * 2));
      ops.push(PDFLib.setLineJoin(PDFLib.LineJoinStyle.Round));
      ops.push(PDFLib.setLineCap(PDFLib.LineCapStyle.Round));
    }
    pushAll(page, ops);
    var bleed = Math.max(0, bleedMm || 0);
    for (var i = 0; i < graphics.length; i++) {
      var g = graphics[i];
      if (g.kind !== "paths") continue;
      for (var p = 0; p < g.paths.length; p++) {
        var pp = g.paths[p];
        var hasStroke = !!(pp.stroke && pp.strokeWidth > 0);
        if (mask) {
          // Page 2 underbase: skip anything printed in black ink.
          if (pp.klingonLogo === "detail") continue;
          var fillOn = pp.klingonLogo === "base" || (!pp.outlineOnly && !isBlackColor(pp.fill));
          var strokeOn = hasStroke && !isBlackColor(pp.stroke);
          if (!fillOn && !strokeOn) continue;
          var m = [PDFLib.pushGraphicsState(), PDFLib.concatTransformationMatrix(1, 0, 0, 1, g.x, g.y)];
          m = m.concat(pathOps(pp.cmds));
          if (strokeOn) {
            m.push(PDFLib.setStrokingRgbColor(0, 0, 0));
            m.push(PDFLib.setLineWidth(pp.strokeWidth + bleed * 2));
            m.push(PDFLib.setLineJoin(PDFLib.LineJoinStyle.Round));
            m.push(PDFLib.setLineCap(PDFLib.LineCapStyle.Round));
            m.push(fillOn ? PDFLib.PDFOperator.of(PDFLib.PDFOperatorNames.FillEvenOddAndStroke, []) : PDFLib.stroke());
          } else if (fillOn) {
            // Non-black fill with no stroke, or with a black stroke: fill (plus bleed) only.
            m.push(bleed > 0 ? fillStrokeOp() : fillOp(true));
          }
          m.push(PDFLib.popGraphicsState());
          pushAll(page, m);
          continue;
        }
        var col = rgbOf(pp.fill);
        var local = [PDFLib.pushGraphicsState(), PDFLib.concatTransformationMatrix(1, 0, 0, 1, g.x, g.y)];
        local.push(PDFLib.setFillingRgbColor(col[0], col[1], col[2]));
        local = local.concat(pathOps(pp.cmds));
        if (pp.stroke && pp.strokeWidth > 0) {
          var sw = pp.strokeWidth;
          var sc = rgbOf(pp.stroke);
          local.push(PDFLib.setStrokingRgbColor(sc[0], sc[1], sc[2]));
          local.push(PDFLib.setLineWidth(sw));
          local.push(PDFLib.setLineJoin(PDFLib.LineJoinStyle.Round));
          local.push(PDFLib.setLineCap(PDFLib.LineCapStyle.Round));
          local.push(pp.outlineOnly ? PDFLib.stroke() : PDFLib.PDFOperator.of(PDFLib.PDFOperatorNames.FillEvenOddAndStroke, []));
        } else if (pp.outlineOnly) {
          local.push(PDFLib.PDFOperator.of(PDFLib.PDFOperatorNames.EndPath, []));
        } else {
          local.push(fillOp(true));
        }
        local.push(PDFLib.popGraphicsState());
        pushAll(page, local);
      }
    }
    page.pushOperators(PDFLib.popGraphicsState());
  }

  async function drawImages(pdfDoc, page, graphics, mask, bleedMm) {
    var hPt = page.getHeight();
    for (var i = 0; i < graphics.length; i++) {
      var g = graphics[i];
      if (g.kind !== "image") continue;
      var bytes = await imagePngBytes(g, mask, bleedMm);
      var embedded = await pdfDoc.embedPng(bytes);
      var xPt = g.x * PT_PER_MM;
      var yPt = hPt - (g.y + g.h) * PT_PER_MM;
      page.drawImage(embedded, {
        x: xPt,
        y: yPt,
        width: g.w * PT_PER_MM,
        height: g.h * PT_PER_MM
      });
    }
  }

  function collect(page, extras) {
    var graphics = [];
    walk(page, function (g) { graphics.push(g); });
    if (extras) {
      for (var i = 0; i < extras.length; i++) graphics.push(extras[i]);
    }
    return graphics;
  }

  async function buildPdf(doc) {
    var PDFLib = root.PDFLib;
    var pdf = await PDFLib.PDFDocument.create();
    pdf.setTitle("Little Metal Spaceships decal sheet");
    pdf.setAuthor("Little Metal Spaceships");
    pdf.setCreator("Little Metal Spaceships Decal Sheet Builder");
    pdf.setProducer("Little Metal Spaceships Decal Sheet Builder");
    var pages = doc.pages || [];
    var bleed = doc.bleedMm || 0;
    for (var i = 0; i < pages.length; i++) {
      var src = pages[i];
      var page = pdf.addPage([src.wPt, src.hPt]);
      var extras = [];
      if (doc.calibration && doc.calibrationPaths) {
        extras.push({ kind: "paths", x: 0, y: 0, paths: doc.calibrationPaths });
      }
      if (doc.cropPaths) extras.push({ kind: "paths", x: 0, y: 0, paths: doc.cropPaths });
      var graphics = collect(src, extras);
      drawVectorPage(page, graphics, false, 0);
      await drawImages(pdf, page, graphics, false, 0);
      if (doc.underbase) {
        var mask = pdf.addPage([src.wPt, src.hPt]);
        var maskGraphics = collect(src, null);
        drawVectorPage(mask, maskGraphics, true, bleed);
        await drawImages(pdf, mask, maskGraphics, true, bleed);
      }
    }
    return pdf.save();
  }

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function pathsSvg(graphics, mask) {
    var out = [];
    for (var i = 0; i < graphics.length; i++) {
      var g = graphics[i];
      if (g.kind !== "paths") continue;
      var dAll = [];
      for (var p = 0; p < g.paths.length; p++) {
        var d = root.LMSGeo.cmdsToD(g.paths[p].cmds);
        var sp = g.paths[p];
        var hasStroke = !!(sp.stroke && sp.strokeWidth > 0);
        if (mask) {
          // Underbase: leave out anything printed in black ink.
          if (sp.klingonLogo === "detail") continue;
          var fillOn = sp.klingonLogo === "base" || (!sp.outlineOnly && !isBlackColor(sp.fill));
          var strokeOn = hasStroke && !isBlackColor(sp.stroke);
          if (!fillOn && !strokeOn) continue;
          var mStroke = strokeOn ? ' stroke="#000000" stroke-width="' + sp.strokeWidth + '" stroke-linejoin="round"' : '';
          dAll.push('<path fill="' + (fillOn ? '#000000' : 'none') + '" fill-rule="evenodd"' + mStroke + ' d="' + d + '"/>');
          continue;
        }
        var strokeAttr = hasStroke ? ' stroke="' + esc(sp.stroke) + '" stroke-width="' + sp.strokeWidth + '" stroke-linejoin="round"' : '';
        dAll.push('<path fill="' + (sp.outlineOnly ? 'none' : esc(sp.fill)) + '" fill-rule="evenodd"' + strokeAttr + ' d="' + d + '"/>');
      }
      out.push('<g transform="translate(' + round(g.x) + ' ' + round(g.y) + ')">' + dAll.join("") + "</g>");
    }
    return out.join("");
  }

  function round(n) {
    return Math.round(n * 1000) / 1000;
  }

  async function svgForPage(src, extras, mask, bleedMm) {
    var graphics = collect(src, mask ? null : extras);
    var images = [];
    for (var i = 0; i < graphics.length; i++) {
      if (graphics[i].kind !== "image") continue;
      var bytes = await imagePngBytes(graphics[i], mask, bleedMm);
      var b64 = bytesToBase64(bytes);
      var g = graphics[i];
      images.push('<image x="' + round(g.x) + '" y="' + round(g.y) + '" width="' + round(g.w) + '" height="' + round(g.h) + '" href="data:image/png;base64,' + b64 + '" xlink:href="data:image/png;base64,' + b64 + '"/>');
    }
    var w = round(src.wMm);
    var h = round(src.hMm);
    var body = pathsSvg(graphics, mask) + images.join("");
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + w + 'mm" height="' + h + 'mm" viewBox="0 0 ' + w + ' ' + h + '">' +
      body + "</svg>";
  }

  function bytesToBase64(bytes) {
    var bin = "";
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  async function buildSvgFiles(doc) {
    var files = [];
    var pages = doc.pages || [];
    var extras = [];
    if (doc.calibration && doc.calibrationPaths) extras.push({ kind: "paths", x: 0, y: 0, paths: doc.calibrationPaths });
    if (doc.cropPaths) extras.push({ kind: "paths", x: 0, y: 0, paths: doc.cropPaths });
    for (var i = 0; i < pages.length; i++) {
      var n = pages.length > 1 ? "-p" + (i + 1) : "";
      files.push({ name: "LMS-decal-sheet" + n + ".svg", text: await svgForPage(pages[i], extras, false, 0) });
      if (doc.underbase) {
        files.push({ name: "LMS-decal-underbase" + n + ".svg", text: await svgForPage(pages[i], null, true, doc.bleedMm || 0) });
      }
    }
    return files;
  }

  function crc32(bytes) {
    if (!crc32.table) {
      var table = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        table[n] = c >>> 0;
      }
      crc32.table = table;
    }
    var crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) crc = crc32.table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function strBytes(s) {
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 255;
    return out;
  }

  function u16(n) { return [n & 255, (n >>> 8) & 255]; }
  function u32(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }

  function zipStore(files) {
    var parts = [];
    var central = [];
    var offset = 0;
    for (var i = 0; i < files.length; i++) {
      var name = strBytes(files[i].name);
      var data = files[i].bytes;
      var crc = crc32(data);
      var local = [].concat(
        u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0),
        u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0),
        Array.prototype.slice.call(name)
      );
      parts.push(new Uint8Array(local));
      parts.push(data);
      var cent = [].concat(
        u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0),
        u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0),
        u16(0), u16(0), u32(0), u32(offset), Array.prototype.slice.call(name)
      );
      central.push(new Uint8Array(cent));
      offset += local.length + data.length;
    }
    var centralStart = offset;
    var centralSize = 0;
    for (var c = 0; c < central.length; c++) centralSize += central[c].length;
    var end = [].concat(
      u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
      u32(centralSize), u32(centralStart), u16(0)
    );
    var blobs = parts.concat(central).concat([new Uint8Array(end)]);
    var total = 0;
    for (var b = 0; b < blobs.length; b++) total += blobs[b].length;
    var out = new Uint8Array(total);
    var pos = 0;
    for (var j = 0; j < blobs.length; j++) { out.set(blobs[j], pos); pos += blobs[j].length; }
    return out;
  }

  function textToBytes(text) {
    return new TextEncoder().encode(text);
  }

  async function buildSvgBundle(doc) {
    var files = await buildSvgFiles(doc);
    if (files.length === 1) {
      return { name: files[0].name, bytes: textToBytes(files[0].text), type: "image/svg+xml" };
    }
    var packed = files.map(function (f) { return { name: f.name, bytes: textToBytes(f.text) }; });
    return { name: "LMS-decal-sheet-svg.zip", bytes: zipStore(packed), type: "application/zip" };
  }

  root.LMSExport = {
    buildPdf: buildPdf,
    buildSvgBundle: buildSvgBundle,
    PT_PER_MM: PT_PER_MM
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
