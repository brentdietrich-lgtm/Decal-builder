/* Shelf-pack ship blocks in list order, then fill gaps with uploaded art. */
(function (root) {
  "use strict";

  var EPS = 1e-3;

  function overlap(a, b) {
    return a.x < b.x + b.w - EPS && a.x + a.w > b.x + EPS && a.y < b.y + b.h - EPS && a.y + a.h > b.y + EPS;
  }

  function contains(b, a) {
    return a.x >= b.x - EPS && a.y >= b.y - EPS && a.x + a.w <= b.x + b.w + EPS && a.y + a.h <= b.y + b.h + EPS;
  }

  function prune(rects) {
    var out = [];
    for (var i = 0; i < rects.length; i++) {
      var a = rects[i];
      if (a.w < 0.4 || a.h < 0.4) continue;
      var inside = false;
      for (var j = 0; j < rects.length; j++) {
        if (i !== j && contains(rects[j], a) && (rects[j].w > a.w + EPS || rects[j].h > a.h + EPS)) {
          inside = true;
          break;
        }
      }
      if (!inside) out.push(a);
    }
    return out;
  }

  function splitAll(free, used) {
    var next = [];
    for (var i = 0; i < free.length; i++) {
      var f = free[i];
      if (!overlap(f, used)) { next.push(f); continue; }
      if (used.x > f.x + EPS) next.push({ x: f.x, y: f.y, w: used.x - f.x, h: f.h });
      if (used.x + used.w < f.x + f.w - EPS) next.push({ x: used.x + used.w, y: f.y, w: f.x + f.w - (used.x + used.w), h: f.h });
      if (used.y > f.y + EPS) next.push({ x: f.x, y: f.y, w: f.w, h: used.y - f.y });
      if (used.y + used.h < f.y + f.h - EPS) next.push({ x: f.x, y: used.y + used.h, w: f.w, h: f.y + f.h - (used.y + used.h) });
    }
    return prune(next);
  }

  function groupPieces(pieces, gap, spacing) {
    var logos = pieces.filter(function (p) { return p.kind === "klingon-logo"; });
    if (logos.length) {
      var text = pieces.filter(function (p) { return p.kind !== "klingon-logo"; });
      var base = text.length ? groupPieces(text, gap, spacing) : { w: 0, h: 0, children: [] };
      var children = base.children.slice();
      var x = 0, rowH = 0;
      var y = text.length ? base.h + gap : 0;
      logos.forEach(function (logo, i) {
        if (i) x += gap;
        children.push({ piece: logo, x: x, y: y });
        x += logo.w;
        rowH = Math.max(rowH, logo.h);
      });
      return { w: Math.max(base.w, x), h: y + rowH, children: children };
    }
    var saucerKinds = { saucer: 1, name: 1, "registry-top": 1 };
    var hullKinds = { "pennant-opposite": 1, pennant: 1, "nacelle-opposite": 1, nacelle: 1 };
    var leftGap = gap;
    var rightGap = Math.max(gap, spacing && spacing.rightGap ? spacing.rightGap : 0);
    var colGap = Math.max(gap, spacing && spacing.colGap ? spacing.colGap : 0);
    function stack(list, g, y0) {
      var y = y0, w = 0, out = [];
      for (var k = 0; k < list.length; k++) {
        out.push({ piece: list[k], x: 0, y: y });
        y += list[k].h + g;
        if (list[k].w > w) w = list[k].w;
      }
      var bottom = out.length ? y - g : y0;
      return { out: out, w: w, h: Math.max(0, bottom - y0), bottom: bottom };
    }
    var sau = [], bot = [], pen = [], sec = [];
    for (var i = 0; i < pieces.length; i++) {
      var piece = pieces[i];
      if (saucerKinds[piece.kind]) sau.push(piece);
      else if (piece.kind === "registry-bottom") bot.push(piece);
      else if (hullKinds[piece.kind]) pen.push(piece);
      else sec.push(piece);
    }
    var S = stack(sau, leftGap, 0);
    var P = stack(pen, rightGap, 0);
    var shift = S.h > P.h ? (S.h - P.h) / 2 : 0;
    for (var p = 0; p < P.out.length; p++) P.out[p].y += shift;
    var penBottom = P.out.length ? shift + P.h : 0;
    var Sec = stack(sec, rightGap, P.out.length ? penBottom + rightGap : 0);
    var B = stack(bot, leftGap, S.out.length ? S.h + leftGap : 0);
    var leftW = Math.max(S.w, B.w);
    var rightW = Math.max(P.w, Sec.w);
    var gapX = leftW > 0 && rightW > 0 ? colGap : 0;
    var children = [];
    function add(list, x) {
      for (var n = 0; n < list.length; n++) children.push({ piece: list[n].piece, x: x, y: list[n].y });
    }
    add(S.out, 0);
    add(B.out, 0);
    add(P.out, leftW + gapX);
    add(Sec.out, leftW + gapX);
    var h = 0;
    for (var c = 0; c < children.length; c++) h = Math.max(h, children[c].y + children[c].piece.h);
    return { w: leftW + gapX + rightW, h: h, children: children };
  }

  function orientsOf(item) {
    var list = [{ w: item.w, h: item.h, rot: false }];
    if (item.allowRotate && Math.abs(item.w - item.h) > 0.05) list.push({ w: item.h, h: item.w, rot: true });
    return list;
  }

  function shelf(items, binW, binH, gap) {
    var placed = [];
    var left = [];
    var x = 0, y = 0, rowH = 0;
    function fits(o, atX, atY) {
      return o.w <= binW + EPS && o.h <= binH + EPS && atX + o.w <= binW + EPS && atY + o.h <= binH + EPS;
    }
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var orients = orientsOf(item);
      var chosen = null;
      var atX = x === 0 ? 0 : x + gap;
      for (var a = 0; a < orients.length; a++) {
        if (fits(orients[a], atX, y)) { chosen = { o: orients[a], atX: atX, atY: y, newRow: false }; break; }
      }
      if (!chosen && (x > 0 || rowH > 0)) {
        var ny = y + rowH + gap;
        for (var b = 0; b < orients.length; b++) {
          if (fits(orients[b], 0, ny)) { chosen = { o: orients[b], atX: 0, atY: ny, newRow: true }; break; }
        }
      }
      if (!chosen) { left.push(item); continue; }
      if (chosen.newRow) { y = chosen.atY; x = 0; rowH = 0; }
      placed.push({
        id: item.id,
        type: item.type,
        x: chosen.atX,
        y: chosen.atY,
        w: chosen.o.w,
        h: chosen.o.h,
        rotated: chosen.o.rot,
        graphicW: item.graphicW,
        graphicH: item.graphicH,
        children: item.children || null,
        piece: item.piece || null,
        image: item.image || null,
        shipId: item.shipId || null,
        label: item.label || ""
      });
      x = chosen.atX + chosen.o.w;
      if (chosen.o.h > rowH) rowH = chosen.o.h;
    }
    return { placed: placed, left: left };
  }

  function maxRects(free, items) {
    var placed = [];
    var left = [];
    var pool = free.slice();
    var sorted = items.slice().sort(function (a, b) {
      return Math.max(b.w, b.h) - Math.max(a.w, a.h);
    });
    for (var i = 0; i < sorted.length; i++) {
      var item = sorted[i];
      var orients = orientsOf(item);
      var best = null;
      for (var f = 0; f < pool.length; f++) {
        var cell = pool[f];
        for (var o = 0; o < orients.length; o++) {
          var ow = orients[o];
          if (ow.w <= cell.w + EPS && ow.h <= cell.h + EPS) {
            var ss = Math.min(cell.w - ow.w, cell.h - ow.h);
            var ls = Math.max(cell.w - ow.w, cell.h - ow.h);
            var score = ss * 100000 + ls;
            if (!best || score < best.score) best = { cell: cell, o: ow, score: score };
          }
        }
      }
      if (!best) { left.push(item); continue; }
      var rect = { x: best.cell.x, y: best.cell.y, w: best.o.w, h: best.o.h };
      placed.push({
        id: item.id,
        type: item.type,
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: rect.h,
        rotated: best.o.rot,
        graphicW: item.graphicW,
        graphicH: item.graphicH,
        children: item.children || null,
        piece: item.piece || null,
        image: item.image || null,
        shipId: item.shipId || null,
        label: item.label || ""
      });
      pool = splitAll(pool, rect);
    }
    return { placed: placed, left: left, free: pool };
  }

  function inflate(items, gap) {
    return items.map(function (item) {
      var copy = {};
      var extra = item.pad != null ? item.pad : gap;
      for (var k in item) copy[k] = item[k];
      copy.w = item.w + extra;
      copy.h = item.h + extra;
      copy.graphicW = item.w;
      copy.graphicH = item.h;
      return copy;
    });
  }

  function deflate(placed) {
    return placed.map(function (p) {
      var copy = {};
      for (var k in p) copy[k] = p[k];
      if (p.rotated) {
        copy.w = p.graphicH != null ? p.graphicH : p.w;
        copy.h = p.graphicW != null ? p.graphicW : p.h;
      } else {
        copy.w = p.graphicW != null ? p.graphicW : p.w;
        copy.h = p.graphicH != null ? p.graphicH : p.h;
      }
      return copy;
    });
  }

  function pack(opts) {
    var sheet = opts.sheet;
    var gap = Math.max(0, opts.gap || 0);
    var margin = Math.max(0, opts.margin || 0);
    var reserve = opts.reserve || 0;
    var keep = opts.keepGroups !== false;
    var built = opts.built || [];
    var images = opts.images || [];
    var binW = sheet.wMm - margin * 2;
    var binH = sheet.hMm - margin * 2 - reserve;
    if (binW < 8) binW = 8;
    if (binH < 8) binH = 8;

    var blocks = [];
    for (var s = 0; s < built.length; s++) {
      var b = built[s];
      if (!b.pieces.length) continue;
      if (keep) {
        var g = groupPieces(b.pieces, gap, b.spacing);
        if (g.w <= 0 || g.h <= 0) continue;
        var rowGap = Math.max(gap, b.spacing && b.spacing.rowGap ? b.spacing.rowGap : 0);
        blocks.push({
          id: "group:" + b.ship.id,
          type: "group",
          w: g.w,
          h: g.h,
          children: g.children,
          shipId: b.ship.id,
          label: (b.ship.name || "Ship") + " block",
          allowRotate: false,
          pad: rowGap
        });
      } else {
        for (var p = 0; p < b.pieces.length; p++) {
          var piece = b.pieces[p];
          blocks.push({
            id: "piece:" + piece.id,
            type: "piece",
            w: piece.w,
            h: piece.h,
            piece: piece,
            shipId: b.ship.id,
            label: piece.label,
            allowRotate: false
          });
        }
      }
    }
    var imageBlocks = [];
    for (var im = 0; im < images.length; im++) {
      var image = images[im];
      var qty = Math.max(1, Math.min(40, image.qty | 0 || 1));
      for (var q = 0; q < qty; q++) {
        imageBlocks.push({
          id: "img:" + image.id + ":" + q,
          type: "image",
          w: image.widthMm,
          h: image.heightMm,
          image: image,
          label: image.name + (qty > 1 ? " (" + (q + 1) + ")" : ""),
          allowRotate: !!image.allowRotate
        });
      }
    }

    var pages = [];
    var shipQueue = blocks.slice();
    var imageQueue = imageBlocks.slice();
    var guard = 0;
    while ((shipQueue.length || imageQueue.length) && guard < 12) {
      guard++;
      var packedShips = shelf(inflate(shipQueue, gap), binW, binH, 0);
      var shipPlaced = deflate(packedShips.placed);
      var free = [{ x: 0, y: 0, w: binW, h: binH }];
      for (var i = 0; i < packedShips.placed.length; i++) free = splitAll(free, packedShips.placed[i]);
      var packedImages = maxRects(free, inflate(imageQueue, gap));
      var imagePlaced = deflate(packedImages.placed);
      var placements = shipPlaced.concat(imagePlaced);
      if (!placements.length) {
        var stuck = shipQueue[0] || imageQueue[0];
        placements = [{
          id: stuck.id,
          type: stuck.type,
          x: 0,
          y: 0,
          w: stuck.w,
          h: stuck.h,
          rotated: false,
          children: stuck.children || null,
          piece: stuck.piece || null,
          image: stuck.image || null,
          shipId: stuck.shipId || null,
          label: stuck.label || "",
          overflow: true
        }];
        if (shipQueue[0] && shipQueue[0].id === stuck.id) shipQueue = shipQueue.slice(1);
        else imageQueue = imageQueue.slice(1);
      } else {
        shipQueue = packedShips.left.map(function (item) {
          var copy = {};
          for (var k in item) copy[k] = item[k];
          copy.w = item.graphicW;
          copy.h = item.graphicH;
          return copy;
        });
        var placedIds = {};
        for (var n = 0; n < packedImages.placed.length; n++) placedIds[packedImages.placed[n].id] = 1;
        imageQueue = imageQueue.filter(function (item) { return !placedIds[item.id]; });
      }
      for (var t = 0; t < placements.length; t++) {
        placements[t].x += margin;
        placements[t].y += margin;
      }
      pages.push({
        wMm: sheet.wMm,
        hMm: sheet.hMm,
        wPt: sheet.wPt,
        hPt: sheet.hPt,
        placements: placements
      });
    }

    var overflows = [];
    for (var pi = 0; pi < pages.length; pi++) {
      var list = pages[pi].placements;
      for (var a = 0; a < list.length; a++) {
        var A = list[a];
        if (A.overflow || A.x + A.w > sheet.wMm - margin + 0.4 || A.y + A.h > sheet.hMm - margin - reserve + 0.4) {
          A.overflow = true;
          overflows.push(A.label || A.id);
        }
        for (var b = a + 1; b < list.length; b++) {
          if (overlap(A, list[b])) {
            A.overlap = true;
            list[b].overlap = true;
          }
        }
      }
    }
    return { pages: pages, overflows: overflows, binW: binW, binH: binH };
  }

  function utilization(page) {
    var area = 0;
    var list = page.placements || [];
    for (var i = 0; i < list.length; i++) area += list[i].w * list[i].h;
    var pageArea = page.wMm * page.hMm;
    return pageArea > 0 ? area / pageArea : 0;
  }

  root.LMSPack = {
    pack: pack,
    groupPieces: groupPieces,
    utilization: utilization,
    overlap: overlap
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
