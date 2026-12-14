import * as THREE from 'three';
import { Stage, damp, clamp, lerp, map, reduced, haze } from './scene.js';
import { loadModel, loadModelV13, Product, MM, A } from './product.js';
import { macroState, heroState, zoomState, foldState, irisState, ease, bezier } from './main.js';

const settle = bezier(0.16, 1, 0.3, 1);          // long, soft landing
const inOut = ease.inOutCubic;
const TAU = Math.PI * 2;

/** a value that tweens to a target with its own duration, delay and curve */
class Tween {
  constructor(v = 0) { this.v = v; this.from = v; this.to = v; this.k = 1; this.dur = 1; this.delay = 0; this.curve = inOut; }
  go(to, { dur = 0.9, delay = 0, curve = inOut } = {}) { if (reduced) { this.v = this.to = to; this.k = 1; return this; } this.from = this.v; this.to = to; this.k = 0; this.dur = dur; this.delay = delay; this.curve = curve; return this; }
  step(dt) { if (this.k >= 1) return this.v; if (this.delay > 0) { this.delay -= dt; return this.v; } this.k = Math.min(1, this.k + dt / this.dur); this.v = lerp(this.from, this.to, this.curve(this.k)); return this.v; }
}

/** the lens opening, as a circle on screen: the hero is masked to it, so the next scene is seen through the lens */
const irisOf = (stage, k) => {
  const host = stage.canvas.closest('.hero-sticky, .hero2'); if (!host) return () => {};
  return (r) => { const on = r > 0.5; host.classList.toggle('iris', on); if (on) host.style.setProperty('--ir', r.toFixed(1)); };
};

const geo = await loadModel();
document.documentElement.classList.add('model-ready');

const HERO = document.documentElement.dataset.hero;

/* the lighting of the hero's settled frame . The closer look uses the same values, so the camera is lit the same in both. */
const HERO_SET_SIZE = 1.03;   // the settled model's size in the hero (ANGLE_DEFAULT.setS / 100)
const HERO_LIGHT = { turn: 25, keyPower: 16.9, keySpread: 13, keyAround: -28, keyHigh: 24, backRim: 300, sideRim: 300, bodyTone: 8, shine: 122, fill: 50, exposure: 81, rightLight: 400, rightAround: -60, rightHigh: 8 };   // lights: key strength, cone (deg), direction round / up (deg); rims (%); body colour and reflections (%); turn: the settled view's angle round the camera (deg), keep equal to ANGLE_DEFAULT.turn

/* ═══════════ FIRST FOLD, v2 (Default) — the v13 camera (drive-camera-v13.glb) rises out of the dark, lens-up into the
   light, turns to you and settles on its reference view (studio lighting from v13: AgX, studio environment and lights;
   22° lens, 12 units away, 32° to the right, 7° above). Then scrolling pushes through its lens onto Highlights. ═══════════ */
