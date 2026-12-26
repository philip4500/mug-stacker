import { buildProfile, buildMesh, processCut, circle } from './geometry.js';
import { toSTL, to3MF, toSTEP } from './exporters.js';
import { parseDXF, parseSVG, normalise } from './importers.js';
import { SHAPES, DEFAULT_SIZE } from './shapes.js';
import { createViewer } from './viewer.js';
import { STR } from './i18n.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
let lang = store.get('lang') || (/^(sv|nb|nn|da)/.test(navigator.language) ? 'sv' : 'en');
const t = k => STR[lang][k];
const fmt = (x, d = 1) => x.toLocaleString(lang, { maximumFractionDigits: d });

// Statistics never include file names or shapes, only which button was used.
const track = name => window.goatcounter?.count?.({ path: `mug-stacker-${name}`, title: `Mug Stacker: ${name}`, event: true });

const PRESETS = { ref: [74, 69.5], esp: [55, 42], cap: [84, 50], std: [78, 60], big: [90, 68], str: [74, 78] };
const COLORS = ['#f1efe8', '#e9b44c', '#d9694f', '#5b9a84', '#4b78a8', '#3a3b40'];
const PARAMS = {
  mouth: [40, 120, 0.1, 'mm'], foot: [30, 120, 0.1, 'mm'],
  size: [5, 64, 0.5, 'mm'], rot: [-180, 180, 1, '°'], dx: [-30, 30, 0.5, 'mm'], dy: [-30, 30, 0.5, 'mm'],
  clearance: [0, 1.5, 0.05, 'mm'], depth: [3, 15, 0.5, 'mm'], floor: [0.8, 5, 0.05, 'mm'], wall: [0.4, 2.4, 0.02, 'mm'], rim: [1.5, 15, 0.5, 'mm'],
};
const DEFAULTS = { mouth: 74, foot: 69.5, size: 60, rot: 0, dx: 0, dy: 0, clearance: 0.25, depth: 8, floor: 1.65, wall: 0.42, rim: 3, shape: 'heart', mirror: false, bridges: true, color: COLORS[1] };

const s = { ...DEFAULTS };
let custom = null, result = null, toast = null, fileNote = null;

/* ---------- State in the URL ---------- */
function readHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  for (const [k, v] of q) {
    if (PARAMS[k]) { const x = parseFloat(v); if (isFinite(x)) s[k] = Math.min(PARAMS[k][1], Math.max(PARAMS[k][0], x)); }
    else if (k === 'shape' && SHAPES[v]) s.shape = v;
    else if (k === 'mirror' || k === 'bridges') s[k] = v === '1';
    else if (k === 'color' && COLORS.includes('#' + v)) s.color = '#' + v;
  }
  return q.has('size');
}
function hash() {
  const q = new URLSearchParams();
  for (const [k, d] of Object.entries(DEFAULTS)) if ((s[k] !== d || k === 'size') && !(k === 'shape' && s.shape === 'custom')) q.set(k, typeof d === 'boolean' ? +s[k] : k === 'color' ? s[k].slice(1) : s[k]);
  return '#' + q;
}

/* ---------- Model ---------- */
const maxSize = () => Math.floor(buildProfile(s).cutRadius * 4) / 2;
function defaultSize() {
  const m = maxSize();
  if (s.shape === 'custom') return custom.diameter <= m && custom.diameter >= 10 ? Math.round(custom.diameter * 10) / 10 : Math.round(m * 0.9 * 2) / 2;
  return Math.max(5, Math.round(m * DEFAULT_SIZE[s.shape]));
}
function placedLoops() {
  const src = s.shape === 'custom' ? custom.loops : SHAPES[s.shape], r = s.size / 2, a = s.rot * Math.PI / 180, c = Math.cos(a), n = Math.sin(a), m = s.mirror ? -1 : 1;
  return src.map(l => l.map(([x, y]) => [r * (m * x * c - y * n) + s.dx, r * (m * x * n + y * c) + s.dy]));
}

const viewer = createViewer($('#view'));
let queued = false;
function update() { if (!queued) { queued = true; requestAnimationFrame(rebuild); } }
function rebuild() {
  queued = false;
  const max = maxSize(), slider = $('[data-param=size] input[type=range]');
  slider.max = $('[data-param=size] input[type=number]').max = max;
  if (s.size > max) s.size = max;
  const profile = buildProfile(s), { cuts, info } = processCut(placedLoops(), profile.cutRadius, { bridges: s.bridges }), mesh = buildMesh(profile, cuts);
  result = { profile, cuts, info, mesh };
  viewer.setModel(mesh, profile, s);
  paint();
}

