// Studio lighting + premium materials for the ACKO drive camera.
// The environment is a black room with soft gradient light panels; every
// highlight on the camera is a reflection of one of these panels.
import * as THREE from 'three';

// ---------- light panels ----------
// gradient: 'v' (bright top -> dark bottom), 'h' (bright left -> dark right), 'r' (radial soft), 'flat'
export const PANELS = {
  key:      { on: true, pos: [-7.0, 1.0, 7.5],  size: [8, 3.5],   intensity: 45.6,  gradient: 'r' }, // main key, front-left (short: no silver front from low angles)
  keyLow:   { on: true, pos: [-2.0, -6.0, 6.0], size: [10, 3],    intensity: 2.25,   gradient: 'r' }, // soft key on the lower part
  under:    { on: true, pos: [0.0, -7.0, 0.0],  size: [26, 26],   intensity: 3.75,   gradient: 'r' }, // big soft floor: lifts the underside and mount plate
  top:      { on: true, pos: [0.5, 9.0, 1.5],   size: [10, 2.0],  intensity: 7.5,  gradient: 'r' }, // top edges + mount top (kept low: no blow-out)
  edgeTL:   { on: true, pos: [-6.0, 7.0, 3.0],  size: [1.0, 9],   intensity: 144,  gradient: 'r' }, // edge line on the front plate
  backR:    { on: true, pos: [8.0, 3.0, -4.0],  size: [4, 9],     intensity: 34,  gradient: 'v' }, // right side gradient from behind
  rimR:     { on: true, pos: [8.5, 0.5, 4.0],   size: [0.8, 7],   intensity: 160,  gradient: 'r' }, // right side edge
  cornerR:  { on: true, pos: [6.0, 1.0, 8.0],   size: [0.6, 7],   intensity: 288,  gradient: 'r' }, // rounded front-right corners
  cornerB:  { on: true, pos: [2.0, -5.5, 7.5],  size: [6, 0.5],   intensity: 30,  gradient: 'r' }, // rounded bottom edge
  rimL:     { on: true, pos: [-9.0, 1.0, -4.0], size: [0.8, 8],   intensity: 80,  gradient: 'r' }, // left silhouette edge
  backKey:  { on: true, pos: [5.0, 4.0, -9.0],  size: [8, 7],     intensity: 12,  gradient: 'r' }, // soft key for the back (logo side)
  backFill: { on: true, pos: [-4.0, 0.0, -11.0],size: [12, 7],    intensity: 3,   gradient: 'r' }, // lifts the whole back
  backEdge: { on: true, pos: [-8.0, 5.0, -6.0], size: [0.8, 8],   intensity: 80,  gradient: 'r' }, // edge line on the back
  fill:     { on: true, pos: [2.0, 0.0, 11.0],  size: [12, 7],    intensity: 1.76, gradient: 'r' }, // stands in for the white-bg bounce
  lensDot:  { on: true, pos: [-3.0, 3.5, 9.5],  size: [1.4, 0.9], intensity: 90,  gradient: 'r' }, // window catchlight in the lens
  lensArc:  { on: true, pos: [4.0, -2.5, 9.0],  size: [1.6, 0.35],intensity: 70,  gradient: 'r' }, // small lower-right lens glint
};

function gradientTexture(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  let grd;
  if (kind === 'v') grd = g.createLinearGradient(0, 0, 0, 256);
  else if (kind === 'h') grd = g.createLinearGradient(0, 0, 256, 0);
  else if (kind === 'r') grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  if (!grd) { g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256); }
  else {
    grd.addColorStop(0, '#ffffff');
    grd.addColorStop(kind === 'r' ? 0.35 : 0.15, '#e8e8e8');
    grd.addColorStop(kind === 'r' ? 0.75 : 0.7, '#3a3a3a');
    grd.addColorStop(1, '#000000');
    g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function buildStudioScene(panels = PANELS) {
  const s = new THREE.Scene();
  s.background = new THREE.Color(0x000000);
  const tex = {};
  for (const [name, p] of Object.entries(panels)) {
    if (!p.on) continue;
    tex[p.gradient] ??= gradientTexture(p.gradient);
    const m = new THREE.MeshBasicMaterial({ map: tex[p.gradient], side: THREE.DoubleSide });
    m.color.setScalar(p.intensity);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(p.size[0], p.size[1]), m);
    mesh.position.set(...p.pos); mesh.lookAt(0, 0, 0); mesh.name = name;
    s.add(mesh);
  }
  return s;
}

// Front highlights (spot, key, fill, cornerR, edgeTL) are 1.6x the v5 values: 30% brighter on screen in the front view.
// Soft spotlight from the front-top-left: gives the front plate its gentle light falloff
// (bright upper-left, fading to the lower-right). Positions assume the model is centred and 3 units tall.
export const FRONT_SPOT = { intensity: 9.6, position: [-3, 4, 9], target: [-0.5, 0.5, 0], angle: 0.22, penumbra: 1 };
export function addStudioLights(scene, spot = FRONT_SPOT) {
  const l = new THREE.SpotLight(0xffffff, spot.intensity, 0, spot.angle, spot.penumbra, 0);
  l.position.set(...spot.position); l.target.position.set(...spot.target);
  scene.add(l, l.target);
  return l;
}

