// Parametric mug stacker: a tapered plug that sits in the mouth of the lower mug
// with a recess on top that holds the foot of the upper mug. All units are mm.
import earcut from 'earcut';

const C = window.ClipperLib;
const SCALE = 1e4;
export const SEGMENTS = 192;
const TAN_OUT = Math.tan(15 * Math.PI / 180);
const TAN_IN = Math.tan(13 * Math.PI / 180);

/* ---------- Profile ---------- */

export function buildProfile({ mouth, foot, clearance, depth, floor, wall, rim }) {
  const rb = foot / 2 + clearance;
  const rt = rb + depth * TAN_IN;
  const H = floor + depth;
  const zcMax = floor + (mouth / 2 - rb - wall) / TAN_OUT;
  let p;
  if (zcMax >= 3) {
    // Nested: the foot fits inside the mouth, so one slim cone does both jobs.
    const zc = Math.min(0.777 * H, zcMax);
    const r0 = mouth / 2 - zc * TAN_OUT;
    p = { style: 'nested', outer: [[r0, 0], [r0 + H * TAN_OUT, H]], zf: floor, H, seat: zc };
  } else {
    // Wide foot: a short plug, then a 45° collar that rests on the rim (prints without supports).
    const w = Math.max(wall, 1.2), r0 = mouth / 2 - 1.2, r1 = mouth / 2 - 0.4, z1 = 2.5;
    const zf = Math.max(floor, z1 + Math.max(0, rb + w - r1));
    const R = Math.max(rt + w, mouth / 2 + 2);
    const z2 = z1 + R - r1, top = Math.max(zf + depth, z2 + 0.6);
    p = { style: 'collar', outer: [[r0, 0], [r1, z1], [R, z2], [R, top]], zf, H: top, seat: z1 + 0.4 };
  }
  const rtop = rb + (p.H - p.zf) * TAN_IN;
  if (p.style === 'collar' && rtop + 1.2 > p.outer[2][0]) {
    const R = rtop + 1.2; p.outer[2] = [R, 2.5 + R - p.outer[1][0]]; p.outer[3][0] = R;
  }
  p.recess = [[rb, p.zf], [rtop, p.H]];
  p.cutRadius = Math.max(2, Math.min(p.outer[0][0], rb) - rim);
  p.lift = p.zf - p.seat; // foot of upper mug relative to rim of lower mug
  return p;
}

/* ---------- 2D polygon helpers ---------- */

const toC = loop => loop.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
const fromC = path => path.map(p => [p.X / SCALE, p.Y / SCALE]);
export const area = l => { let a = 0; for (let i = 0, j = l.length - 1; i < l.length; j = i++) a += l[j][0] * l[i][1] - l[i][0] * l[j][1]; return a / 2; };