/* ---------- UI ---------- */
function paint() {
  for (const k of Object.keys(PARAMS)) {
    const row = $(`[data-param=${k}]`), r = row.querySelector('[type=range]'), n = row.querySelector('[type=number]');
    r.value = s[k]; if (document.activeElement !== n) n.value = s[k];
    r.style.setProperty('--p', `${100 * (s[k] - r.min) / (r.max - r.min)}%`);
  }
  $('#mirror').checked = s.mirror; $('#bridges').checked = s.bridges;
  $('#preset').value = Object.keys(PRESETS).find(k => PRESETS[k][0] === s.mouth && PRESETS[k][1] === s.foot) || 'custom';
  $$('.tile').forEach(e => { const on = e.dataset.shape === s.shape; e.setAttribute('aria-checked', on); e.tabIndex = on || (s.shape === 'custom' && e.dataset.shape === 'solid') ? 0 : -1; });
  $$('.swatch').forEach(e => { const on = e.dataset.c === s.color; e.setAttribute('aria-checked', on); e.tabIndex = on ? 0 : -1; });
  $('#upload').classList.toggle('on', s.shape === 'custom');
  $('#adjust').hidden = s.shape === 'solid';
  $('#fileInfo').textContent = custom ? t('file')(custom.name, fmt(custom.w), fmt(custom.h), custom.loops.length) : t('uploadHint');
  if (!result) return;
  const { profile: p, info, mesh } = result, d = 2 * Math.max(...p.outer.map(o => o[0]));
  $('#summary').innerHTML = '';
  $('#summary').append(t('summary')(fmt(d), fmt(p.H), fmt(mesh.volume * 1.24e-3, 0)), Object.assign(document.createElement('span'), { textContent: t('lift')(+p.lift.toFixed(1)).replace(/\d+\.\d+/, x => fmt(+x)) }));
  const notes = [toast, fileNote, !mesh.watertight && t('n_mesh'), p.style === 'collar' && t('n_collar'), info.clipped && t('n_clipped'), info.thin && t('n_thin'), info.islands > 0 && t(s.bridges ? 'n_bridge' : 'n_removed')(info.islands)].filter(Boolean).slice(0, 2);
  $('#notices').replaceChildren(...notes.map(x => Object.assign(document.createElement('p'), { textContent: x })));
}
let toastTimer;
function say(msg) { toast = msg; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast = null; paint(); }, 5000); paint(); }

function radios(box) {
  box.addEventListener('keydown', e => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
    const l = [...box.children], i = l.indexOf(document.activeElement); if (i < 0) return;
    e.preventDefault(); const n = l[(i + d + l.length) % l.length]; n.click(); n.focus();
  });
}
function pick(shape) { s.shape = shape; s.dx = s.dy = s.rot = 0; s.mirror = false; fileNote = null; s.size = defaultSize(); update(); }

function build() {
  for (const [k, [min, max, step, unit]] of Object.entries(PARAMS)) {
    const row = $(`[data-param=${k}]`);
    row.innerHTML = `<label for="n-${k}" data-i18n="${k === 'size' ? 's_size' : k}"></label><span class="num"><input id="n-${k}" type="number" inputmode="decimal" min="${min}" max="${max}" step="${step}"><span class="unit">${unit}</span></span><input type="range" min="${min}" max="${max}" step="${step}" data-i18n-aria="${k === 'size' ? 's_size' : k}">`;
    const [n, r] = row.querySelectorAll('input');
    const set = v => { if (isFinite(v)) { s[k] = Math.min(+r.max, Math.max(min, v)); fileNote = null; update(); } };
    r.addEventListener('input', () => set(r.valueAsNumber));
    n.addEventListener('input', () => { if (n.valueAsNumber >= min && n.valueAsNumber <= +r.max) set(n.valueAsNumber); });
    n.addEventListener('change', () => { set(n.valueAsNumber); n.blur(); });
  }
  for (const [k, loops] of Object.entries(SHAPES)) {
    const f = 0.9 * DEFAULT_SIZE[k] * 21, ring = circle(24, 64), d = [ring, ...loops.map(l => l.map(([x, y]) => [x * f, y * f]))].map(l => 'M' + l.map(p => `${p[0].toFixed(2)} ${(-p[1]).toFixed(2)}`).join('L') + 'Z').join('');
    const b = document.createElement('button'); b.type = 'button'; b.className = 'tile'; b.dataset.shape = k; b.setAttribute('role', 'radio');
    b.innerHTML = `<svg viewBox="-25 -25 50 50" aria-hidden="true"><path d="${d}"/></svg><span data-i18n="${k}"></span>`;
    b.addEventListener('click', () => pick(k)); $('#tiles').append(b);
  }
  for (const c of COLORS) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'swatch'; b.dataset.c = c; b.style.setProperty('--c', c); b.setAttribute('role', 'radio'); b.setAttribute('aria-label', c);
    b.addEventListener('click', () => { s.color = c; viewer.setColor(c); paint(); }); $('#swatches').append(b);
  }
  radios($('#tiles')); radios($('#swatches'));
}
function translate() {
  document.documentElement.lang = lang;
  $$('[data-i18n]').forEach(e => { e.textContent = t(e.dataset.i18n); });
  $$('[data-i18n-aria]').forEach(e => e.setAttribute('aria-label', t(e.dataset.i18nAria)));
  $$('[data-i18n-title]').forEach(e => { e.title = t(e.dataset.i18nTitle); });
  $('#lang').textContent = t('other');
  $('#preset').replaceChildren(...[...Object.keys(PRESETS), 'custom'].map(k => new Option(k === 'custom' ? t('custom') : t('p_' + k), k)));
  paint();
}