export function createStudioEnvironment(renderer, panels = PANELS) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(buildStudioScene(panels), 0.02);
  pmrem.dispose();
  return rt.texture;
}

// ---------- materials ----------
// ---------- outer lens studio ----------
// The outer lens (front cover glass) reflects its own studio: soft-edged softboxes on black, each facing the
// camera, plus two small glints. This gives the large soft white sweep across one side of the glass and the
// crisp catchlights. [width, height, [x, y, z], brightness, edge softness (0 hard .. 1 fades from the centre), tint]
const at = (round, up, r = 10.5) => { const p = (round * Math.PI) / 180, t = (up * Math.PI) / 180; return [r * Math.cos(t) * Math.sin(p), r * Math.sin(t), r * Math.cos(t) * Math.cos(p)]; };
export const LENS_STUDIO = [
  [17, 13, [0, 8.5, 0.5], 7.6, 0.95],             // overhead: a wide ceiling of light
  [11, 10, at(-76, 3), 7.2, 0.9],                 // key, front left: the big soft sweep along the left of the glass
  [9, 10, at(134, -4), 3.8, 0.85],                // right and behind
  [7, 9, at(60, -8), 2.5, 0.8],                   // front right: the sweep on the right when the camera turns
  [4, 10, at(-130, 0), 5.5, 0.6, 0xdfe8ff],       // cool rim, left and behind
  [10, 4, at(180, 14), 1.4, 0.8],                 // low and behind
  [10, 5, [0, -7.5, 2], 0.44, 0.8, 0xfff1e0],     // a little warm bounce from below
  [0.35, 0.35, at(14, 16), 60, 0.6],              // glint 1
  [0.25, 0.25, at(26, 12), 40, 0.6],              // glint 2
];
function softbox([w, h, pos, intensity, soft = 0.5, tint = 0xffffff]) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(tint).multiplyScalar(intensity) }, uSoft: { value: soft }, uAspect: { value: new THREE.Vector2(Math.max(w / h, 1), Math.max(h / w, 1)) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 vUv; uniform vec3 uColor; uniform float uSoft; uniform vec2 uAspect; void main(){ vec2 d = (1.0 - abs(vUv - 0.5) * 2.0) * uAspect; float e = min(d.x, d.y); gl_FragColor = vec4(uColor * smoothstep(0.0, max(uSoft, 0.001), e), 1.0); }',
  }));
  m.position.set(...pos); m.lookAt(0, 0, 0);
  return m;
}
// The ACKO DriveCam website's own studio (its js/scene.js STUDIO), used for the website lens: every lens part
// reflects this, exactly as on the site. Plus the two small glints its direct lights put on the glass.
export const WEBSITE_STUDIO = [
  [17, 13, [0, 8.5, 0.5], 7.6, 0.95], [11, 10, at(-76, 3), 7.2, 0.9], [9, 10, at(134, -4), 3.8, 0.85],
  [7, 9, at(60, -8), 2.5, 0.8], [4, 10, at(-130, 0), 5.5, 0.6, 0xdfe8ff], [10, 4, at(180, 14), 1.4, 0.8],
  [0.6, 8, at(17, -10), 8.3, 0.5], [10, 5, [0, -7.5, 2], 0.44, 0.8, 0xfff1e0], [16, 11, at(0, -6, 12), 1.4, 0.95],
  [0.35, 0.35, at(14, 16), 60, 0.6], [0.25, 0.25, at(26, 12), 40, 0.6],
];
export function createLensEnvironment(renderer, rig = LENS_STUDIO) {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.MeshBasicMaterial({ color: 0x020203, side: THREE.BackSide })));
  for (const b of rig) s.add(softbox(b));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(s, 0.01).texture; pmrem.dispose();
  return tex;
}

