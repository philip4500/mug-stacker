// STL (binary), 3MF and STEP (AP214, true cones and cylinders) writers.
import { area } from './geometry.js';

export function toSTL({ positions: p, indices: t }) {
  const n = t.length / 3, v = new DataView(new ArrayBuffer(84 + n * 50));
  v.setUint32(80, n, true);
  for (let i = 0, o = 84; i < t.length; i += 3, o += 50) {
    const [a, b, c] = [3 * t[i], 3 * t[i + 1], 3 * t[i + 2]];
    const u = [0, 1, 2].map(k => p[b + k] - p[a + k]), w = [0, 1, 2].map(k => p[c + k] - p[a + k]);
    const N = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...N) || 1;
    [...N.map(x => x / L), p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]].forEach((x, k) => v.setFloat32(o + 4 * k, x, true));
  }
  return new Blob([v], { type: 'model/stl' });
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = d => { let c = ~0; for (const b of d) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };

function zip(files) {
  const enc = new TextEncoder(), parts = [], dir = []; let off = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text);
    const h = new DataView(new ArrayBuffer(26));
    [[0, 20], [2, 0], [4, 0], [6, 0], [8, 33]].forEach(([o, x]) => h.setUint16(o, x, true));
    h.setUint32(10, crc32(d), true); h.setUint32(14, d.length, true); h.setUint32(18, d.length, true); h.setUint16(22, n.length, true);
    const hb = new Uint8Array(h.buffer), tail = new DataView(new ArrayBuffer(14)); tail.setUint32(10, off, true);
    parts.push(Uint8Array.of(80, 75, 3, 4), hb, n, d);
    dir.push(Uint8Array.of(80, 75, 1, 2, 20, 0), hb, new Uint8Array(tail.buffer), n);
    off += 30 + n.length + d.length;
  }
  const size = dir.reduce((s, x) => s + x.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...dir, e], { type: 'model/3mf' });
}