async function openFile(file) {
  if (!file) return;
  const ext = file.name.split('.').pop().toLowerCase();
  if (!['dxf', 'svg'].includes(ext)) return say(t('e_type'));
  let r; try { const text = await file.text(); r = ext === 'dxf' ? parseDXF(text) : parseSVG(text); } catch (e) { console.warn(e); return say(t('e_read')); }
  if (!r.loops.length) return say(t('e_none'));
  custom = { ...normalise(r.loops), name: file.name };
  pick('custom'); fileNote = r.dropped ? t('dropped')(r.dropped) : null; track('upload-' + ext);
}

/* ---------- Export ---------- */
const fileName = ext => `mug-stacker-${s.mouth}x${s.foot}-${s.shape}.${ext}`;
function save(blob, name) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function exportAs(kind) {
  rebuild();
  const { mesh, profile, cuts } = result;
  if (kind === 'stl') save(toSTL(mesh), fileName('stl'));
  if (kind === '3mf') save(to3MF(mesh), fileName('3mf'));
  if (kind === 'step') save(toSTEP(profile, cuts), fileName('step'));
  if (kind === 'ring') save(to3MF(buildMesh(profile, [circle(profile.cutRadius, 160)])), `mug-stacker-${s.mouth}x${s.foot}-fit-test.3mf`);
  track('download-' + kind);
}
async function openInSlicer() {
  rebuild();
  // On phones and tablets the share sheet can hand the file straight to an app.
  if (matchMedia('(pointer: coarse)').matches) {
    const f = new File([to3MF(result.mesh)], fileName('3mf'), { type: 'model/3mf' });
    if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); track('open-slicer'); return; } catch (e) { if (e.name === 'AbortError') return; } }
  }
  save(to3MF(result.mesh), fileName('3mf')); track('open-slicer');
  if (!store.get('slicerHelp')) { $('#help').showModal(); store.set('slicerHelp', '1'); }
}

/* ---------- Wiring ---------- */
build();
if (!readHash()) s.size = defaultSize();
translate(); viewer.setColor(s.color); rebuild();

$('#preset').addEventListener('change', e => { const p = PRESETS[e.target.value]; if (p) { [s.mouth, s.foot] = p; if (s.shape !== 'custom') s.size = defaultSize(); update(); } });
$('#mirror').addEventListener('change', e => { s.mirror = e.target.checked; update(); });
$('#bridges').addEventListener('change', e => { s.bridges = e.target.checked; update(); });
$('#centre').addEventListener('click', () => { s.dx = s.dy = 0; update(); });
$('#upload').addEventListener('click', () => $('#file').click());
$('#file').addEventListener('change', e => { openFile(e.target.files[0]); e.target.value = ''; });
$$('[name=mode]').forEach(e => e.addEventListener('change', () => viewer.setMode(e.value)));
$$('[data-export]').forEach(e => e.addEventListener('click', () => exportAs(e.dataset.export)));
$('#slicer').addEventListener('click', openInSlicer);
$('#lang').addEventListener('click', () => { lang = lang === 'sv' ? 'en' : 'sv'; store.set('lang', lang); translate(); });
$('#reset').addEventListener('click', () => { Object.assign(s, DEFAULTS); custom = null; fileNote = null; s.size = defaultSize(); history.replaceState(null, '', location.pathname); viewer.setColor(s.color); update(); });
$('#share').addEventListener('click', async () => {
  history.replaceState(null, '', hash());
  try { await navigator.clipboard.writeText(location.href); say(t(s.shape === 'custom' ? 'copiedNoShape' : 'copied')); } catch { say(t('copyFail')); }
});
let drag = 0;
addEventListener('dragenter', e => { if (e.dataTransfer?.types.includes('Files')) { drag++; $('#drop').hidden = false; } });
addEventListener('dragleave', () => { drag = Math.max(0, drag - 1); if (!drag) $('#drop').hidden = true; });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); drag = 0; $('#drop').hidden = true; openFile(e.dataTransfer.files[0]); });