export const LOOK = {
  bodyLift: 1.0,         // body base tone: dark charcoal like the reference (highlights come from the edge panels)
  bodyEnv: 1.0,
  bodyCoat: 0.18, bodyCoatRough: 0.32,
  bodyNormal: 0.45,
  keepAuthored: ['glass.001'],   // materials left exactly as authored (the inside lens of the glb2 model)
  innerLensLift: 1.3,    // inside lens brightness (1.3 = 30% brighter than authored)
  innerLensGlow: 0.12,   // inside lens texture glow: 0.12 = texture ~30% brighter on screen than v7 (0 in v7)
  websiteLens: true,     // the lens built exactly as on the ACKO DriveCam website (replaces the cover glass and inside lens)
  coverFilm: 0.8, coverFilmNm: 330, coverIOR: 1.62, coverRough: 0.03,   // outer lens coating: violet/blue thin-film sheen on near-mirror glass
  coverReflect: 4.0,     // outer lens reflection strength (v8 was 0.3)
  lensEnv: 3.5,          // brightness of the outer lens's own studio (createLensEnvironment)
  coverBlack: 0.65,      // outer lens (front cover glass): 0 = clear, 0.65 = 30% more black than v6 (0.5)
  bezelAniso: 1.0,       // brushed arcs on the grooved ring around the lens (saved in the GLB)
  ringLift: 1.0, ringMetal: 0.1, ringRough: 0.42, ringCoat: 0.2, ringEnv: 1.0, ringAO: 0.35,   // satin, same family as the body
  // lens glass layers (front to back)
  // reflection strength is set with specular + clearcoat: three.js ignores envMapIntensity with scene.environment
  coverTint: [0.92, 0.95, 0.98], outerDark: 0.0375, outerOpacity: 0.35, outerSpec: 0.2, innerDark: 0.015, innerSpec: 0.125, coverSpec: 0.3,
  outerEnv: 1.2, innerEnv: 1.5,
  lensInterior: 1.0,
  lensDark: 1.8, lensRough: 0.12, lensIrid: 0.7, lensGlow: [0.10, 0.12, 0.14],   // inner elements visible
  glassEnv: 1.6, coverEnv: 0.5,
};

// Lens interior drawn in code: blue-grey depth, concentric element rings with soft rim light, dark centre.
// Used when the model's lens texture has no interior detail (the final model ships a flat grey glass map).
// uvRadius: how much of the 0..1 UV square the lens disc uses (the final model's lens UVs span 0.26..0.74)
export function lensInteriorTexture(size = 1024, uvRadius = 0.24) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#0c0f13'; g.fillRect(0, 0, size, size);
  const R = size * uvRadius;
  g.translate(size / 2, size / 2);
  const base = g.createRadialGradient(-R * 0.12, -R * 0.15, 0, 0, 0, R);
  base.addColorStop(0, '#5c6c7c'); base.addColorStop(0.35, '#3a4652'); base.addColorStop(0.75, '#1b2128'); base.addColorStop(1, '#0c0f13');
  g.fillStyle = base; g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.fill();
  // element rings: radius, line width, brightness
  for (const [r, w, a] of [[0.92, 0.035, 0.25], [0.78, 0.02, 0.35], [0.64, 0.025, 0.45], [0.5, 0.018, 0.55], [0.38, 0.03, 0.4]]) {
    const ring = g.createLinearGradient(-R * r, -R * r, R * r, R * r);   // brighter top-left, like the key light
    ring.addColorStop(0, `rgba(220,228,236,${a})`); ring.addColorStop(0.5, `rgba(120,130,140,${a * 0.35})`); ring.addColorStop(1, `rgba(200,210,220,${a * 0.6})`);
    g.strokeStyle = ring; g.lineWidth = R * w; g.beginPath(); g.arc(0, 0, R * r, 0, Math.PI * 2); g.stroke();
  }
  // coating tint band
  const tint = g.createRadialGradient(0, 0, R * 0.3, 0, 0, R * 0.7);
  tint.addColorStop(0, 'rgba(120,80,160,0)'); tint.addColorStop(0.5, 'rgba(120,80,170,0.18)'); tint.addColorStop(1, 'rgba(60,140,150,0)');
  g.fillStyle = tint; g.beginPath(); g.arc(0, 0, R * 0.7, 0, Math.PI * 2); g.fill();
  // dark centre (aperture) with a thin rim
  const pupil = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.26);
  pupil.addColorStop(0, '#05070a'); pupil.addColorStop(0.8, '#0b0e12'); pupil.addColorStop(1, '#2a323a');
  g.fillStyle = pupil; g.beginPath(); g.arc(0, 0, R * 0.26, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(190,200,210,0.5)'; g.lineWidth = R * 0.012; g.beginPath(); g.arc(0, 0, R * 0.26, 0, Math.PI * 2); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8;
  return t;
}

// Cover-glass tint: clear over the lens element, translucent blue-grey glass with faint rings out to the frame.
// holeRatio = lens element diameter / cover diameter.
export function coverGlassTexture(size = 1024, holeRatio = 0.585) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), R = size / 2, hole = R * holeRatio;
  g.translate(R, R);
  const grd = g.createRadialGradient(0, 0, hole * 0.98, 0, 0, R);
  grd.addColorStop(0, 'rgba(70,84,98,0.85)'); grd.addColorStop(0.5, 'rgba(38,46,56,0.9)'); grd.addColorStop(1, 'rgba(16,20,25,0.95)');
  g.fillStyle = grd; g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.fill();
  for (const [r, a] of [[0.68, 0.35], [0.8, 0.25], [0.92, 0.3]]) {
    const ring = g.createLinearGradient(-R, -R, R, R);
    ring.addColorStop(0, `rgba(210,220,230,${a})`); ring.addColorStop(1, `rgba(150,160,170,${a * 0.4})`);
    g.strokeStyle = ring; g.lineWidth = R * 0.015; g.beginPath(); g.arc(0, 0, R * r, 0, Math.PI * 2); g.stroke();
  }
  g.globalCompositeOperation = 'destination-out';            // clear window over the lens element
  g.beginPath(); g.arc(0, 0, hole, 0, Math.PI * 2); g.fill();
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = 'rgba(40,50,60,0.12)'; g.beginPath(); g.arc(0, 0, hole, 0, Math.PI * 2); g.fill();   // keeps reflections on the clear part
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8;
  return t;
}

