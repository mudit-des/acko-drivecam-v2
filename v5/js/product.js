import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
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
  lensTip: 14.11,
  bore: { r: 9.9, front: 14.01, floor: 9.74, innerR: 6, innerFloor: 6.76 },
  barrelR: 16,
  swivelZ: -1.99,
  slot: { x: 30.79, y: -6.08, z: -2.12, h: 12.1, w: 2.3 },
  button: { x: 30.79, y: 12.4, z: -2.6, r: 5.4 },
  leds: { z: -9.68, y: -16.0, camera: 5.96, mic: 0, wifi: -5.96 },
  body: { w: 61.58, h: 50, d: 19.37 },
  bodyTop: 25, standTop: 53.15,
};

let modelPromise = null;
export function loadModel() {
  modelPromise ??= new GLTFLoader().loadAsync(MODEL_URL).then((gltf) => {
    const geo = {};
    gltf.scene.traverse((o) => { if (o.isMesh) geo[o.name] = o.geometry; });
    return geo;
  });
  return modelPromise;
}

/* Baked AO lives in the vertex colour. Three only multiplies albedo by it, which does
   almost nothing on a black object — so occlude the *whole* shaded result (specular
   included), and add a fine procedural grain to the roughness so matte plastic doesn't
   look like perfect CG in close-ups. */
