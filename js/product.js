import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { canvasTexture, clamp, lerp } from './scene.js';

/* ──────────────────────────────────────────────────────────────────────────
 *  The DriveCam product.
 *  Geometry comes from assets/model/drivecam.glb, produced from the raw CAD
 *  export by tools/process-model.mjs (true scale, split into body / lens /
 *  stand, smooth normals, baked ambient occlusion in vertex colours).
 *  Everything here — materials, lens optics, card, LEDs, field-of-view fan —
 *  is built on top of that geometry in millimetres, then scaled to the scene.
 * ────────────────────────────────────────────────────────────────────────── */

export const MODEL_URL = new URL('../assets/model/drivecam.glb', import.meta.url).href;
export const MM = 1 / 36;                       // scene units per millimetre

/** measured anchors, millimetres, model space (lens faces +Z, Y up, origin = body centre) */
export const A = {
  lensTip: 16.4,
  bore: { r: 8.4, front: 16.2, floor: 12.5, innerR: 6, innerFloor: 8.5 },
  barrelR: 16,
  swivelZ: -1.99,
  slot: { x: 30.79, y: -6.08, z: -2.12, h: 12.1, w: 2.3 },
  button: { x: 30.79, y: 12.4, z: -2.6, r: 5.4 },
  leds: { z: -9.3, y: -16.0, camera: 5.96, mic: 0, wifi: -5.96 },
  body: { w: 61.58, h: 50, d: 19.37 },
  bodyTop: 25, standTop: 53.15,
};

/* The model is a textured, Draco-compressed export (assets/model/drivecam.glb). It is brought into the frame everything
   else is measured in: millimetres, origin on the lens axis at the body's centre, lens facing +Z. K is scene units per mm
   in the file; OX/OY/OZ is where that centre sits in the file's own space. Each mesh keeps its place (its node
   transform is baked into a copy of its geometry), so a Product can sort them into body, stand and lens layers. */
const FILE = { k: 0.0413, ox: 4.8345, oy: -0.3025, oz: 0.1 };
let modelPromise = null;
export function loadModel() {
  modelPromise ??= new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/')).loadAsync(MODEL_URL).then((gltf) => {
    const toMM = new THREE.Matrix4().makeScale(1 / FILE.k, 1 / FILE.k, 1 / FILE.k).multiply(new THREE.Matrix4().makeTranslation(-FILE.ox, -FILE.oy, -FILE.oz));
    const parts = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const geometry = o.geometry.clone(); geometry.applyMatrix4(toMM.clone().multiply(o.matrixWorld));
      parts.push({ name: o.name, geometry, material: o.material });
    });
    return { parts };
  });
  return modelPromise;
}

/* The v13 camera (assets/model/drive-camera-v13.glb): the same CAD body as drivecam.glb with the new lens assembly
   (WebLens* parts) and studio-ready materials. Its file space is a scaled, shifted copy of the frame above, so one
   matrix (measured from the shared body parts) brings every mesh into the same millimetres: anchors, card, LEDs and
   the lens layers all stay where they were. Use with studio.js lighting (finishGlass, AgX, studio environment). */
/* the v13 back panel's LED windows, measured from its mesh (mm, same frame as A.leds) */
const LEDS_V13 = { z: -8.8, y: -15.16, camera: 5.79, mic: -0.145, wifi: -6.08 };
const V13_URL = new URL('../assets/model/drive-camera-v13.glb', import.meta.url).href;
const V13_TO_MM = new THREE.Matrix4().set(26.465611, 0, 0, -0.083545, 0, 26.465621, 0, 15.007722, 0, 0, 26.465611, -15.403892, 0, 0, 0, 1);
let v13Promise = null;
export function loadModelV13() {
  v13Promise ??= new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/')).loadAsync(V13_URL).then((gltf) => {
    const parts = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const geometry = o.geometry.clone(); geometry.applyMatrix4(V13_TO_MM.clone().multiply(o.matrixWorld));
      parts.push({ name: o.name, geometry, material: o.material });
    });
    return { parts, v13: true };
  });
  return v13Promise;
}

/* glass that only adds its reflections on top of what is behind it */
const glassMat = (thickness, { ior = 1.6, env = 1.0, strength = 1, film = 0.75 } = {}) => new THREE.MeshPhysicalMaterial({
  color: 0x000000, metalness: 0, roughness: 0.03, ior,
  iridescence: film, iridescenceIOR: 1.38, iridescenceThicknessRange: [thickness, thickness],
  specularIntensity: strength, envMapIntensity: env,
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
});

