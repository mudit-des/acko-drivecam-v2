import * as THREE from 'three';
import { Stage, damp, clamp, lerp, map, reduced, haze } from './scene.js';
import { heroState, zoomState, ease, bezier } from './main.js';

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

const HERO = document.documentElement.dataset.hero;

/* the lighting of the hero's settled frame */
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
    ...HERO_LIGHT,   // the lights; the values below come after, so they win
    turn: 25, tilt: 0, pitch: 4, size: 112, frame: -37,                                // camera: angle (deg), size (%), where it sits in the frame (% of height). pitch +: the eye is above the floor, so it can see the reflection
    edgeFwd: -231, edgeUp: 13, edgeAngle: 1, edgeGlow: 135, faceLight: 105, bgGlow: 30,     // floor: where its far edge meets the backdrop (% of camera depth from the front), raise (% of height), extra angle (deg); brightness of horizon, floor, backdrop (%)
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