function occluded(mat, { ao = 1, grain = 0, contact = 0 } = {}) {
  mat.vertexColors = true;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAo = { value: ao };
    shader.uniforms.uGrain = { value: grain };
    shader.uniforms.uContact = { value: contact };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj; uniform float uAo; uniform float uGrain; uniform float uContact;
        float h31(vec3 p){ p = fract(p * 0.3183099 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float vnoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        { float fade = clamp(1.3 - length(fwidth(vObj)) * 5.0, 0.0, 1.0);
          roughnessFactor = clamp(roughnessFactor + (vnoise(vObj * 5.0) - 0.5) * uGrain * fade, 0.04, 1.0); }`)
      .replace('#include <opaque_fragment>', `
        #ifdef USE_COLOR
          float occ = smoothstep(0.0, 1.0, vColor.r);
          // contact shadow where the lens barrel meets the front face (kept analytic so it is perfectly round)
          occ *= mix(1.0, mix(0.42, 1.0, smoothstep(17.4, 24.5, length(vObj.xy))), uContact * step(9.4, vObj.z));
          outgoingLight *= mix(1.0, occ, uAo);
        #endif
        #include <opaque_fragment>`);
  };
  return mat;
}

/* glass that only adds its reflections on top of what is behind it */
const glassMat = (thickness, { ior = 1.6, env = 1.0, strength = 1, film = 0.75 } = {}) => new THREE.MeshPhysicalMaterial({
  color: 0x000000, metalness: 0, roughness: 0.03, ior,
  iridescence: film, iridescenceIOR: 1.38, iridescenceThicknessRange: [thickness, thickness],
  specularIntensity: strength, envMapIntensity: env,
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
});

/* The lens barrel is a pure surface of revolution, and the CAD export tessellates it
   coarsely (straight facets show in the close-up). Rebuild it from its measured
   profile as a lathe so every ring is perfectly round at any zoom.
   Each point: [radius, z, occlusion]  (mm; z along the lens axis) */
const BARREL = [
  [18.1, 9.66, 0.55], [17.7, 9.73, 0.62], [17.3, 9.87, 0.7], [17.0, 10.08, 0.78], [16.6, 10.37, 0.85], [16.4, 10.64, 0.9], [16.2, 11.0, 0.94], [16.1, 11.5, 0.97],
  [16.0, 12.6, 1], [16.0, 13.62, 1], [15.93, 13.8, 1], [15.82, 13.93, 1], [15.66, 14.04, 1], [15.48, 14.1, 1], [15.3, 14.11, 1],
  [14.36, 14.11, 0.96], [14.3, 14.09, 0.8], [14.17, 13.82, 0.35], [14.04, 14.09, 0.8], [13.98, 14.11, 0.96],      // fine seam between the two rings
  [12.9, 14.11, 0.98], [12.8, 14.05, 0.96], [12.7, 13.97, 0.94], [12.58, 13.92, 0.92], [12.45, 13.91, 0.9],
  [11.78, 13.91, 0.86], [11.4, 13.81, 0.8], [11.0, 13.71, 0.74], [10.6, 13.61, 0.68], [10.2, 13.51, 0.62], [9.91, 13.43, 0.56],
  [9.9, 13.2, 0.5], [9.9, 12.0, 0.36], [9.9, 10.9, 0.26], [9.9, 9.76, 0.18],
  [9.86, 9.74, 0.17], [8.0, 9.74, 0.16], [6.04, 9.74, 0.14], [6.0, 9.7, 0.12], [6.0, 8.2, 0.08], [6.0, 6.78, 0.05], [5.96, 6.76, 0.05], [0.01, 6.76, 0.05],
];
function barrel(seg = 220) {
  const g = new THREE.LatheGeometry(BARREL.map(([r, z]) => new THREE.Vector2(r, z)), seg);
  g.rotateX(Math.PI / 2);                               // lathe axis Y → lens axis Z
  const n = BARREL.length, col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i <= seg; i++) for (let j = 0; j < n; j++) { const k = (i * n + j) * 3; col[k] = col[k + 1] = col[k + 2] = BARREL[j][2]; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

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

    /* ── shell ── */
    this.mats = {
      body: occluded(new THREE.MeshPhysicalMaterial({ color: 0x3a3a40, metalness: 0.0, roughness: 0.46, sheen: 0.9, sheenRoughness: 0.4, sheenColor: new THREE.Color(0x6b6b76), envMapIntensity: 1.25 }), { grain: 0.2, contact: 1 }),
      barrel: occluded(new THREE.MeshPhysicalMaterial({ color: 0x3a3a40, metalness: 0.0, roughness: 0.46, sheen: 0.9, sheenRoughness: 0.4, sheenColor: new THREE.Color(0x6b6b76), envMapIntensity: 1.25 }), { grain: 0.2 }),   // same finish as the body
      stand: occluded(new THREE.MeshPhysicalMaterial({ color: 0x36363c, metalness: 0.05, roughness: 0.44, sheen: 0.8, sheenRoughness: 0.42, sheenColor: new THREE.Color(0x66666f), envMapIntensity: 1.25 }), { grain: 0.2 }),
    };
    this.body.add(new THREE.Mesh(geo.body, this.mats.body));
    this.body.add(new THREE.Mesh(barrel(), this.mats.barrel));
    this.stand = new THREE.Group(); this.stand.add(new THREE.Mesh(geo.stand, this.mats.stand));
    this.root.add(this.stand);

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

    // 1 — front element: a bulging wide-angle glass
    const g1 = layer('glass', 12.75, 54);
    const front = new THREE.Mesh(dome(9.72, 2.9), glassMat(330, { ior: 1.62, env: 0.95, film: 0.6 })); front.renderOrder = 4;
    g1.add(front, ring(9.74, 0.2, blackMetal));
    const body1 = new THREE.Mesh(new THREE.CircleGeometry(9.7, 96), tint(0x0c1418, 0.0)); body1.position.z = -0.05; g1.add(body1);
    this._glassBody = [body1];

    // 2 — baffle + second element
    const g2 = layer('element', 11.0, 41);
    const second = new THREE.Mesh(dome(7.5, 1.5), glassMat(430, { ior: 1.6, env: 0.6, film: 0.45 })); second.renderOrder = 3;
    const baffle = annulus(7.55, 9.86, matte); baffle.position.z = -0.02;
    const body2 = new THREE.Mesh(new THREE.CircleGeometry(7.5, 96), tint(0x0c1418, 0.0)); body2.position.z = -0.05;
    g2.add(second, baffle, ring(7.6, 0.16, bright), body2);
    this._glassBody.push(body2);

    // 3 — the low-light filter: a thin coated plate with a warm, dichroic reflection
    const g3 = layer('filter', 9.95, 28);
    const filter = new THREE.Mesh(dome(6.5, 0.55), glassMat(640, { ior: 1.6, env: 0.55, film: 0.7 })); filter.renderOrder = 2;
    const stop = annulus(6.5, 9.86, matte); stop.position.z = -0.03;
    const body3 = new THREE.Mesh(new THREE.CircleGeometry(6.5, 96), tint(0x2a0610, 0.0)); body3.position.z = -0.04;
    g3.add(filter, stop, ring(6.55, 0.14, blackMetal), body3);
    this._filterBody = body3;

    // the deep parts sit in shadow; the shade clears when the lens is opened up
    this._shade = new THREE.Mesh(new THREE.CircleGeometry(6.1, 64), tint(0x000000, 0.6)); this._shade.position.z = 9.72; this._shade.renderOrder = 1; this.body.add(this._shade);

    // 4 — the sensor
    const g4 = layer('sensor', 7.0, 15.5);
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
    const L = A.leds; this.leds = {};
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
    this._glassBody.forEach((b) => { b.material.opacity = 0.2 * e; });
    this._filterBody.material.opacity = 0.42 * e;
    this._shade.material.opacity = 0.6 * (1 - clamp(e * 3));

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
    const s = A.slot, L = A.leds;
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
