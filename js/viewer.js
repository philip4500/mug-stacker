import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { RoomEnvironment } from '../vendor/RoomEnvironment.js';

export function createViewer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 1, 3000);
  camera.up.set(0, 0, 1);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.55;
  const sun = new THREE.DirectionalLight(0xfff1de, 2.2); sun.position.set(-90, -70, 190); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 1, far: 600 }); sun.shadow.normalBias = 0.25; sun.shadow.radius = 6;
  scene.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.ShadowMaterial({ color: 0x0c1c38, opacity: 0.28 }));
  ground.receiveShadow = true; ground.position.z = -0.05; scene.add(ground);

  const mat = new THREE.MeshStandardMaterial({ roughness: 0.62, flatShading: false });
  const part = new THREE.Mesh(new THREE.BufferGeometry(), mat); part.castShadow = part.receiveShadow = true; scene.add(part);
  const glass = new THREE.MeshStandardMaterial({ color: 0xe8f1fb, roughness: 0.25, transparent: true, opacity: 0.17, side: THREE.DoubleSide, depthWrite: false });
  const mugs = new THREE.Group(); scene.add(mugs);

  const ctl = new OrbitControls(camera, canvas);
  ctl.enablePan = false; ctl.enableDamping = !matchMedia('(prefers-reduced-motion: reduce)').matches; ctl.dampingFactor = 0.1; ctl.maxPolarAngle = Math.PI * 0.95;
  let queued = false;
  const draw = () => { queued = false; ctl.update(); ground.visible = mode === 'part' && camera.position.z > 0; renderer.render(scene, camera); };
  const render = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
  ctl.addEventListener('change', render);

  let mode = 'part', last = null;
  const frame = () => {
    const { clientWidth: w, clientHeight: h } = canvas; if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); render();
  };
  const fit = () => {
    if (!last) return;
    const stack = mode === 'stack', R = last.R * (stack ? 2.85 : 1.25), t = Math.tan(camera.fov * Math.PI / 360);
    const dist = R / Math.sin(Math.atan(t * Math.min(1, camera.aspect)));
    const dir = (stack ? new THREE.Vector3(0.45, -1, 0.42) : new THREE.Vector3(0.12, -0.78, 1)).normalize();
    ctl.target.set(0, 0, last.H / 2); ctl.minDistance = dist * 0.3; ctl.maxDistance = dist * 2.5;
    camera.position.copy(dir.multiplyScalar(dist)).add(ctl.target); render();
  };
  new ResizeObserver(() => { const a = camera.aspect; frame(); if (Math.abs(a - camera.aspect) > 0.05) fit(); }).observe(canvas);

  // Simple mug body: mouth radius inside, foot radius outside, standing at z = 0.
  const mug = (mouth, foot) => {
    const h = 82, w = 3, a = foot / 2, b = mouth / 2, pts = [[0, 1.5], [a - 4, 1.5], [a - 3, 0], [a, 0], [a + 0.4, 9], [b + w, h - 8], [b + w, h - 1], [b + w / 2, h], [b, h - 1], [b, h - 12], [a - w + 0.4, 10], [a - 9, 6], [0, 6]];
    const g = new THREE.Group(), body = new THREE.Mesh(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(Math.max(0, p[0]), p[1])), 96), glass);
    body.rotation.x = Math.PI / 2; g.add(body);
    const x = b + w - 1, y0 = (a + b) / 2 + 1;
    const curve = new THREE.CatmullRomCurve3([[x, 66], [x + 17, 64], [x + 23, 46], [x + 15, 27], [y0, 22]].map(([q, z]) => new THREE.Vector3(q, 0, z)));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 4, 12), glass)); g.userData.h = h; return g;
  };

  return {
    setColor(c) { mat.color.set(c); render(); },
    setMode(m) { mode = m; mugs.visible = m === 'stack'; fit(); },
    setModel(mesh, profile, p) {
      let g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3)); g.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
      // Smooth along curves, crisp on real edges.
      const pos = mesh.positions, ix = mesh.indices, flat = g.toNonIndexed(); flat.computeVertexNormals();
      const fn = flat.attributes.normal, nb = Array.from({ length: pos.length / 3 }, () => []), v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      for (let i = 0; i < ix.length; i++) nb[ix[i]].push(i);
      const out = new Float32Array(fn.array.length), q = flat.attributes.position, wgt = [];
      for (let i = 0; i < ix.length; i++) { const k = i - i % 3, m = i % 3; a.fromBufferAttribute(q, i); b.fromBufferAttribute(q, k + (m + 1) % 3).sub(a); c.fromBufferAttribute(q, k + (m + 2) % 3).sub(a); wgt[i] = b.angleTo(c) || 0; }
      for (let i = 0; i < ix.length; i++) {
        v.set(0, 0, 0); const nx = fn.getX(i), ny = fn.getY(i), nz = fn.getZ(i);
        for (const j of nb[ix[i]]) if (nx * fn.getX(j) + ny * fn.getY(j) + nz * fn.getZ(j) > 0.82) v.addScaledVector(a.fromBufferAttribute(fn, j), wgt[j]);
        v.normalize(); out[3 * i] = v.x; out[3 * i + 1] = v.y; out[3 * i + 2] = v.z;
      }
      flat.setAttribute('normal', new THREE.BufferAttribute(out, 3)); g.dispose();
      part.geometry.dispose(); part.geometry = flat;

      mugs.traverse(o => o.geometry?.dispose()); mugs.clear();
      const low = mug(p.mouth, p.foot), up = mug(p.mouth, p.foot);
      low.position.z = profile.seat - low.userData.h; up.position.z = profile.zf + 0.05; mugs.add(low, up);
      const first = !last; last = { R: Math.max(...profile.outer.map(o => o[0])), H: profile.H };
      if (first) { frame(); this.setMode(mode); } else render();
    },
  };
}