export function circle(r, n = SEGMENTS, cx = 0, cy = 0) {
  return Array.from({ length: n }, (_, i) => { const a = 2 * Math.PI * i / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
}

function clip(op, subject, clipPaths, fill = C.PolyFillType.pftNonZero) {
  const c = new C.Clipper(), out = new C.Paths();
  c.AddPaths(subject, C.PolyType.ptSubject, true);
  if (clipPaths.length) c.AddPaths(clipPaths, C.PolyType.ptClip, true);
  c.Execute(op, out, fill, fill);
  return out;
}
const { ctUnion, ctIntersection, ctDifference } = C.ClipType;

function components(disk, cut) {
  const c = new C.Clipper(), tree = new C.PolyTree();
  c.AddPaths(disk, C.PolyType.ptSubject, true);
  if (cut.length) c.AddPaths(cut, C.PolyType.ptClip, true);
  c.Execute(ctDifference, tree, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return C.JS.PolyTreeToExPolygons(tree);
}

function simplify(l, tol) {
  if (l.length < 4) return l;
  // Split at the two mutually distant points, then run Douglas–Peucker on both halves.
  let far = 0, best = -1;
  l.forEach((p, i) => { const d = (p[0] - l[0][0]) ** 2 + (p[1] - l[0][1]) ** 2; if (d > best) { best = d; far = i; } });
  const run = pts => {
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop(); let m = tol, k = -1;
      const [ax, ay] = pts[a], dx = pts[b][0] - ax, dy = pts[b][1] - ay, L = Math.hypot(dx, dy) || 1e-9;
      for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L; if (d > m) { m = d; k = i; } }
      if (k > 0) { keep[k] = 1; stack.push([a, k], [k, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  };
  const a = run(l.slice(0, far + 1)), b = run([...l.slice(far), l[0]]);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

function nearestOnLoops(p, loops) {
  let best = { d: Infinity };
  for (const l of loops) for (let i = 0, j = l.length - 1; i < l.length; j = i++) {
    const [ax, ay] = l[j], dx = l[i][0] - ax, dy = l[i][1] - ay;
    const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy || 1)));
    const q = [ax + t * dx, ay + t * dy], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d < best.d) best = { d, q };
  }
  return best;
}
function rayHit(o, dir, loops) {
  let best = Infinity;
  for (const l of loops) for (let i = 0, j = l.length - 1; i < l.length; j = i++) {
    const [ax, ay] = l[j], ex = l[i][0] - ax, ey = l[i][1] - ay, det = ex * dir[1] - ey * dir[0];
    if (Math.abs(det) < 1e-12) continue;
    const t = (ex * (ay - o[1]) - ey * (ax - o[0])) / det, u = (dir[0] * (ay - o[1]) - dir[1] * (ax - o[0])) / det;
    if (t > 1e-6 && u >= 0 && u <= 1 && t < best) best = t;
  }
  return best;
}
function bar(a, b, w) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, e = 0.6, h = w / 2;
  const A = [a[0] - ux * e, a[1] - uy * e], B = [b[0] + ux * e, b[1] + uy * e];
  return [[A[0] + uy * h, A[1] - ux * h], [B[0] + uy * h, B[1] - ux * h], [B[0] - uy * h, B[1] + ux * h], [A[0] - uy * h, A[1] + ux * h]];
}

/** Turns raw loops (even-odd filled) into clean, printable, hole-free cut contours (CCW). */
export function processCut(loops, radius, { bridges = true, bridgeWidth = 2 } = {}) {
  const info = { clipped: false, islands: 0, thin: false };
  if (!loops.length) return { cuts: [], info };
  const limit = [toC(circle(radius, 256))], disk = [toC(circle(radius + 3, 256))];
  const raw = clip(ctUnion, loops.map(toC), [], C.PolyFillType.pftEvenOdd);
  let cut = clip(ctIntersection, raw, limit);
  const sum = ps => Math.abs(ps.reduce((s, p) => s + C.Clipper.Area(p), 0)) / SCALE ** 2;
  info.clipped = sum(raw) - sum(cut) > 0.05;

  const isMain = c => { const p = c.outer[0]; return Math.hypot(p.X, p.Y) / SCALE > radius + 2.5; };
  let comps = components(disk, cut);
  info.islands = comps.filter(c => !isMain(c) && C.Clipper.Area(c.outer) / SCALE ** 2 > 1).length;
  if (bridges) for (let n = 0; n < 80; n++) {
    const isl = comps.find(c => !isMain(c) && C.Clipper.Area(c.outer) / SCALE ** 2 > 1);
    if (!isl) break;
    const me = simplify(fromC(isl.outer), 0.02);
    const others = comps.filter(c => c !== isl).flatMap(c => [...(isMain(c) ? [] : [c.outer]), ...c.holes]).map(p => simplify(fromC(p), 0.02));
    let best = { d: Infinity };
    for (const p of me) { const h = nearestOnLoops(p, others); if (h.d < best.d) best = { ...h, p }; }
    if (!best.p) break;
    const bars = [bar(best.p, best.q, bridgeWidth)];
    const c = [0, 0]; me.forEach(p => { c[0] += p[0] / me.length; c[1] += p[1] / me.length; });
    const L = Math.hypot(best.p[0] - best.q[0], best.p[1] - best.q[1]);
    if (L > 1e-6) {
      const dir = [(best.p[0] - best.q[0]) / L, (best.p[1] - best.q[1]) / L], t = rayHit(c, dir, others);
      if (isFinite(t)) bars.push(bar(c, [c[0] + dir[0] * t, c[1] + dir[1] * t], bridgeWidth));
    }
    cut = clip(ctDifference, cut, bars.map(b => { const q = toC(b); return C.Clipper.Area(q) < 0 ? q.reverse() : q; }));
    comps = components(disk, cut);
  }
  // Whatever is still loose would fall out of the print, so it is removed.
  const main = comps.find(isMain);
  const cuts = main.holes.map(h => simplify(fromC(h), 0.01))
    .filter(l => l.length > 2 && Math.abs(area(l)) > 0.3).map(l => area(l) < 0 ? l.reverse() : l);

  // Anything lost when eroding and re-growing the material is thinner than two print lines.
  const mat = clip(ctDifference, disk, cuts.map(toC));
  const offset = (ps, d) => { const o = new C.ClipperOffset(2, 0.02 * SCALE), r = new C.Paths(); o.AddPaths(ps, C.JoinType.jtRound, C.EndType.etClosedPolygon); o.Execute(r, d * SCALE); return r; };
  const lost = clip(ctDifference, mat, offset(offset(mat, -0.38), 0.39));
  info.thin = lost.some(p => C.Clipper.Area(p) / SCALE ** 2 > 0.4);
  return { cuts, info };
}

/* ---------- Mesh ---------- */

function triangulate(outer, holes, jitter) {
  const flat = [], idx = [], all = [outer, ...holes];
  all.forEach((l, k) => { if (k) idx.push(flat.length / 2); l.forEach(([x, y], i) => flat.push(x + (jitter && k ? jitter * Math.sin(i * 12.9 + k * 78.2) : 0), y + (jitter && k ? jitter * Math.cos(i * 39.4 + k * 11.1) : 0))); });
  return earcut(flat, idx);
}

function meshOnce(profile, cuts, jitter) {
  const pos = [], tri = [];
  const add = (l, z) => { const s = pos.length / 3; l.forEach(([x, y]) => pos.push(x, y, z)); return s; };
  const wall = (a, b, n, flip) => { for (let i = 0; i < n; i++) { const j = (i + 1) % n; flip ? tri.push(a + i, b + i, a + j, a + j, b + i, b + j) : tri.push(a + i, a + j, b + i, a + j, b + j, b + i); } };
  const N = SEGMENTS, rings = profile.outer.map(([r, z]) => add(circle(r), z));
  for (let i = 1; i < rings.length; i++) wall(rings[i - 1], rings[i], N, false);
  const rec = profile.recess.map(([r, z]) => add(circle(r), z));
  wall(rec[0], rec[1], N, true);
  wall(rings.at(-1), rec[1], N, false);
  const lo = cuts.map(c => add(c, 0)), hi = cuts.map(c => add(c, profile.zf));
  cuts.forEach((c, i) => wall(lo[i], hi[i], c.length, true));
  const face = (ring, r, starts, up) => {
    const map = [...Array(N).keys()].map(i => ring + i);
    cuts.forEach((c, k) => c.forEach((_, i) => map.push(starts[k] + i)));
    const t = triangulate(circle(r), cuts, jitter);
    // earcut winds every triangle the same way; use the total so zero-area slivers follow along.
    let sum = 0;
    for (let i = 0; i < t.length; i += 3) {
      const [a, b, c] = [map[t[i]], map[t[i + 1]], map[t[i + 2]]];
      sum += (pos[3 * b] - pos[3 * a]) * (pos[3 * c + 1] - pos[3 * a + 1]) - (pos[3 * b + 1] - pos[3 * a + 1]) * (pos[3 * c] - pos[3 * a]);
    }
    const keep = (sum > 0) === up;
    for (let i = 0; i < t.length; i += 3) tri.push(map[t[i]], map[t[i + (keep ? 1 : 2)]], map[t[i + (keep ? 2 : 1)]]);
  };
  face(rings[0], profile.outer[0][0], lo, false);
  face(rec[0], profile.recess[0][0], hi, true);
  return { positions: new Float32Array(pos), indices: new Uint32Array(tri) };
}

export function isWatertight({ indices }) {
  const e = new Map(), n = 1 << 21;
  for (let i = 0; i < indices.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = indices[i + k], b = indices[i + (k + 1) % 3];
    if (a === b) return false;
    const f = a * n + b; e.set(f, (e.get(f) || 0) + 1);
  }
  for (const [k, v] of e) if (v !== 1 || e.get((k % n) * n + Math.floor(k / n)) !== 1) return false;
  return true;
}

export function buildMesh(profile, cuts) {
  let m;
  for (const j of [0, 1e-5, 1e-4, 1e-3]) { m = meshOnce(profile, cuts, j); m.watertight = isWatertight(m); if (m.watertight) break; }
  let v = 0; const p = m.positions, t = m.indices;
  for (let i = 0; i < t.length; i += 3) {
    const a = 3 * t[i], b = 3 * t[i + 1], c = 3 * t[i + 2];
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  m.volume = v / 6;
  return m;
}