/** spherical cap pointing +Z with rim radius a and bulge height h */
function dome(a, h, seg = 96) {
  const R = (a * a + h * h) / (2 * h);
  const g = new THREE.SphereGeometry(R, seg, 28, 0, Math.PI * 2, 0, Math.asin(a / R));
  g.rotateX(Math.PI / 2); g.translate(0, 0, -(R - h));
  return g; // rim sits on z = 0, apex at z = h
}

function microSD() {
  const s = new THREE.Shape();
  // 15 × 11 mm outline with the stepped edge; contacts end at -x
  const p = [[-7.5, -5.5], [7.5, -5.5], [7.5, 5.5], [0.6, 5.5], [0.6, 4.75], [-0.9, 4.75], [-0.9, 5.5], [-2.2, 5.5], [-3.3, 4.3], [-7.5, 4.3]];
  s.moveTo(p[0][0] + 0.6, p[0][1]);
  for (let i = 1; i <= p.length; i++) {
    const a = p[i % p.length], b = p[(i + 1) % p.length];
    const r = [1, 2, 0].includes(i % p.length) ? 0.6 : 0.18;
    const d0 = Math.hypot(a[0] - p[i - 1][0], a[1] - p[i - 1][1]), d1 = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const rr = Math.min(r, d0 / 2, d1 / 2);
    s.lineTo(a[0] - ((a[0] - p[i - 1][0]) / d0) * rr, a[1] - ((a[1] - p[i - 1][1]) / d0) * rr);
    s.quadraticCurveTo(a[0], a[1], a[0] + ((b[0] - a[0]) / d1) * rr, a[1] + ((b[1] - a[1]) / d1) * rr);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.8, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 2, curveSegments: 6 });
  g.translate(0, 0, -0.4);
  return g;
}

const cardFace = () => canvasTexture(512, (x, S) => {
  x.fillStyle = '#0b0b0c'; x.fillRect(0, 0, S, S);
  // canvas spans the 15×11 outline stretched to a square: compensate so type isn't squashed
  x.save(); x.scale(1, 15 / 11);
  x.fillStyle = '#e9e9ee'; x.textBaseline = 'alphabetic';
  x.font = '600 132px "Euclid", "Helvetica Neue", Arial, sans-serif'; x.fillText('512', 150, 215);
  x.font = '500 52px "Euclid", "Helvetica Neue", Arial, sans-serif'; x.fillStyle = '#9a9aa0'; x.fillText('GB', 392, 215);
  x.font = '500 30px "Euclid", "Helvetica Neue", Arial, sans-serif'; x.fillStyle = '#77777d'; x.fillText('microSD  ·  V30  ·  U3', 152, 268);
  x.fillStyle = '#2a2a2e'; x.fillRect(152, 80, 300, 3);
  x.restore();
});

const glowTex = (rgb) => canvasTexture(128, (x) => {
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, `rgba(${rgb},1)`); g.addColorStop(0.18, `rgba(${rgb},.55)`); g.addColorStop(0.5, `rgba(${rgb},.12)`); g.addColorStop(1, `rgba(${rgb},0)`);
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
});

/* field-of-view fan: one quad, everything drawn in the shader so it animates by a uniform */
function fovFan(R) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uHalf: { value: 0 }, uOpacity: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec2 vUv; uniform float uHalf; uniform float uOpacity;
      void main(){
        vec2 p = (vUv - 0.5) * 2.0; float r = length(p);
        float a = atan(p.x, p.y);                       // 0 = straight ahead
        float aa = fwidth(a) * 1.5 + 0.002, ar = fwidth(r) * 1.5;
        float inside = 1.0 - smoothstep(uHalf - aa, uHalf, abs(a));
        float body = inside * pow(1.0 - clamp(r, 0.0, 1.0), 1.6) * 0.34 * smoothstep(0.0, 0.05, r);
        float edge = (1.0 - smoothstep(0.0, aa * 1.6, abs(abs(a) - uHalf))) * (1.0 - smoothstep(0.55, 0.98, r)) * 0.6 * step(0.02, r);
        float arc = (1.0 - smoothstep(0.0, ar * 1.4, abs(r - 0.62))) * inside * 0.75;
        float tick = (1.0 - smoothstep(0.0, aa, abs(fract(a / 0.1047198 + 0.5) - 0.5) * 0.1047198)) * step(0.62, r) * (1.0 - step(0.66, r)) * inside * 0.55;
        float v = (body + edge + arc + tick) * (1.0 - smoothstep(0.9, 1.0, r));
        gl_FragColor = vec4(vec3(1.0), v * uOpacity);
      }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2 * R, 2 * R), mat);
  m.rotation.x = Math.PI / 2;                           // lie flat; shader +y becomes model +Z
  m.renderOrder = 5;
  return m;
}

