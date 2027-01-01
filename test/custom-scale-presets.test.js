"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../js/custom-utils");
const server = require("../server");
require("../js/geometry");
require("../js/pack");

test("scale presets define recommended widths and default to each midpoint", () => {
  const expected = {
    infantry: [2, 3, 2.5],
    heavy: [3, 5, 4],
    vehicles: [5, 6, 5.5],
    "small-aircraft": [4, 4, 4],
    "large-aircraft": [6, 10, 8]
  };
  assert.deepEqual(C.SCALE_PRESETS.options.map(p => p.id), Object.keys(expected));
  for (const [id, [min, max, mid]] of Object.entries(expected)) {
    const p = C.scalePreset(id);
    assert.deepEqual([p.minWidthMm, p.maxWidthMm, p.defaultWidthMm], [min, max, mid]);
  }
  assert.equal(C.scalePreset("vehicles").largestWidthMm, 20);
  assert.equal(C.scalePreset("custom").defaultWidthMm, null);
  const html = fs.readFileSync(path.join(__dirname, "..", "custom.html"), "utf8");
  assert.match(html, /id="scale-preset"/);
  for (const shape of ["text", "outline", "badge", "number", "stripe"]) {
    assert.match(html, new RegExp('<option value="' + shape + '">'));
  }
});

test("2 mm and other small decals keep their width and aspect ratio", () => {
  assert.deepEqual(C.sizedToWidth(4, 2), { widthMm: 2, heightMm: 0.5 });
  assert.deepEqual(C.resizeWithAspect({ aspectRatio: 4, changed: "width", value: 2 }), { widthMm: 2, heightMm: 0.5 });
  assert.deepEqual(C.resizeWithAspect({ aspectRatio: 4, changed: "height", value: 0.5 }), { widthMm: 2, heightMm: 0.5 });
  assert.deepEqual(C.resizeWithAspect({ aspectRatio: 1, changed: "width", value: 20 }), { widthMm: 20, heightMm: 20 });
});

test("tiny uploaded art and template pieces pack on one sheet without overlap", () => {
  const P = globalThis.LMSPack;
  const sheet = globalThis.LMSGeo.resolveSheet({ presetId: "4x6" });
  const size = C.sizedToWidth(4, 2);
  const pieces = Array.from({ length: 8 }, (_, i) => ({ id: "t" + i, label: "02", w: 2.5, h: 1.6, paths: [] }));
  const packed = C.packCustomSheet({
    packLib: P, sheet, gap: 0.75, margin: 4, reserve: globalThis.LMSGeo.CALIB_RESERVE,
    templateItems: [{ id: "t", pieces }],
    uploadedItems: [{ id: "a", name: "wide.svg", ...size, qty: 8 }, { id: "b", name: "tall.png", widthMm: 2, heightMm: 6, qty: 2 }]
  });
  assert.equal(packed.totalPlacements, 18);
  assert.equal(packed.pages.length, 1);
  assert.deepEqual(packed.overflows, []);
  const list = packed.pages[0].placements;
  list.forEach((a, i) => {
    assert.ok(a.x >= 4 && a.y >= 4);
    assert.ok(a.x + a.w <= sheet.wMm - 4 && a.y + a.h <= sheet.hMm - 4);
    list.slice(i + 1).forEach(b => assert.equal(P.overlap(a, b), false));
  });
});

test("thin-stroke and PNG warnings follow the actual selected size", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" viewBox="0 0 100 50"><rect width="100" height="50" fill="none" stroke="#000"/></svg>';
  const small = C.sizedToWidth(2, 2);
  const large = C.sizedToWidth(2, 20);
  assert.equal(C.analyzeSvgStrokes(svg, small.widthMm, small.heightMm).minStrokeMm, 0.02);
  assert.ok(C.analyzeSvgStrokes(svg, small.widthMm, small.heightMm).warning);
  assert.equal(C.analyzeSvgStrokes(svg, large.widthMm, large.heightMm).warning, null);

  const physical = '<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="10mm" viewBox="0 0 20 10"><path d="M0 0H20" stroke="#000" stroke-width="0.4mm"/></svg>';
  assert.equal(C.analyzeSvgStrokes(physical, 20, 10).minStrokeMm, 0.4);
  assert.equal(C.analyzeSvgStrokes(physical, 5, 2.5).minStrokeMm, 0.1);
  assert.ok(C.analyzeSvgStrokes(physical, 5, 2.5).warning);

  assert.equal(C.analyzePngResolution(40, 20, small.widthMm, small.heightMm).warning, null);
  const png = C.analyzePngResolution(40, 20, large.widthMm, large.heightMm);
  assert.equal(png.effectiveDpi, 51);
  assert.ok(png.warning);
});
