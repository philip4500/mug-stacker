// DXF and SVG → closed loops in mm. Files are read locally and never uploaded.
import { SVGLoader } from './../vendor/SVGLoader.js';

const TAU = 2 * Math.PI;
const UNIT = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 8: 25.4e-6, 9: 0.0254, 10: 914.4, 13: 0.001, 14: 100 };

function arcPts(cx, cy, r, a0, a1) {
  while (a1 <= a0 + 1e-9) a1 += TAU;
  const n = Math.max(4, Math.ceil((a1 - a0) / TAU * 128));
  return Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
}
function bulged(v, closed) {
  const out = [], n = v.length;
  for (let i = 0; i < n; i++) {
    const a = v[i], b = v[(i + 1) % n]; out.push([a.x, a.y]);
    if (!a.b || (!closed && i === n - 1)) continue;
    const th = 4 * Math.atan(a.b), dx = b.x - a.x, dy = b.y - a.y, k = (1 / a.b - a.b) / 4;
    const cx = (a.x + b.x) / 2 - dy * k, cy = (a.y + b.y) / 2 + dx * k, r = Math.hypot(a.x - cx, a.y - cy), s = Math.atan2(a.y - cy, a.x - cx);
    const m = Math.max(2, Math.ceil(Math.abs(th) / TAU * 128));
    for (let j = 1; j < m; j++) out.push([cx + r * Math.cos(s + th * j / m), cy + r * Math.sin(s + th * j / m)]);
  }
  return out;
}
function spline(deg, knots, ctrl, w) {
  const n = ctrl.length - 1;
  if (n < deg || knots.length < n + deg + 2) return ctrl;
  const at = t => {
    let k = deg; while (k < n && t >= knots[k + 1]) k++;
    const d = []; for (let j = 0; j <= deg; j++) { const i = j + k - deg, g = w[i] ?? 1; d.push([ctrl[i][0] * g, ctrl[i][1] * g, g]); }
    for (let r = 1; r <= deg; r++) for (let j = deg; j >= r; j--) {
      const i = j + k - deg, den = knots[i + deg - r + 1] - knots[i], a = den ? (t - knots[i]) / den : 0;
      d[j] = d[j].map((x, q) => (1 - a) * d[j - 1][q] + a * x);
    }
    return [d[deg][0] / d[deg][2], d[deg][1] / d[deg][2]];
  };
  const spans = [...new Set(knots.slice(deg, n + 2))], per = Math.max(3, Math.min(16, Math.ceil(400 / spans.length))), out = [];
  for (let i = 0; i < spans.length - 1; i++) for (let j = 0; j < per; j++) out.push(at(spans[i] + (spans[i + 1] - spans[i]) * j / per));
  out.push(at(spans.at(-1)));
  return out;
}

function entities(tags) {
  const list = []; let cur = null;
  for (const [c, v] of tags) { if (c === 0) { cur = { type: v, t: [] }; list.push(cur); } else cur?.t.push([c, v]); }
  // Fold VERTEX records into their POLYLINE.
  const out = []; let poly = null;
  for (const e of list) {
    if (e.type === 'POLYLINE') { poly = e; e.verts = []; out.push(e); }
    else if (e.type === 'VERTEX' && poly) poly.verts.push(e);
    else if (e.type === 'SEQEND') poly = null;
    else out.push(e);
  }
  return out;
}

function paths(list, blocks, depth = 0) {
  const res = [];
  for (const e of list) {
    const num = (c, d = 0) => { const h = e.t.find(x => x[0] === c); return h ? parseFloat(h[1]) : d; };
    const all = c => e.t.filter(x => x[0] === c).map(x => parseFloat(x[1]));
    if (num(67) === 1) continue; // paper space
    const start = res.length;
    if (e.type === 'LINE') res.push({ p: [[num(10), num(20)], [num(11), num(21)]] });
    else if (e.type === 'CIRCLE') res.push({ p: arcPts(num(10), num(20), num(40), 0, TAU).slice(0, -1), closed: true });
    else if (e.type === 'ARC') res.push({ p: arcPts(num(10), num(20), num(40), num(50) * TAU / 360, num(51) * TAU / 360) });
    else if (e.type === 'ELLIPSE') {
      const mx = num(11), my = num(21), q = num(40, 1), a0 = num(41), a1 = num(42, TAU), full = Math.abs(a1 - a0 - TAU) < 1e-4;
      const p = arcPts(0, 0, 1, a0, a1).map(([c, s]) => [num(10) + c * mx - s * q * my, num(20) + c * my + s * q * mx]);
      res.push(full ? { p: p.slice(0, -1), closed: true } : { p });
    } else if (e.type === 'LWPOLYLINE') {
      const v = []; for (const [c, x] of e.t) { if (c === 10) v.push({ x: parseFloat(x), y: 0, b: 0 }); else if (c === 20 && v.length) v.at(-1).y = parseFloat(x); else if (c === 42 && v.length) v.at(-1).b = parseFloat(x); }
      const closed = (num(70) & 1) === 1; res.push({ p: bulged(v, closed), closed });
    } else if (e.type === 'POLYLINE') {
      const v = e.verts.map(k => { const g = c => parseFloat(k.t.find(x => x[0] === c)?.[1] ?? 0); return { x: g(10), y: g(20), b: g(42) }; });
      const closed = (num(70) & 1) === 1; res.push({ p: bulged(v, closed), closed });
    } else if (e.type === 'SPLINE') {
      const xs = all(10), ys = all(20), fx = all(11), fy = all(21);
      res.push({ p: xs.length ? spline(num(71, 3), all(40), xs.map((x, i) => [x, ys[i]]), all(41)) : fx.map((x, i) => [x, fy[i]]) });
    } else if (e.type === 'INSERT' && depth < 8) {
      const b = blocks[e.t.find(x => x[0] === 2)?.[1]]; if (!b) continue;
      const sx = num(41, 1), sy = num(42, 1), a = num(50) * TAU / 360, c = Math.cos(a), s = Math.sin(a);
      for (const q of paths(b.list, blocks, depth + 1)) res.push({ closed: q.closed, p: q.p.map(([x, y]) => { x = (x - b.x) * sx; y = (y - b.y) * sy; return [num(10) + x * c - y * s, num(20) + x * s + y * c]; }) });
    }
    if (num(230, 1) < 0 && !['LINE', 'ELLIPSE', 'SPLINE'].includes(e.type)) for (const q of res.slice(start)) q.p = q.p.map(([x, y]) => [-x, y]);
  }
  return res;
}