// Planar front-facing UVs (the cover glass in the final model has atlas UVs that are not centred).
function planarUV(mesh) {
  const pos = mesh.geometry.attributes.position, uv = [];
  mesh.geometry.computeBoundingBox();
  const b = mesh.geometry.boundingBox, size = b.getSize(new THREE.Vector3()), ctr = b.getCenter(new THREE.Vector3());
  // pick the two largest local axes as the disc plane
  const ax = ['x', 'y', 'z'].sort((a, c) => size[c] - size[a]).slice(0, 2);
  const d = Math.max(size[ax[0]], size[ax[1]]);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    uv.push((v[ax[0]] - ctr[ax[0]]) / d + 0.5, (v[ax[1]] - ctr[ax[1]]) / d + 0.5);
  }
  mesh.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
}

// The web renderer can't show a see-through (transmission) layer behind another one, so the front cover
// glass renders as a reflection-only layer: black base + additive blending = only highlights are added,
// and the outer and inner lens elements stay visible behind it. glTF can't store additive blending, so the
// GLB keeps standard transmission glass and the site calls finishGlass() after loading.
function reflectionOnly(m) {
  m.userData.gltfGlass = { transmission: m.transmission, color: m.color.toArray() };
  m.transmission = 0; m.color.setScalar(0);
  m.transparent = true; m.depthWrite = false; m.blending = THREE.AdditiveBlending;
}
// Outer lens coating (as on the reference site): near-mirror glass with a thin-film coating that tints its
// reflections violet/blue/green. Alpha blending scales reflections by opacity, so the strength is divided by it.
function coatCover(m, look) {
  m.iridescence = look.coverFilm; m.iridescenceIOR = 1.38; m.iridescenceThicknessRange = [look.coverFilmNm, look.coverFilmNm];
  m.ior = look.coverIOR; m.roughness = look.coverRough; m.clearcoat = 0;
  m.specularIntensity = look.coverReflect / (m.opacity || 1);
}
// glTF also can't store reflection strength (envMapIntensity) or a per-material environment, so this restores
// them per glass layer. Pass the renderer: the outer lens then reflects its own studio (createLensEnvironment).
let lensEnvCache = null, webEnvCache = null;
export function finishGlass(root, renderer = null, look = LOOK) {
  if (renderer && !renderer.isWebGLRenderer) { look = renderer; renderer = null; }   // old call: finishGlass(root, look)
  if (renderer && (!lensEnvCache || lensEnvCache.renderer !== renderer)) lensEnvCache = { renderer, tex: createLensEnvironment(renderer) };
  if (renderer && (!webEnvCache || webEnvCache.renderer !== renderer)) webEnvCache = { renderer, tex: createLensEnvironment(renderer, WEBSITE_STUDIO) };
  finishWebsiteLens(root, renderer && webEnvCache.tex);
  root.traverse((o) => {                                        // brushed ring: rebuild tangents if a re-export dropped them
    if (o.isMesh && /^LensBezel/.test(o.material.name) && o.material.anisotropy > 0 && !o.geometry.attributes.tangent && o.geometry.index) {
      bezelTangents(o); o.material.normalScale.y = Math.abs(o.material.normalScale.y); o.material.needsUpdate = true;
    }
  });
  const env = { GlassCover: look.coverEnv, GlassOuter: look.outerEnv, GlassInner: look.innerEnv };
  const seen = new Set();
  root.traverse((o) => {
    const m = o.isMesh && o.material;
    if (!m || seen.has(m) || !(m.name in env)) return;
    seen.add(m); m.envMapIntensity = env[m.name];
    if (m.name === 'GlassCover' && !m.userData.gltfGlass && m.transmission > 0) reflectionOnly(m);   // clear cover only; a tinted cover is stored ready to use
    if (m.name === 'GlassCover') {
      coatCover(m, look);
      if (renderer) { m.envMap = lensEnvCache.tex; m.envMapIntensity = look.lensEnv; m.needsUpdate = true; }
    }
  });
}
// Inverse, used before exporting the GLB.
export function glassForExport(m) {
  const g = m.userData.gltfGlass; if (!g) return m;
  const c = m.clone(); c.transmission = g.transmission; c.color.fromArray(g.color);
  c.transparent = false; c.depthWrite = true; c.blending = THREE.NormalBlending; c.userData = {};
  return c;
}

