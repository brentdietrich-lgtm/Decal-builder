(function () {
  "use strict";

  var Geo = window.LMSGeo;
  var Pack = window.LMSPack;
  var Exp = window.LMSExport;
  var Custom = window.LMSCustom;

  var INKS = [
    { id: "black", label: "Black", hex: "#141414" },
    { id: "white", label: "White", hex: "#ffffff" },
    { id: "red", label: "Red", hex: "#a92f2b" },
    { id: "gold", label: "Gold", hex: "#e2b340" },
    { id: "blue", label: "Blue", hex: "#2864a8" },
    { id: "custom", label: "Custom", hex: null }
  ];

  var state = {
    mode: "upload", // "upload" | "template"
    tab: "design",  // "design" | "sheet"
    uploadedItems: [],
    templateItems: [],
    selectedTemplateId: null,
    builtinFont: null,
    customFont: null, // { font, name, filename, base64, bytes }
    presetId: "4x6",
    landscape: false,
    customW: 8,
    customH: 11,
    customUnit: "in",
    cut: 1.5,
    sheetMargin: 4,
    underbase: true,
    bleed: 0.15,
    calib: true,
    crop: true,
    background: "light",
    zoomMode: "marks",
    pxPerMm: 3,
    pageIndex: 0,
    pages: [],
    overflows: [],
    sheet: null,
    sheetCount: 1
  };

  function $(id) { return document.getElementById(id); }

  function uid() {
    return Math.random().toString(36).slice(2, 10);
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) ? n : fallback;
  }

  function bytesToBase64(bytes) {
    var bin = "";
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function bufferFromB64(b64) {
    var bin = atob(b64);
    var buf = new ArrayBuffer(bin.length);
    var view = new Uint8Array(buf);
    for (var i = 0; i < bin.length; i++) view[i] = bin.charCodeAt(i);
    return buf;
  }

  function activeFont() {
    return state.customFont ? state.customFont.font : state.builtinFont;
  }

  function activeFontName() {
    return state.customFont ? state.customFont.name : "Liberation Sans (built-in)";
  }

  function makeTemplateItem(overrides) {
    return Object.assign({
      id: uid(),
      style: "text",
      text: "SQUADRON 01",
      heightMm: 4,
      copies: 2,
      orientation: "horizontal",
      ink: "black",
      inkHex: "#141414"
    }, overrides || {});
  }

  function selectedTemplate() {
    for (var i = 0; i < state.templateItems.length; i++) {
      if (state.templateItems[i].id === state.selectedTemplateId) return state.templateItems[i];
    }
    return null;
  }

  function sheetSpec() {
    return {
      presetId: state.presetId,
      landscape: state.landscape,
      customW: state.customW,
      customH: state.customH,
      customUnit: state.customUnit
    };
  }

  function currentPage() {
    if (!state.pages.length) return null;
    if (state.pageIndex >= state.pages.length) state.pageIndex = state.pages.length - 1;
    if (state.pageIndex < 0) state.pageIndex = 0;
    return state.pages[state.pageIndex];
  }

  /* ---- Vector path conversion for template items using opentype.js ---- */
  function opentypePathToCmds(otPath) {
    var cmds = [];
    var cx = 0, cy = 0;
    var list = otPath.commands || [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.type === "M") {
        cmds.push(["M", c.x, c.y]);
        cx = c.x; cy = c.y;
      } else if (c.type === "L") {
        cmds.push(["L", c.x, c.y]);
        cx = c.x; cy = c.y;
      } else if (c.type === "Q") {
        var c1x = cx + (2 / 3) * (c.x1 - cx);
        var c1y = cy + (2 / 3) * (c.y1 - cy);
        var c2x = c.x + (2 / 3) * (c.x1 - c.x);
        var c2y = c.y + (2 / 3) * (c.y1 - c.y);
        cmds.push(["C", c1x, c1y, c2x, c2y, c.x, c.y]);
        cx = c.x; cy = c.y;
      } else if (c.type === "C") {
        cmds.push(["C", c.x1, c.y1, c.x2, c.y2, c.x, c.y]);
        cx = c.x; cy = c.y;
      } else if (c.type === "Z") {
        cmds.push(["Z"]);
      }
    }
    return cmds;
  }

  function translateCmds(cmds, dx, dy) {
    return cmds.map(function (c) {
      if (c[0] === "Z") return ["Z"];
      if (c[0] === "M" || c[0] === "L") return [c[0], c[1] + dx, c[2] + dy];
      return ["C", c[1] + dx, c[2] + dy, c[3] + dx, c[4] + dy, c[5] + dx, c[6] + dy];
    });
  }

  function rotate90Cmds(cmds, h) {
    return cmds.map(function (c) {
      if (c[0] === "Z") return ["Z"];
      if (c[0] === "M" || c[0] === "L") return [c[0], h - c[2], c[1]];
      return ["C", h - c[2], c[1], h - c[4], c[3], h - c[6], c[5]];
    });
  }

  function rectCmds(x, y, w, h) {
    return [
      ["M", x, y],
      ["L", x + w, y],
      ["L", x + w, y + h],
      ["L", x, y + h],
      ["Z"]
    ];
  }

  function buildTemplatePieces(item, font) {
    var hMm = Math.max(1, Math.min(40, num(item.heightMm, 4)));
    var copies = Math.max(1, Math.min(Custom.CUSTOM_LIMITS.maxQty, Math.round(num(item.copies, 1))));
    var color = item.ink === "custom" ? (item.inkHex || "#141414") : ((INKS.filter(function (k) { return k.id === item.ink; })[0] || INKS[0]).hex);
    var paths = [];

    if (item.style === "stripe") {
      var barW = Math.round(hMm * 6 * 100) / 100;
      paths.push({ cmds: rectCmds(0, 0, barW, hMm), fill: color });
    } else {
      var text = String(item.text || "").trim();
      if (!text || !font) return [];
      // Scale fontSize so cap height matches hMm
      var refPath = font.getPath("H", 0, 0, 100);
      var refBox = Geo.boundsOf(opentypePathToCmds(refPath));
      var refH = refBox.empty ? 72 : Math.max(10, refBox.maxY - refBox.minY);
      var fontSize = hMm * (100 / refH);
      var letterSpacing = item.style === "number" ? 0.08 : 0.02;
      var otPath = font.getPath(text, 0, 0, fontSize, { kerning: true, letterSpacing: letterSpacing });
      var cmds = opentypePathToCmds(otPath);
      var box = Geo.boundsOf(cmds);
      if (box.empty) return [];
      var shifted = translateCmds(cmds, -box.minX, -box.minY);
      var tw = box.maxX - box.minX;
      var th = box.maxY - box.minY;

      if (item.style === "outline") {
        var sw = Math.max(0.18, Math.round(hMm * 0.07 * 100) / 100);
        paths.push({ cmds: shifted, fill: color, stroke: color, strokeWidth: sw, outlineOnly: true });
      } else if (item.style === "badge") {
        var padX = Math.max(1, hMm * 0.45);
        var padY = Math.max(0.7, hMm * 0.3);
        var borderW = Math.max(0.25, hMm * 0.09);
        var innerText = translateCmds(shifted, padX, padY);
        paths.push({ cmds: rectCmds(0, 0, tw + padX * 2, th + padY * 2), fill: color, stroke: color, strokeWidth: borderW, outlineOnly: true });
        paths.push({ cmds: innerText, fill: color });
      } else {
        paths.push({ cmds: shifted, fill: color });
      }
    }

    // Normalize bounding box to (0, 0)
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var i = 0; i < paths.length; i++) {
      var b = Geo.boundsOf(paths[i].cmds);
      if (b.empty) continue;
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    }
    if (!isFinite(minX)) return [];
    var pad = 0.2;
    var w = (maxX - minX) + pad * 2;
    var h = (maxY - minY) + pad * 2;
    var normPaths = paths.map(function (p) {
      return Object.assign({}, p, { cmds: translateCmds(p.cmds, pad - minX, pad - minY) });
    });

    if (item.orientation === "sideways") {
      normPaths = normPaths.map(function (p) {
        return Object.assign({}, p, { cmds: rotate90Cmds(p.cmds, h) });
      });
      var tmp = w; w = h; h = tmp;
    }

    var pieces = [];
    for (var c = 0; c < copies; c++) {
      pieces.push({
        id: item.id + ":" + c,
        kind: "custom-" + item.style,
        label: (item.style === "stripe" ? "Stripe bar" : item.text) + (copies > 1 ? " (" + (c + 1) + ")" : ""),
        w: w,
        h: h,
        paths: normPaths
      });
    }
    return pieces;
  }

  /* ---- Mode & Tab Switching ---- */
  var templateInitialized = false;
  function setMode(mode) {
    state.mode = mode === "template" ? "template" : "upload";
    var addedSample = false;
    if (state.mode === "template" && !templateInitialized) {
      templateInitialized = true;
      if (!state.templateItems.length) {
        var sample = makeTemplateItem({ style: "text", text: "SQUADRON 01", heightMm: 4, copies: 2 });
        state.templateItems.push(sample);
        state.selectedTemplateId = sample.id;
        addedSample = true;
      }
    }
    $("mode-upload").setAttribute("aria-pressed", state.mode === "upload" ? "true" : "false");
    $("mode-template").setAttribute("aria-pressed", state.mode === "template" ? "true" : "false");
    $("section-upload").hidden = state.mode !== "upload";
$("section-template").hidden = state.mode !== "template";
    if (addedSample && state.builtinFont) {
      renderTemplateList();
      syncTemplateEditor();
      rebuildAndRender();
    }
    setTab("design");
  }

  function setTab(tab) {
    state.tab = tab === "sheet" ? "sheet" : "design";
    $("tab-design").setAttribute("aria-selected", state.tab === "design" ? "true" : "false");
    $("tab-sheet").setAttribute("aria-selected", state.tab === "sheet" ? "true" : "false");
    $("panel-design").hidden = state.tab !== "design";
    $("panel-sheet").hidden = state.tab !== "sheet";
  }

  function updateModeCounts() {
    var uCount = state.uploadedItems.length;
    var tCount = state.templateItems.length;
    $("mode-upload-count").textContent = uCount ? (uCount + (uCount === 1 ? " file" : " files")) : "SVG & PNG";
    $("mode-template-count").textContent = tCount ? (tCount + (tCount === 1 ? " marking" : " markings")) : "Text & markings";
  }

  /* ---- Upload Handling ---- */
  function loadImageFromUrl(url) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error("Could not decode image.")); };
      img.src = url;
    });
  }

  function refreshItemWarnings(item) {
    var warnings = [];
    if (item.format === "png") {
      var res = Custom.analyzePngResolution(item.pxW, item.pxH, item.widthMm, item.heightMm);
      item.dpi = res.effectiveDpi;
      item.dpiLevel = res.level;
      if (res.warning) warnings.push({ level: res.level === "low" ? "warn" : "warn", text: res.warning });
    } else if (item.format === "svg") {
      var st = Custom.analyzeSvgStrokes(item.sanitizedSvg, item.widthMm, item.heightMm, item.viewBox);
      item.minStrokeMm = st.minStrokeMm;
      if (st.warning) warnings.push({ level: "warn", text: st.warning });
      if (item.stripped && item.stripped.length) {
        warnings.push({ level: "info", text: "Sanitized SVG: removed " + item.stripped.join(", ") + "." });
      }
    }
    item.warnings = warnings;
  }

  async function handleArtFiles(fileList) {
    var status = $("upload-status");
    status.textContent = "";
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    var errors = [];
    for (var i = 0; i < files.length; i++) {
      if (state.uploadedItems.length >= Custom.CUSTOM_LIMITS.maxItems) {
        errors.push("Maximum " + Custom.CUSTOM_LIMITS.maxItems + " uploaded files per sheet.");
        break;
      }
      var file = files[i];
      var check = Custom.validateUploadFile(file, "art");
      if (!check.ok) {
        errors.push(check.error);
        continue;
      }
      try {
        if (check.format === "svg") {
          var rawText = await file.text();
          var clean = Custom.sanitizeSvg(rawText);
          if (!clean.ok) {
            errors.push(file.name + ": " + clean.error);
            continue;
          }
          var blob = new Blob([clean.svg], { type: "image/svg+xml" });
          var url = URL.createObjectURL(blob);
          var imgEl = await loadImageFromUrl(url);
          var svgBytes = new TextEncoder().encode(clean.svg);
          var item = {
            id: uid(),
            name: file.name,
            format: "svg",
            bytes: svgBytes.length,
            rawBase64: bytesToBase64(svgBytes),
            sanitizedSvg: clean.svg,
            stripped: clean.stripped,
            viewBox: clean.viewBox,
            aspectRatio: clean.aspectRatio || (imgEl.naturalWidth / Math.max(1, imgEl.naturalHeight)) || 1,
            widthMm: clean.defaultWidthMm,
            heightMm: clean.defaultHeightMm,
            qty: 1,
            allowRotate: true,
            url: url,
            imageEl: imgEl,
            pngBytes: null,
            warnings: []
          };
          refreshItemWarnings(item);
          state.uploadedItems.push(item);
        } else {
          var buf = await file.arrayBuffer();
          var pngBytes = new Uint8Array(buf);
          var pngBlob = new Blob([pngBytes], { type: "image/png" });
          var pngUrl = URL.createObjectURL(pngBlob);
          var pngImg = await loadImageFromUrl(pngUrl);
          var pxW = pngImg.naturalWidth || 100;
          var pxH = pngImg.naturalHeight || 100;
          var aspect = pxW / Math.max(1, pxH);
          // Default physical size at 300 DPI, clamped nicely to 12..50 mm on the long side
          var natW = pxW / 300 * 25.4;
          var natH = pxH / 300 * 25.4;
          var longSide = Math.max(natW, natH);
          if (longSide > 50) {
            var s = 50 / longSide;
            natW *= s; natH *= s;
          } else if (longSide < 12) {
            var u = 18 / Math.max(longSide, 0.1);
            natW *= u; natH *= u;
          }
          var pngItem = {
            id: uid(),
            name: file.name,
            format: "png",
            bytes: pngBytes.length,
            rawBase64: bytesToBase64(pngBytes),
            pxW: pxW,
            pxH: pxH,
            aspectRatio: aspect,
            widthMm: Math.round(natW * 10) / 10,
            heightMm: Math.round(natH * 10) / 10,
            qty: 1,
            allowRotate: true,
            url: pngUrl,
            imageEl: pngImg,
            pngBytes: pngBytes,
            warnings: []
          };
          refreshItemWarnings(pngItem);
          state.uploadedItems.push(pngItem);
        }
      } catch (err) {
        errors.push(file.name + ": could not read image.");
      }
    }
    if (errors.length) status.textContent = errors.join(" ");
    else status.textContent = "Added " + files.length + (files.length === 1 ? " file." : " files.");
    renderUploadList();
    rebuildAndRender();
  }

  function renderUploadList() {
    var list = $("upload-list");
    updateModeCounts();
    if (!state.uploadedItems.length) {
      list.innerHTML = '<div class="empty-state">No artwork uploaded yet. Drop SVG or PNG files above to resize and pack them onto your sheet.</div>';
      return;
    }
    var sheet = state.sheet || Geo.resolveSheet(sheetSpec());
    var maxW = Math.max(5, sheet.wMm - state.sheetMargin * 2);
    var maxH = Math.max(5, sheet.hMm - state.sheetMargin * 2 - (state.calib ? Geo.CALIB_RESERVE : 0));

    list.innerHTML = state.uploadedItems.map(function (it) {
      var metaBits = '<span class="badge">' + esc(it.format) + '</span>';
      if (it.format === "png") {
        metaBits += '<span>' + it.pxW + '×' + it.pxH + ' px · ' + (it.dpi || 0) + ' DPI</span>';
      } else {
        metaBits += '<span>Vector' + (it.minStrokeMm != null ? ' · min stroke ' + it.minStrokeMm + ' mm' : '') + '</span>';
      }
      var warnHtml = "";
      if (it.warnings && it.warnings.length) {
        warnHtml = '<div class="art-warn-list">' + it.warnings.map(function (w) {
          return '<div class="art-warn' + (w.level === "info" ? " is-info" : "") + '">' + esc(w.text) + '</div>';
        }).join("") + '</div>';
      }
      return (
        '<div class="art-card" data-art-id="' + esc(it.id) + '">' +
          '<div class="art-card-head">' +
            '<div class="art-thumb"><img src="' + esc(it.url) + '" alt=""></div>' +
            '<div class="art-meta">' +
              '<div class="art-name" title="' + esc(it.name) + '">' + esc(it.name) + '</div>' +
              '<div class="art-sub">' + metaBits + '</div>' +
            '</div>' +
            '<button type="button" class="ghost" data-remove-art="' + esc(it.id) + '" aria-label="Remove ' + esc(it.name) + '">Remove</button>' +
          '</div>' +
          '<div class="art-dims">' +
            '<label class="field"><span>Width (mm)</span><input type="number" min="1" max="' + maxW.toFixed(1) + '" step="0.5" data-art-w="' + esc(it.id) + '" value="' + it.widthMm + '"></label>' +
            '<div class="lock-pill" title="Aspect ratio locked">Locked</div>' +
            '<label class="field"><span>Height (mm)</span><input type="number" min="1" max="' + maxH.toFixed(1) + '" step="0.5" data-art-h="' + esc(it.id) + '" value="' + it.heightMm + '"></label>' +
            '<label class="field"><span>Copies</span><input type="number" min="1" max="' + Custom.CUSTOM_LIMITS.maxQty + '" step="1" data-art-qty="' + esc(it.id) + '" value="' + it.qty + '"></label>' +
          '</div>' +
          warnHtml +
        '</div>'
      );
    }).join("");

    // Wire events for each card
    list.querySelectorAll("[data-remove-art]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-remove-art");
        state.uploadedItems = state.uploadedItems.filter(function (it) {
          if (it.id === id && it.url) URL.revokeObjectURL(it.url);
          return it.id !== id;
        });
        renderUploadList();
        rebuildAndRender();
      });
    });

    list.querySelectorAll("[data-art-w]").forEach(function (inp) {
      inp.addEventListener("change", function () {
        var id = inp.getAttribute("data-art-w");
        var item = state.uploadedItems.filter(function (x) { return x.id === id; })[0];
        if (!item) return;
        var next = Custom.resizeWithAspect({
          aspectRatio: item.aspectRatio,
          changed: "width",
          value: num(inp.value, item.widthMm),
          maxWidthMm: maxW,
          maxHeightMm: maxH
        });
        item.widthMm = next.widthMm;
        item.heightMm = next.heightMm;
        refreshItemWarnings(item);
        renderUploadList();
        rebuildAndRender();
      });
    });

    list.querySelectorAll("[data-art-h]").forEach(function (inp) {
      inp.addEventListener("change", function () {
        var id = inp.getAttribute("data-art-h");
        var item = state.uploadedItems.filter(function (x) { return x.id === id; })[0];
        if (!item) return;
        var next = Custom.resizeWithAspect({
          aspectRatio: item.aspectRatio,
          changed: "height",
          value: num(inp.value, item.heightMm),
          maxWidthMm: maxW,
          maxHeightMm: maxH
        });
        item.widthMm = next.widthMm;
        item.heightMm = next.heightMm;
        refreshItemWarnings(item);
        renderUploadList();
        rebuildAndRender();
      });
    });

    list.querySelectorAll("[data-art-qty]").forEach(function (inp) {
      inp.addEventListener("change", function () {
        var id = inp.getAttribute("data-art-qty");
        var item = state.uploadedItems.filter(function (x) { return x.id === id; })[0];
        if (!item) return;
        item.qty = Math.max(1, Math.min(Custom.CUSTOM_LIMITS.maxQty, Math.round(num(inp.value, 1))));
        inp.value = item.qty;
        rebuildAndRender();
      });
    });
  }

  /* ---- Template List & Editor ---- */
  function renderTemplateList() {
    var list = $("template-list");
    updateModeCounts();
    if (!state.templateItems.length) {
      list.innerHTML = '<div class="empty-state">No template markings yet. Click "Add marking" to add custom text, numbers, badges, or stripes.</div>';
      $("template-editor").hidden = true;
      return;
    }
    $("template-editor").hidden = false;
    if (!selectedTemplate()) state.selectedTemplateId = state.templateItems[0].id;
    list.innerHTML = state.templateItems.map(function (it) {
      var sel = it.id === state.selectedTemplateId;
      var label = it.style === "stripe" ? "Accent stripe bar" : (it.text || "(empty)");
      return (
        '<div class="ship-row' + (sel ? " is-selected" : "") + '" data-tpl-select="' + esc(it.id) + '">' +
          '<div><strong>' + esc(label) + '</strong><div class="quiet" style="font-size:12px">' + esc(it.style) + ' · ' + it.heightMm + ' mm · ×' + it.copies + '</div></div>' +
          '<button type="button" class="ghost" data-tpl-remove="' + esc(it.id) + '">Remove</button>' +
        '</div>'
      );
    }).join("");

    list.querySelectorAll("[data-tpl-select]").forEach(function (row) {
      row.addEventListener("click", function (ev) {
        if (ev.target && ev.target.closest("[data-tpl-remove]")) return;
        state.selectedTemplateId = row.getAttribute("data-tpl-select");
        renderTemplateList();
        syncTemplateEditor();
      });
    });
    list.querySelectorAll("[data-tpl-remove]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-tpl-remove");
        state.templateItems = state.templateItems.filter(function (x) { return x.id !== id; });
        if (state.selectedTemplateId === id) {
          state.selectedTemplateId = state.templateItems[0] ? state.templateItems[0].id : null;
        }
        renderTemplateList();
        syncTemplateEditor();
        rebuildAndRender();
      });
    });
  }

  function renderInkSwatches() {
    var box = $("tpl-ink-swatches");
    var sel = selectedTemplate();
    var current = sel ? sel.ink : "black";
    box.innerHTML = INKS.map(function (k) {
      var active = k.id === current;
      if (k.id === "custom") {
        var hex = sel && sel.inkHex ? sel.inkHex : "#141414";
        return '<label class="custom-swatch' + (active ? " is-active" : "") + '" title="Custom color"><input type="color" id="tpl-ink-custom" value="' + esc(hex) + '" style="width:16px;height:16px;border:0;padding:0;background:none">Custom</label>';
      }
      return '<button type="button" class="custom-swatch' + (active ? " is-active" : "") + '" data-ink="' + esc(k.id) + '"><span class="dot" style="background:' + esc(k.hex) + '"></span>' + esc(k.label) + '</button>';
    }).join("");

    box.querySelectorAll("[data-ink]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var item = selectedTemplate();
        if (!item) return;
        item.ink = btn.getAttribute("data-ink");
        renderInkSwatches();
        rebuildAndRender();
      });
    });
    var picker = $("tpl-ink-custom");
    if (picker) {
      picker.addEventListener("input", function () {
        var item = selectedTemplate();
        if (!item) return;
        item.ink = "custom";
        item.inkHex = picker.value;
        rebuildAndRender();
      });
    }
  }

  function syncTemplateEditor() {
    var item = selectedTemplate();
    if (!item) return;
    $("tpl-style").value = item.style;
    $("tpl-text").value = item.text;
    $("tpl-text-field").hidden = item.style === "stripe";
    $("tpl-height-label").textContent = item.style === "stripe" ? "Stripe thickness (mm)" : "Letter height (mm)";
    $("tpl-height").value = item.heightMm;
    $("tpl-copies").value = item.copies;
    $("tpl-orientation").value = item.orientation;
    renderInkSwatches();
  }

  /* ---- Custom Font Upload ---- */
  async function handleFontFile(file) {
    var status = $("font-status");
    var check = Custom.validateUploadFile(file, "font");
    if (!check.ok) {
      status.textContent = check.error;
      return;
    }
    try {
      var buf = await file.arrayBuffer();
      var parsed = window.opentype.parse(buf.slice(0));
      var bytes = new Uint8Array(buf);
      var fontLabel = (parsed.names && parsed.names.fullName && (parsed.names.fullName.en || Object.values(parsed.names.fullName)[0])) || file.name;
      state.customFont = {
        font: parsed,
        name: fontLabel,
        filename: file.name,
        base64: bytesToBase64(bytes),
        bytes: bytes.length
      };
      $("font-active-name").textContent = fontLabel + " (uploaded)";
      $("font-reset").hidden = false;
      status.textContent = "Loaded " + file.name + ". It will be used on your sheet and attached to your order.";
      rebuildAndRender();
    } catch (err) {
      status.textContent = "Could not parse font file. Upload a valid .ttf or .otf font.";
    }
  }

  /* ---- Sheet Presets & Pricing ---- */
  function renderPresets() {
    var grid = $("preset-grid");
    grid.innerHTML = Geo.PRESETS.filter(function (p) { return p.id !== "custom"; }).map(function (p) {
      var s = Geo.resolveSheet({ presetId: p.id, landscape: state.landscape });
      var price = Geo.sheetPrice(s);
      var active = p.id === state.presetId;
      return (
        '<button type="button" class="preset' + (active ? " is-active" : "") + '" data-preset="' + esc(p.id) + '">' +
          '<strong>' + esc(p.name) + '</strong>' +
          '<span>' + esc(price.tier) + ' · $' + price.print.toFixed(2) + '</span>' +
        '</button>'
      );
    }).join("");
    grid.querySelectorAll("[data-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.presetId = btn.getAttribute("data-preset");
        renderPresets();
        rebuildAndRender();
      });
    });
  }

  function updatePriceSummary() {
    var sheet = state.sheet || Geo.resolveSheet(sheetSpec());
    var price = Geo.sheetPrice(sheet);
    var count = Math.max(1, Math.min(50, Math.round(num($("sheet-count").value, 1))));
    state.sheetCount = count;
    var sName = sheet.name || (Geo.fmtIn(sheet.wMm) + " × " + Geo.fmtIn(sheet.hMm));
    $("price-tier").textContent = price.tier + " (" + sName + ")";
    $("price-print").textContent = "$" + price.print.toFixed(2);
    $("price-total").textContent = "$" + (price.print * count).toFixed(2);
    $("sheet-note").textContent = sName + " · " + Geo.fmtIn(sheet.wMm) + " × " + Geo.fmtIn(sheet.hMm) + " (" + Geo.fmtMm(sheet.wMm) + " × " + Geo.fmtMm(sheet.hMm) + ")";
  }

  /* ---- Pack & Stage Rendering ---- */
  function rebuildAndRender() {
    var sheet = Geo.resolveSheet(sheetSpec());
    state.sheet = sheet;
    var font = activeFont();
    var tplBuilt = state.templateItems.map(function (it) {
      return { id: it.id, label: it.text || it.style, pieces: buildTemplatePieces(it, font) };
    });
    var packed = Custom.packCustomSheet({
      packLib: Pack,
      templateItems: tplBuilt,
      uploadedItems: state.uploadedItems,
      sheet: sheet,
      gap: state.cut,
      margin: state.sheetMargin,
      reserve: state.calib ? Geo.CALIB_RESERVE : 0
    });
    state.pages = packed.pages.length ? packed.pages : [{
      wMm: sheet.wMm, hMm: sheet.hMm, wPt: sheet.wPt, hPt: sheet.hPt, placements: []
    }];
    state.overflows = packed.overflows || [];
    if (state.pageIndex >= state.pages.length) state.pageIndex = 0;

    updatePriceSummary();
    renderWarnings();
    renderStage();
  }

  function renderWarnings() {
    var msgs = [];
    if (state.overflows.length) {
      msgs.push("Overflow: " + state.overflows.join(", ") + " exceeds the printable sheet area. Reduce item size or choose a larger sheet.");
    }
    state.uploadedItems.forEach(function (it) {
      (it.warnings || []).forEach(function (w) {
        if (w.level !== "info") msgs.push(it.name + ": " + w.text);
      });
    });
    var box = $("warnings");
    if (!msgs.length) {
      box.innerHTML = "";
      box.style.display = "none";
      return;
    }
    box.style.display = "";
    box.innerHTML = msgs.map(function (m) {
      return '<div class="warn">' + esc(m) + '</div>';
    }).join("");
  }

  function computeZoom(page) {
    var scroll = $("stage-scroll");
    var availW = Math.max(240, scroll.clientWidth - 40);
    var availH = Math.max(240, scroll.clientHeight - 40);
    if (state.zoomMode === "actual") return 96 / 25.4;
    if (state.zoomMode === "marks" && page.placements && page.placements.length) {
      var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      page.placements.forEach(function (pl) {
        if (pl.x < minX) minX = pl.x;
        if (pl.y < minY) minY = pl.y;
        if (pl.x + pl.w > maxX) maxX = pl.x + pl.w;
        if (pl.y + pl.h > maxY) maxY = pl.y + pl.h;
      });
      if (isFinite(minX)) {
        var bw = Math.max(20, (maxX - minX) + 12);
        var bh = Math.max(20, (maxY - minY) + 12);
        return Math.min(8, Math.max(1.2, Math.min(availW / bw, availH / bh)));
      }
    }
    return Math.min(6, Math.max(0.8, Math.min(availW / page.wMm, availH / page.hMm)));
  }

  function renderPathsGroup(paths, ox, oy) {
    var out = [];
    for (var i = 0; i < paths.length; i++) {
      var sp = paths[i];
      var d = Geo.cmdsToD(sp.cmds);
      var strokeAttr = sp.stroke && sp.strokeWidth > 0
        ? ' stroke="' + esc(sp.stroke) + '" stroke-width="' + sp.strokeWidth + '" stroke-linejoin="round"'
        : "";
      out.push('<path fill="' + (sp.outlineOnly ? "none" : esc(sp.fill || "#141414")) + '" fill-rule="evenodd"' + strokeAttr + ' d="' + d + '"/>');
    }
    return '<g transform="translate(' + ox + ' ' + oy + ')">' + out.join("") + "</g>";
  }

  function renderStage() {
    var page = currentPage();
    if (!page) return;
    var util = Math.round(Pack.utilization(page) * 100);
    $("stat-sheet").textContent = Geo.fmtMm(state.sheet.wMm) + " × " + Geo.fmtMm(state.sheet.hMm);
    $("stat-util").textContent = util + "% used";
    $("stat-page").textContent = "Page " + (state.pageIndex + 1) + (state.pages.length > 1 ? " of " + state.pages.length : "");
    $("page-label").textContent = (state.pageIndex + 1) + " / " + state.pages.length;
    $("page-prev").disabled = state.pageIndex <= 0;
    $("page-next").disabled = state.pageIndex >= state.pages.length - 1;
    $("stage-detail").textContent =
      (page.placements.length) + " decal" + (page.placements.length === 1 ? "" : "s") +
      " packed · " + Geo.fmtMm(page.wMm) + " × " + Geo.fmtMm(page.hMm);

    var pxPerMm = state.zoomMode === "custom" ? state.pxPerMm : computeZoom(page);
    state.pxPerMm = pxPerMm;
    $("zoom-range").value = Math.max(0.6, Math.min(16, pxPerMm)).toFixed(2);

    var svgW = Math.round(page.wMm * pxPerMm);
    var svgH = Math.round(page.hMm * pxPerMm);

    var parts = [];
    // Margin guide
    var m = state.sheetMargin;
    var reserve = state.calib ? Geo.CALIB_RESERVE : 0;
    parts.push('<rect x="' + m + '" y="' + m + '" width="' + Math.max(0, page.wMm - m * 2) + '" height="' + Math.max(0, page.hMm - m * 2 - reserve) + '" fill="none" stroke="rgba(224,170,106,0.35)" stroke-width="0.25" stroke-dasharray="1.5 1.5"/>');

    if (state.crop) {
      parts.push(renderPathsGroup(Geo.cropMarks(page.wMm, page.hMm), 0, 0));
    }
    if (state.calib && activeFont()) {
      var cal = Geo.calibration(page.wMm, page.hMm, m, activeFont());
      if (cal && cal.paths) parts.push(renderPathsGroup(cal.paths, 0, 0));
    }

    for (var i = 0; i < page.placements.length; i++) {
      var pl = page.placements[i];
      if (pl.type === "piece" && pl.piece) {
        parts.push(renderPathsGroup(pl.piece.paths, pl.x, pl.y));
      } else if (pl.type === "image" && pl.image) {
        var art = state.uploadedItems.filter(function (it) { return it.id === pl.image.id; })[0];
        var artUrl = art ? art.url : pl.image.url;
        if (artUrl && pl.rotated) {
          parts.push('<g transform="translate(' + (pl.x + pl.w) + ' ' + pl.y + ') rotate(90)"><image x="0" y="0" width="' + pl.h + '" height="' + pl.w + '" href="' + esc(artUrl) + '" preserveAspectRatio="none"/></g>');
        } else if (artUrl) {
          parts.push('<image x="' + pl.x + '" y="' + pl.y + '" width="' + pl.w + '" height="' + pl.h + '" href="' + esc(artUrl) + '" preserveAspectRatio="none"/>');
        }
      }
      if (pl.overflow || pl.overlap) {
        parts.push('<rect x="' + pl.x + '" y="' + pl.y + '" width="' + pl.w + '" height="' + pl.h + '" fill="rgba(239,111,111,0.18)" stroke="#ef6f6f" stroke-width="0.4"/>');
      }
    }

    var wrap = $("sheet-wrap");
    wrap.className = "sheet-wrap bg-" + state.background;
    wrap.innerHTML =
      '<svg class="sheet-svg" xmlns="http://www.w3.org/2000/svg" width="' + svgW + '" height="' + svgH + '" viewBox="0 0 ' + page.wMm + ' ' + page.hMm + '">' +
        parts.join("") +
      '</svg>';
  }

  /* ---- Export & Submit Order ---- */
  function exportDoc() {
    var sheet = state.sheet || Geo.resolveSheet(sheetSpec());
    return {
      pages: state.pages,
      underbase: state.underbase,
      bleedMm: state.bleed,
      calibration: state.calib,
      calibrationPaths: (function () { var c = state.calib && activeFont() ? Geo.calibration(sheet.wMm, sheet.hMm, state.sheetMargin, activeFont()) : null; return c && c.paths ? c.paths : null; })(),
      cropPaths: state.crop ? Geo.cropMarks(sheet.wMm, sheet.hMm) : null
    };
  }

  async function submitCustomOrder() {
    var status = $("order-status");
    var button = $("submit-order");
    var name = ($("order-name").value || "").trim();
    var email = ($("order-email").value || "").trim();
    var notes = ($("order-notes").value || "").trim();
    var rights = $("rights-confirm").checked;

    if (!state.uploadedItems.length && !state.templateItems.length) {
      status.textContent = "Add at least one uploaded artwork file or template marking before ordering.";
      return;
    }
    if (!name) { status.textContent = "Add your name so Brent knows who the sheet is for."; $("order-name").focus(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { status.textContent = "Add an email address so Brent can reply."; $("order-email").focus(); return; }
    if (!rights) {
      status.textContent = "Please check the rights confirmation box before ordering.";
      $("rights-confirm").focus();
      return;
    }

    button.disabled = true;
    status.textContent = "Building your print-ready PDF and sending files to Brent…";
    try {
      var bytes = await Exp.buildPdf(exportDoc());
      var sheet = state.sheet;
      var price = Geo.sheetPrice(sheet);
      var attachments = state.uploadedItems.map(function (it) {
        return {
          filename: it.name,
          kind: "art",
          contentBase64: it.rawBase64
        };
      });
      if (state.customFont) {
        attachments.push({
          filename: state.customFont.filename,
          kind: "font",
          contentBase64: state.customFont.base64
        });
      }

      var payload = {
        customerName: name,
        customerEmail: email,
        notes: notes,
        rightsConfirmed: true,
        sheetCount: state.sheetCount,
        pdfBase64: bytesToBase64(bytes),
        attachments: attachments,
        order: {
          sheetLabel: sheet.name || (Geo.fmtIn(sheet.wMm) + " × " + Geo.fmtIn(sheet.hMm)),
          dimensionsIn: Geo.fmtIn(sheet.wMm) + " × " + Geo.fmtIn(sheet.hMm),
          dimensionsMm: Geo.fmtMm(sheet.wMm) + " × " + Geo.fmtMm(sheet.hMm),
          tier: price.tier,
          mode: state.mode,
          fontName: activeFontName(),
          underbase: state.underbase,
          uploadedItems: state.uploadedItems.map(function (it) {
            return {
              name: it.name,
              format: it.format,
              widthMm: it.widthMm,
              heightMm: it.heightMm,
              qty: it.qty,
              warnings: (it.warnings || []).filter(function (w) { return w.level !== "info"; }).map(function (w) { return w.text; })
            };
          }),
          templateItems: state.templateItems.map(function (it) {
            return {
              text: it.style === "stripe" ? "Accent stripe bar" : it.text,
              style: it.style,
              heightMm: it.heightMm,
              copies: it.copies,
              color: it.ink === "custom" ? it.inkHex : it.ink,
              fontName: activeFontName()
            };
          })
        }
      };

      var res = await fetch("/api/submit-custom-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      var data = null;
      try { data = await res.json(); } catch (err) { data = null; }
      if (res.ok && data && data.ok && data.checkoutUrl && /^https:\/\/(www\.)?littlemetalspaceships\.com\/cart\//.test(data.checkoutUrl)) {
        status.textContent = data.message || "Order sent. Taking you to Shopify checkout…";
        window.location.assign(data.checkoutUrl);
        return;
      }
      status.textContent = (data && data.error) || "The order could not be sent. Try again in a moment.";
    } catch (err) {
      status.textContent = "The order could not be sent. Make sure the server is running and try again.";
    } finally {
      button.disabled = false;
    }
  }

  /* ---- Bind UI ---- */
  function bind() {
    $("mode-upload").addEventListener("click", function () { setMode("upload"); });
    $("mode-template").addEventListener("click", function () { setMode("template"); });
    $("tab-design").addEventListener("click", function () { setTab("design"); });
    $("tab-sheet").addEventListener("click", function () { setTab("sheet"); });
    $("upload-to-template").addEventListener("click", function () { setMode("template"); });
    $("template-to-upload").addEventListener("click", function () { setMode("upload"); });

    document.querySelectorAll("[data-go='order']").forEach(function (btn) {
      btn.addEventListener("click", function () {
        setTab("sheet");
        var panel = document.querySelector(".panel");
        if (panel) panel.scrollTop = 0;
      });
    });
    $("guide-design").addEventListener("click", function () {
      setTab("design");
      var panel = document.querySelector(".panel");
      if (panel) panel.scrollIntoView({ behavior: "smooth" });
    });

    // Upload dropzone
    var drop = $("upload-drop");
    var input = $("upload-input");
    $("upload-browse").addEventListener("click", function () { input.click(); });
    input.addEventListener("change", function () {
      handleArtFiles(input.files);
      input.value = "";
    });
    drop.addEventListener("dragover", function (ev) {
      ev.preventDefault();
      drop.classList.add("is-over");
    });
    drop.addEventListener("dragleave", function () { drop.classList.remove("is-over"); });
    drop.addEventListener("drop", function (ev) {
      ev.preventDefault();
      drop.classList.remove("is-over");
      if (ev.dataTransfer && ev.dataTransfer.files) handleArtFiles(ev.dataTransfer.files);
    });

    // Template controls
    $("add-template").addEventListener("click", function () {
      if (state.templateItems.length >= Custom.CUSTOM_LIMITS.maxTemplateItems) return;
      var item = makeTemplateItem({ text: "LABEL " + (state.templateItems.length + 1) });
      state.templateItems.push(item);
      state.selectedTemplateId = item.id;
      renderTemplateList();
      syncTemplateEditor();
      rebuildAndRender();
    });
    $("clear-templates").addEventListener("click", function () {
      state.templateItems = [];
      state.selectedTemplateId = null;
      renderTemplateList();
      rebuildAndRender();
    });

    $("tpl-style").addEventListener("change", function () {
      var item = selectedTemplate();
      if (!item) return;
      item.style = $("tpl-style").value;
      syncTemplateEditor();
      renderTemplateList();
      rebuildAndRender();
    });
    $("tpl-text").addEventListener("input", function () {
      var item = selectedTemplate();
      if (!item) return;
      item.text = $("tpl-text").value;
      renderTemplateList();
      rebuildAndRender();
    });
    $("tpl-height").addEventListener("change", function () {
      var item = selectedTemplate();
      if (!item) return;
      item.heightMm = Math.max(1, Math.min(40, num($("tpl-height").value, 4)));
      $("tpl-height").value = item.heightMm;
      renderTemplateList();
      rebuildAndRender();
    });
    $("tpl-copies").addEventListener("change", function () {
      var item = selectedTemplate();
      if (!item) return;
      item.copies = Math.max(1, Math.min(Custom.CUSTOM_LIMITS.maxQty, Math.round(num($("tpl-copies").value, 1))));
      $("tpl-copies").value = item.copies;
      renderTemplateList();
      rebuildAndRender();
    });
    $("tpl-orientation").addEventListener("change", function () {
      var item = selectedTemplate();
      if (!item) return;
      item.orientation = $("tpl-orientation").value === "sideways" ? "sideways" : "horizontal";
      rebuildAndRender();
    });

    // Font upload
    var fontInput = $("custom-font-input");
    $("font-upload-btn").addEventListener("click", function () { fontInput.click(); });
    fontInput.addEventListener("change", function () {
      if (fontInput.files && fontInput.files[0]) handleFontFile(fontInput.files[0]);
      fontInput.value = "";
    });
    $("font-reset").addEventListener("click", function () {
      state.customFont = null;
      $("font-active-name").textContent = "Liberation Sans (built-in)";
      $("font-reset").hidden = true;
      $("font-status").textContent = "Switched back to built-in Liberation Sans.";
      rebuildAndRender();
    });

    // Sheet settings
    $("sheet-landscape").addEventListener("click", function () {
      state.landscape = !state.landscape;
      $("sheet-landscape").setAttribute("aria-pressed", state.landscape ? "true" : "false");
      renderPresets();
      rebuildAndRender();
    });
    $("cut-margin").addEventListener("change", function () {
      state.cut = Math.max(0, Math.min(10, num($("cut-margin").value, 1.5)));
      rebuildAndRender();
    });
    $("sheet-margin").addEventListener("change", function () {
      state.sheetMargin = Math.max(0, Math.min(20, num($("sheet-margin").value, 4)));
      rebuildAndRender();
    });
    $("opt-calib").addEventListener("change", function () { state.calib = $("opt-calib").checked; rebuildAndRender(); });
    $("opt-crop").addEventListener("change", function () { state.crop = $("opt-crop").checked; rebuildAndRender(); });
    $("opt-underbase").addEventListener("change", function () { state.underbase = $("opt-underbase").checked; });
    $("opt-bleed").addEventListener("change", function () { state.bleed = Math.max(0, Math.min(1, num($("opt-bleed").value, 0.15))); });
    $("sheet-count").addEventListener("input", updatePriceSummary);
    $("auto-pack").addEventListener("click", rebuildAndRender);
    $("submit-order").addEventListener("click", submitCustomOrder);

    // Stage background & zoom
    document.querySelectorAll("[data-bg]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.background = btn.getAttribute("data-bg");
        document.querySelectorAll("[data-bg]").forEach(function (b) {
          b.setAttribute("aria-pressed", b === btn ? "true" : "false");
        });
        renderStage();
      });
    });
    function setZoomMode(mode) {
      state.zoomMode = mode;
      $("zoom-fit").setAttribute("aria-pressed", mode === "fit" ? "true" : "false");
      $("zoom-marks").setAttribute("aria-pressed", mode === "marks" ? "true" : "false");
      $("zoom-actual").setAttribute("aria-pressed", mode === "actual" ? "true" : "false");
      renderStage();
    }
    $("zoom-fit").addEventListener("click", function () { setZoomMode("fit"); });
    $("zoom-marks").addEventListener("click", function () { setZoomMode("marks"); });
    $("zoom-actual").addEventListener("click", function () { setZoomMode("actual"); });
    $("zoom-range").addEventListener("input", function () {
      state.zoomMode = "custom";
      state.pxPerMm = num($("zoom-range").value, 3);
      $("zoom-fit").setAttribute("aria-pressed", "false");
      $("zoom-marks").setAttribute("aria-pressed", "false");
      $("zoom-actual").setAttribute("aria-pressed", "false");
      renderStage();
    });
    $("page-prev").addEventListener("click", function () { if (state.pageIndex > 0) { state.pageIndex--; renderStage(); } });
    $("page-next").addEventListener("click", function () { if (state.pageIndex < state.pages.length - 1) { state.pageIndex++; renderStage(); } });
    window.addEventListener("resize", renderStage);
  }

  async function loadBuiltinFont() {
    if (window.LMS_FONTS_B64 && window.LMS_FONTS_B64.helvetica) {
      state.builtinFont = window.opentype.parse(bufferFromB64(window.LMS_FONTS_B64.helvetica));
      return;
    }
    var res = await fetch("/fonts/LiberationSans-Bold.ttf");
    var buf = await res.arrayBuffer();
    state.builtinFont = window.opentype.parse(buf);
  }

  async function init() {
    try {
      await loadBuiltinFont();
      // Upload-only sheets start empty. Add a sample marking only when the customer opens templates.
      var qMode = new URLSearchParams(window.location.search).get("mode");
      setMode(qMode === "template" ? "template" : "upload");

      bind();
      renderPresets();
      renderUploadList();
      renderTemplateList();
      syncTemplateEditor();
      rebuildAndRender();
    } finally {
      $("boot").classList.add("is-hidden");
    }
  }

  init();
})();