if (HERO === 'v2') {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { DRACOLoader } = await import('three/addons/loaders/DRACOLoader.js');
  const { createStudioEnvironment, addStudioLights, finishGlass } = await import('./studio.js');
  const SIZE = 3, DIST = 12, LIFT = 0.1;
  // the settled camera angle (degrees). turn: round the camera (+ shows its right side); tilt: the shot's roll (- the shelf edge rises
  // to the right, as in the reference); pitch: + looks down from above, - looks up from below. 
  const ANGLE_DEFAULT = {
    ...HERO_LIGHT,   // the lights (shared with the closer look); the values below come after, so they win
    turn: 25, tilt: 0, pitch: 4, size: 112, frame: -37,                                // camera: angle (deg), size (%), where it sits in the frame (% of height). pitch +: the eye is above the floor, so it can see the reflection
    edgeFwd: -231, edgeUp: 13, edgeAngle: 1, edgeGlow: 135, faceLight: 105, bgGlow: 60,     // floor: where its far edge meets the backdrop (% of camera depth from the front), raise (% of height), extra angle (deg); brightness of horizon, floor, backdrop (%)
    reflect: 92, reflectFade: 22, reflectBlur: 100, lean: 14.5, tipBack: 11.5, mount: 0, shiftX: 0,
    introY: 5.8, introTilt: -55.2, introTurn: 17.8, introSize: 125, beamPower: 250, introBg: 0,
    autoCentre: 1, introX: 3.6, introZ: 1.03, introRoll: -7.1, setX: -0.01, setY: -0.1, setZ: -0.01, setRx: -7.4, setRy: 5.2, setRz: 1.6, setS: 103,   // the gizmo: the model's position (units), rotation (deg) and size (%) on the first and the settled frame   // first frame: start height (% of screen, + higher), lens-up tilt and turn (deg), size (%), light beam (%), blue backdrop showing (%)
                                           // lean: the body tips onto its bottom-right corner (deg); mount: 1 shows the windshield mount
                                                             // the mirror reflection in the floor: strength (%), how far it runs before fading out (% of camera height)
  };
  const ANGLE = { ...ANGLE_DEFAULT };
  const rad = THREE.MathUtils.degToRad;
  // settled: a product shot at eye level with the surface (the lens at the height of the camera's base, looking level, so verticals stay
  // straight and the base sits on the horizon line); the frame is shifted so that line sits low, as in the reference
  const DROP_PORTRAIT = -0.14, LIFT_PORTRAIT = 0.06, SHRINK = 1.22;   // phones: the camera is lifted toward the middle (first frame) and sits just below it (settled), so there is no empty gap above it
  const shrink = () => SHRINK * 100 / ANGLE.size, drop = (portrait) => portrait ? DROP_PORTRAIT * ANGLE.frame / -27 : ANGLE.frame / 100;   // SHRINK: the settled camera sits a little further away (smaller), as in the reference
  const stage = new Stage(document.getElementById('hero-canvas-v2'), { fov: 25.5, distance: DIST, portraitFit: 0.62 })   /* 25.5°: the lens of the reference shot (solved from its corners) */;
  const r = stage.renderer;
  r.toneMapping = THREE.AgXToneMapping; r.toneMappingExposure = 1.0; r.outputColorSpace = THREE.SRGBColorSpace;
  Object.values(stage.lights).forEach((l) => stage.scene.remove(l));
  stage.scene.environment = createStudioEnvironment(r); stage.scene.environmentIntensity = 1;
  // key light from the front: soft and low, a gentle wash on the face with no hot spot
  const key = addStudioLights(stage.scene, { intensity: 2.6, position: [-3, 4, 9], target: [-0.5, 0.5, 0], angle: 0.3, penumbra: 1 });
  const setKey = () => {   // the key from the lamp's direction (round the camera, and up), at the same distance as before
    const R = 9.77, a = THREE.MathUtils.degToRad(ANGLE.keyAround), h = THREE.MathUtils.degToRad(ANGLE.keyHigh);
    key.position.set(R * Math.cos(h) * Math.sin(a), R * Math.sin(h), R * Math.cos(h) * Math.cos(a));
    key.intensity = ANGLE.keyPower; key.angle = THREE.MathUtils.degToRad(ANGLE.keySpread);
  };
  const fillLight = new THREE.DirectionalLight(0xeef1f8, 0); fillLight.position.set(4, 2.5, 10); stage.scene.add(fillLight);
  const rightLight = new THREE.DirectionalLight(0xf2f5fb, 0); stage.scene.add(rightLight);
  const setRight = () => { const a = rad(ANGLE.rightAround), h = rad(ANGLE.rightHigh); rightLight.position.set(10 * Math.cos(h) * Math.cos(a), 10 * Math.sin(h), 10 * Math.cos(h) * Math.sin(a)); };   // around: 0 = straight from the right, + towards the front
  setRight();
  const setFill = () => { fillLight.intensity = ANGLE.fill / 100; r.toneMappingExposure = ANGLE.exposure / 100; };
  setKey(); setFill();
  // the reference's edge light, as if thrown by the glow on the backdrop: it wraps the camera from behind,
  // lighting its outline (top edge, both side edges); the two low ones graze the side faces
  const rims = [[-5, 2.5, -6, 3.2], [5.5, 1.5, -5, 2.0], [0, 7, -3, 1.6], [-7, 0.2, -2.2, 5.5], [7, 0.2, -2.2, 4.5]].map(([x, y, z, k]) => { const l = new THREE.DirectionalLight(0xf4f5fa, 0); l.position.set(x, y, z); l.userData.k = k; stage.scene.add(l); return l; });
  stage.camera.near = 0.01; stage.camera.far = 100; stage.camera.updateProjectionMatrix();
  const draco = new DRACOLoader().setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync(new URL('../assets/model/drive-camera-v13.glb', import.meta.url).href);
  const model = gltf.scene;
  const box = new THREE.Box3().setFromObject(model), k = SIZE / box.getSize(new THREE.Vector3()).y;
  model.scale.setScalar(k); model.position.copy(box.getCenter(new THREE.Vector3()).multiplyScalar(-k));
  model.updateMatrixWorld(true);

  // the lens, measured from the model at rest: centre, front of the glass, outer barrel, and the opening behind the glass
  const part = (name) => { const b = new THREE.Box3(); model.traverse((o) => { if (o.isMesh && [].concat(o.material).some((m) => m.name === name)) b.expandByObject(o); }); return b; };
  const glass = part('WebLensGlass1'), ring = part('LensRing'), shade = part('WebLensShade'), sz = new THREE.Vector3();
  const LENS = {
    x: (glass.min.x + glass.max.x) / 2, y: (glass.min.y + glass.max.y) / 2, front: glass.max.z,
    barrelR: (ring.isEmpty() ? glass : ring).getSize(sz).x / 2, bore: shade.getSize(sz).x / 2 * 0.97, boreZ: shade.max.z,
  };
  // the base of the camera at rest: where it lands on screen places the surface it settles on (the studio set in index.html)
  const rest = new THREE.Box3().setFromObject(model);
  const base = [0, 1, 2, 3].map((i) => new THREE.Vector3(i & 1 ? rest.max.x : rest.min.x, rest.min.y, i & 2 ? rest.max.z : rest.min.z));
  const EYE = rest.min.y;
  const MOUNT = 'cam10003';   // the windshield mount (everything above the body)
  const tip = new THREE.Group(); tip.add(model);
  const bodyBox = new THREE.Box3(); model.traverse((o) => { if (o.isMesh && o.name !== MOUNT) bodyBox.expandByObject(o); });
  const bodyC = bodyBox.getCenter(new THREE.Vector3()); model.position.sub(bodyC);
  const leanBox = new THREE.Box3();
  const applyLean = () => {
    const parent = tip.parent; parent?.remove(tip);   // measured on its own, so the box is in the tip's parent space
    model.traverse((o) => { if (o.name === MOUNT) o.visible = !!ANGLE.mount; });
    tip.rotation.set(-rad(ANGLE.tipBack), 0, -rad(ANGLE.lean)); tip.position.copy(bodyC); tip.updateMatrixWorld(true);
    leanBox.makeEmpty(); model.traverse((o) => { if (o.isMesh && o.visible) leanBox.expandByObject(o); });
    tip.position.y += EYE - leanBox.min.y; tip.updateMatrixWorld(true);
    parent?.add(tip);
  };
  applyLean();
  const foot = new THREE.Vector3(), footAt = () => foot.set((rest.min.x + rest.max.x) / 2, rest.min.y + (rest.max.y - rest.min.y) * ANGLE.edgeUp / 100, rest.max.z + (rest.max.z - rest.min.z) * ANGLE.edgeFwd / 100);   // the shelf's front edge, just in front of the base: seen from below, it hides the bottom of the camera
  // the glint: the top-left front corner of the housing catches the key light as a small star, as in the reference
  const hb = new THREE.Box3(); model.traverse((o) => { if (o.isMesh && o.name !== 'cam10003') hb.expandByObject(o); });
  const hs = hb.getSize(new THREE.Vector3()), corner = new THREE.Vector3(hb.min.x + hs.x * 0.065, hb.max.y - hs.y * 0.02, hb.max.z - hs.z * 0.05);
  const ref = new THREE.PerspectiveCamera(), pt = new THREE.Vector3(), setEl = stage.canvas.closest('.hero-sticky').querySelector('.set'), shown = { y: -1, x: -1, w: -1 };
  const placeSet = (rise = 0) => {   // rise: how far below its resting place the camera still is: the platform comes up with it
    if (!setEl || !stage.w) return;
    const d = stage.fitDistance * shrink(), portrait = stage.camera.aspect < 0.8; footAt();
    ref.copy(stage.camera); ref.clearViewOffset();
    const YAW = rad(ANGLE.turn); ref.position.set(d * Math.sin(YAW), EYE + d * Math.tan(rad(ANGLE.pitch)), d * Math.cos(YAW)); ref.lookAt(0, EYE, 0); ref.rotateZ(rad(ANGLE.tilt));
    ref.setViewOffset(stage.w, stage.h, 0, stage.h * drop(portrait), stage.w, stage.h);
    ref.updateProjectionMatrix(); ref.updateMatrixWorld(true);
    let y = -1e9, x0 = 1e9, x1 = -1e9;
    for (const c of base) { pt.copy(c).project(ref); const sx = (pt.x * 0.5 + 0.5) * stage.w, sy = (-pt.y * 0.5 + 0.5) * stage.h; y = Math.max(y, sy); x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); }
    const scr = (v) => [(v.x * 0.5 + 0.5) * stage.w, (-v.y * 0.5 + 0.5) * stage.h];
    pt.copy(foot); pt.y += rise; pt.project(ref); const [fx, fy] = scr(pt);
    pt.copy(foot).setX(foot.x - 3); pt.y += rise; pt.project(ref); const [ax, ay] = scr(pt);
    pt.copy(foot).setX(foot.x + 3); pt.y += rise; pt.project(ref); const [bx, by] = scr(pt);
    const tilt = Math.atan2(by - ay, bx - ax) + rad(ANGLE.edgeAngle);                   // the shelf edge on screen (a straight line through the foot)
    pt.copy(corner); pt.y += rise; pt.project(ref); const [gx, gy] = scr(pt);
    const ly = Math.round(fy + 2), lx = Math.round(fx), lw = Math.round((x1 - x0) * 1.35), lt = +(tilt * 180 / Math.PI).toFixed(2);
    if (ly !== shown.y || lx !== shown.x || lw !== shown.w || lt !== shown.t) {
      Object.assign(shown, { y: ly, x: lx, w: lw, t: lt });
      setEl.style.setProperty('--ledge', ly + 'px'); setEl.style.setProperty('--lx', lx + 'px'); setEl.style.setProperty('--lw', lw + 'px'); setEl.style.setProperty('--tilt', lt + 'deg');
    }
    setEl.style.setProperty('--gx', Math.round(gx) + 'px'); setEl.style.setProperty('--gy', Math.round(gy) + 'px');
  };
  finishGlass(model, r);
  const setLooks = () => { if (!setEl) return; setEl.style.setProperty('--edge-glow', ANGLE.edgeGlow / 100); setEl.style.setProperty('--face-light', ANGLE.faceLight / 100); setEl.style.setProperty('--bg-glow', ANGLE.bgGlow / 100); document.documentElement.style.setProperty('--bg-glow', ANGLE.bgGlow / 100); setEl.parentElement.style.setProperty('--beam-k', ANGLE.beamPower / 100); setEl.parentElement.style.setProperty('--intro-bg', ANGLE.introBg / 100); };
  setLooks();
  // a darker body: less ambient reflection off the housing, so the key and the edge lights read as the highlights
  const BODY = ['Material.001', 'CAM.002', 'CAM.003'], bodyMats = new Set();
  model.traverse((o) => { if (o.isMesh) [].concat(o.material).forEach((m) => { if (BODY.includes(m.name)) bodyMats.add(m); }); });
  bodyMats.forEach((m) => { m.userData.env = m.envMapIntensity ?? 1; m.userData.col = m.color.clone(); });
  const darken = (a) => bodyMats.forEach((m) => { m.envMapIntensity = m.userData.env * lerp(1, ANGLE.shine / 100, a); m.color.copy(m.userData.col).multiplyScalar(lerp(1, ANGLE.bodyTone / 100, a)); });

  const pivot = new THREE.Group(); pivot.add(tip); stage.scene.add(pivot);
  const dust = haze(reduced ? 0 : 280); dust.scale.setScalar(SIZE / 1.4); stage.scene.add(dust);

  // the glossy floor: a true mirror of the scene (Reflector), drawn over the CSS floor. It is strongest where the camera touches
  // the floor and fades out with distance from the base, as in the reference product shot
  const { Reflector } = await import('three/addons/objects/Reflector.js');
  const FloorShader = {
    name: 'FloorReflection',
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
      uC: { value: new THREE.Vector2((rest.min.x + rest.max.x) / 2, (rest.min.z + rest.max.z) / 2) },
      uH: { value: new THREE.Vector2((rest.max.x - rest.min.x) / 2, (rest.max.z - rest.min.z) / 2) },
      uFade: { value: 1 }, uStrength: { value: 0 }, uBlur: { value: 0 } },
    vertexShader: /* glsl */`
      uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main() { vUv = textureMatrix * vec4(position, 1.0); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tDiffuse; uniform vec2 uC, uH; uniform float uFade, uStrength, uBlur; varying vec4 vUv; varying vec3 vW;
      #include <logdepthbuf_pars_fragment>
      void main() {
        #include <logdepthbuf_fragment>
        // how deep below the floor the reflected point is: the floor distance from the camera's footprint times the slope of the view ray
        float d = length(max(abs(vW.xz - uC) - uH, 0.0));
        float h = d * max(cameraPosition.y - vW.y, 0.0) / max(length(cameraPosition.xz - vW.xz), 0.001);
        float k = 1.0 - smoothstep(0.0, uFade, h); k *= k;
        vec2 uv = vUv.xy / vUv.w;
        // vertical blur, as in the reference: a soft smear straight down the reflection, sharpest at the camera's base and longer as it fades
        float rv = uBlur * (0.004 + 0.09 * clamp(h / uFade, 0.0, 1.0));   // vertical only, so edges streak straight down
        vec4 c = vec4(0.0); float wsum = 0.0;
        for (int i = -12; i <= 12; i++) { float t = float(i) / 12.0, w = exp(-1.5 * t * t);
          c += texture2D(tDiffuse, uv + vec2(0.0, t * rv)) * w; wsum += w; }
        c /= wsum;
        gl_FragColor = vec4(c.rgb, c.a * k * uStrength);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  };
  const mirror = new Reflector(new THREE.PlaneGeometry(80, 80), { clipBias: 0.002, shader: FloorShader, textureWidth: 1024, textureHeight: 1024 });
  mirror.rotation.x = -Math.PI / 2; mirror.material.transparent = true; mirror.material.depthWrite = false; mirror.renderOrder = -1;
  stage.scene.add(mirror);
  const sizeMirror = () => { const v = r.getDrawingBufferSize(new THREE.Vector2()); mirror.getRenderTarget().setSize(Math.max(2, v.x), Math.max(2, v.y)); };
  sizeMirror(); addEventListener('resize', sizeMirror);
  const cur = { s: -3, m: 0 }, zz = { v: null }, iris = irisOf(stage);
  const qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), qW = new THREE.Quaternion(), qI = new THREE.Quaternion(), eu = new THREE.Euler();
  const ndc = new THREE.Vector3(), corners = [];   // the model's outline points, to keep it centred left to right
  tip.traverse((o) => { if (!o.isMesh || !o.geometry) return; o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox;
    for (let i = 0; i < 8; i++) corners.push([o, new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z)]); });
  const centreX = () => { let lo = Infinity, hi = -Infinity;   // where the model's middle is on screen, in NDC (-1..1)
    for (const [o, v] of corners) { if (!o.visible) continue; ndc.copy(v).applyMatrix4(o.matrixWorld).project(stage.camera); if (ndc.z > 1) continue; lo = Math.min(lo, ndc.x); hi = Math.max(hi, ndc.x); }
    return isFinite(lo) ? (lo + hi) / 2 : 0; };
  // the join with Highlights: while it scrolls in, its night video sits lower (--hx-in: 0 as it enters, 1 when it reaches the top), so
  // the floor runs on into it; it is in place by the time the section pins, so the video's own framing is untouched
  { const hx = document.getElementById('highlights');
    const hxIn = () => { if (!hx) return; const t = hx.getBoundingClientRect().top; hx.style.setProperty('--hx-in', clamp(1 - t / innerHeight).toFixed(4)); };
    addEventListener('scroll', hxIn, { passive: true }); addEventListener('resize', hxIn); hxIn(); }
  const look = new THREE.Vector3();
  let first = true;

  stage.onTick = (t, dt) => {
    const p = heroState.p, hh = stage.halfH(stage.fitDistance);
    // first load: the light, then the words, then the camera rises from below (from 1.3 s, over 2.6 s)
    const load = reduced ? 1 : settle(clamp((performance.now() - heroState.loadedAt - 1300) / 2600));
    const startY = -hh - 1.1 - (1 - load) * 1.7 + 2 * hh * ANGLE.introY / 100;
    const target = { s: startY, m: inOut(map(p, 0.03, 0.88)) };
    if (first) { Object.assign(cur, target); first = false; }
    for (const key in cur) cur[key] = damp(cur[key], target[key], 9, dt);
    const mPos = cur.m, mRot = cur.m;
    stage.canvas.closest('.hero-sticky, .hero')?.style.setProperty('--m', mRot.toFixed(4));   // the headline moves with the camera

    // then the push: face the lens, move in, and go through the opening (the page goes black as it fills the screen)
    const zp = reduced ? 0 : zoomState.p, k1 = inOut(map(zp, 0, 0.55)), k2 = inOut(map(zp, 0.55, 0.96)), calm = 1 - k1;
    const tan = Math.tan((stage.camera.fov * Math.PI) / 360), fill = clamp(stage.camera.aspect, 0.72, 1);
    const closeD = LENS.barrelR / (0.9 * tan * fill);
    const flyD = LENS.bore / (tan * Math.hypot(stage.camera.aspect, 1) * 1.1);
    const d = stage.fitDistance * lerp(1, shrink(), mRot);
    const dist = lerp(lerp(d, LENS.front + closeD * (1 - 0.1 * k1), k1), LENS.boreZ + flyD, k2);   // distance from the model's centre plane, along the lens axis once facing it
    zz.v = zz.v == null || k1 === 0 ? dist : damp(zz.v, dist, 9, dt);   // the settle is already smoothed; only the push is damped here

    const idle = reduced ? 0 : 1 - mRot, baseY = lerp(lerp(cur.s, 0, mPos), 0, k1);
    pivot.scale.setScalar(lerp(lerp(ANGLE.introSize / 100, ANGLE.setS / 100, mRot), 1, k1));
    pivot.position.set(lerp(ANGLE.introX, ANGLE.setX, mRot) * calm, baseY + ANGLE.setY * mRot * calm + Math.sin(t * 0.8) * 0.035 * idle * calm, lerp(ANGLE.introZ, ANGLE.setZ, mRot) * calm);
    qA.setFromEuler(eu.set(rad(ANGLE.introTilt), rad(ANGLE.introTurn), rad(ANGLE.introRoll)));
    qB.setFromEuler(eu.set(rad(ANGLE.setRx), rad(ANGLE.setRy), rad(ANGLE.setRz)));
    pivot.quaternion.slerpQuaternions(qA, qB, mRot).slerp(qI, k1);   // the shortest, even turn from the first pose to the settled one
    pivot.quaternion.premultiply(qW.setFromEuler(eu.set(Math.sin(t * 0.55) * 0.01 * idle * calm, Math.sin(t * 0.4) * 0.028 * idle * calm, 0)));

    // the camera orbits to its reference view; during the push it swings round to face the lens and aims at its centre
    const yaw = lerp(lerp(0, rad(ANGLE.turn), mRot), 0, k1), eye = lerp(lerp(0, EYE, mRot), LENS.y, k1);
    look.set(LENS.x * k1, eye, 0);
    stage.camera.position.set(look.x + zz.v * Math.sin(yaw), eye, zz.v * Math.cos(yaw));   // level: the camera looks straight across, never down
    stage.camera.position.y += zz.v * Math.tan(rad(ANGLE.pitch)) * mRot * (1 - k1);   // pitch: raise or lower the camera, still aimed at the base
    stage.camera.lookAt(look); stage.camera.rotateZ(rad(ANGLE.tilt) * mRot * (1 - k1));
    const shift = lerp(stage.camera.aspect < 0.8 ? LIFT_PORTRAIT : LIFT, drop(stage.camera.aspect < 0.8), mRot) * (1 - k1);
    let mid = 0;   // keep the model centred left to right (both frames and the move between), fading out as the push starts
    if (stage.w) { stage.camera.clearViewOffset(); stage.camera.updateProjectionMatrix(); stage.camera.updateMatrixWorld(); pivot.updateMatrixWorld(true); const lensX = ndc.set(LENS.x - bodyC.x, LENS.y - bodyC.y, LENS.front - bodyC.z).applyMatrix4(tip.matrixWorld).project(stage.camera).x;   // first frame: the lens (the part you see) on the centre line
      mid = ANGLE.autoCentre ? lerp(lensX, centreX(), mRot) / 2 * calm : 0; }
    const shiftX = mid - ANGLE.shiftX / 100 * mRot * (1 - k1);   // across: + moves the camera right on screen
    if (stage.w && (Math.abs(shift) > 0.001 || Math.abs(shiftX) > 0.0001)) stage.camera.setViewOffset(stage.w, stage.h, stage.w * shiftX, stage.h * shift, stage.w, stage.h); else stage.camera.clearViewOffset();
    stage.camera.updateProjectionMatrix();
    iris(zp > 0.5 ? (LENS.bore / Math.max(0.05, zz.v - LENS.boreZ) / tan) * (stage.h / 2) * inOut(map(zp, 0.5, 0.58)) : 0);

    dust.userData.update?.(t); dust.material.opacity = 0.75 * load * (1 - mPos);
    rims.forEach((l, i) => { l.intensity = l.userData.k * mRot * mRot * (i < 3 ? ANGLE.backRim : ANGLE.sideRim) / 100; });
    fillLight.intensity = ANGLE.fill / 100 * mRot;
    rightLight.intensity = 3 * ANGLE.rightLight / 100 * mRot * mRot;
    darken(mRot);
    placeSet(baseY);
    // the floor rises with the camera; its reflection comes in as the camera settles
    mirror.position.y = baseY + EYE;
    mirror.material.uniforms.uStrength.value = ANGLE.reflect / 100 * mRot * mRot * calm;
    mirror.material.uniforms.uFade.value = SIZE * ANGLE.reflectFade / 100;
    mirror.material.uniforms.uBlur.value = ANGLE.reflectBlur / 100;
    mirror.visible = mRot > 0.01;
  };
}

/* ═══════════ FIRST FOLD, versions A, B, C — camera only ═══════════
   A  the wordmark:   the camera turns in front of its own name
   B  the lens:       opens on the glass, pulls back; a ring of type is fitted round the camera
   C  the spec sheet: the camera on its stand with three numbers pinned to it                      */
if (HERO === 'a' || HERO === 'b' || HERO === 'c') {
  const fold = document.querySelector(`.fold[data-fold="${HERO}"]`);
  const stage = new Stage(fold.querySelector('canvas'), { a: { fov: 24, distance: 8.4, envIntensity: 1.3, portraitFit: 0.8 }, b: { fov: 24, distance: 9.8, envIntensity: 1.35, portraitFit: 0.86 }, c: { fov: 24, distance: 7.8, envIntensity: 1.3, portraitFit: 0.9 } }[HERO]);
  const product = new Product(geo, { stand: HERO === 'c' });
  const pivot = new THREE.Group(); pivot.add(product.root); stage.scene.add(pivot);
  const aim = { x: 0, y: 0 }, t0 = performance.now(), v = new THREE.Vector3(), scr = { x: 0, y: 0 }, scr2 = { x: 0, y: 0 };
  addEventListener('pointermove', (e) => { aim.x = (e.clientX / innerWidth - 0.5) * 2; aim.y = (e.clientY / innerHeight - 0.5) * 2; }, { passive: true });
  let cur = null;

  // B: where the camera starts — close enough that the lens fills the frame
  const tan = Math.tan((24 * Math.PI) / 360), closeZ = A.lensTip * MM + (A.barrelR * MM) / (1.15 * tan);
  const ring = fold.querySelector('.fb-ring');
  // C: notes and the lines that tie them to the camera
  const notes = [...fold.querySelectorAll('.fc-notes li')], lines = [...fold.querySelectorAll('.fc-lines path')], dots = [...fold.querySelectorAll('.fc-lines circle')], notesEl = fold.querySelector('.fc-notes');
  const spot = { glass: () => product.anchor('glass', v), rim: () => product.body.localToWorld(v.set(13.5, 7.5, A.lensTip - 1)), body: () => product.body.localToWorld(v.set(22, -15.5, A.body.d / 2)) };

  stage.onTick = (t, dt) => {
    const wide = stage.w > 860, portrait = stage.camera.aspect < 0.8, fp = foldState.p;
    const intro = reduced ? 1 : settle(clamp((performance.now() - t0 - 200) / 2900));
    let target, camZ = stage.fitDistance;
    if (HERO === 'a') target = { rx: 0.1 + aim.y * 0.08 - fp * 0.3, ry: lerp(-2.1, -0.42, intro) + aim.x * 0.22 + fp * 1.1, x: 0, y: (portrait ? 0.3 : -0.1) - (1 - intro) * 0.7 + fp * 0.5, s: lerp(0.84, 1, intro) };
    else if (HERO === 'b') { target = { rx: 0.02 + aim.y * 0.07 * intro - fp * 0.55, ry: aim.x * 0.13 * intro + fp * 0.5, x: 0, y: lerp(0, portrait ? 1.5 : 0.3, intro) + fp * 0.4, s: 1 }; camZ = lerp(closeZ, stage.fitDistance, intro); }
    else target = { rx: 0.13 + aim.y * 0.06, ry: lerp(-1.7, -0.52, intro) + aim.x * 0.13 + fp * 0.7, x: wide ? 0.42 : 0, y: (wide ? -0.52 : -0.15) - (1 - intro) * 0.4, s: 1 };
    if (!cur) cur = { ...target };
    for (const k in cur) cur[k] = damp(cur[k], target[k], HERO === 'b' ? 9 : 4.6, dt);
    pivot.rotation.set(cur.rx, cur.ry, 0); pivot.position.set(cur.x, cur.y + Math.sin(t * 0.8) * 0.012 * intro, 0); pivot.scale.setScalar(cur.s);
    stage.camera.position.z = camZ; stage.camera.updateMatrixWorld();
    product.update(t);

    if (HERO === 'b') {
      // the ring is sized from the scene, so it always clears the camera body by the same margin
      pivot.updateMatrixWorld(true);
      stage.project(v.set(0, pivot.position.y, 0), scr); stage.project(v.set(1.3, pivot.position.y, 0), scr2);
      const k = clamp((intro - 0.72) / 0.28), size = (Math.abs(scr2.x - scr.x) * 1000) / 430;
      ring.style.width = ring.style.height = `${size.toFixed(1)}px`;
      ring.style.transform = `translate3d(${(scr.x - size / 2).toFixed(1)}px, ${(scr.y - size / 2).toFixed(1)}px, 0) scale(${(1.1 - 0.1 * k + fp * 0.25).toFixed(4)})`;
      ring.style.opacity = (k * (1 - clamp(fp * 1.6))).toFixed(3);
    }
    if (HERO === 'c' && wide) {
      pivot.updateMatrixWorld(true);
      const k = clamp((intro - 0.6) / 0.4), fade = (1 - clamp(fp * 2.2)).toFixed(3);
      notesEl.classList.toggle('on', intro > 0.86);
      notes.forEach((li, i) => {
        stage.project(spot[li.dataset.note](), scr);
        const left = li.dataset.side === 'l', ex = left ? li.offsetLeft + li.offsetWidth + 16 : li.offsetLeft - 16, ey = li.offsetTop + 17, elbow = ex + (left ? 54 : -54);
        const d = `M${scr.x.toFixed(1)} ${scr.y.toFixed(1)}L${elbow.toFixed(1)} ${ey.toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}`, len = Math.hypot(elbow - scr.x, ey - scr.y) + 54;
        const kk = clamp(k * 1.6 - i * 0.3);
        lines[i].setAttribute('d', d); lines[i].style.strokeDasharray = len.toFixed(0); lines[i].style.strokeDashoffset = (len * (1 - kk)).toFixed(1); lines[i].style.opacity = fade;
        dots[i].setAttribute('cx', scr.x.toFixed(1)); dots[i].setAttribute('cy', scr.y.toFixed(1)); dots[i].style.opacity = (clamp(kk * 4) * fade).toFixed(3);
      });
    } else if (HERO === 'c') notesEl.classList.toggle('on', intro > 0.8);
  };
}

/* ═══════════ FIRST FOLD, version 2 — the object: the camera on its stand, turning with your pointer ═══════════ */
if (HERO === '2') {
  const stage = new Stage(document.getElementById('hero-canvas'), { fov: 24, distance: 7.4, envIntensity: 1.3, portraitFit: 0.92 });
  const product = new Product(geo, { stand: true });
  const pivot = new THREE.Group(); pivot.add(product.root); stage.scene.add(pivot);
  const aim = { x: 0, y: 0 }, cur = { rx: 0.5, ry: -2.4, y: -1.2 }, t0 = performance.now();
  addEventListener('pointermove', (e) => { aim.x = (e.clientX / innerWidth - 0.5) * 2; aim.y = (e.clientY / innerHeight - 0.5) * 2; }, { passive: true });
  let offK = -1, standK = -1;
  const place = (w, h, k = 0) => { if (w > 900) stage.camera.setViewOffset(w, h, -w * 0.2 * (1 - k), 0, w, h); else stage.camera.clearViewOffset(); stage.camera.updateProjectionMatrix(); };
  stage.onResize = (w, h) => place(w, h, Math.max(0, offK)); place(stage.w, stage.h);
  const z = { v: null }, iris = irisOf(stage);
  stage.onTick = (t, dt) => {
    const wide = stage.w > 900, intro = reduced ? 1 : settle(clamp((performance.now() - t0) / 2600));
    // scrolling off the first fold: turn to face the lens, push in, then through the bore (the page goes black as it opens)
    const zp = reduced ? 0 : zoomState.p, k1 = inOut(map(zp, 0.04, 0.62)), k2 = inOut(map(zp, 0.62, 0.98)), calm = 1 - k1;
    const tan = Math.tan((stage.camera.fov * Math.PI) / 360), fill = clamp(stage.camera.aspect, 0.72, 1);
    const closeD = (A.barrelR * MM) / (0.9 * tan * fill), front = A.lensTip * MM;
    const bore = A.bore.r * 0.97 * MM, boreZ = A.bore.front * MM, flyD = bore / (tan * Math.hypot(stage.camera.aspect, 1) * 1.1);
    const baseY = (wide ? -0.36 : -1.5) - (1 - intro) * 0.5;
    const target = { rx: lerp(0.12 + aim.y * 0.1 * calm, 0, k1), ry: lerp(lerp(-2.4, -0.5, intro) + aim.x * 0.22 * calm + Math.sin(t * 0.4) * 0.03 * calm, 0, k1), y: lerp(baseY, 0, k1) };
    for (const k in cur) cur[k] = damp(cur[k], target[k], 4.2 + 5 * k1, dt);
    const zt = lerp(lerp(stage.fitDistance, front + closeD * (1 - 0.1 * k1), k1), boreZ + flyD, k2);
    z.v = z.v == null ? zt : damp(z.v, zt, 9, dt);
    pivot.rotation.set(cur.rx, cur.ry, 0); pivot.position.set(0, cur.y + Math.sin(t * 0.8) * 0.012 * calm, 0);
    stage.camera.position.z = z.v;
    iris(zp > 0.62 ? (bore / Math.max(0.05, z.v - boreZ) / tan) * (stage.h / 2) * inOut(map(zp, 0.62, 0.7)) : 0);
    if (Math.abs(k1 - offK) > 0.002) { offK = k1; place(stage.w, stage.h, k1); }
    const sk = Math.round(clamp(1 - k1 * 2.5) * 50) / 50; if (sk !== standK) { standK = sk; product.setStand(sk); }
    product.update(t);
  };
}

/* ═══════════ CAMERA — macro dolly into the lens (v5: removed from the page) ═══════════ */
if (document.getElementById('macro-canvas')) {
  const stage = new Stage(document.getElementById('macro-canvas'), { fov: 24, distance: 6.2, envIntensity: 1.3, portraitFit: 0.95 });
  const product = new Product(geo, { stand: false });
  const pivot = new THREE.Group(); pivot.add(product.root); stage.scene.add(pivot);
  const cam = { z: 6, rx: 0.12, ry: -0.62 };
  let first = true;
  const through = document.querySelector('.story-sticky');     // the road stories, seen through the lens

  stage.onTick = (t, dt) => {
    const p = macroState.p, fly = inOut(irisState.p);
    const tan = Math.tan((stage.camera.fov * Math.PI) / 360);
    const fill = clamp(stage.camera.aspect, 0.72, 1);              // on phones the barrel overflows the sides rather than shrinking
    const closeD = (A.barrelR * MM) / (0.9 * tan * fill);          // the whole lens fills the frame
    const front = A.lensTip * MM;

    const mRot = inOut(map(p, 0.0, 0.5));
    const mDolly = inOut(map(p, 0.06, 0.62));
    const push = ease.inOutSine(map(p, 0.62, 1));                  // keeps moving while the title holds

    // the last move: on through the lens, until its opening is wider than the screen
    const bore = A.bore.r * 0.97 * MM, boreZ = A.bore.front * MM, flyD = bore / (tan * Math.hypot(stage.camera.aspect, 1) * 1.1);
    const target = { z: lerp(lerp(stage.fitDistance, front + closeD * (1 - 0.12 * push), mDolly), boreZ + flyD, fly), rx: lerp(0.12, 0, mRot), ry: lerp(-0.62, 0, mRot) };
    if (first) { Object.assign(cam, target); first = false; }
    for (const k in cam) cam[k] = damp(cam[k], target[k], 10, dt);

    pivot.rotation.set(cam.rx, cam.ry, 0);
    stage.camera.position.set(0, 0, cam.z);
    // how big the lens opening is on screen: the stories are masked to exactly that circle
    if (through) through.style.setProperty('--iris-r', `${(((bore / Math.max(0.05, cam.z - boreZ)) / tan) * (stage.h / 2)).toFixed(1)}px`);

    // turn the studio as you scroll so reflections glide across the glass
    stage.scene.environmentRotation.y = lerp(-0.9, 0.9, p);
    stage.scene.environmentRotation.x = lerp(0.25, -0.2, p);
    const a = lerp(-1.1, 1.1, p);
    stage.lights.key.position.set(Math.sin(a) * 5, 3.5, Math.cos(a) * 4);
    stage.lights.key.intensity = 2.4;
    product.update(t);
  };
}

/* ═══════════ CLOSER LOOK — side-by-side viewer, with the v13 camera ═══════════ */
if (document.querySelector('[data-viewer]')) {
  const root = document.querySelector('[data-viewer]');
  const canvas = document.getElementById('closer-canvas');
  const stage = new Stage(canvas, { fov: 24, distance: 7.0, envIntensity: 1.3, portraitFit: 0.72 });
  // the v13 camera, lit as in its reference (studio.js): AgX, studio environment and lights, finished glass
  const { createStudioEnvironment, addStudioLights, finishGlass } = await import('./studio.js');
  const r = stage.renderer;
  r.toneMapping = THREE.AgXToneMapping; r.toneMappingExposure = HERO_LIGHT.exposure / 100; r.outputColorSpace = THREE.SRGBColorSpace;
  Object.values(stage.lights).forEach((l) => stage.scene.remove(l));
  stage.scene.environment = createStudioEnvironment(r); stage.scene.environmentIntensity = 1;
  const product = new Product(await loadModelV13(), { stand: true });
  finishGlass(product.root, r);
  /* lit like the hero's settled frame: the same key, fill, right-side and rim lights, placed the same way round the view
     (the hero looks at the camera from HERO_LIGHT.turn to its right; here the view is straight on, so the rig turns with it) */
  /* closer-look lighting (it started from the hero's settled frame); the rest adjusts it as the camera turns:
     back toward you (the flip, or dragged round): more front light and a lighter body;
     side toward you (microSD): less of the side lights, which otherwise hit that face head on.
     */
  const CL_DEFAULT = {
    exposure: 45, keyPower: 6.2, keySpread: 28, keyAround: -41, keyHigh: -15,
    fill: 400, rightLight: 475, rightAround: -82, rightHigh: 6,
    backRim: 300, sideRim: 300, bodyTone: 35, shine: 97,
    liftKey: 180, liftFill: 400, liftTone: 87, liftShine: 135,      // back toward you: key, front fill (×%), body tone, reflections (at full lift)
    flipRoad: 70, flipCabin: 150,                                   // the flip view: how much of that lift on the road side and on the cabin side (%)
    calmRight: 30, calmSide: 40, calmKey: 75,                       // side toward you: right light, side rims, key (×%)
  };
  const CL = CL_DEFAULT;
  let rig, rigSetup;
  {
    const d2r = THREE.MathUtils.degToRad, yaw = -d2r(HERO_LIGHT.turn), cy = Math.cos(yaw), sy = Math.sin(yaw);
    const place = (o, x, y, z) => o.position.set(x * cy + z * sy, y, -x * sy + z * cy);   // the hero's rig, turned to this straight-on view
    stage.scene.environmentRotation.y = yaw;
    // the hero's rig is set for a body 3 units tall (× its settled size); here it is scaled to this body, so the key's cone falls on it the same way
    const box = new THREE.Box3(), bb = new THREE.Box3(); product.root.updateMatrixWorld(true);
    product.body.traverse((o) => { if (o.isMesh && o.visible) { o.geometry.computeBoundingBox(); box.union(bb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)); } });
    const mid = box.getCenter(new THREE.Vector3()), k = box.getSize(new THREE.Vector3()).y / (3 * HERO_SET_SIZE);
    const key = addStudioLights(stage.scene, { intensity: 0, position: [0, 0, 0], target: [mid.x - 0.5 * k, mid.y + 0.5 * k, mid.z], angle: 0.3, penumbra: 1 });
    const fill = new THREE.DirectionalLight(0xeef1f8, 0); place(fill, 4, 2.5, 10);
    const right = new THREE.DirectionalLight(0xf2f5fb, 0);
    stage.scene.add(fill, right);
    const rims = [[-5, 2.5, -6, 3.2], [5.5, 1.5, -5, 2.0], [0, 7, -3, 1.6], [-7, 0.2, -2.2, 5.5], [7, 0.2, -2.2, 4.5]].map(([x, y, z, kk], i) => {
      const l = new THREE.DirectionalLight(0xf4f5fa, 0); place(l, x, y, z); stage.scene.add(l); l.userData.k = kk; l.userData.side = i >= 3; return l;
    });
    const BODY = ['Material.001', 'CAM.002', 'CAM.003'], body = [];   // the darker body, as in the hero
    product.root.traverse((o) => { if (o.isMesh) [].concat(o.material).forEach((m) => { if (!BODY.includes(m.name) || m.userData.heroLit) return; m.userData.heroLit = true; m.userData.env = m.envMapIntensity ?? 1; m.userData.col = m.color.clone(); body.push(m); }); });
    const st = { a: -1, side: -1 };
    rigSetup = () => {   // positions and exposure
      r.toneMappingExposure = CL.exposure / 100;
      const R = 9.77 * k, a = d2r(CL.keyAround), h = d2r(CL.keyHigh);
      place(key, R * Math.cos(h) * Math.sin(a), R * Math.sin(h), R * Math.cos(h) * Math.cos(a)); key.position.add(mid); key.angle = d2r(CL.keySpread);
      const ra = d2r(CL.rightAround), rh = d2r(CL.rightHigh);
      place(right, 10 * Math.cos(rh) * Math.cos(ra), 10 * Math.sin(rh), 10 * Math.cos(rh) * Math.sin(ra));
      st.a = -1;
    };
    rigSetup();
    const n = new THREE.Vector3(), q = new THREE.Quaternion();
    let flipK = 0;
    rig = (dt, flip) => {
      flipK = reduced ? (flip ? 1 : 0) : damp(flipK, flip ? 1 : 0, 4, dt);
      product.body.getWorldQuaternion(q); n.set(0, 0, 1).applyQuaternion(q);   // the way the lens faces, in view space (+z: toward you)
      const back = clamp((0.25 - n.z) / 0.95), side = clamp((Math.abs(n.x) - 0.55) / 0.35) * (1 - back);
      const a = lerp(back, lerp(CL.flipRoad, CL.flipCabin, back) / 100, flipK);   // how much to lift
      if (st.a >= 0 && Math.abs(a - st.a) < 0.002 && Math.abs(side - st.side) < 0.002) return;
      st.a = a; st.side = side;
      key.intensity = CL.keyPower * lerp(1, CL.liftKey / 100, a) * lerp(1, CL.calmKey / 100, side);
      fill.intensity = CL.fill / 100 * lerp(1, CL.liftFill / 100, a);
      right.intensity = 3 * CL.rightLight / 100 * lerp(1, CL.calmRight / 100, side);
      rims.forEach((l) => { l.intensity = l.userData.k * (l.userData.side ? CL.sideRim * lerp(1, CL.calmSide / 100, side) : CL.backRim) / 100; });
      const tone = Math.max(0, lerp(CL.bodyTone / 100, CL.liftTone / 100, a)), shine = Math.max(0, CL.shine / 100 * lerp(1, CL.liftShine / 100, a));
      body.forEach((m) => { m.color.copy(m.userData.col).multiplyScalar(tone); m.envMapIntensity = m.userData.env * shine; });
    };
  }
  const pivot = new THREE.Group(); pivot.add(product.root); stage.scene.add(pivot);
  // wide screens: the features sit on the left, so the camera sits right of centre (Apple's product-viewer layout)
  stage.onResize = (w, h) => { if (innerWidth > 860) stage.camera.setViewOffset(w, h, -w * 0.17, 0, w, h); else stage.camera.clearViewOffset(); stage.camera.updateProjectionMatrix(); };
  stage.onResize(stage.w, stage.h);

  /* poses: rotation (rad), distance factor, product offset (scene units) */
  const POSE = {
    overview: { rx: 0.12, ry: -0.5, d: 1.0, x: 0, y: -0.36 },
    layers:   { rx: 0.1, ry: -1.02, d: 1.1, x: 0.86, y: 0.02 },
    fov:      { rx: 0.7, ry: -0.3, d: 1.32, x: 0, y: 0.5 },
    flip:     { rx: 0.2, ry: -0.44, d: 1.02, x: 0, y: -0.36 },
    app:      { rx: 0.14, ry: -0.78, d: 1.0, x: 0, y: -0.36 },
    storage:  { rx: 0.1, ry: -1.0, d: 0.98, x: -0.42, y: -0.3 },
    controls: { rx: 0.1, ry: Math.PI + 0.6, d: 0.96, x: 0.05, y: -0.3 },
  };
  const pose = { ...POSE.overview };                                // rests on its default view; it only moves when you pick a feature or drag
  const target = { ...POSE.overview };
  const tw = { stand: new Tween(1), explode: new Tween(0), fan: new Tween(0), fanO: new Tween(0), card: new Tween(0), swivel: new Tween(0), cam: new Tween(1), mic: new Tween(1) };

  /* labels pinned to parts of the model */
  const layer = root.querySelector('.viewer-labels');
  const labels = {};
  const label = (key, anchor, text, dir = 'up', len = 64) => {
    const el = document.createElement('div');
    el.className = `l3d ${dir}`; el.style.setProperty('--len', `${len}px`);
    el.innerHTML = `<i class="dot"></i><i class="line"></i><span>${text}</span>`;
    layer.append(el); labels[key] = { el, anchor, on: false };
  };
  label('glass', 'glass', 'Wide‑angle glass', 'up', 76);
  label('filter', 'filter', 'Night vision', 'down', 70);
  label('sensor', 'sensor', '1440p sensor', 'up', 96);
  label('fov', 'fan', '<b data-fov>156</b>° field of view', 'up', 54);
  label('card', 'card', 'Up to 512GB', 'up', 70);
  label('cam', 'ledCamera', 'Camera <em data-led="camera">on</em>', 'down', 58);
  label('mic', 'ledMic', 'Microphone <em data-led="mic">on</em>', 'up', 104);
  const show = (...keys) => { for (const k in labels) { const on = keys.includes(k); labels[k].on = on; labels[k].el.classList.toggle('on', on); } };
  const fovNum = layer.querySelector('[data-fov]');
  const chip = root.querySelector('.viewer-chip');

  let state = 'overview', timers = [], flipT0 = 0, ledT0 = 0;
  const later = (fn, ms) => timers.push(setTimeout(fn, reduced ? 0 : ms));
  const NARROW = { layers: { d: 1.82, x: 1.55 }, fov: { d: 1.45, y: 0.4 }, storage: { d: 1.12, x: -0.7 }, controls: { d: 1.05 } };
  const WIDE = { storage: { x: 0.12 }, layers: { x: 1.12, d: 1.18 } };   // desktop panel: the features list is on the left, so the camera stays right (the card comes out to the right)
  let wide = false;
  const setPose = (name) => {
    const p = { ...POSE[name], ...(wide ? WIDE[name] : NARROW[name]) };
    Object.assign(target, p);
    target.ry = p.ry + Math.round((pose.ry - p.ry) / TAU) * TAU;   // shortest way round
  };

  function go(feature, sub) {
    timers.forEach(clearTimeout); timers = [];
    const prev = state;
    state = feature === 'lens' ? (sub === 'fov' ? 'fov' : 'layers') : (feature || 'overview');
    setPose(state);
    root.dataset.state = state;
    show();
    chip.classList.remove('on');

    // everything that does not belong to this state returns home
    tw.stand.go(state === 'layers' || state === 'fov' ? 0 : 1, { dur: 0.7 });
    if (state !== 'layers') tw.explode.go(0, { dur: 0.55 });
    if (state !== 'fov') { tw.fanO.go(0, { dur: 0.4 }); }
    if (state !== 'storage') tw.card.go(0, { dur: 0.6 });
    if (state !== 'flip') tw.swivel.go(Math.round(tw.swivel.v / TAU) * TAU, { dur: 0.8 });
    if (state !== 'controls') { tw.cam.go(1, { dur: 0.3 }); tw.mic.go(1, { dur: 0.3 }); }

    if (state === 'layers') {
      tw.explode.go(1, { dur: 1.15, delay: prev === 'fov' ? 0.45 : 0.35, curve: settle });
      later(() => show('glass', 'filter', 'sensor'), 950);
    } else if (state === 'fov') {
      tw.fan.v = 0; tw.fanO.go(1, { dur: 0.4, delay: 0.5 }); tw.fan.go(1, { dur: 1.5, delay: 0.55, curve: inOut });
      later(() => show('fov'), 900);
    } else if (state === 'flip') {
      flipT0 = performance.now();
      later(() => chip.classList.add('on'), 600);
    } else if (state === 'storage') {
      tw.card.go(1, { dur: 1.7, delay: 0.75, curve: (k) => k });
      later(() => show('card'), 2150);
    } else if (state === 'controls') {
      ledT0 = performance.now();
      later(() => show('cam', 'mic'), 900);
    }
  }
  document.addEventListener('drivecam:viewer', (e) => go(e.detail.feature, e.detail.sub));


  /* drag to rotate (with a little inertia on release) */
  let drag = null, vel = 0;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; vel = 0; canvas.setPointerCapture(e.pointerId); root.classList.add('dragged'); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = (e.clientX - drag.x) * 0.008; target.ry += dx; vel = dx;
    target.rx = clamp(target.rx + (e.clientY - drag.y) * 0.004, -0.5, 0.9);
    drag = { x: e.clientX, y: e.clientY };
  });
  const end = () => { if (drag) target.ry += vel * 8; drag = null; };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);

  const offset = stage.onResize;
  const layout = (w, h) => { wide = innerWidth > 860; offset && offset(w, h); setPose(state); };
  stage.onResize = layout; layout(stage.w, stage.h);


  const v = new THREE.Vector3(), scr = { x: 0, y: 0, behind: false };
  stage.onTick = (t, dt) => {
    const dragging = !!drag;
    const tg = target;
    pose.rx = damp(pose.rx, tg.rx, dragging ? 14 : 4.2, dt);
    pose.ry = damp(pose.ry, tg.ry, dragging ? 14 : 3.4, dt);
    pose.d = damp(pose.d, tg.d, 3.6, dt);
    pose.x = damp(pose.x, tg.x, 3.6, dt);
    pose.y = damp(pose.y, tg.y, 3.6, dt);

    // product state
    product.setStand(tw.stand.step(dt));
    product.setExplode(tw.explode.step(dt));
    product.setFan(tw.fan.step(dt), tw.fanO.step(dt));
    product.setCard(tw.card.step(dt));

    if (state === 'flip' && !reduced) {
      // road → cabin → road, with a pause on each
      const T = 6.4, k = (((performance.now() - flipT0) / 1000 - 0.9) % T + T) % T;
      const a = k < 1.7 ? inOut(k / 1.7) * Math.PI : k < 3.2 ? Math.PI : k < 4.9 ? Math.PI + inOut((k - 3.2) / 1.7) * Math.PI : TAU;
      const base = Math.floor(tw.swivel.to / TAU) * TAU;
      tw.swivel.v = tw.swivel.to = base + ((performance.now() - flipT0) / 1000 < 0.9 ? 0 : a);
      chip.dataset.side = a > Math.PI * 0.5 && a < Math.PI * 1.5 ? 'cabin' : 'road';
    } else tw.swivel.step(dt);
    product.setSwivel(tw.swivel.v);

    if (state === 'controls' && !reduced) {
      // camera off → on, then microphone off → on
      const k = ((performance.now() - ledT0) / 1000 - 1.6) % 6.4;
      const camOn = !(k > 0 && k < 1.7), micOn = !(k > 3.2 && k < 4.9);
      if ((tw.cam.to > 0.5) !== camOn) { tw.cam.go(camOn ? 1 : 0, { dur: 0.35 }); layer.querySelector('[data-led="camera"]').textContent = camOn ? 'on' : 'off'; labels.cam.el.classList.toggle('off', !camOn); }
      if ((tw.mic.to > 0.5) !== micOn) { tw.mic.go(micOn ? 1 : 0, { dur: 0.35 }); layer.querySelector('[data-led="mic"]').textContent = micOn ? 'on' : 'off'; labels.mic.el.classList.toggle('off', !micOn); }
    }
    product.setLed('camera', tw.cam.step(dt)); product.setLed('mic', tw.mic.step(dt));

    pivot.rotation.set(pose.rx, pose.ry, 0);
    pivot.position.set(wide ? pose.x : pose.x * 0.35, pose.y, 0);
    pivot.updateMatrixWorld(true); rig(dt, state === 'flip');   // the lights follow which face is toward you
    stage.camera.position.z = stage.fitDistance * pose.d * (innerWidth > 860 ? 1.12 : 1);   // desktop panel: a little smaller, with room round it (as the reference)
    product.update(t);

    // labels follow their anchors
    pivot.updateMatrixWorld(true);
    for (const k in labels) {
      const l = labels[k]; if (!l.on && !l.el.classList.contains('on')) continue;
      stage.project(product.anchor(l.anchor, v), scr);
      l.el.style.transform = `translate3d(${scr.x.toFixed(1)}px, ${scr.y.toFixed(1)}px, 0)`;
    }
    if (state === 'fov') fovNum.textContent = Math.round(tw.fan.v * 156);
  };
}

/* ═══════════ HIGHLIGHT STILLS — rendered once from the same model, then the context is released ═══════════ */
{
  const flip = document.querySelector('img[data-still="flip"]'), card = document.querySelector('img[data-still="card"]');
  if (flip || card) {
    const c = document.createElement('canvas');
    c.style.cssText = 'position:fixed;left:-4000px;top:0;width:1280px;height:840px;max-width:none;pointer-events:none';   // max-width:none: the page's canvas reset would squeeze it to the window width and crop the still
    document.body.append(c);
    const st = new Stage(c, { fov: 24, distance: 8.1, envIntensity: 1.3 });
    const pr = new Product(geo, { stand: true }); const pv = new THREE.Group(); pv.add(pr.root); st.scene.add(pv);
    const shoot = (img, setup) => { if (!img) return; setup(); pv.updateMatrixWorld(true); img.src = st.snapshot('image/webp', 0.92); };
    shoot(flip, () => { pr.setSwivel(-0.9); pv.rotation.set(0.16, -0.42, 0); pv.position.set(0, -0.82, 0); });
    shoot(card, () => { pr.setSwivel(0); pr.setCard(1); pv.rotation.set(0.1, -1.0, 0); pv.position.set(-0.3, -0.42, 0); st.camera.position.z = 6.2; });
    st.renderer.setAnimationLoop(null); st.renderer.dispose(); st.renderer.forceContextLoss(); c.remove();
  }
}