export function applyPremiumMaterials(root, look = LOOK) {
  const byMat = {};
  root.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.material, mname = src.name;
    const part = o.name;            // GLTFLoader sanitises "cam5.003" -> "cam5003"
    const isRing = /^cam5(\.?\d{3})?$/.test(part);
    // material names differ between model versions: map both to one role
    const ROLE = { 'glass.001': 'Lens', 'Material.003': 'Lens', 'glass.002': 'Cover', 'Material.005': 'Cover' };
    // inside lens kept exactly as authored in the model (glb2: 'glass.001', the lens element with the real lens photo)
    if (look.keepAuthored.includes(mname)) { src.color.multiplyScalar(look.innerLensLift); if (look.innerLensGlow) { src.emissive.setScalar(1); src.emissiveMap = src.map; src.emissiveIntensity = look.innerLensGlow; } byMat[mname] = src; return; }
    let key = isRing ? 'LensRing' : (ROLE[mname] || mname);
    if (byMat[key]) { o.material = byMat[key]; return; }

    const m = new THREE.MeshPhysicalMaterial({
      map: src.map, normalMap: src.normalMap, roughnessMap: src.roughnessMap,
      metalnessMap: src.metalnessMap, aoMap: src.aoMap,
      roughness: src.roughness, metalness: src.metalness,
    });
    m.name = key;
    if (src.normalScale) m.normalScale.copy(src.normalScale);

    if (key === 'CAM.002' || key === 'CAM.003') {           // body + mount
      m.color.setScalar(look.bodyLift);
      m.clearcoat = look.bodyCoat; m.clearcoatRoughness = look.bodyCoatRough;
      m.normalScale.setScalar(look.bodyNormal);
      m.envMapIntensity = look.bodyEnv;
    } else if (key === 'LensRing') {                           // machined lens bezel
      m.color.setScalar(look.ringLift);
      m.metalnessMap = null; m.roughnessMap = null;
      m.metalness = look.ringMetal; m.roughness = look.ringRough;
      m.clearcoat = look.ringCoat; m.clearcoatRoughness = 0.06;
      m.aoMapIntensity = look.ringAO;                          // baked AO is near-black inside the barrel; keep it grey
      m.envMapIntensity = look.ringEnv;
    } else if (key === 'Lens' || key === 'Cover') {            // the three lens layers: plain glass, no textures
      m.map = null; m.normalMap = null; m.metalnessMap = null; m.roughnessMap = null; m.aoMap = null;
      m.metalness = 0; m.roughness = 0; m.ior = 1.5;
      m.clearcoat = 1; m.clearcoatRoughness = 0;
      m.iridescenceIOR = 1.3; m.iridescenceThicknessRange = [320, 520];
      const inner = /^cam7\.?005/.test(part);
      if (key === 'Cover') {                                   // 1. front cover glass: reflections only, fully see-through
        key = 'GlassCover';
        m.transmission = 1; m.thickness = 0.02; m.color.setRGB(...look.coverTint);   // what gets saved in the GLB
        m.iridescence = 0.3; m.envMapIntensity = look.coverEnv; m.specularIntensity = look.coverSpec;
        if (look.coverBlack > 0) {                             // tinted cover: black glass that hides part of what is behind it
          m.transmission = 0; m.color.setScalar(0);
          m.transparent = true; m.opacity = look.coverBlack; m.depthWrite = false;
          coatCover(m, look);
        } else reflectionOnly(m);                              // clear cover: what renders on the site (see finishGlass)
      } else if (!inner) {                                     // 2. outer lens element: visible blue-grey glass, partly see-through
        key = 'GlassOuter';
        // semi-opaque dark glass (glTF alpha blend): the most visible layer, inner element shows through it
        m.transmission = 0; m.color.setScalar(look.outerDark);
        m.transparent = true; m.opacity = look.outerOpacity; m.depthWrite = false;
        m.roughness = 0.04; m.iridescence = 0.6; m.envMapIntensity = look.outerEnv;
        m.specularIntensity = look.outerSpec; m.clearcoat = look.outerSpec;
      } else {                                                 // 3. inner element: dark polished glass, coated
        key = 'GlassInner';
        m.color.setScalar(look.innerDark);
        m.iridescence = 0.8; m.envMapIntensity = look.innerEnv;
        m.specularIntensity = look.innerSpec; m.clearcoat = look.innerSpec;   // darker than the outer element
      }
      m.name = key;
      if (byMat[key]) { o.material = byMat[key]; return; }
    } else {                                                   // anything else: keep as authored
      o.material = src; byMat[key] = src; return;
    }
    byMat[key] = m; o.material = m;
  });
  root.traverse((o) => { if (o.isMesh && /^cam4\.?003$/.test(o.name)) byMat.LensBezel = brushBezel(o, look); });
  if (look.websiteLens) websiteLens(root);
  return byMat;
}

