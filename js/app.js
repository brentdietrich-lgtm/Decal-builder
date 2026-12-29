(function () {
  "use strict";

  var Geo = window.LMSGeo;
  var Pack = window.LMSPack;
  var Exp = window.LMSExport;

  var state = {
    ships: [],
    selectedId: null,
    images: [],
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
    keepGroups: true,
    background: "light",
    zoomMode: "marks",
    pxPerMm: 3,
    pageIndex: 0,
    pages: [],
    built: [],
    sheet: null,
    era: "tos",
    nameFontId: "helvetica",
    registryFontId: "amarillo",
    fonts: {},
    customNameFont: null,
    customRegistryFont: null,
    customNameLabel: "",
    customRegistryLabel: "",
    placedByHand: false,
    fresh: false,
    sheetCount: 1
  };

  var drag = null;

  function logoUploadEnabled() {
    return !!document.getElementById("panel-images");
  }

  function discardUploadedImages() {
    if (logoUploadEnabled()) return;
    state.images.forEach(function (image) {
      if (image && image.url && String(image.url).indexOf("blob:") === 0) URL.revokeObjectURL(image.url);
    });
    state.images = [];
  }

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

  function $(id) { return document.getElementById(id); }

  function makeShip(name, registry) {
    return {
      id: uid(),
      name: name,
      registry: registry,
      classId: "constitution",
      customDiameter: 144.4,
      customUnit: "m",
      customNacelles: 2,
      scaleId: "3800",
      customScale: 3800,
      ink: "black",
      inkHex: "#141414",
      stripe: "red",
      styleEra: state.era === "klingon" ? normalizeFedEra(state.lastFedEra) : normalizeFedEra(state.era),
      styleLocked: false,
      curve: "hull",
      artwork: 100,
      marks: { top: true, bottom: true, nacelles: true, secondary: true, pennants: true, sideHull: true }
    };
  }

  function defaultShip() {
    return makeShip("Add Ship Name", "NCC-0000");
  }

  function selectedShip() {
    for (var i = 0; i < state.ships.length; i++) if (state.ships[i].id === state.selectedId) return state.ships[i];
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

  var FONT_CHOICES = [
    { id: "helvetica", label: "Helvetica" },
    { id: "amarillo", label: "Amarillo USAF" },
    { id: "federation", label: "Federation Starfleet" },
    { id: "saira", label: "Saira Condensed Bold" }
  ];

  function parseFont(buffer) {
    var copy = buffer.slice(0);
    return window.opentype.parse(copy);
  }

  function bufferFromB64(b64) {
    var bin = atob(b64);
    var buf = new ArrayBuffer(bin.length);
    var view = new Uint8Array(buf);
    for (var i = 0; i < bin.length; i++) view[i] = bin.charCodeAt(i);
    return buf;
  }

  function isFedEra(era) {
    return era === "tos" || era === "tng" || era === "movie";
  }

  function normalizeFedEra(era) {
    return era === "tng" || era === "movie" ? era : "tos";
  }

  function eraDefaults(era) {
    if (era === "tng" || era === "movie") return { name: "federation", registry: "federation" };
    return { name: "helvetica", registry: "amarillo" };
  }

  // Era whose lettering style the Federation ships use (Klingon mode keeps the last TOS/TNG choice).
  function letteringEra() {
    if (state.era === "klingon") return normalizeFedEra(state.lastFedEra);
    return normalizeFedEra(state.era);
  }

  function eraId(era) {
    if (era === "klingon") return "klingon";
    return normalizeFedEra(era);
  }

  function isKlingon(ship) {
    return !!ship && ship.kind === "klingon";
  }

  // ---------- Per-ship style (Lock style) ----------
  // Every Federation ship remembers its own lettering era (styleEra: tos | tng),
  // so locked ships can keep TOS, TNG, or Klingon styling while the Era selector
  // moves on to choose the style for the next ship.
  function shipStyle(ship) {
    if (!ship) return letteringEra();
    if (isKlingon(ship)) return "klingon";
    return normalizeFedEra(ship.styleEra);
  }

  function isStyleLocked(ship) {
    return !!ship && ship.styleLocked === true;
  }

  function shortEraLabel(era) {
    if (era === "klingon") return "Klingon";
    if (era === "movie") return "Movie";
    return era === "tng" ? "TNG" : "TOS";
  }

  // Give every ship an explicit style. Ships saved before Lock style existed
  // take the sheet's lettering era, which is how they were drawn.
  function normalizeShipStyles() {
    var fallback = letteringEra();
    state.ships.forEach(function (ship) {
      if (!ship) return;
      ship.styleLocked = ship.styleLocked === true;
      if (isKlingon(ship)) ship.klingonLogos = ship.klingonLogos !== false;
      if (!isKlingon(ship) && !isFedEra(ship.styleEra)) ship.styleEra = fallback;
    });
  }

  // Unlocked Federation ships follow a TOS/TNG change, as the whole sheet did before.
  function applyStyleToUnlocked(era) {
    if (!isFedEra(era)) return;
    state.ships.forEach(function (ship) {
      if (ship && !isKlingon(ship) && !isStyleLocked(ship)) ship.styleEra = era;
    });
  }

  function setFedFonts(era) {
    var pair = eraDefaults(normalizeFedEra(era));
    state.nameFontId = pair.name;
    state.registryFontId = pair.registry;
    state.customNameFont = null;
    state.customRegistryFont = null;
    state.customNameLabel = "";
    state.customRegistryLabel = "";
  }

  // Era selector changed while the selected ship is locked: only choose the
  // style for the next ship. No existing ship or the selection changes.
  function chooseNextEra(era) {
    if (isFedEra(state.era)) state.lastFedEra = state.era;
    state.era = eraId(era);
    if (state.era !== "klingon") {
      state.lastFedEra = state.era;
      setFedFonts(state.era);
    }
  }

  function toggleStyleLock(id) {
    var ship = null;
    for (var i = 0; i < state.ships.length; i++) if (state.ships[i].id === id) ship = state.ships[i];
    if (!ship) return;
    normalizeShipStyles();
    if (!isStyleLocked(ship) && !isKlingon(ship)) {
      // Lock the style exactly as it is drawn right now.
      ship.styleEra = shipStyle(ship);
    }
    ship.styleLocked = !isStyleLocked(ship);
  }

  var LOCK_SVG = '<svg class="lock-ico" viewBox="0 0 24 24" aria-hidden="true"><path class="lock-shackle" d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><rect x="5" y="10" width="14" height="10" rx="2.2" fill="currentColor"/></svg>';

  function makeKlingon(text) {
    var ship = makeShip(text || "IKS KRONOS", "");
    ship.kind = "klingon";
    ship.klingonHeightMm = 2.2;
    ship.copies = 2;
    ship.klingonOrientation = "horizontal";
    ship.klingonLogos = true;
    return ship;
  }

  function firstOfKind(klingon) {
    for (var i = 0; i < state.ships.length; i++) if (isKlingon(state.ships[i]) === !!klingon) return state.ships[i];
    return null;
  }

  // Keep the selected entry in step with the era: Klingon entries are edited in
  // Klingon mode, Federation ships in TOS/TNG mode.
  function syncEraToSelection() {
    var sel = selectedShip();
    if (!sel) return;
    if (isKlingon(sel)) {
      if (state.era !== "klingon") {
        state.lastFedEra = normalizeFedEra(state.era);
        state.era = "klingon";
      }
    } else {
      var back = isFedEra(sel.styleEra) ? sel.styleEra : (state.era === "klingon" ? normalizeFedEra(state.lastFedEra) : state.era);
      if (state.era !== back) {
        state.era = back;
        state.lastFedEra = back;
        setFedFonts(back);
      }
    }
  }

  function syncSelectionToEra() {
    var want = state.era === "klingon";
    var sel = selectedShip();
    if (sel && isKlingon(sel) === want) return;
    var match = firstOfKind(want);
    if (!match && want) {
      match = makeKlingon("IKS KRONOS");
      state.ships.push(match);
    }
    state.selectedId = match ? match.id : (state.ships.length ? state.ships[0].id : null);
  }

  function knownFontId(id) {
    for (var i = 0; i < FONT_CHOICES.length; i++) if (FONT_CHOICES[i].id === id) return true;
    return false;
  }

  function applyEra(era) {
    if (isFedEra(state.era)) state.lastFedEra = state.era;
    state.era = eraId(era);
    if (state.era === "klingon") {
      // Federation ships on the sheet keep their TOS/TNG lettering.
      syncSelectionToEra();
      return;
    }
    var pair = eraDefaults(state.era);
    state.nameFontId = pair.name;
    state.registryFontId = pair.registry;
    state.customNameFont = null;
    state.customRegistryFont = null;
    state.customNameLabel = "";
    state.customRegistryLabel = "";
    syncSelectionToEra();
  }

  function fontChoiceLabel(id, customLabel) {
    if (id === "custom") return customLabel || "Custom font";
    for (var i = 0; i < FONT_CHOICES.length; i++) if (FONT_CHOICES[i].id === id) return FONT_CHOICES[i].label;
    return id;
  }

  function activeNameFont() {
    if (state.nameFontId === "custom" && state.customNameFont) return state.customNameFont;
    return state.fonts[state.nameFontId] || state.fonts.helvetica;
  }

  function activeRegistryFont() {
    if (state.registryFontId === "custom" && state.customRegistryFont) return state.customRegistryFont;
    return state.fonts[state.registryFontId] || state.fonts.amarillo;
  }

  function fontDisplayName(font, fallback) {
    try {
      var names = font.names && font.names.fullName;
      if (!names) return fallback;
      return names.en || names[Object.keys(names)[0]] || fallback;
    } catch (err) {
      return fallback;
    }
  }

  function loadStored() {
    if (state.fresh) return false;
    try {
      var raw = localStorage.getItem("lms-decal-builder-v1");
      if (!raw) return false;
      var data = JSON.parse(raw);
      if (!data || !Array.isArray(data.ships)) return false;
      state.ships = data.ships;
      data.ships.forEach(function (sh) { if (sh && sh.ink === "custom") sh.ink = "black"; });
      state.selectedId = data.selectedId;
      state.presetId = data.presetId || state.presetId;
      if (state.presetId === "custom") state.presetId = "4x6";
      state.landscape = !!data.landscape;
      state.customW = num(data.customW, state.customW);
      state.customH = num(data.customH, state.customH);
      state.customUnit = data.customUnit === "mm" ? "mm" : "in";
      state.cut = num(data.cut, state.cut);
      state.sheetMargin = num(data.sheetMargin, state.sheetMargin);
      state.underbase = data.underbase !== false;
      state.bleed = num(data.bleed, state.bleed);
      state.calib = data.calib !== false;
      state.crop = data.crop !== false;
      state.keepGroups = data.keepGroups !== false;
      state.background = data.background || "light";
      state.era = eraId(data.era);
      var pair = eraDefaults(state.era === "klingon" ? "tos" : state.era);
      state.nameFontId = knownFontId(data.nameFontId) ? data.nameFontId : pair.name;
      state.registryFontId = knownFontId(data.registryFontId) ? data.registryFontId : pair.registry;
      state.ships.forEach(function (ship) {
        if (!ship) return;
        // Scales larger than 1/1400 are no longer offered; move old saved ships to 1/1400.
        var cs = Number(ship.customScale);
        if (isFinite(cs) && cs > 0 && cs < Geo.MIN_SCALE_N) ship.customScale = Geo.MIN_SCALE_N;
        var preset = String(ship.scaleId);
        if (preset !== "custom" && /^[0-9]+$/.test(preset) && Number(preset) < Geo.MIN_SCALE_N) ship.scaleId = "1400";
        else if (preset !== "custom" && !Geo.SCALES.some(function (s) { return s.id === preset; })) ship.scaleId = "3800";
      });
      state.ships.forEach(function (ship) {
        var known = false;
        for (var i = 0; i < Geo.CLASSES.length; i++) if (Geo.CLASSES[i].id === ship.classId) known = true;
        if (!known) ship.classId = "constitution";
      });
      return true;
    } catch (err) {
      return false;
    }
  }

  function save() {
    if (state.fresh) return;
    try {
      var ships = JSON.parse(JSON.stringify(state.ships));
      localStorage.setItem("lms-decal-builder-v1", JSON.stringify({
        ships: ships,
        selectedId: state.selectedId,
        presetId: state.presetId,
        landscape: state.landscape,
        customW: state.customW,
        customH: state.customH,
        customUnit: state.customUnit,
        cut: state.cut,
        sheetMargin: state.sheetMargin,
        underbase: state.underbase,
        bleed: state.bleed,
        calib: state.calib,
        crop: state.crop,
        keepGroups: state.keepGroups,
        background: state.background,
        era: state.era,
        nameFontId: state.nameFontId === "custom" ? eraDefaults(state.era).name : state.nameFontId,
        registryFontId: state.registryFontId === "custom" ? eraDefaults(state.era).registry : state.registryFontId
      }));
    } catch (err) { /* private mode or a full disk can ignore persistence */ }
  }

  function rebuild(opts) {
    discardUploadedImages();
    normalizeShipStyles();
    var nameFont = activeNameFont();
    var registryFont = activeRegistryFont();
    if (!nameFont || !registryFont) return;
    var skipImageList = !!(opts && opts.skipImageList);
    state.placedByHand = false;
    state.built = state.ships.map(function (ship) {
      var era = shipStyle(ship);
      var nf = nameFont, rf = registryFont;
      if (!isKlingon(ship) && era !== letteringEra()) {
        // A ship whose locked era differs from the current Federation lettering uses that era's fonts.
        var pair = eraDefaults(era);
        nf = state.fonts[pair.name] || nameFont;
        rf = state.fonts[pair.registry] || registryFont;
      }
      return Geo.buildShip(ship, { name: nf, registry: rf, klingon: state.fonts.klingon, era: era });
    });
    state.sheet = Geo.resolveSheet(sheetSpec());
    var reserve = state.calib ? Geo.CALIB_RESERVE : 0;
    var packed = Pack.pack({
      built: state.built,
      images: state.images,
      sheet: state.sheet,
      gap: Math.max(0, state.cut),
      margin: Math.max(0, state.sheetMargin),
      reserve: reserve,
      keepGroups: state.keepGroups
    });
    state.pages = packed.pages;
    if (!state.pages.length) {
      state.pages = [{ wMm: state.sheet.wMm, hMm: state.sheet.hMm, wPt: state.sheet.wPt, hPt: state.sheet.hPt, placements: [] }];
    }
    renderShipList();
    if (!skipImageList) renderImageList();
    renderLettering();
    renderForm();
    renderMetrics();
    renderSheetControls();
    renderPreview();
    renderStatus(packed);
    save();
  }

  function renderShipList() {
    var host = $("ship-list");
    if (!state.ships.length) {
      host.innerHTML = '<p class="quiet">' + (logoUploadEnabled() ? "No ships yet. Add one, or put artwork on the Upload ship logo tab." : "No ships yet. Add a ship to get started.") + '</p>';
      return;
    }
    host.innerHTML = state.ships.map(function (ship) {
      var cls = Geo.classById(ship.classId);
      var scale = Geo.scaleOf(ship);
      var on = ship.id === state.selectedId ? " is-selected" : "";
      var meta = isKlingon(ship)
        ? "Klingon · " + Geo.klingonHeight(ship).toFixed(1) + " mm × " + Geo.klingonCopies(ship) + (Geo.klingonOrientation(ship) === "sideways" ? " · sideways" : "")
        : esc(ship.registry || "No registry") + " · 1/" + Math.round(scale) + " · " + esc(cls.name);
      var locked = isStyleLocked(ship);
      var styleName = isKlingon(ship) ? "Klingon" : shortEraLabel(shipStyle(ship));
      if (!isKlingon(ship)) meta = styleName + " · " + meta;
      if (locked) meta += " · style locked";
      var who = esc(ship.name || "Untitled");
      return '<article class="ship-row' + on + '" data-id="' + esc(ship.id) + '">' +
        '<button type="button" class="link" data-act="select"><div class="ship-name">' + esc(ship.name || "Untitled") + '</div>' +
        '<div class="ship-meta">' + meta + "</div></button>" +
        '<div class="icon-buttons">' +
        '<button type="button" class="lock-btn' + (locked ? " is-locked" : "") + '" data-act="lock" aria-pressed="' + locked + '" aria-label="' + (locked ? "Unlock" : "Lock") + " style for " + who + '" title="' + (locked ? "Unlock style" : "Lock style") + '">' + LOCK_SVG + '</button>' +
        '<button type="button" data-act="up" aria-label="Move up">↑</button>' +
        '<button type="button" data-act="down" aria-label="Move down">↓</button>' +
        '<button type="button" data-act="dup" aria-label="Duplicate">Dup</button>' +
        '<button type="button" data-act="del" aria-label="Remove">✕</button>' +
        "</div></article>";
    }).join("");
  }

  function setVal(id, value) {
    var el = $(id);
    if (!el || document.activeElement === el) return;
    var next = String(value);
    if (el.value !== next) el.value = next;
  }

  function renderForm() {
    var ship = selectedShip();
    var editor = $("ship-editor");
    editor.hidden = !ship;
    if (!ship) return;
    setVal("ship-name", ship.name);
    setVal("ship-registry", ship.registry);
    setVal("ship-class", ship.classId);
    setVal("ship-scale", ship.scaleId);
    setVal("custom-scale", ship.customScale);
    setVal("custom-diameter", ship.customDiameter);
    setVal("custom-unit", ship.customUnit);
    setVal("custom-nacelles", ship.customNacelles);
    setVal("curve-mode", ship.curve || "hull");
    setVal("artwork-scale", ship.artwork);
    if ($("ink-hex")) setVal("ink-hex", ship.inkHex || "#141414");
    $("artwork-readout").textContent = Math.round(ship.artwork) + "%";
    $("custom-scale-field").hidden = ship.scaleId !== "custom";
    $("custom-size-fields").hidden = ship.classId !== "custom";
    if ($("ink-hex-field")) $("ink-hex-field").hidden = ship.ink !== "custom";
    $("mark-top").checked = !!ship.marks.top;
    $("mark-bottom").checked = !!ship.marks.bottom;
    $("mark-nacelles").checked = !!ship.marks.nacelles;
    $("mark-secondary").checked = !!ship.marks.secondary;
    $("mark-pennants").checked = !!ship.marks.pennants;
    $("mark-side-hull").checked = ship.marks.sideHull !== false;
    $("mark-side-hull-field").hidden = isKlingon(ship) || shipStyle(ship) !== "tos";
    var single = Geo.nacelleCount(ship) === 1;
    $("nacelle-label").textContent = single ? "Nacelle registry" : "Port and starboard nacelle registries";
    var cls = Geo.classById(ship.classId);
    var real = Geo.realSaucerM(ship);
    var scale = Geo.scaleOf(ship);
    $("class-note").textContent = (cls.note ? cls.note + ". " : "") +
      real.toFixed(real >= 10 ? 1 : 3) + " m saucer at 1/" + Math.round(scale) +
      " prints at " + Geo.fmtBoth(real * 1000 / scale) + ".";
    paintSwatches("ink-swatches", Geo.INKS.filter(function (ink) { return ink.id !== "custom"; }), ship.ink);
    paintSwatches("stripe-swatches", Geo.STRIPES, ship.stripe);
    renderKlingonMode(ship);
  }

  function setHidden(id, hidden) {
    var el = $(id);
    if (el) el.hidden = !!hidden;
  }

  function renderStyleLock() {
    var btn = $("lock-style");
    if (!btn) return;
    var ship = selectedShip();
    var locked = isStyleLocked(ship);
    btn.disabled = !ship;
    btn.setAttribute("aria-pressed", locked ? "true" : "false");
    btn.classList.toggle("is-locked", locked);
    var label = $("lock-style-label");
    if (label) label.textContent = locked ? "Unlock style" : "Lock style";
    var hint = $("era-lock-hint");
    if (!hint) return;
    var text = "";
    if (locked) {
      var mine = shipStyle(ship);
      var who = isKlingon(ship) ? "This Klingon marking" : "This ship";
      if (mine !== state.era) {
        var nextName = state.era === "klingon" ? "Klingon marking" : shortEraLabel(state.era) + " ship";
        text = who + " stays " + shortEraLabel(mine) + " (style locked). Add ship adds a " + nextName + ".";
      } else {
        text = "Style locked: changing Era won't change " + (isKlingon(ship) ? "this marking" : "this ship") + ".";
      }
    }
    hint.textContent = text;
    hint.hidden = !text;
    if ($("lock-help")) $("lock-help").hidden = locked;
  }

  function renderKlingonMode(ship) {
    var k = isKlingon(ship);
    ["fed-registry-field", "fed-caps-hint", "fed-class-scale", "class-note", "fed-stripe-field", "fed-marks", "fed-pennant-hint", "fed-curve-field", "fed-size-field", "fed-size-hint"].forEach(function (id) {
      setHidden(id, k);
    });
    if (k) {
      setHidden("custom-scale-field", true);
      setHidden("custom-size-fields", true);
    }
    setHidden("klingon-fields", !k);
    var klingonEra = state.era === "klingon";
    if ($("fleet-heading")) $("fleet-heading").textContent = klingonEra ? "Klingon markings on this sheet" : "Fleet on this sheet";
    if ($("add-ship")) {
      var selLocked = isStyleLocked(selectedShip());
      var differs = selLocked && shipStyle(selectedShip()) !== state.era;
      $("add-ship").textContent = differs
        ? (klingonEra ? "Add Klingon marking" : "Add " + shortEraLabel(state.era) + " ship")
        : (klingonEra ? "Add Klingon marking" : "Add ship");
    }
    renderStyleLock();
    if ($("editor-heading")) $("editor-heading").textContent = k ? "Edit Klingon marking" : "Edit selected ship";
    if ($("ship-name-label")) $("ship-name-label").textContent = k ? "Klingon text" : "Ship name";
    if (!k) return;
    var h = Geo.klingonHeight(ship);
    var copies = Geo.klingonCopies(ship);
    setVal("klingon-height", h);
    setVal("klingon-copies", copies);
    var orient = Geo.klingonOrientation(ship);
    setVal("klingon-orientation", orient);
    if ($("klingon-logos")) $("klingon-logos").checked = ship.klingonLogos !== false;
    var presets = document.querySelectorAll("#klingon-size-presets [data-klingon-size]");
    for (var pi = 0; pi < presets.length; pi++) {
      var pv = Number(presets[pi].getAttribute("data-klingon-size"));
      presets[pi].setAttribute("aria-pressed", Math.abs(pv - h) < 0.001 ? "true" : "false");
    }
    if ($("klingon-preview")) $("klingon-preview").textContent = (ship.name || "").trim();
    if ($("klingon-missing")) {
      var miss = state.fonts.klingon ? "" : "";
      var text = (ship.name || "").trim();
      var missing = "";
      for (var i = 0; i < text.length; i++) {
        var ch = text.charAt(i);
        if (ch === " ") continue;
        var g = null;
        try { g = state.fonts.klingon && state.fonts.klingon.charToGlyph(ch); } catch (err) { g = null; }
        if (!g || g.index === 0) { if (missing.indexOf(ch) < 0) missing += ch; }
      }
      $("klingon-missing").textContent = missing ? "The Klingon font has no glyph for: " + missing : "";
    }
  }

  function renderLettering() {
    fillFontSelect("name-font", state.nameFontId, state.customNameLabel);
    fillFontSelect("registry-font", state.registryFontId, state.customRegistryLabel);
    setVal("era", state.era);
    if ($("mark-top-label")) {
      var movieSelected = !!selectedShip() && shipStyle(selectedShip()) === "movie";
      $("mark-top-label").textContent = movieSelected ? "Top saucer — curved name over curved registry" : "Top saucer — straight name over curved registry";
      if ($("curve-label")) $("curve-label").textContent = movieSelected ? "Name and registry curve" : "Registry curve";
    }
    var line = $("font-name");
    if (line) {
      line.textContent = "Name: " + fontChoiceLabel(state.nameFontId, state.customNameLabel) +
        " · Registry: " + fontChoiceLabel(state.registryFontId, state.customRegistryLabel);
    }
  }

  function fillFontSelect(id, current, customLabel) {
    var el = $(id);
    if (!el) return;
    var html = FONT_CHOICES.map(function (choice) {
      return '<option value="' + choice.id + '">' + esc(choice.label) + "</option>";
    }).join("");
    if (current === "custom") html += '<option value="custom">' + esc(customLabel || "Custom font") + "</option>";
    if (el.innerHTML !== html) el.innerHTML = html;
    if (document.activeElement !== el && el.value !== current) el.value = current;
  }

  function paintSwatches(id, items, current) {
    var host = $(id);
    host.innerHTML = items.map(function (item) {
      var sw = item.hex || "repeating-linear-gradient(45deg,#888 0 4px,#333 4px 8px)";
      var style = item.hex ? 'style="background:' + item.hex + '"' : 'style="background:' + sw + '"';
      return '<button type="button" class="swatch" data-value="' + item.id + '" aria-pressed="' + (item.id === current) + '"><i ' + style + '></i>' + esc(item.label) + "</button>";
    }).join("");
  }

  function renderMetrics() {
    var ship = selectedShip();
    var built = null;
    if (ship) {
      for (var i = 0; i < state.built.length; i++) if (state.built[i].ship.id === ship.id) built = state.built[i];
    }
    var m = built && built.metrics;
    function put(id, value) { if ($(id)) $(id).textContent = m ? Geo.fmtBoth(value) : "—"; }
    put("m-saucer", m && m.saucerMm);
    put("m-name-outer", m && m.nameWidthMm);
    put("m-name-letter", m && m.nameCapMm);
    put("m-reg-outer", m && m.regOuterMm);
    put("m-reg-inner", m && m.regInnerMm);
    put("m-reg-letter", m && m.regCapMm);
    put("m-nacelle-length", m && m.nacelleLenMm);
    put("m-nacelle-letter", m && m.nacelleCapMm);
    put("m-stripe-length", m && m.stripeLenMm);
    put("m-stripe-thick", m && m.stripeThkMm);
    put("m-chevron", m && m.chevronMm);
    drawDiagram(m);
  }

  function drawDiagram(m) {
    var svg = $("saucer-diagram");
    if (!svg) return;
    if (!m) { svg.innerHTML = ""; return; }
    var D = m.saucerMm;
    var R = D / 2;
    var nameW = Math.min(m.nameWidthMm || D * 0.5, D * 0.92);
    var nameY = -R * 0.42;
    var gap = Math.max((m.nameCapMm || 1) * (Geo.RATIOS.nameGap || 1.56), 0.4);
    var rad = m.regOuterMm || R * 0.8;
    var sweep = Math.max(12, m.regAngleDeg || 40) * Math.PI / 180;
    var endY = nameY + gap;
    var cy = endY - Math.cos(sweep / 2) * rad;
    var d = "";
    var steps = 28;
    for (var i = 0; i <= steps; i++) {
      var a = -sweep / 2 + sweep * (i / steps);
      var x = Math.sin(a) * rad;
      var y = cy + Math.cos(a) * rad;
      d += (i ? "L" : "M") + x.toFixed(2) + " " + y.toFixed(2);
    }
    var pad = D * 0.16;
    var sw = Math.max(D * 0.012, 0.08);
    svg.setAttribute("viewBox", (-R - pad) + " " + (nameY - pad) + " " + (D + pad * 2) + " " + (D * 0.95 + pad));
    svg.innerHTML =
      '<line x1="' + (-nameW / 2) + '" y1="' + nameY + '" x2="' + (nameW / 2) + '" y2="' + nameY + '" stroke="#e0aa6a" stroke-width="' + sw + '" stroke-linecap="round"/>' +
      '<path d="' + d + '" fill="none" stroke="#8fd0c6" stroke-width="' + sw + '" stroke-linecap="round"/>';
  }

  function renderImageList() {
    var host = $("image-list");
    if (!logoUploadEnabled() || !host) return;
    if (!state.images.length) {
      host.innerHTML = '<p class="quiet">No custom images on the sheet.</p>';
      return;
    }
    host.innerHTML = state.images.map(function (image) {
      return '<article class="image-card" data-id="' + esc(image.id) + '">' +
        '<img class="thumb" alt="" src="' + image.url + '">' +
        '<div><div class="ship-name">' + esc(image.name) + '</div><div class="quiet">' + image.naturalW + "×" + image.naturalH + " px</div></div>" +
        '<button type="button" class="ghost" data-act="del">Remove</button>' +
        '<div class="image-fields">' +
        '<label>Width mm<input class="img-w" type="number" min="0.5" step="0.1" value="' + image.widthMm.toFixed(2) + '"></label>' +
        '<label>Height mm<input class="img-h" type="number" min="0.5" step="0.1" value="' + image.heightMm.toFixed(2) + '"></label>' +
        '<label>Copies<input class="img-qty" type="number" min="1" max="40" step="1" value="' + image.qty + '"></label>' +
        '<label class="check" style="grid-column:1/-1"><input class="img-rot" type="checkbox"' + (image.allowRotate ? " checked" : "") + '><span>Allow 90° rotation for tighter packing</span></label>' +
        "</div></article>";
    }).join("");
  }

  function renderSheetControls() {
    var sheet = state.sheet || Geo.resolveSheet(sheetSpec());
    var grid = $("preset-grid");
    grid.innerHTML = Geo.PRESETS.filter(function (preset) { return preset.id !== "custom"; }).map(function (preset) {
      var on = preset.id === state.presetId;
      var extra = preset.max ? " max" : "";
      var sub = preset.wIn ? preset.wIn + " × " + preset.hIn + " in" : (preset.wMm ? preset.wMm + " × " + preset.hMm + " mm" : "Up to 8 × 11 in");
      return '<button type="button" class="' + extra + '" data-preset="' + preset.id + '" aria-pressed="' + on + '">' +
        esc(preset.name) + "<small>" + esc(sub) + (fulfillmentChoice() === "pdf" ? "" : " · $" + Geo.sheetPrice(Geo.resolveSheet({ presetId: preset.id })).print.toFixed(2) + " per sheet") + "</small></button>";
    }).join("");
    $("sheet-landscape").setAttribute("aria-pressed", state.landscape ? "true" : "false");
    if ($("custom-sheet-fields")) $("custom-sheet-fields").hidden = state.presetId !== "custom";
    setVal("custom-w", state.customW);
    setVal("custom-h", state.customH);
    setVal("custom-sheet-unit", state.customUnit);
    setVal("cut-margin", state.cut);
    setVal("sheet-margin", state.sheetMargin);
    setVal("opt-bleed", state.bleed);
    $("opt-group").checked = state.keepGroups;
    $("opt-calib").checked = state.calib;
    $("opt-crop").checked = state.crop;
    $("opt-underbase").checked = state.underbase;
    $("sheet-note").textContent = "Print size " + sheet.wMm.toFixed(2) + " × " + sheet.hMm.toFixed(2) +
      " mm (" + (sheet.wMm / 25.4).toFixed(2) + " × " + (sheet.hMm / 25.4).toFixed(2) + " in)."  + (sheet.note ? " " + sheet.note : "");
    var price = Geo.sheetPrice(sheet);
    function dollars(n) { return "$" + n.toFixed(2); }
    var count = sheetCountValue();
    if (fulfillmentChoice() === "pdf") {
      $("price-tier").textContent = "PDF download";
      $("price-print").textContent = dollars(10);
      $("price-total").textContent = dollars(10);
      updateOrderButtons();
      return;
    }
    $("price-tier").textContent = price.tier + (count > 1 ? " × " + count : "");
    $("price-print").textContent = dollars(Math.round(price.print * count * 100) / 100);
    $("price-total").textContent = dollars(Math.round(price.print * count * 100) / 100);
    updateOrderButtons();
  }

  function updateOrderButtons() {
    var total = $("price-total").textContent;
    if ($("guide-order")) $("guide-order").textContent = "Review & order · " + total;
    if ($("submit-order")) $("submit-order").textContent = "Continue to checkout · " + total;
  }

  function contentBox(page) {
    var list = page.placements || [];
    if (!list.length) return null;
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x + p.w > maxX) maxX = p.x + p.w;
      if (p.y + p.h > maxY) maxY = p.y + p.h;
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  function computePxPerMm(page) {
    var scroller = $("stage-scroll");
    var availW = Math.max(160, scroller.clientWidth - 36);
    var availH = Math.max(160, scroller.clientHeight - 36);
    if (state.zoomMode === "actual") return 96 / 25.4;
    if (state.zoomMode === "manual") return state.pxPerMm;
    var fitSheet = Math.min(availW / page.wMm, availH / page.hMm);
    if (state.zoomMode === "sheet") return fitSheet;
    var box = contentBox(page);
    if (!box) return fitSheet;
    var pad = 10;
    return Math.min(18, Math.min(availW / (box.w + pad), availH / (box.h + pad)));
  }

  function checker(id, a, b) {
    return '<pattern id="' + id + '" width="4" height="4" patternUnits="userSpaceOnUse">' +
      '<rect width="4" height="4" fill="' + a + '"/>' +
      '<rect width="2" height="2" fill="' + b + '"/>' +
      '<rect x="2" y="2" width="2" height="2" fill="' + b + '"/></pattern>';
  }

  function placementSvg(pl) {
    var inner = "";
    if (pl.type === "group") {
      for (var i = 0; i < pl.children.length; i++) {
        var ch = pl.children[i];
        inner += '<g transform="translate(' + ch.x + " " + ch.y + ')">' + pathsMarkup(ch.piece.paths) + "</g>";
      }
    } else if (pl.type === "piece") {
      inner += pathsMarkup(pl.piece.paths);
    } else if (pl.type === "image" && logoUploadEnabled()) {
      var img = pl.image;
      if (pl.rotated) {
        inner += '<g transform="translate(' + pl.w + ' 0) rotate(90)">' +
          '<image href="' + img.url + '" width="' + pl.h + '" height="' + pl.w + '"/></g>';
      } else {
        inner += '<image href="' + img.url + '" width="' + pl.w + '" height="' + pl.h + '"/>';
      }
    }
    var selected = pl.shipId && pl.shipId === state.selectedId;
    return '<g class="placement" data-id="' + esc(pl.id) + '" data-x="' + pl.x + '" data-y="' + pl.y +
      '" data-w="' + pl.w + '" data-h="' + pl.h + '" transform="translate(' + pl.x + " " + pl.y + ')">' +
      "<title>" + esc(pl.label || "") + "</title>" +
      '<rect class="hit" fill="transparent" x="0" y="0" width="' + pl.w + '" height="' + pl.h + '"></rect>' +
      inner +
      (selected ? '<rect class="sel" fill="none" stroke="#e0aa6a" stroke-width="0.35" x="-0.4" y="-0.4" width="' + (pl.w + 0.8) + '" height="' + (pl.h + 0.8) + '"></rect>' : "") +
      "</g>";
  }

  function pathsMarkup(paths) {
    return paths.map(function (p) {
      var strokeAttr = p.stroke && p.strokeWidth > 0 ? '" stroke="' + esc(p.stroke) + '" stroke-width="' + p.strokeWidth + '" stroke-linejoin="round' : '';
      return '<path fill="' + (p.outlineOnly ? 'none' : esc(p.fill)) + strokeAttr + '" fill-rule="evenodd" d="' + Geo.cmdsToD(p.cmds) + '"/>';
    }).join("");
  }

  function renderRulers(page, px, ruler) {
    var step = 10;
    var choices = [1, 2, 5, 10, 20, 25, 50, 100];
    for (var i = 0; i < choices.length; i++) {
      if (choices[i] * px >= 56) { step = choices[i]; break; }
    }
    var xSvg = '<svg id="ruler-x" width="' + (page.wMm * px) + '" height="' + ruler + '" style="left:' + ruler + 'px;top:0">';
    var ySvg = '<svg id="ruler-y" width="' + ruler + '" height="' + (page.hMm * px) + '" style="left:0;top:' + ruler + 'px">';
    xSvg += '<rect width="100%" height="100%" fill="#10161c"/>';
    ySvg += '<rect width="100%" height="100%" fill="#10161c"/>';
    for (var mm = 0; mm <= page.wMm + 0.01; mm += step) {
      var x = mm * px;
      xSvg += '<line x1="' + x + '" y1="' + (ruler - 8) + '" x2="' + x + '" y2="' + ruler + '" stroke="#93a4b3" stroke-width="1"/>';
      xSvg += '<text x="' + (x + 2) + '" y="12" fill="#93a4b3" font-size="10" font-family="sans-serif">' + mm + "</text>";
    }
    for (var inch = 0; inch <= page.wMm / 25.4 + 0.01; inch++) {
      var ix = inch * 25.4 * px;
      xSvg += '<line x1="' + ix + '" y1="14" x2="' + ix + '" y2="' + ruler + '" stroke="#e0aa6a" stroke-width="1.4"/>';
    }
    for (var my = 0; my <= page.hMm + 0.01; my += step) {
      var y = my * px;
      ySvg += '<line x1="' + (ruler - 8) + '" y1="' + y + '" x2="' + ruler + '" y2="' + y + '" stroke="#93a4b3" stroke-width="1"/>';
      ySvg += '<text x="2" y="' + (y - 2) + '" fill="#93a4b3" font-size="10" font-family="sans-serif">' + my + "</text>";
    }
    for (var iy = 0; iy <= page.hMm / 25.4 + 0.01; iy++) {
      var yy = iy * 25.4 * px;
      ySvg += '<line x1="14" y1="' + yy + '" x2="' + ruler + '" y2="' + yy + '" stroke="#e0aa6a" stroke-width="1.4"/>';
    }
    return xSvg + "</svg>" + ySvg + "</svg>";
  }

  function renderPreview() {
    var page = currentPage();
    var wrap = $("sheet-wrap");
    if (!page) { wrap.innerHTML = ""; return; }
    state.pxPerMm = computePxPerMm(page);
    var px = state.pxPerMm;
    var ruler = 28;
    var sheet = state.sheet;
    var bg = state.background === "white" ? "#ffffff" : (state.background === "dark" ? "url(#chk-dark)" : "url(#chk-light)");
    var extras = "";
    if (state.fonts.helvetica && state.calib) {
      var cal = Geo.calibration(page.wMm, page.hMm, state.sheetMargin, state.fonts.helvetica);
      if (cal) extras += pathsMarkup(cal.paths);
    }
    if (state.crop) extras += pathsMarkup(Geo.cropMarks(page.wMm, page.hMm));
    var marks = (page.placements || []).map(placementSvg).join("");
    var margin = state.sheetMargin;
    var reserve = state.calib ? Geo.CALIB_RESERVE : 0;
    var guide = '<rect class="guide" fill="none" stroke="rgba(224,170,106,0.55)" stroke-dasharray="1.2 0.9" stroke-width="0.15" x="' + margin + '" y="' + margin + '" width="' + Math.max(0, page.wMm - margin * 2) + '" height="' + Math.max(0, page.hMm - margin * 2 - reserve) + '"/>';
    wrap.style.width = (page.wMm * px + ruler) + "px";
    wrap.style.height = (page.hMm * px + ruler) + "px";
    wrap.innerHTML = renderRulers(page, px, ruler) +
      '<svg id="sheet-svg" draggable="false" viewBox="0 0 ' + page.wMm + " " + page.hMm + '" width="' + (page.wMm * px) + '" height="' + (page.hMm * px) + '" style="left:' + ruler + "px;top:" + ruler + 'px">' +
      "<defs>" + checker("chk-light", "#e7e1d6", "#d5cfc3") + checker("chk-dark", "#2c343d", "#1a2128") + "</defs>" +
      '<rect id="sheet-bg" width="' + page.wMm + '" height="' + page.hMm + '" fill="' + bg + '"/>' +
      guide + marks + extras + proofWatermarkMarkup(page.wMm, page.hMm) + "</svg>";
    var slider = $("zoom-range");
    if (document.activeElement !== slider) slider.value = String(Math.round(px * 100) / 100);
    if (state.zoomMode === "marks") centerOnContent(page, px, ruler);
    $("zoom-fit").setAttribute("aria-pressed", state.zoomMode === "sheet" ? "true" : "false");
    $("zoom-marks").setAttribute("aria-pressed", state.zoomMode === "marks" ? "true" : "false");
    $("zoom-actual").setAttribute("aria-pressed", state.zoomMode === "actual" ? "true" : "false");
    ["white", "light", "dark"].forEach(function (name) {
      $("bg-" + name).setAttribute("aria-pressed", state.background === name ? "true" : "false");
    });
  }

  function centerOnContent(page, px, ruler) {
    var box = contentBox(page);
    var scroller = $("stage-scroll");
    if (!box) { scroller.scrollLeft = 0; scroller.scrollTop = 0; return; }
    var cx = ruler + (box.x + box.w / 2) * px;
    var cy = ruler + (box.y + box.h / 2) * px;
    scroller.scrollLeft = Math.max(0, cx - scroller.clientWidth / 2);
    scroller.scrollTop = Math.max(0, cy - scroller.clientHeight / 2);
  }

  function renderStatus(packed) {
    var sheet = state.sheet;
    var page = currentPage();
    $("stat-sheet").textContent = sheet.wMm.toFixed(1) + " × " + sheet.hMm.toFixed(1) + " mm";
    var pages = state.pages.length;
    var util = 0;
    for (var i = 0; i < state.pages.length; i++) util += Pack.utilization(state.pages[i]);
    var avg = pages ? util / pages : 0;
    $("stat-util").textContent = Math.round(avg * 100) + "% used";
    $("stat-page").textContent = "Page " + (state.pageIndex + 1) + " of " + pages;
    $("page-label").textContent = (state.pageIndex + 1) + " / " + pages;
    var detail = page ? (page.placements.length + " blocks on this page") : "";
    if (state.placedByHand) detail += " · custom placement";
    $("stage-detail").textContent = detail;
    var notes = [];
    state.built.forEach(function (b) {
      (b.metrics.warnings || []).forEach(function (w) { notes.push(w); });
    });
    if (sheet.note) notes.push(sheet.note);
    var overflowLabels = [];
    state.pages.forEach(function (pg) {
      (pg.placements || []).forEach(function (p) { if (p.overflow) overflowLabels.push(p.label || "mark"); });
    });
    if (overflowLabels.length) {
      notes.push("Some marks are larger than the printable area: " + overflowLabels.slice(0, 3).join(", ") + ". Choose a larger sheet or a smaller scale.");
    }
    var overlap = false;
    state.pages.forEach(function (pg) {
      (pg.placements || []).forEach(function (p) { if (p.overlap) overlap = true; });
    });
    if (overlap) notes.push("Marks overlap. Use Repack.");
    state.ships.forEach(function (ship) {
      if (ship.ink === "white") notes.push(ship.name + " uses white ink. Switch the preview to Dark check to see it. On the PDF sent to Brent, that ink is on the color page and the underbase shows its mask.");
    });
    $("warnings").innerHTML = notes.filter(function (n, idx, arr) { return arr.indexOf(n) === idx; }).map(function (n) {
      var cls = /reduced to fit|white ink/i.test(n) ? "warn note" : "warn";
      return '<div class="' + cls + '">' + esc(n) + "</div>";
    }).join("");
  }

  var scaleCommitted = false;

  function readShipFromForm() {
    var ship = selectedShip();
    if (!ship) return;
    if (isKlingon(ship)) {
      ship.name = $("ship-name").value;
      if ($("klingon-height")) ship.klingonHeightMm = Geo.klingonHeight({ klingonHeightMm: num($("klingon-height").value, ship.klingonHeightMm) });
      if ($("klingon-copies")) ship.copies = Geo.klingonCopies({ copies: num($("klingon-copies").value, ship.copies) });
      if ($("klingon-logos")) ship.klingonLogos = $("klingon-logos").checked;
      if ($("klingon-orientation")) ship.klingonOrientation = $("klingon-orientation").value === "sideways" ? "sideways" : "horizontal";
      return;
    }
    ship.name = $("ship-name").value;
    ship.registry = $("ship-registry").value;
    ship.classId = $("ship-class").value;
    ship.scaleId = $("ship-scale").value;
    ship.customScale = Math.max(1, num($("custom-scale").value, ship.customScale));
    // Largest allowed scale is 1/1400; clamp once the field is committed (blur / Enter).
    if (scaleCommitted && ship.customScale < Geo.MIN_SCALE_N) {
      ship.customScale = Geo.MIN_SCALE_N;
      $("custom-scale").value = String(Geo.MIN_SCALE_N);
    }
    ship.customDiameter = Math.max(0.01, num($("custom-diameter").value, ship.customDiameter));
    ship.customUnit = $("custom-unit").value;
    ship.customNacelles = Number($("custom-nacelles").value) === 1 ? 1 : 2;
    ship.curve = $("curve-mode").value;
    ship.artwork = num($("artwork-scale").value, ship.artwork);
    if ($("ink-hex")) ship.inkHex = $("ink-hex").value;
    ship.marks.top = $("mark-top").checked;
    ship.marks.bottom = $("mark-bottom").checked;
    ship.marks.nacelles = $("mark-nacelles").checked;
    ship.marks.secondary = $("mark-secondary").checked;
    ship.marks.pennants = $("mark-pennants").checked;
    if (!$("mark-side-hull-field").hidden) ship.marks.sideHull = $("mark-side-hull").checked;
  }

  function findPlacement(id) {
    var page = currentPage();
    if (!page) return null;
    for (var i = 0; i < page.placements.length; i++) if (page.placements[i].id === id) return page.placements[i];
    return null;
  }

  function clientToMm(evt) {
    var svg = $("sheet-svg");
    if (!svg) return { x: 0, y: 0 };
    var pt = svg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    var ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    var p = pt.matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  }

  function clampPlacement(pl) {
    var page = currentPage();
    if (!page) return;
    var maxX = Math.max(0, page.wMm - Math.min(pl.w, page.wMm));
    var maxY = Math.max(0, page.hMm - Math.min(pl.h, page.hMm));
    pl.x = Math.max(0, Math.min(maxX, pl.x));
    pl.y = Math.max(0, Math.min(maxY, pl.y));
  }

  async function fileToImage(file) {
    var name = file.name || "image";
    var type = (file.type || "").toLowerCase();
    var ext = name.split(".").pop().toLowerCase();
    var isPng = type === "image/png" || ext === "png";
    var isSvg = type === "image/svg+xml" || ext === "svg";
    var isWebp = type === "image/webp" || ext === "webp";
    if (!isPng && !isSvg && !isWebp) throw new Error(name + " is not a PNG, SVG, or WebP file.");
    var buffer = await file.arrayBuffer();
    var bytes = new Uint8Array(buffer);
    var naturalW = 0, naturalH = 0, url, imageEl, pngBytes = null;
    if (isSvg) {
      var text = new TextDecoder().decode(bytes);
      var sized = ensureSvg(text);
      naturalW = sized.w;
      naturalH = sized.h;
      var blob = new Blob([sized.text], { type: "image/svg+xml" });
      url = URL.createObjectURL(blob);
      imageEl = await loadImage(url);
    } else {
      var blob2 = new Blob([bytes], { type: isWebp ? "image/webp" : "image/png" });
      url = URL.createObjectURL(blob2);
      imageEl = await loadImage(url);
      naturalW = imageEl.naturalWidth;
      naturalH = imageEl.naturalHeight;
      if (isPng) pngBytes = bytes;
    }
    if (!naturalW || !naturalH) throw new Error(name + " has no readable size.");
    var aspect = naturalW / naturalH;
    // Default new uploads to fit within 4 mm × 4 mm (the max that fits on the side of a ship), keeping aspect ratio.
    var maxMm = 4;
    var widthMm = aspect >= 1 ? maxMm : maxMm * aspect;
    var heightMm = aspect >= 1 ? maxMm / aspect : maxMm;
    return {
      id: uid(),
      name: name,
      url: url,
      imageEl: imageEl,
      naturalW: naturalW,
      naturalH: naturalH,
      aspect: aspect,
      pngBytes: pngBytes,
      widthMm: widthMm,
      heightMm: heightMm,
      qty: 1,
      allowRotate: false
    };
  }

  function ensureSvg(text) {
    var vb = /viewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([-\d.]+)\s+([-\d.]+)/i.exec(text);
    var w = vb ? Math.abs(Number(vb[1])) : 0;
    var h = vb ? Math.abs(Number(vb[2])) : 0;
    var wa = /\bwidth\s*=\s*["']([\d.]+)/i.exec(text);
    var ha = /\bheight\s*=\s*["']([\d.]+)/i.exec(text);
    if (!w && wa && ha) { w = Number(wa[1]); h = Number(ha[1]); }
    if (!w || !h) { w = 100; h = 100; }
    var sized = text;
    if (!/\bwidth\s*=/.test(text) || !/\bheight\s*=/.test(text)) {
      sized = text.replace(/<svg\b/i, '<svg width="' + w + '" height="' + h + '"');
    }
    return { text: sized, w: w, h: h };
  }

  function loadImage(url) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error("Could not read that image.")); };
      img.src = url;
    });
  }

  async function addFiles(fileList) {
    if (!logoUploadEnabled()) return;
    var notes = [];
    for (var i = 0; i < fileList.length; i++) {
      try {
        var image = await fileToImage(fileList[i]);
        state.images.push(image);
      } catch (err) {
        notes.push(err.message || "Could not add a file.");
      }
    }
    rebuild();
    if (notes.length) $("image-status").textContent = notes.join(" ");
  }

  function guidePaths() {
    var page = currentPage();
    if (!page || !state.fonts.helvetica) return { calibrationPaths: null, cropPaths: null };
    var cal = state.calib ? Geo.calibration(page.wMm, page.hMm, state.sheetMargin, state.fonts.helvetica) : null;
    return {
      calibrationPaths: cal ? cal.paths : null,
      cropPaths: state.crop ? Geo.cropMarks(page.wMm, page.hMm) : null
    };
  }

  function exportDoc() {
    if (!logoUploadEnabled()) {
      state.pages = state.pages.map(function (page) {
        if (!(page.placements || []).some(function (pl) { return pl.type === "image"; })) return page;
        return Object.assign({}, page, { placements: page.placements.filter(function (pl) { return pl.type !== "image"; }) });
      });
    }
    var guides = guidePaths();
    state.pages.forEach(function (page) {
      page.wPt = state.sheet.wPt;
      page.hPt = state.sheet.hPt;
    });
    return {
      pages: state.pages,
      underbase: state.underbase,
      bleedMm: Math.max(0, state.bleed),
      calibration: state.calib,
      calibrationPaths: guides.calibrationPaths,
      cropPaths: guides.cropPaths
    };
  }

  function money(n) {
    return "$" + Number(n).toFixed(2);
  }

  function eraLabel(era) {
    if (era === "klingon") return "Klingon";
    if (era === "movie") return "Movie";
    return era === "tng" ? "Next Generation (TNG)" : "Original Series (TOS)";
  }

  function pdfDownloadEnabled() {
    return !!$("fulfill-pdf");
  }

  function fulfillmentChoice() {
    var pdf = $("fulfill-pdf");
    return pdf && pdf.checked ? "pdf" : "print";
  }

  function sheetCountValue() {
    var n = Math.floor(num(state.sheetCount, 1));
    if (!isFinite(n) || n < 1) n = 1;
    if (n > 50) n = 50;
    return n;
  }

  function shipScaleLabel(ship) {
    if (isKlingon(ship)) return Geo.klingonHeight(ship).toFixed(1) + " mm";
    return "1/" + Math.round(Geo.scaleOf(ship));
  }

  function orderDetails() {
    var sheet = state.sheet;
    var price = Geo.sheetPrice(sheet);
    var scales = state.ships.map(shipScaleLabel);
    var same = !scales.length || scales.every(function (s) { return s === scales[0]; });
    return {
      sheetLabel: sheet.name,
      dimensionsIn: (sheet.wMm / Geo.MM_PER_IN).toFixed(2) + " × " + (sheet.hMm / Geo.MM_PER_IN).toFixed(2) + " in",
      dimensionsMm: sheet.wMm.toFixed(2) + " × " + sheet.hMm.toFixed(2) + " mm",
      tier: price.tier,
      era: state.ships.length ? eraLabel(state.era) : "",
      scale: state.ships.length ? (same ? scales[0] : "varies by ship") : "",
      ships: state.ships.map(function (ship) {
        return {
          name: (ship.name || "").trim() || "(unnamed)",
          registry: isKlingon(ship) ? Geo.klingonCopies(ship) + (Geo.klingonCopies(ship) === 1 ? " copy" : " copies") : ((ship.registry || "").trim() || "(no registry)"),
          className: isKlingon(ship) ? "Klingon marking" + (Geo.klingonOrientation(ship) === "sideways" ? ", sideways" : "") : Geo.classById(ship.classId).name,
          scale: shipScaleLabel(ship)
        };
      }),
      imageCount: logoUploadEnabled() ? state.images.length : 0,
      imageNames: logoUploadEnabled() ? state.images.map(function (img) { return img.name; }) : [],
      underbase: !!state.underbase,
      sheetCount: sheetCountValue()
    };
  }

  function bytesToBase64(bytes) {
    var bin = "";
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function proofWatermarkMarkup(w, h) {
    var label = "LITTLE METAL SPACESHIPS · PROOF";
    var size = Math.max(3.4, Math.min(w, h) * 0.055);
    var gap = size * 3.1;
    var span = Math.sqrt(w * w + h * h);
    var lines = [];
    var y;
    for (y = -span; y <= span; y += gap) {
      lines.push('<text x="' + (-span).toFixed(2) + '" y="' + y.toFixed(2) + '">' + label + "      " + label + "</text>");
    }
    return '<g class="proof-mark" aria-hidden="true" pointer-events="none" transform="rotate(-32 ' +
      (w / 2).toFixed(2) + " " + (h / 2).toFixed(2) +
      ')" fill="rgba(28,22,16,0.30)" stroke="rgba(255,255,255,0.28)" stroke-width="0.18" paint-order="stroke" font-family="Avenir Next, Segoe UI, Helvetica, sans-serif" font-weight="700" font-size="' +
      size.toFixed(2) + '" letter-spacing="0.35">' + lines.join("") + "</g>";
  }

  function proofPixelSize(page) {
    var dpi = 72;
    var w = page.wMm / 25.4 * dpi;
    var h = page.hMm / 25.4 * dpi;
    var longEdge = Math.max(w, h);
    if (longEdge > 600) {
      var scale = 600 / longEdge;
      w *= scale;
      h *= scale;
    }
    return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
  }

  function paintPngWatermark(ctx, w, h) {
    var label = "LITTLE METAL SPACESHIPS · PROOF";
    var fontPx = Math.max(12, Math.round(Math.min(w, h) * 0.058));
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-32 * Math.PI / 180);
    ctx.font = "700 " + fontPx + "px Avenir Next, Segoe UI, Helvetica, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.lineWidth = Math.max(2, fontPx * 0.14);
    ctx.fillStyle = "rgba(36, 28, 20, 0.46)";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.62)";
    var textW = ctx.measureText(label).width;
    var stepX = textW + fontPx * 2.4;
    var stepY = fontPx * 4.6;
    var span = Math.sqrt(w * w + h * h);
    var row = 0;
    var y, x;
    for (y = -span; y <= span; y += stepY) {
      var shift = (row % 2) * stepX * 0.45;
      for (x = -span - shift; x <= span; x += stepX) {
        ctx.strokeText(label, x + shift, y);
        ctx.fillText(label, x + shift, y);
      }
      row++;
    }
    ctx.restore();
  }

  function downloadProof() {
    var page = currentPage();
    var svg = $("sheet-svg");
    var status = $("order-status");
    if (!page || !svg) {
      status.textContent = "The sheet is not ready to proof yet.";
      return;
    }
    var size = proofPixelSize(page);
    var clone = svg.cloneNode(true);
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(size.w));
    clone.setAttribute("height", String(size.h));
    var bgRect = clone.querySelector("#sheet-bg");
    if (bgRect) bgRect.setAttribute("fill", "#ffffff");
    clone.querySelectorAll(".proof-mark").forEach(function (node) { node.remove(); });
    clone.style.left = "";
    clone.style.top = "";
    var xml = new XMLSerializer().serializeToString(clone);
    var blob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var img = new Image();
    img.onload = function () {
      var canvas = document.createElement("canvas");
      canvas.width = size.w;
      canvas.height = size.h;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size.w, size.h);
      ctx.drawImage(img, 0, 0, size.w, size.h);
      paintPngWatermark(ctx, size.w, size.h);
      URL.revokeObjectURL(url);
      canvas.toBlob(function (png) {
        if (!png) {
          status.textContent = "The proof image could not be built.";
          return;
        }
        downloadBytes(png, "LMS-decal-proof.png", "image/png");
        status.textContent = "Watermarked proof downloaded (" + size.w + " × " + size.h + " px). It is a reference image, not a print file.";
      }, "image/png");
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      status.textContent = "The proof image could not be built.";
    };
    img.src = url;
  }

  async function submitOrder() {
    var status = $("order-status");
    var button = $("submit-order");
    var name = ($("order-name").value || "").trim();
    var email = ($("order-email").value || "").trim();
    var notes = ($("order-notes").value || "").trim();
    if (!name) { status.textContent = "Add your name so Brent knows who the sheet is for."; $("order-name").focus(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { status.textContent = "Add an email address so Brent can reply."; $("order-email").focus(); return; }
    button.disabled = true;
    status.textContent = "Building the print file and sending it to Brent…";
    try {
      var bytes = await Exp.buildPdf(exportDoc());
      var payload = {
        customerName: name,
        customerEmail: email,
        notes: notes,
        pdfBase64: bytesToBase64(bytes),
        sheetCount: sheetCountValue(),
        order: orderDetails()
      };
      if (pdfDownloadEnabled()) payload.fulfillment = fulfillmentChoice();
      var res = await fetch("/api/submit-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      var data = null;
      try { data = await res.json(); } catch (err) { data = null; }
      if (pdfDownloadEnabled() && res.ok && data && data.ok && data.fulfillment === "pdf" && data.downloadUrl && /^\/download\/[A-Za-z0-9_-]{43}(\?|$)/.test(data.downloadUrl)) {
        try { localStorage.setItem("lms-pdf-download", data.downloadUrl); } catch (err) { /* private mode */ }
        status.textContent = data.message || "Order sent. Opening your PDF download page…";
        window.location.assign(data.downloadUrl);
        return;
      } else if (pdfDownloadEnabled() && res.ok && data && data.ok && data.fulfillment === "pdf" && data.checkoutUrl && /^https:\/\/(www\.)?littlemetalspaceships\.com\/cart\//.test(data.checkoutUrl)) {
        status.textContent = "Your PDF will be emailed to you after payment. Taking you to Shopify checkout…";
        window.location.assign(data.checkoutUrl);
        return;
      } else if (res.ok && data && data.ok && data.checkoutUrl && /^https:\/\/(www\.)?littlemetalspaceships\.com\/cart\//.test(data.checkoutUrl)) {
        status.textContent = data.message || "Order sent. Taking you to Shopify checkout…";
        window.location.assign(data.checkoutUrl);
        return;
      } else if (res.ok && data && data.ok) {
        status.textContent = "The order was received, but the checkout link was missing. Please contact Brent before paying.";
      } else {
        status.textContent = (data && data.error) || "The order was not sent. Nothing left this browser. Try again in a moment.";
      }
    } catch (err) {
      status.textContent = "The order was not sent. Open this page from the order server and try again.";
    } finally {
      button.disabled = false;
    }
  }

  function downloadBytes(bytes, name, type) {
    var blob = new Blob([bytes], { type: type });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2500);
  }

  function bind() {
    $("tab-ships").addEventListener("click", function () { showTab("ships"); });
    if (logoUploadEnabled()) $("tab-images").addEventListener("click", function () { showTab("images"); });
    $("tab-sheet").addEventListener("click", function () { showTab("sheet"); });
    Array.prototype.forEach.call(document.querySelectorAll("[data-go]"), function (btn) {
      btn.addEventListener("click", function () {
        var target = btn.getAttribute("data-go");
        var el;
        if (target === "preview") {
          el = document.querySelector(".stage-col");
        } else {
          showTab(target === "order" ? "sheet" : target);
          el = document.querySelector(target === "ships" ? "#era-block" : ".tabs");
          if (target === "order") el = $("panel-sheet");
        }
        if (el) el.scrollIntoView({ block: "start" });
      });
    });
    if (pdfDownloadEnabled()) {
      $("guide-intro").textContent = "Design your waterslide decals, then choose color printing or a PDF download.";
      $("order-intro").textContent = "Check your ship names in the preview, then enter your details.";
    }

    $("ship-list").addEventListener("click", function (evt) {
      var row = evt.target.closest(".ship-row");
      if (!row) return;
      var id = row.getAttribute("data-id");
      var act = evt.target.getAttribute("data-act") || "select";
      var idx = state.ships.findIndex(function (s) { return s.id === id; });
      if (idx < 0) return;
      if (act === "select") {
        state.selectedId = id;
        syncEraToSelection();
      } else if (act === "del") {
        state.ships.splice(idx, 1);
        if (state.selectedId === id) state.selectedId = state.ships.length ? state.ships[Math.max(0, idx - 1)].id : null;
        syncEraToSelection();
      } else if (act === "lock") {
        toggleStyleLock(id);
      } else if (act === "dup") {
        var copy = JSON.parse(JSON.stringify(state.ships[idx]));
        copy.id = uid();
        // A duplicate starts unlocked so its era can be changed freely.
        copy.styleLocked = false;
        state.ships.splice(idx + 1, 0, copy);
        state.selectedId = copy.id;
        syncEraToSelection();
      } else if (act === "up" && idx > 0) {
        var up = state.ships[idx - 1];
        state.ships[idx - 1] = state.ships[idx];
        state.ships[idx] = up;
      } else if (act === "down" && idx < state.ships.length - 1) {
        var down = state.ships[idx + 1];
        state.ships[idx + 1] = state.ships[idx];
        state.ships[idx] = down;
      }
      rebuild();
    });

    if ($("klingon-size-presets")) $("klingon-size-presets").addEventListener("click", function (evt) {
      var btn = evt.target.closest("[data-klingon-size]");
      var ship = selectedShip();
      if (!btn || !isKlingon(ship)) return;
      ship.klingonHeightMm = Geo.klingonHeight({ klingonHeightMm: Number(btn.getAttribute("data-klingon-size")) });
      if ($("klingon-height")) $("klingon-height").value = String(ship.klingonHeightMm);
      rebuild();
    });

    $("add-ship").addEventListener("click", function () {
      var ship = state.era === "klingon" ? makeKlingon("IKS KRONOS") : defaultShip();
      state.ships.push(ship);
      state.selectedId = ship.id;
      rebuild();
      $("ship-name").focus();
      $("ship-name").select();
    });
    $("restore-fleet").addEventListener("click", function () {
      // Clear sheet: remove every ship, Klingon marking, and image, then start
      // fresh with one blank ship ready to edit.
      var ship = defaultShip();
      state.ships = [ship];
      state.selectedId = ship.id;
      state.images = [];
      if (state.era === "klingon") syncEraToSelection();
      rebuild();
    });

    $("custom-scale").addEventListener("change", function () { scaleCommitted = true; readShipFromForm(); scaleCommitted = false; rebuild(); });
    ["ship-name", "ship-registry", "ship-class", "ship-scale", "custom-scale", "custom-diameter", "custom-unit", "custom-nacelles", "curve-mode", "artwork-scale", "ink-hex", "klingon-height", "klingon-copies", "klingon-orientation"].forEach(function (id) {
      if (!$(id)) return;
      $(id).addEventListener("input", function () { readShipFromForm(); rebuild(); });
      $(id).addEventListener("change", function () { readShipFromForm(); rebuild(); });
    });
    ["mark-top", "mark-bottom", "mark-nacelles", "mark-secondary", "mark-pennants", "mark-side-hull", "klingon-logos"].forEach(function (id) {
      $(id).addEventListener("change", function () { readShipFromForm(); rebuild(); });
    });
    $("ink-swatches").addEventListener("click", function (evt) {
      var btn = evt.target.closest(".swatch");
      var ship = selectedShip();
      if (!btn || !ship) return;
      ship.ink = btn.getAttribute("data-value");
      rebuild();
    });
    $("stripe-swatches").addEventListener("click", function (evt) {
      var btn = evt.target.closest(".swatch");
      var ship = selectedShip();
      if (!btn || !ship) return;
      ship.stripe = btn.getAttribute("data-value");
      rebuild();
    });

    $("era").addEventListener("change", function () {
      var next = eraId($("era").value);
      normalizeShipStyles();
      if (isStyleLocked(selectedShip())) {
        // Locked selection: keep every ship as it is; the Era choice is for the next ship.
        chooseNextEra(next);
      } else {
        applyEra(next);
        applyStyleToUnlocked(next);
      }
      rebuild();
    });
    if ($("lock-style")) $("lock-style").addEventListener("click", function () {
      var ship = selectedShip();
      if (!ship) return;
      toggleStyleLock(ship.id);
      rebuild();
    });
    $("name-font").addEventListener("change", function () {
      state.nameFontId = $("name-font").value;
      if (state.nameFontId !== "custom") {
        state.customNameFont = null;
        state.customNameLabel = "";
      }
      rebuild();
    });
    $("registry-font").addEventListener("change", function () {
      state.registryFontId = $("registry-font").value;
      if (state.registryFontId !== "custom") {
        state.customRegistryFont = null;
        state.customRegistryLabel = "";
      }
      rebuild();
    });
    bindFontFile("name-font-btn", "name-font-file", "name");
    bindFontFile("registry-font-btn", "registry-font-file", "registry");

    if (logoUploadEnabled()) {
      $("image-browse").addEventListener("click", function () { $("image-input").click(); });
      $("image-input").addEventListener("change", function () {
        if ($("image-input").files && $("image-input").files.length) addFiles($("image-input").files);
        $("image-input").value = "";
      });
      var drop = $("image-drop");
      drop.addEventListener("dragover", function (evt) { evt.preventDefault(); drop.classList.add("is-hot"); });
      drop.addEventListener("dragleave", function () { drop.classList.remove("is-hot"); });
      drop.addEventListener("drop", function (evt) {
        evt.preventDefault();
        drop.classList.remove("is-hot");
        if (evt.dataTransfer && evt.dataTransfer.files) addFiles(evt.dataTransfer.files);
      });
      $("image-list").addEventListener("input", onImageField);
      $("image-list").addEventListener("change", onImageField);
      $("image-list").addEventListener("click", function (evt) {
        var card = evt.target.closest(".image-card");
        if (!card || evt.target.getAttribute("data-act") !== "del") return;
        var id = card.getAttribute("data-id");
        state.images = state.images.filter(function (image) {
          if (image.id === id && image.url) URL.revokeObjectURL(image.url);
          return image.id !== id;
        });
        rebuild();
      });

    }

    $("preset-grid").addEventListener("click", function (evt) {
      var btn = evt.target.closest("button[data-preset]");
      if (!btn) return;
      state.presetId = btn.getAttribute("data-preset");
      rebuild();
    });
    $("sheet-landscape").addEventListener("click", function () {
      if (state.presetId === "custom") {
        var w = state.customW;
        state.customW = state.customH;
        state.customH = w;
      } else {
        state.landscape = !state.landscape;
      }
      rebuild();
    });
    ["custom-w", "custom-h", "custom-sheet-unit", "cut-margin", "sheet-margin", "opt-bleed"].forEach(function (id) {
      if (!$(id)) return;
      $(id).addEventListener("input", readSheet);
      $(id).addEventListener("change", readSheet);
    });
    ["opt-group", "opt-calib", "opt-crop", "opt-underbase"].forEach(function (id) {
      $(id).addEventListener("change", readSheet);
    });

    $("bg-white").addEventListener("click", function () { state.background = "white"; renderPreview(); save(); });
    $("bg-light").addEventListener("click", function () { state.background = "light"; renderPreview(); save(); });
    $("bg-dark").addEventListener("click", function () { state.background = "dark"; renderPreview(); save(); });
    $("zoom-fit").addEventListener("click", function () { state.zoomMode = "sheet"; renderPreview(); });
    $("zoom-marks").addEventListener("click", function () { state.zoomMode = "marks"; renderPreview(); });
    $("zoom-actual").addEventListener("click", function () { state.zoomMode = "actual"; renderPreview(); });
    $("zoom-range").addEventListener("input", function () {
      state.zoomMode = "manual";
      state.pxPerMm = num($("zoom-range").value, state.pxPerMm);
      renderPreview();
    });
    $("page-prev").addEventListener("click", function () { state.pageIndex -= 1; renderPreview(); renderStatus(); });
    $("page-next").addEventListener("click", function () { state.pageIndex += 1; renderPreview(); renderStatus(); });
    $("repack").addEventListener("click", rebuild);
    $("download-proof").addEventListener("click", downloadProof);
    try {
      var savedDownload = pdfDownloadEnabled() ? localStorage.getItem("lms-pdf-download") : null;
      if (savedDownload && /^\/download\/[A-Za-z0-9_-]{43}(\?|$)/.test(savedDownload) && $("order-status")) {
        var link = document.createElement("a");
        link.href = savedDownload;
        link.textContent = "Your PDF download page";
        $("order-status").appendChild(link);
      }
    } catch (err) { /* private mode */ }
    ["fulfill-print", "fulfill-pdf"].forEach(function (id) {
      if ($(id)) $(id).addEventListener("change", function () { renderSheetControls(); });
    });
    $("submit-order").addEventListener("click", function () {
      submitOrder();
    });
    var countInput = $("sheet-count");
    if (countInput) {
      countInput.addEventListener("input", function () {
        state.sheetCount = countInput.value === "" ? 1 : Math.floor(num(countInput.value, 1));
        renderSheetControls();
      });
      countInput.addEventListener("change", function () {
        state.sheetCount = sheetCountValue();
        countInput.value = String(state.sheetCount);
        renderSheetControls();
      });
    }
    $("sheet-wrap").addEventListener("contextmenu", function (evt) { evt.preventDefault(); });
    $("sheet-wrap").addEventListener("dragstart", function (evt) { evt.preventDefault(); });

    $("sheet-wrap").addEventListener("pointerdown", function (evt) {
      var node = evt.target.closest(".placement");
      if (!node) return;
      var pl = findPlacement(node.getAttribute("data-id"));
      if (!pl) return;
      if (pl.shipId) {
        state.selectedId = pl.shipId;
        renderShipList();
        renderForm();
        renderMetrics();
      }
      var start = clientToMm(evt);
      drag = { id: pl.id, dx: start.x - pl.x, dy: start.y - pl.y };
      node.setPointerCapture(evt.pointerId);
    });
    $("sheet-wrap").addEventListener("pointermove", function (evt) {
      if (!drag) return;
      var pl = findPlacement(drag.id);
      var node = document.querySelector('.placement[data-id="' + CSS.escape(drag.id) + '"]');
      if (!pl || !node) return;
      var p = clientToMm(evt);
      pl.x = p.x - drag.dx;
      pl.y = p.y - drag.dy;
      clampPlacement(pl);
      node.setAttribute("transform", "translate(" + pl.x + " " + pl.y + ")");
      node.setAttribute("data-x", pl.x);
      node.setAttribute("data-y", pl.y);
    });
    $("sheet-wrap").addEventListener("pointerup", endDrag);
    $("sheet-wrap").addEventListener("pointercancel", endDrag);
    window.addEventListener("resize", function () { if (state.zoomMode !== "manual") renderPreview(); });
  }

  function endDrag() {
    if (!drag) return;
    drag = null;
    state.placedByHand = true;
    renderStatus();
    var page = currentPage();
    if (!page) return;
    var overlap = false;
    for (var a = 0; a < page.placements.length; a++) {
      page.placements[a].overlap = false;
      for (var b = a + 1; b < page.placements.length; b++) {
        if (Pack.overlap(page.placements[a], page.placements[b])) overlap = true;
      }
    }
    if (overlap) {
      for (var i = 0; i < page.placements.length; i++) {
        for (var j = i + 1; j < page.placements.length; j++) {
          if (Pack.overlap(page.placements[i], page.placements[j])) {
            page.placements[i].overlap = true;
            page.placements[j].overlap = true;
          }
        }
      }
    }
    renderStatus();
  }

  function onImageField(evt) {
    var card = evt.target.closest(".image-card");
    if (!card) return;
    var image = null;
    for (var i = 0; i < state.images.length; i++) if (state.images[i].id === card.getAttribute("data-id")) image = state.images[i];
    if (!image) return;
    if (evt.target.classList.contains("img-w")) {
      image.widthMm = Math.max(0.5, num(evt.target.value, image.widthMm));
      image.heightMm = image.widthMm / image.aspect;
      var h = card.querySelector(".img-h");
      if (document.activeElement !== h) h.value = image.heightMm.toFixed(2);
    } else if (evt.target.classList.contains("img-h")) {
      image.heightMm = Math.max(0.5, num(evt.target.value, image.heightMm));
      image.widthMm = image.heightMm * image.aspect;
      var w = card.querySelector(".img-w");
      if (document.activeElement !== w) w.value = image.widthMm.toFixed(2);
    } else if (evt.target.classList.contains("img-qty")) {
      image.qty = Math.max(1, Math.min(40, Math.round(num(evt.target.value, image.qty))));
    } else if (evt.target.classList.contains("img-rot")) {
      image.allowRotate = evt.target.checked;
    } else return;
    rebuild({ skipImageList: true });
  }

  function readSheet() {
    if ($("custom-w")) state.customW = num($("custom-w").value, state.customW);
    if ($("custom-h")) state.customH = num($("custom-h").value, state.customH);
    if ($("custom-sheet-unit")) state.customUnit = $("custom-sheet-unit").value === "mm" ? "mm" : "in";
    state.cut = Math.max(0, num($("cut-margin").value, state.cut));
    state.sheetMargin = Math.max(0, num($("sheet-margin").value, state.sheetMargin));
    state.bleed = Math.max(0, num($("opt-bleed").value, state.bleed));
    state.keepGroups = $("opt-group").checked;
    state.calib = $("opt-calib").checked;
    state.crop = $("opt-crop").checked;
    state.underbase = $("opt-underbase").checked;
    rebuild();
  }

  function showTab(name) {
    var tabs = logoUploadEnabled() ? ["ships", "images", "sheet"] : ["ships", "sheet"];
    if (tabs.indexOf(name) < 0) name = "ships";
    tabs.forEach(function (tab) {
      var on = tab === name;
      $("tab-" + tab).setAttribute("aria-selected", on ? "true" : "false");
      $("panel-" + tab).hidden = !on;
    });
  }

  function bindFontFile(buttonId, inputId, slot) {
    $(buttonId).addEventListener("click", function () { $(inputId).click(); });
    $(inputId).addEventListener("change", function () {
      var file = $(inputId).files && $(inputId).files[0];
      if (!file) return;
      file.arrayBuffer().then(function (buf) {
        try {
          var font = parseFont(buf);
          var label = fontDisplayName(font, file.name);
          if (slot === "name") {
            state.customNameFont = font;
            state.customNameLabel = label;
            state.nameFontId = "custom";
          } else {
            state.customRegistryFont = font;
            state.customRegistryLabel = label;
            state.registryFontId = "custom";
          }
          rebuild();
        } catch (err) {
          $("font-status").textContent = "That font file could not be read. Use a .ttf or .otf.";
        }
      });
      $(inputId).value = "";
    });
  }

  function boot() {
    state.fresh = /(?:\?|&)fresh=1(?:&|$)/.test(location.search);
    try {
      state.fonts = {};
      FONT_CHOICES.forEach(function (choice) {
        var b64 = window.LMS_FONTS_B64 && window.LMS_FONTS_B64[choice.id];
        if (!b64) throw new Error("missing " + choice.id);
        state.fonts[choice.id] = parseFont(bufferFromB64(b64));
      });
      var kb64 = window.LMS_FONTS_B64 && window.LMS_FONTS_B64.klingon;
      if (kb64) state.fonts.klingon = parseFont(bufferFromB64(kb64));
    } catch (err) {
      $("boot").textContent = "A bundled font could not be read.";
      return;
    }
    applyEra("tos");
    var loaded = loadStored();
    if (!loaded || !state.ships.length) {
      state.ships = [defaultShip()];
      state.selectedId = state.ships[0].id;
    }
    if (!selectedShip() && state.ships.length) state.selectedId = state.ships[0].id;
    normalizeShipStyles();
    if (state.era === "klingon" || isKlingon(selectedShip())) syncSelectionToEra();
    else syncEraToSelection();
    bind();
    rebuild();
    $("boot").classList.add("is-hidden");
  }

  window.LMS = {
    getState: function () { return state; },
    rebuild: rebuild,
    orderDetails: orderDetails,
    setEra: function (era) { applyEra(era); rebuild(); },
    fontRoles: function () {
      function faceName(font) {
        return fontDisplayName(font, "");
      }
      return {
        era: state.era,
        nameFontId: state.nameFontId,
        registryFontId: state.registryFontId,
        nameLabel: fontChoiceLabel(state.nameFontId, state.customNameLabel),
        registryLabel: fontChoiceLabel(state.registryFontId, state.customRegistryLabel),
        nameFace: faceName(activeNameFont()),
        registryFace: faceName(activeRegistryFont()),
        widthScale: Geo.RATIOS.widthScale,
        parsed: FONT_CHOICES.map(function (choice) {
          return { id: choice.id, face: faceName(state.fonts[choice.id]) };
        })
      };
    },
    selectScale: function (id) {
      var ship = selectedShip();
      if (!ship) return;
      ship.scaleId = String(id);
      rebuild();
    }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