export class Product {
  /** @param geo geometries from loadModel() */
  constructor(geo, { stand = true } = {}) {
    this.root = new THREE.Group(); this.root.scale.setScalar(MM);
    this.swivel = new THREE.Group(); this.swivel.position.set(0, 0, A.swivelZ);
    this.body = new THREE.Group(); this.body.position.set(0, 0, -A.swivelZ);
    this.swivel.add(this.body); this.root.add(this.swivel);
    this.state = { stand: stand ? 1 : 0, explode: 0, fan: 0, card: 0, leds: { camera: 1, mic: 1, wifi: 1 }, button: 0 };

    /* ── shell: the model's own meshes, sorted into the body (turns on the swivel), the stand, and the two glass elements ── */
    this.mats = {}; this.glass = {};
    this.stand = new THREE.Group(); this.root.add(this.stand);
    this.v13 = !!geo.v13; this.lensParts = { front: [], element: [] };
    for (const part of geo.parts) {
      const mat = part.material.clone(); if (!this.v13) mat.envMapIntensity = 1.25;
      const mesh = new THREE.Mesh(part.geometry, mat); mesh.name = part.name;
      if (this.v13) {                                   // v13: stand, the new lens glass (carried on the lens layers), the rest is body
        if (part.name === 'cam10003') { this.stand.add(mesh); this.mats.stand = mat; }
        else if (mat.name === 'WebLensGlass1') this.lensParts.front.push(mesh);
        else if (mat.name === 'WebLensGlass2' || mat.name === 'WebLensGlass3') this.lensParts.element.push(mesh);
        else this.body.add(mesh);
        continue;
      }
      if (part.name === 'cam10003') { this.stand.add(mesh); this.mats.stand = mat; }
      else if (part.name === 'cam12003') { mat.depthWrite = false; mesh.renderOrder = 4; this.glass.front = mesh; }
      else if (part.name === 'cam7004') this.glass.inner = mesh;
      else this.body.add(mesh);
    }

    // soft contact shadow where the collar meets the body top
    this.contact = new THREE.Mesh(new THREE.CircleGeometry(15, 48), new THREE.MeshBasicMaterial({
      map: canvasTexture(128, (x) => { const g = x.createRadialGradient(64, 64, 30, 64, 64, 64); g.addColorStop(0, 'rgba(0,0,0,.85)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }),
      transparent: true, depthWrite: false, toneMapped: false,
    }));
    this.contact.rotation.x = -Math.PI / 2; this.contact.position.set(0, A.bodyTop + 0.03, A.swivelZ); this.contact.renderOrder = 1;
    this.root.add(this.contact);

    this._optics();
    this._card();
    this._leds();

    this.fan = fovFan(58); this.fan.position.set(0, 0, A.lensTip + 0.4); this.fan.visible = false;
    this.body.add(this.fan);

    this._apply();
  }

  /* ── lens: real elements seated in the barrel's stepped bore ── */
  _optics() {
    const b = A.bore;
    const blackMetal = new THREE.MeshPhysicalMaterial({ color: 0x0a0a0b, metalness: 0.9, roughness: 0.38 });
    const matte = new THREE.MeshStandardMaterial({ color: 0x030303, metalness: 0, roughness: 0.9 });
    const bright = new THREE.MeshPhysicalMaterial({ color: 0x9a9ba2, metalness: 1, roughness: 0.2, envMapIntensity: 1.3 });
    const tint = (hex, o) => new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: o, depthWrite: false, toneMapped: false });
    const ring = (r, tube, mat) => new THREE.Mesh(new THREE.TorusGeometry(r, tube, 20, 128), mat);
    const annulus = (r0, r1, mat) => new THREE.Mesh(new THREE.RingGeometry(r0, r1, 128), mat);
    const layers = (this.layers = []);
    const layer = (name, z, out) => { const g = new THREE.Group(); g.position.z = z; g.userData = { name, z, out }; this.body.add(g); layers.push(g); return g; };

    // 1 — front element and 2 — the inner element: the model's own glass, each carried on a layer so the lens can be opened up
    const g1 = layer('glass', 15.4, 54), g2 = layer('element', 14.3, 41);
    if (this.v13) {
      this.lensParts.front.forEach((m) => { m.position.z = -15.4; g1.add(m); });
      this.lensParts.element.forEach((m) => { m.position.z = -14.3; g2.add(m); });
    } else {
      this.glass.front.position.z = -15.4; g1.add(this.glass.front);
      this.glass.inner.position.z = -14.3; g2.add(this.glass.inner);
    }
    this._glassBody = [];

    // 3 — the low-light filter: a thin coated plate with a warm, dichroic reflection
    const g3 = layer('filter', 12.6, 28);
    const filter = new THREE.Mesh(dome(6.5, 0.55), glassMat(640, { ior: 1.6, env: 0.55, film: 0.7 })); filter.renderOrder = 2;
    const stop = annulus(6.5, 8.2, matte); stop.position.z = -0.03;
    const body3 = new THREE.Mesh(new THREE.CircleGeometry(6.5, 96), tint(0x2a0610, 0.0)); body3.position.z = -0.04;
    g3.add(filter, stop, ring(6.55, 0.14, blackMetal), body3);
    this._filterBody = body3;

    // 4 — the sensor
    const g4 = layer('sensor', 8.5, 15.5);
    const pcb = new THREE.Mesh(new THREE.CircleGeometry(5.85, 64), new THREE.MeshStandardMaterial({ color: 0x030806, metalness: 0.3, roughness: 0.7 }));
    const chip = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 3.72), new THREE.MeshPhysicalMaterial({ color: 0x05060a, metalness: 0.7, roughness: 0.22, iridescence: 0.55, iridescenceIOR: 1.6, iridescenceThicknessRange: [300, 300], envMapIntensity: 0.9 }));
    chip.position.z = 0.25;
    const frame = new THREE.Mesh(new THREE.PlaneGeometry(7.3, 4.42), new THREE.MeshPhysicalMaterial({ color: 0x3d3016, metalness: 1, roughness: 0.5, envMapIntensity: 0.6 })); frame.position.z = 0.2;
    const pkg = new THREE.Mesh(new THREE.BoxGeometry(7.9, 5.0, 0.36), new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.55, metalness: 0.2 })); pkg.position.z = 0.0;
    g4.add(pcb, pkg, frame, chip);
  }

  _card() {
    const s = A.slot;
    const face = cardFace(); face.repeat.set(1 / 15, 1 / 11); face.offset.set(0.5, 0.5);
    const black = new THREE.MeshPhysicalMaterial({ color: 0x0c0c0d, roughness: 0.42, metalness: 0.1, map: null });
    const front = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: face, roughness: 0.4, metalness: 0.05 });
    const card = new THREE.Mesh(microSD(), [front, black]);
    const gold = new THREE.MeshPhysicalMaterial({ color: 0xb08a3c, metalness: 1, roughness: 0.32 });
    for (let i = 0; i < 8; i++) { const c = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.72, 0.04), gold); c.position.set(-5.9, -4.4 + i * 1.08, -0.43); card.add(c); }
    // long edge along the slot (model Y), thickness along model Z, length along model X
    this.card = new THREE.Group(); this.card.add(card);   // outline already matches the slot: length X, long edge Y, thickness Z
    this.card.userData = { home: new THREE.Vector3(s.x - 8.2, s.y, s.z) };
    this.card.visible = false;
    this.body.add(this.card);
    this._cardMesh = card;
  }

  _leds() {
    const L = (this.ledPos = this.v13 ? LEDS_V13 : A.leds); this.leds = {};
    const mk = (name, x, rgb, hex) => {
      const g = new THREE.Group(); g.position.set(x, L.y, L.z - 0.05); g.rotation.y = Math.PI;
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24), new THREE.MeshBasicMaterial({ color: hex, toneMapped: false, transparent: true }));
      const halo = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshBasicMaterial({ map: glowTex(rgb), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      halo.position.z = 0.02; halo.renderOrder = 6;
      g.add(dot, halo); this.body.add(g); this.leds[name] = { g, dot, halo, v: 1 };
    };
    mk('camera', L.camera, '255,69,58', 0xff453a);
    mk('mic', L.mic, '255,255,255', 0xffffff);
    mk('wifi', L.wifi, '255,255,255', 0xffffff);
  }

  /* ── state setters (all 0..1 unless noted) ── */
  setStand(v) { this.state.stand = v; this._apply(); }
  setExplode(v) { this.state.explode = v; this._apply(); }
  setFan(v, opacity = v > 0 ? 1 : 0) { this.state.fan = v; this.state.fanOpacity = opacity; this._apply(); }
  setCard(v) { this.state.card = v; this._apply(); }
  setSwivel(rad) { this.swivel.rotation.y = rad; }
  setLed(name, v) { this.state.leds[name] = v; this._apply(); }

  _apply() {
    const s = this.state;
    // stand: lowers into place and fades up
    const sv = s.stand; this.stand.visible = sv > 0.002; this.contact.visible = sv > 0.002;
    this.stand.position.y = (1 - sv) * (1 - sv) * 16;
    const m = this.mats.stand; m.transparent = sv < 0.999; m.opacity = clamp(sv * 1.4); m.depthWrite = sv > 0.5;
    this.contact.material.opacity = sv * 0.9;

    // lens layers
    const e = s.explode;
    this.layers.forEach((g, i) => {
      const k = clamp(e * 1.25 - (this.layers.length - 1 - i) * 0.06);     // front element leads
      const ee = k * k * (3 - 2 * k);
      g.position.z = g.userData.z + ee * g.userData.out;
    });
    this.layers[2].visible = this.layers[3].visible = e > 0.02;                 // the filter and sensor are only drawn once the lens is opened
    this._filterBody.material.opacity = 0.42 * e;

    // field of view
    this.fan.visible = (s.fanOpacity ?? 0) > 0.002;
    this.fan.material.uniforms.uHalf.value = (s.fan * 78 * Math.PI) / 180;
    this.fan.material.uniforms.uOpacity.value = s.fanOpacity ?? 0;

    // microSD: slide out of the slot, then turn its face to you
    const c = s.card; this.card.visible = c > 0.002;
    const slide = clamp(c / 0.6), turn = clamp((c - 0.5) / 0.5);
    const es = 1 - Math.pow(1 - slide, 3), et = turn * turn * (3 - 2 * turn);
    const home = this.card.userData.home;
    this.card.position.set(home.x + es * 30 + et * 5, home.y + et * 2, home.z + et * 9);
    this.card.rotation.set(0, lerp(0, 1.02, et), lerp(0, 0.1, et));

    // LEDs
    for (const k in this.leds) { const l = this.leds[k]; const v = s.leds[k]; l.dot.material.opacity = 0.12 + 0.88 * v; l.halo.material.opacity = v * 0.85; }
  }

  /** blink the recording LED; call every frame */
  update(t) {
    const rec = this.leds.camera; const on = this.state.leds.camera;
    const pulse = 0.72 + 0.28 * Math.sin(t * 3.1);
    rec.halo.material.opacity = on * 0.85 * pulse;
  }

  /** world position of a named anchor (for HTML labels) */
  anchor(name, out = new THREE.Vector3()) {
    const s = A.slot, L = this.ledPos;
    switch (name) {
      case 'glass': return this.layers[0].getWorldPosition(out);
      case 'element': return this.layers[1].getWorldPosition(out);
      case 'filter': return this.layers[2].getWorldPosition(out);
      case 'sensor': return this.layers[3].getWorldPosition(out);
      case 'fan': return this.body.localToWorld(out.set(0, 0, A.lensTip + 0.4 + 58 * 0.62));
      case 'card': return this._cardMesh.getWorldPosition(out);
      case 'slot': return this.body.localToWorld(out.set(s.x, s.y, s.z));
      case 'button': return this.body.localToWorld(out.set(A.button.x, A.button.y, A.button.z));
      case 'ledCamera': return this.body.localToWorld(out.set(L.camera, L.y, L.z));
      case 'ledMic': return this.body.localToWorld(out.set(L.mic, L.y, L.z));
      case 'ledWifi': return this.body.localToWorld(out.set(L.wifi, L.y, L.z));
      case 'collar': return this.root.localToWorld(out.set(0, A.bodyTop + 4, A.swivelZ));
      case 'lens': return this.body.localToWorld(out.set(0, 0, A.lensTip));
      case 'front': return this.body.localToWorld(out.set(0, 0, A.lensTip + 34));
      case 'back': return this.body.localToWorld(out.set(0, 0, -A.body.d / 2 - 30));
      default: return this.root.getWorldPosition(out);
    }
  }
}