// The grooved ring around the lens (part of the front plate, cam4.003) gets a circular brushed-metal highlight,
// like the anisotropy set on it in Blender. Its own copy of the body material, with:
//  - per-vertex tangents running around the lens on the ring (the brushing direction), normal tangents elsewhere
//  - an anisotropy map that switches the effect on only for the ring
//  - the body grain normal map flattened on the ring, so the arcs stay clean
// Everything here is saved in the GLB (TANGENT attribute, KHR_materials_anisotropy).
// Ring: 0.368 to 0.495 units from the lens axis (model 3 units tall); in UV it is centred at (0.45348, 0.88304), radius 0.0515 to 0.0705.
const BEZEL = { lens: [0, -0.57], rIn: 0.368, rOut: 0.495, uv: [0.45348, 0.88304], uvIn: 0.0515, uvOut: 0.0705 };
// Brushing direction: tangents running around the lens on the grooved ring. Stored in the GLB as TANGENT;
// a model re-exported from Blender may lose them, so finishGlass() rebuilds them when missing.
function bezelTangents(mesh) {
  const geo = mesh.geometry; geo.computeTangents();
  mesh.updateWorldMatrix(true, false);
  const T = geo.attributes.tangent, P = geo.attributes.position, inv = mesh.matrixWorld.clone().invert();
  const p = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    p.fromBufferAttribute(P, i).applyMatrix4(mesh.matrixWorld);
    const x = p.x - BEZEL.lens[0], y = p.y - BEZEL.lens[1], r = Math.hypot(x, y);
    if (r < BEZEL.rIn || r > BEZEL.rOut || p.z < 1.08) continue;
    d.set(-y / r, x / r, 0).transformDirection(inv);           // around the lens
    T.setXYZ(i, d.x, d.y, d.z);
  }
  T.needsUpdate = true;
}
function brushBezel(mesh, look) {
  const m = mesh.material.clone(); m.name = 'LensBezel';
  bezelTangents(mesh);
  m.normalScale.y = Math.abs(m.normalScale.y);                 // vertex tangents: glTF normal-map convention
  const N = 2048, inRing = (x, y) => { const r = Math.hypot((x + 0.5) / N - BEZEL.uv[0], (y + 0.5) / N - BEZEL.uv[1]); return r > BEZEL.uvIn && r < BEZEL.uvOut; };
  // anisotropy map: direction = tangent (R=1, G=0.5), strength (B) only on the ring
  const ca = document.createElement('canvas'); ca.width = ca.height = N;
  const ga = ca.getContext('2d'), A = ga.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (y * N + x) * 4; A.data[i] = 255; A.data[i + 1] = 128; A.data[i + 2] = inRing(x, y) ? 255 : 0; A.data[i + 3] = 255; }
  ga.putImageData(A, 0, 0);
  m.anisotropyMap = new THREE.CanvasTexture(ca); m.anisotropyMap.flipY = false; m.anisotropyMap.colorSpace = THREE.NoColorSpace;
  m.anisotropy = look.bezelAniso;
  if (m.normalMap?.image) {                                    // flat normals on the ring
    const src = m.normalMap, cn = document.createElement('canvas'); cn.width = cn.height = N;
    const gn = cn.getContext('2d'); gn.drawImage(src.image, 0, 0, N, N);
    const D = gn.getImageData(0, 0, N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (inRing(x, y)) { const i = (y * N + x) * 4; D.data[i] = 128; D.data[i + 1] = 128; D.data[i + 2] = 255; }
    gn.putImageData(D, 0, 0);
    const t = new THREE.CanvasTexture(cn); t.flipY = src.flipY; t.colorSpace = THREE.NoColorSpace; t.wrapS = src.wrapS; t.wrapT = src.wrapT; t.channel = src.channel;
    m.normalMap = t;
  }
  mesh.material = m;
  return m;
}

