// Built-in cut-outs. Each returns loops in arbitrary units; they are normalised to radius 1.
import { circle } from './geometry.js';
import { normalise } from './importers.js';

const TAU = 2 * Math.PI;
const polar = (n, f) => Array.from({ length: n }, (_, i) => { const a = TAU * i / n + Math.PI / 2, r = f(a - Math.PI / 2, i); return [r * Math.cos(a), r * Math.sin(a)]; });
const ellipse = (cx, cy, a, b, rot = 0) => circle(1, 64).map(([x, y]) => [cx + x * a * Math.cos(rot) - y * b * Math.sin(rot), cy + x * a * Math.sin(rot) + y * b * Math.cos(rot)]);

/** Absolute M/L/Q/C/Z path to loops (y up). */
function path(d) {
  const loops = []; let cur, p;
  for (const [, c, a] of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const v = a.trim().split(/[\s,]+/).map(Number), P = []; for (let i = 0; i + 1 < v.length; i += 2) P.push([v[i], v[i + 1]]);
    if (c === 'M') { cur = [P[0]]; loops.push(cur); p = P[0]; }
    else if (c === 'L') { cur.push(...P); p = P.at(-1); }
    else if (c === 'Q' || c === 'C') {
      const q = c === 'Q' ? [p, P[0].map((x, k) => (p[k] + 2 * x) / 3), P[0].map((x, k) => (P[1][k] + 2 * x) / 3), P[1]] : [p, ...P];
      for (let i = 1; i <= 20; i++) { const t = i / 20, u = 1 - t; cur.push([0, 1].map(k => u ** 3 * q[0][k] + 3 * u * u * t * q[1][k] + 3 * u * t * t * q[2][k] + t ** 3 * q[3][k])); }
      p = q[3];
    }
  }
  return loops;
}
function rounded(x0, y0, x1, y1) {
  const r = (y1 - y0) / 2, y = (y0 + y1) / 2, c = circle(r, 48), out = [];
  c.forEach(([a, b]) => out.push([a + (a >= 0 ? x1 - r : x0 + r), b + y])); return out;
}

const RAW = {
  solid: () => [],
  small: () => [circle(1, 128)],
  large: () => [circle(1, 160)],
  heart: () => [Array.from({ length: 120 }, (_, i) => { const t = TAU * i / 120; return [16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]; })],
  star: () => [polar(10, (_, i) => i % 2 ? 0.5 : 1)],
  flower: () => [polar(240, a => 0.76 + 0.24 * Math.cos(6 * a))],
  dots: () => { const o = [circle(0.13, 40)]; [[6, 0.42], [12, 0.84]].forEach(([n, r]) => { for (let i = 0; i < n; i++) o.push(circle(0.13, 40, r * Math.cos(TAU * i / n), r * Math.sin(TAU * i / n))); }); return o; },
  slats: () => [-0.72, -0.36, 0, 0.36, 0.72].map(y => { const w = Math.sqrt(1 - (Math.abs(y) + 0.1) ** 2); return rounded(-w, y - 0.1, w, y + 0.1); }),
  honeycomb: () => { const o = [], s = 0.36; for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) { if (Math.abs(q + r) > 2) continue; const x = s * (q + r / 2), y = s * r * Math.sqrt(3) / 2; o.push(circle(s * 0.5, 6).map(([a, b]) => [x + b, y + a])); } return o; },
  smiley: () => [ellipse(-0.33, 0.32, 0.12, 0.19), ellipse(0.33, 0.32, 0.12, 0.19), ...path('M -0.68 -0.08 Q 0 -0.32 0.68 -0.08 C 0.56 -0.86 -0.56 -0.86 -0.68 -0.08 Z')],
  paw: () => [...path('M 0 6 C 14 6 20 -6 28 -16 C 38 -30 24 -42 10 -36 C 4 -34 -4 -34 -10 -36 C -24 -42 -38 -30 -28 -16 C -20 -6 -14 6 0 6 Z'), ellipse(-34, 10, 9, 13, 0.4), ellipse(34, 10, 9, 13, -0.4), ellipse(-13, 28, 10, 14, 0.12), ellipse(13, 28, 10, 14, -0.12)],
  // Kotte, an original forest troll: pine-cone hair, floppy ears, sleepy eyes.
  troll: () => path(`M -36 18 L -50 36 L -35 36 L -42 58 L -22 48 L -17 73 L -1 52 L 15 75 L 20 49 L 41 59 L 34 37 L 50 37 L 36 18 Q 0 32 -36 18 Z
    M -37 11 Q -30 14.5 -23 16.5 C -23 0 -7 0 -7 18.7 Q 0 19.2 7 18.7 C 7 0 23 0 23 16.5 Q 30 14.5 37 11 C 62 18 76 -4 66 -30 Q 56 -12 39 -9 C 34 -27 16 -31 0 -31 C -16 -31 -34 -27 -39 -9 Q -56 -12 -66 -30 C -76 -4 -62 18 -37 11 Z
    M -20 -36 Q 0 -40 20 -36 C 36 -46 40 -60 35 -71 L 9 -71 Q 0 -56 -9 -71 L -35 -71 C -40 -60 -36 -46 -20 -36 Z`),
};
// Default size as a share of the largest cut-out that fits.
export const DEFAULT_SIZE = { solid: 0.5, small: 0.32, large: 0.94, heart: 0.8, star: 0.9, flower: 0.85, dots: 0.95, slats: 0.95, honeycomb: 0.98, smiley: 0.85, paw: 0.85, troll: 0.98 };
export const SHAPES = Object.fromEntries(Object.entries(RAW).map(([k, f]) => [k, f().length ? normalise(f()).loops : []]));