export function to3MF({ positions: p, indices: t }) {
  const f = x => +x.toFixed(5); let v = '', s = '';
  for (let i = 0; i < p.length; i += 3) v += `<vertex x="${f(p[i])}" y="${f(p[i + 1])}" z="${f(p[i + 2])}"/>`;
  for (let i = 0; i < t.length; i += 3) s += `<triangle v1="${t[i]}" v2="${t[i + 1]}" v3="${t[i + 2]}"/>`;
  const X = '<?xml version="1.0" encoding="UTF-8"?>\n';
  return zip([
    ['[Content_Types].xml', X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'],
    ['_rels/.rels', X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'],
    ['3D/3dmodel.model', X + `<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" name="Mug stacker" type="model"><mesh><vertices>${v}</vertices><triangles>${s}</triangles></mesh></object></resources><build><item objectid="1"/></build></model>`],
  ]);
}

function asCircle(l) {
  if (l.length < 16) return null;
  const xs = l.map(p => p[0]), ys = l.map(p => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const r = l.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / l.length;
  const ok = l.every((p, i) => { const q = l[(i + 1) % l.length]; return Math.abs(Math.hypot(p[0] - cx, p[1] - cy) - r) < 0.02 && Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.5 * r; });
  return ok ? { cx, cy, r } : null;
}

export function toSTEP(profile, cuts, name = 'Mug stacker') {
  const out = []; let id = 0;
  const e = s => { out.push(`#${++id}=${s};`); return '#' + id; };
  const n = x => { const s = (Math.abs(x) < 1e-9 ? 0 : x).toFixed(7).replace(/0+$/, ''); return s; };
  const pt = (x, y, z) => e(`CARTESIAN_POINT('',(${n(x)},${n(y)},${n(z)}))`);
  const dir = (x, y, z) => e(`DIRECTION('',(${n(x)},${n(y)},${n(z)}))`);
  const Z = dir(0, 0, 1), NZ = dir(0, 0, -1), XD = dir(1, 0, 0);
  const place = (p, a, r) => e(`AXIS2_PLACEMENT_3D('',${p},${a},${r})`);
  const vtx = (x, y, z) => { const p = pt(x, y, z); return { p, v: e(`VERTEX_POINT('',${p})`), c: [x, y, z] }; };
  const line = (a, b) => {
    const d = [0, 1, 2].map(k => b.c[k] - a.c[k]), L = Math.hypot(...d), D = dir(...d.map(x => x / L));
    const ve = e(`VECTOR('',${D},1.)`), l = e(`LINE('',${a.p},${ve})`);
    return e(`EDGE_CURVE('',${a.v},${b.v},${l},.T.)`);
  };
  const ring = (r, z, cx = 0, cy = 0) => {
    const v = vtx(cx + r, cy, z), pl = place(pt(cx, cy, z), Z, XD), c = e(`CIRCLE('',${pl},${n(r)})`);
    return { v, r, z, cx, cy, edge: e(`EDGE_CURVE('',${v.v},${v.v},${c},.T.)`) };
  };
  const loop = list => { const o = list.map(([ed, s]) => e(`ORIENTED_EDGE('',*,*,${ed},${s ? '.T.' : '.F.'})`)); return e(`EDGE_LOOP('',(${o.join(',')}))`); };
  const faces = [];
  const face = (surf, outer, holes, same) => {
    const b = [e(`FACE_OUTER_BOUND('',${loop(outer)},.T.)`), ...holes.map(h => e(`FACE_BOUND('',${loop(h)},.T.)`))];
    faces.push(e(`ADVANCED_FACE('',(${b.join(',')}),${surf},${same ? '.T.' : '.F.'})`));
  };
  const revolve = (a, b, outward) => {
    const seam = line(a.v, b.v), pl = place(pt(a.cx, a.cy, a.z), Z, XD);
    const s = Math.abs(a.r - b.r) < 1e-7 ? e(`CYLINDRICAL_SURFACE('',${pl},${n(a.r)})`) : e(`CONICAL_SURFACE('',${pl},${n(a.r)},${Math.atan((b.r - a.r) / (b.z - a.z)).toFixed(12)})`);
    face(s, [[a.edge, outward], [seam, true], [b.edge, !outward], [seam, false]], [], outward);
  };

  const o = profile.outer.map(([r, z]) => ring(r, z)), rec = profile.recess.map(([r, z]) => ring(r, z));
  for (let i = 1; i < o.length; i++) revolve(o[i - 1], o[i], true);
  revolve(rec[0], rec[1], false);
  const low = [], high = [];
  for (const c of cuts) {
    if (area(c) <= 0) continue;
    const k = asCircle(c);
    if (k) {
      const a = ring(k.r, 0, k.cx, k.cy), b = ring(k.r, profile.zf, k.cx, k.cy);
      revolve(a, b, false); low.push([[a.edge, true]]); high.push([[b.edge, false]]);
      continue;
    }
    const m = c.length, A = c.map(p => vtx(p[0], p[1], 0)), B = c.map(p => vtx(p[0], p[1], profile.zf));
    const ea = A.map((v, i) => line(v, A[(i + 1) % m])), eb = B.map((v, i) => line(v, B[(i + 1) % m])), ev = A.map((v, i) => line(v, B[i]));
    for (let i = 0; i < m; i++) {
      const q = c[(i + 1) % m], dx = q[0] - c[i][0], dy = q[1] - c[i][1], L = Math.hypot(dx, dy);
      const s = e(`PLANE('',${place(A[i].p, dir(-dy / L, dx / L, 0), Z)})`);
      face(s, [[ea[i], false], [ev[i], true], [eb[i], true], [ev[(i + 1) % m], false]], [], true);
    }
    low.push(ea.map(x => [x, true])); high.push(eb.map(x => [x, false]).reverse());
  }
  const plane = (z, d) => e(`PLANE('',${place(pt(0, 0, z), d, XD)})`), top = o.at(-1);
  face(plane(0, NZ), [[o[0].edge, false]], low, true);
  face(plane(profile.zf, Z), [[rec[0].edge, true]], high, true);
  face(plane(profile.H, Z), [[top.edge, true]], [[[rec[1].edge, false]]], true);

  const brep = e(`MANIFOLD_SOLID_BREP('${name}',${e(`CLOSED_SHELL('',(${faces.join(',')}))`)})`);
  const mm = e('(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))'), rad = e('(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))'), sr = e('(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())');
  const unc = e(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-5),${mm},'distance_accuracy_value','')`);
  const ctx = e(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((${mm},${rad},${sr}))REPRESENTATION_CONTEXT('',''))`);
  const rep = e(`ADVANCED_BREP_SHAPE_REPRESENTATION('',(${brep},${place(pt(0, 0, 0), Z, XD)}),${ctx})`);
  const app = e("APPLICATION_CONTEXT('automotive design')");
  e(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${app})`);
  const prod = e(`PRODUCT('${name}','${name}','',(${e(`PRODUCT_CONTEXT('',${app},'mechanical')`)}))`);
  const pd = e(`PRODUCT_DEFINITION('design','',${e(`PRODUCT_DEFINITION_FORMATION('','',${prod})`)},${e(`PRODUCT_DEFINITION_CONTEXT('part definition',${app},'design')`)})`);
  e(`SHAPE_DEFINITION_REPRESENTATION(${e(`PRODUCT_DEFINITION_SHAPE('','',${pd})`)},${rep})`);
  return new Blob([`ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('mug-stacker.step','${new Date().toISOString().slice(0, 19)}',(''),(''),'','Mug Stacker','');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));\nENDSEC;\nDATA;\n${out.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`], { type: 'model/step' });
}