// ---------- the website lens ----------
// The lens of the ACKO DriveCam website (its js/product.js, _optics), rebuilt part for part in this camera's
// lens opening: a bulging coated front glass, a second coated element over a matte baffle with a bright metal
// ring, a coated filter over a matte stop, a 60% shade over the deep parts, and the sensor (board, package,
// gold frame, iridescent chip). Sizes are the site's millimetres; the depth is squeezed to fit this camera's
// shallower body. The camera's own cover glass, inside lens and the lens frame's floor under the glass are
// replaced by it; everything else is untouched.
const WEB = {
  axis: [0.0034, -0.5688], mm: 0.307 / 9.72,        // the site's 9.72 mm front glass = this camera's cover glass radius
  front: [12.75, 1.135], deep: [6.82, 1.005],       // site z (mm) -> this camera's z: front glass rim, back of the sensor
  // per material: reflection strength as on the site (its scene.environmentIntensity 1.3 x material envMapIntensity)
  env: { WebLensGlass1: 0.55, WebLensGlass2: 0.6, WebLensGlass3: 0.55, WebLensBlackMetal: 1, WebLensMatte: 1, WebLensBright: 1.3,
         WebLensBoard: 1, WebLensChip: 0.9, WebLensFrame: 0.6, WebLensPackage: 1 },
  envScale: 1.3,
  order: { WebLensGlass1: 4, WebLensGlass2: 3, WebLensGlass3: 2, WebLensShade: 1 },
};
function dome(a, h, seg = 96) {                     // spherical cap facing +Z, rim radius a, bulge h (site's dome())
  const R = (a * a + h * h) / (2 * h);
  const g = new THREE.SphereGeometry(R, seg, 28, 0, Math.PI * 2, 0, Math.asin(a / R));
  g.rotateX(Math.PI / 2); g.translate(0, 0, -(R - h));
  return g;
}
function webGlass(name, thickness, { ior = 1.6, film = 0.75 } = {}) {   // site's glassMat(): reflections only, coated
  return new THREE.MeshPhysicalMaterial({ name, color: 0x000000, metalness: 0, roughness: 0.03, ior,
    iridescence: film, iridescenceIOR: 1.38, iridescenceThicknessRange: [thickness, thickness],
    specularIntensity: 1, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
}
function websiteLens(root) {
  if (root.getObjectByName('WebsiteLens')) return;
  root.updateMatrixWorld(true);
  // replace the camera's own cover glass, inside lens and the small disc under it
  root.traverse((o) => { if (o.isMesh && /^cam(12\.?003|7\.?004|003)$/.test(o.name)) o.visible = false; });
  // the lens frame keeps its lip around the glass; its floor under the glass is replaced by the site's baffles
  root.traverse((o) => { if (o.isMesh && /^cam5\.?003$/.test(o.name)) trimUnder(o, 0.302); });

  const blackMetal = new THREE.MeshPhysicalMaterial({ name: 'WebLensBlackMetal', color: 0x0a0a0b, metalness: 0.9, roughness: 0.38 });
  // matte black as on the site; its sheen is turned down (0.3) because this scene's front spotlight and AgX tone mapping
  // would otherwise show it mid-grey where the site shows it near-black
  const matte = new THREE.MeshPhysicalMaterial({ name: 'WebLensMatte', color: 0x030303, metalness: 0, roughness: 0.9, specularIntensity: 0.3, side: THREE.DoubleSide });
  const bright = new THREE.MeshPhysicalMaterial({ name: 'WebLensBright', color: 0x9a9ba2, metalness: 1, roughness: 0.2 });
  const ring = (r, tube, mat) => new THREE.Mesh(new THREE.TorusGeometry(r, tube, 20, 128), mat);
  const annulus = (r0, r1, mat) => new THREE.Mesh(new THREE.RingGeometry(r0, r1, 128), mat);
  const at = (z, ...objs) => { const g = new THREE.Group(); g.position.z = z; g.add(...objs); return g; };
  const lens = new THREE.Group(); lens.name = 'WebsiteLens';

  // 1 front element: a bulging wide-angle glass, in a black metal ring
  const front = new THREE.Mesh(dome(9.72, 2.9), webGlass('WebLensGlass1', 330, { ior: 1.62, film: 0.6 }));
  lens.add(at(12.75, front, ring(9.74, 0.2, blackMetal)));
  // a thin black retaining ring at the front of the bore: covers where the lens frame's floor was cut away
  const sleeve = new THREE.CylinderGeometry(9.45, 9.45, 14.01 - 11.9, 128, 1, true); sleeve.rotateX(Math.PI / 2); sleeve.translate(0, 0, (14.01 + 11.9) / 2);
  lens.add(annulus(9.3, 10.6, blackMetal).translateZ(14.01), new THREE.Mesh(sleeve, new THREE.MeshPhysicalMaterial({ name: 'WebLensBlackMetal', color: 0x0a0a0b, metalness: 0.9, roughness: 0.38, side: THREE.DoubleSide })));
  // 2 baffle + second element, with a bright metal ring
  const second = new THREE.Mesh(dome(7.5, 1.5), webGlass('WebLensGlass2', 430, { ior: 1.6, film: 0.45 }));
  const baffle = annulus(7.55, 9.86, matte); baffle.position.z = -0.02;
  lens.add(at(11.0, second, baffle, ring(7.6, 0.16, bright)));
  // 3 the low-light filter: a thin coated plate over a matte stop
  const filter = new THREE.Mesh(dome(6.5, 0.55), webGlass('WebLensGlass3', 640, { ior: 1.6, film: 0.7 }));
  const stop = annulus(6.5, 9.86, matte); stop.position.z = -0.03;
  lens.add(at(9.95, filter, stop, ring(6.55, 0.14, blackMetal)));
  // the deep parts sit in shadow
  const shade = new THREE.Mesh(new THREE.CircleGeometry(6.1, 64), new THREE.MeshBasicMaterial({ name: 'WebLensShade', color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false }));
  shade.position.z = 9.72; lens.add(shade);
  // 4 the sensor
  const pcb = new THREE.Mesh(new THREE.CircleGeometry(5.85, 64), new THREE.MeshStandardMaterial({ name: 'WebLensBoard', color: 0x030806, metalness: 0.3, roughness: 0.7 }));
  const chip = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 3.72), new THREE.MeshPhysicalMaterial({ name: 'WebLensChip', color: 0x05060a, metalness: 0.7, roughness: 0.22, iridescence: 0.55, iridescenceIOR: 1.6, iridescenceThicknessRange: [300, 300] }));
  chip.position.z = 0.25;
  const frame = new THREE.Mesh(new THREE.PlaneGeometry(7.3, 4.42), new THREE.MeshPhysicalMaterial({ name: 'WebLensFrame', color: 0x3d3016, metalness: 1, roughness: 0.5 }));
  frame.position.z = 0.2;
  const pkg = new THREE.Mesh(new THREE.BoxGeometry(7.9, 5.0, 0.36), new THREE.MeshStandardMaterial({ name: 'WebLensPackage', color: 0x0b0b0d, roughness: 0.55, metalness: 0.2 }));
  lens.add(at(7.0, pcb, pkg, frame, chip));
  // the bore: matte walls from the front glass down to the sensor (the site's barrel bore, r 9.9 then r 6)
  const wall = (r, z0, z1) => { const g = new THREE.CylinderGeometry(r, r, z0 - z1, 128, 1, true); g.rotateX(Math.PI / 2); g.translate(0, 0, (z0 + z1) / 2); return new THREE.Mesh(g, matte); };
  lens.add(wall(9.9, 14.01, 9.74), annulus(6, 9.9, matte).translateZ(9.74), wall(6, 9.74, 6.76), new THREE.Mesh(new THREE.CircleGeometry(6, 64), matte).translateZ(6.76));

  // place it: site millimetres -> this camera (x/y at the site's scale, depth squeezed to fit the body)
  const sz = (WEB.front[1] - WEB.deep[1]) / (WEB.front[0] - WEB.deep[0]);
  lens.scale.set(WEB.mm, WEB.mm, sz);
  lens.position.set(WEB.axis[0], WEB.axis[1], WEB.front[1] - WEB.front[0] * sz);
  lens.updateMatrix();
  lens.applyMatrix4(root.matrixWorld.clone().invert());   // world -> root space
  root.add(lens);
  lens.traverse((o) => { if (o.isMesh) o.renderOrder = WEB.order[o.material.name] ?? 0; });
}
// Remove the triangles of a mesh whose centre lies within radius r of the lens axis (the floor under the glass);
// the cut edge sits under the front glass's black metal ring.
function trimUnder(mesh, r) {
  const g = mesh.geometry.index ? mesh.geometry : null; if (!g || g.userData.trimmed) return;
  const P = g.attributes.position, I = g.index, w = new THREE.Vector3(), keep = [];
  const c = new THREE.Vector3();
  for (let t = 0; t < I.count; t += 3) {
    const a = I.getX(t), b = I.getX(t + 1), d = I.getX(t + 2);
    c.fromBufferAttribute(P, a).add(w.fromBufferAttribute(P, b)).add(w.fromBufferAttribute(P, d)).multiplyScalar(1 / 3).applyMatrix4(mesh.matrixWorld);
    if (Math.hypot(c.x - WEB.axis[0], c.y - WEB.axis[1]) >= r) keep.push(a, b, d);
  }
  const ng = g.clone(); ng.setIndex(keep); ng.userData.trimmed = true; mesh.geometry = ng;
}
// After loading the GLB: glTF can't store additive blending, draw order or a per-material environment.
const WEB_GLASS = { WebLensGlass1: [330, 1.62, 0.6], WebLensGlass2: [430, 1.6, 0.45], WebLensGlass3: [640, 1.6, 0.7] };   // [film nm, ior, film strength]
function finishWebsiteLens(root, envTex) {
  const swapped = new Map();
  root.traverse((o) => {
    if (!o.isMesh || !/^WebLens/.test(o.material.name)) return;
    const base = o.material.name.replace(/\.\d+$/, '');          // Blender adds .001 suffixes
    // Blender drops the glass coating (iridescence) and may save plain materials: rebuild them as on the site
    if (WEB_GLASS[base] && !(o.material.isMeshPhysicalMaterial && o.material.iridescence > 0)) {
      if (!swapped.has(o.material)) { const [nm, ior, film] = WEB_GLASS[base]; swapped.set(o.material, webGlass(base, nm, { ior, film })); }
      o.material = swapped.get(o.material);
    }
    if (base !== o.material.name) o.material.name = base;
  });
  root.traverse((o) => {
    const m = o.isMesh && o.material; if (!m || !/^WebLens/.test(m.name)) return;
    o.renderOrder = WEB.order[m.name] ?? 0;
    if (/^WebLensGlass/.test(m.name)) { m.color.setScalar(0); m.transparent = true; m.depthWrite = false; m.blending = THREE.AdditiveBlending; m.specularIntensity = 1; }
    if (m.name === 'WebLensMatte') m.side = THREE.DoubleSide;
    if (envTex && m.name in WEB.env) { m.envMap = envTex; m.envMapIntensity = WEB.env[m.name] * WEB.envScale; }
    m.needsUpdate = true;
  });
}