function join(list) {
  const loops = [], open = [];
  const pts = list.flatMap(q => q.p); if (!pts.length) return { loops, dropped: 0 };
  const b = bounds([pts]), size = Math.max(b.w, b.h) || 1, tol = size * 1e-3, D = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1]);
  for (const q of list) {
    if (q.p.length < 2) continue;
    if (q.closed || (q.p.length > 3 && D(q.p[0], q.p.at(-1)) < tol)) loops.push(q.p); else open.push(q.p);
  }
  let dropped = 0;
  while (open.length) {
    let c = open.pop();
    for (;;) {
      if (c.length > 2 && D(c[0], c.at(-1)) < tol) break;
      let best = tol, k = -1, rev = false;
      open.forEach((o, i) => { const d0 = D(c.at(-1), o[0]), d1 = D(c.at(-1), o.at(-1)); if (d0 < best) { best = d0; k = i; rev = false; } if (d1 < best) { best = d1; k = i; rev = true; } });
      if (k < 0) break;
      const o = open.splice(k, 1)[0]; if (rev) o.reverse(); c = c.concat(o.slice(1));
    }
    if (c.length > 3 && D(c[0], c.at(-1)) < size * 0.02) loops.push(c); else dropped++;
  }
  // Identical contours drawn twice would cancel out under even-odd filling.
  const seen = new Set();
  return { dropped, loops: loops.filter(l => { const q = bounds([l]), key = [q.cx, q.cy, q.w, q.h].map(x => Math.round(x / tol)).join(); return !seen.has(key) && seen.add(key); }) };
}

export function parseDXF(text) {
  if (text.startsWith('AutoCAD Binary DXF')) throw new Error('binary');
  const L = text.split(/\r\n|\r|\n/), tags = [];
  for (let i = 0; i + 1 < L.length; i += 2) { const c = parseInt(L[i], 10); if (!isNaN(c)) tags.push([c, L[i + 1].trim()]); }
  let sec = '', unit = 0; const ent = [], blk = [];
  tags.forEach(([c, v], i) => {
    if (c === 0 && v === 'SECTION') { sec = tags[i + 1]?.[1]; return; }
    if (c === 0 && v === 'ENDSEC') { sec = ''; return; }
    if (sec === 'HEADER' && c === 9 && v === '$INSUNITS') unit = parseInt(tags[i + 1]?.[1], 10);
    if (sec === 'ENTITIES') ent.push([c, v]); else if (sec === 'BLOCKS') blk.push([c, v]);
  });
  const blocks = {}; let cur = null;
  for (const e of entities(blk)) {
    const g = c => e.t.find(x => x[0] === c)?.[1];
    if (e.type === 'BLOCK') cur = blocks[g(2)] = { x: +(g(10) ?? 0), y: +(g(20) ?? 0), list: [] };
    else if (e.type === 'ENDBLK') cur = null; else cur?.list.push(e);
  }
  const r = join(paths(entities(ent), blocks)), k = UNIT[unit] ?? 1;
  return { ...r, loops: r.loops.map(l => l.map(([x, y]) => [x * k, y * k])) };
}

export function parseSVG(text) {
  const list = [];
  for (const path of new SVGLoader().parse(text).paths) {
    if (path.userData?.style?.fill === 'none' && path.userData?.style?.stroke === 'none') continue;
    for (const s of path.subPaths) { const p = s.getPoints(24).map(v => [v.x * 25.4 / 96, -v.y * 25.4 / 96]); if (p.length > 2) list.push({ p, closed: s.autoClose }); }
  }
  return join(list);
}

export function bounds(loops) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const l of loops) for (const [x, y] of l) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
  return { cx: (a + c) / 2, cy: (b + d) / 2, w: c - a, h: d - b };
}

/** Centre on the smallest enclosing circle and scale to radius 1, so any shape sits true in a round mug. */
export function normalise(loops) {
  const pts = loops.flat(), b = bounds(loops); let x = b.cx, y = b.cy;
  for (let i = 1; i <= 3000; i++) { let m = -1, f; for (const p of pts) { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d > m) { m = d; f = p; } } x += (f[0] - x) / (i + 1); y += (f[1] - y) / (i + 1); if (pts.length * i > 3e6) break; }
  const r = Math.sqrt(Math.max(...[0], pts.reduce((m, p) => Math.max(m, (p[0] - x) ** 2 + (p[1] - y) ** 2), 0))) || 1;
  return { loops: loops.map(l => l.map(p => [(p[0] - x) / r, (p[1] - y) / r])), diameter: 2 * r, w: b.w, h: b.h };
}
