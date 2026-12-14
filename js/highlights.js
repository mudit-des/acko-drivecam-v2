/* ──────────────────────────────────────────────────────────────────────────
 *  Highlights — the 1440p night view, then one continuous video, scrubbed by scroll.
 *    video  the dash-cam view at night: a looping video (assets/video/night-drive.mp4) through the dash-cam lens;
 *           a divider you drag compares it with no night vision
 *    fov    the video comes in over it: magnific_location_ksIgBOo16B_1.mp4, all 490 frames, untrimmed
 *           (assets/seq/full/f_000–489.webp). In frames 0–63 the lens opening was white; it is cut out,
 *           so the 1440p view shows through it and scales down a little, like the camera pulling back.
 *           Then out through the cabin, behind the car, up to the top view   → '156° wide.'
 *    lock   378–440  a car swerves in and hits yours; the clip locks           → 'Footage locks on impact.'
 *    cover  440–489  the camera comes down behind your stopped car             → 'Comes with ACKO car insurance.'
 *           on frame 489, the ACKO logomark's two swooshes wrap round the car as ribbons (js/ribbons.js)
 *  Each beat's share of the scroll is set in main.js (BEATS); within a beat, PACE spreads its frames.
 *  The earlier version (3D road + separate clips) is kept in ../v1-backup.
 * ────────────────────────────────────────────────────────────────────────── */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { LensShader } from './world.js';
import { clamp, lerp, damp, map, reduced } from './scene.js';
import { imageSequence } from './sequence.js';
import { drawRibbons } from './ribbons.js';

const io3 = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const TAU = Math.PI * 2;

const LAST = 489, HOLE = 63;                          // frames 0–63 have the see-through lens
/* per beat: [from frame, to frame, scroll weight]. from === to holds that frame. 'video' has no frames (the looping night video only). */
const PACE = {
  fov: [[0, 63, 1], [63, 135, 0.8], [135, 265, 2], [265, 378, 1.2]],   // leaving the cabin and rising to the top view plays slowly
  lock: [[378, 440, 1.6]],
  cover: [[440, 489, 0.2], [489, 489, 1.3]],                             // the camera comes down quickly, then the final frame holds (the insurance loop plays over it)
};
/* moments in the footage (frame numbers) */
const AT = { videoTextUntil: 40, fovText: 268, swerve: 378, hit: 388, clipsEnd: 432, coverText: LAST - 0.5 };   // coverText: the headline comes in with the insurance loop, as the camera lands
/* the footage always fills the screen (cover), on every screen shape */
const fitScale = (w, h, iw, ih) => Math.max(w / iw, h / ih);
/* on tall screens (phones) only the middle of the wide footage fits, so each shot is framed on what matters in it:
   [frame, point across the frame (0–1) kept in the centre]. Every shot stays centred except the last, which keeps the damaged front of the car in view. */
const FOCUS = [[0, 0.5], [432, 0.5], [440, 0.63], [489, 0.63]];   // phones only (MOBILE); every other screen stays centred
const MOBILE = matchMedia('(max-width: 760px)');
const focusAt = (f) => { let i = 0; while (i < FOCUS.length - 2 && f > FOCUS[i + 1][0]) i++; const [a, x0] = FOCUS[i], [b, x1] = FOCUS[i + 1]; return lerp(x0, x1, clamp((f - a) / (b - a))); };
const ZOOM_OUT = 0.82;                                // the 1440p view behind the lens shrinks to this
/* the see-through lens in frames 0–63, measured from the frames: [centre x, centre y (0–1 of the 1920×1080 frame), radius (share of its height)] */
const HOLE_AT = [[0.5073,0.5,0.5574],[0.5062,0.5,0.5444],[0.5062,0.5,0.5333],[0.5052,0.5,0.5204],[0.5042,0.5,0.5074],[0.5031,0.5,0.4944],[0.5021,0.5056,0.4815],[0.5021,0.5037,0.4704],[0.5,0.5056,0.4593],[0.499,0.5037,0.4463],[0.4979,0.5019,0.4333],[0.4969,0.5019,0.4204],[0.4969,0.5019,0.4093],[0.4958,0.5,0.3963],[0.4948,0.5019,0.3833],[0.4938,0.5037,0.3704],[0.4927,0.5037,0.3574],[0.4927,0.5037,0.3463],[0.4927,0.5019,0.3389],[0.4906,0.5019,0.3315],[0.4906,0.5019,0.3315],[0.4906,0.5,0.3278],[0.4896,0.5019,0.3259],[0.4885,0.5037,0.3241],[0.4885,0.5037,0.3204],[0.4875,0.5037,0.3185],[0.4875,0.5037,0.3148],[0.4865,0.5019,0.313],[0.4854,0.5037,0.3074],[0.4854,0.5019,0.3037],[0.4854,0.5019,0.2926],[0.4844,0.5019,0.2796],[0.4844,0.5037,0.2685],[0.4844,0.5019,0.2574],[0.4844,0.5019,0.2463],[0.4833,0.5019,0.2333],[0.4844,0.5,0.2241],[0.4854,0.4981,0.2148],[0.4854,0.5,0.2074],[0.4865,0.4981,0.2019],[0.4875,0.5,0.1963],[0.4875,0.5,0.1889],[0.4885,0.4981,0.1833],[0.4896,0.5,0.1778],[0.4896,0.5,0.1704],[0.4906,0.5,0.1648],[0.4906,0.5,0.1611],[0.4906,0.5019,0.1537],[0.4917,0.5,0.1481],[0.4927,0.5019,0.1426],[0.4938,0.5,0.137],[0.4927,0.5037,0.1352],[0.4938,0.5037,0.1333],[0.4948,0.5037,0.1315],[0.4948,0.5056,0.1315],[0.4958,0.5074,0.1333],[0.4958,0.5093,0.1333],[0.4969,0.5111,0.1315],[0.4979,0.5111,0.1259],[0.499,0.5111,0.1204],[0.5,0.5093,0.1148],[0.5,0.5074,0.1111],[0.501,0.5074,0.1056],[0.501,0.5037,0.0981]];
const holeAt = (f) => { const i = Math.min(HOLE - 1, Math.floor(f)), k = clamp(f - i), a = HOLE_AT[i], b = HOLE_AT[i + 1]; return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]; };

/* glass in the lens opening: the view behind is seen through a thick, coated front element —
   bent and split into colour toward the rim, a cool fresnel glow round the edge, a soft reflection arc
   from the upper left, a faint diagonal sheen and one small glint */
const GlassShader = {
  uniforms: { tDiffuse: { value: null }, uCenter: { value: new THREE.Vector2(0.5, 0.5) }, uRes: { value: new THREE.Vector2(1, 1) }, uRadius: { value: 1 }, uAmt: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 uCenter, uRes; uniform float uRadius, uAmt; varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uAmt < 0.001) { gl_FragColor = base; return; }
      vec2 d = vUv * uRes - uCenter * uRes; float L = length(d), r = L / uRadius, rr = clamp(r, 0.0, 1.0);
      vec2 dir = d / max(L, 1e-4), q = d / uRadius;                      // q: -1..1 across the glass, y up
      vec2 bend = -dir * pow(rr, 3.0) * 0.07 * uRadius / uRes * uAmt;      // thick glass: the edge magnifies
      vec2 ca = dir * pow(rr, 2.5) * 0.010 * uRadius / uRes * uAmt;        // and splits into colour
      vec3 col = vec3(texture2D(tDiffuse, vUv + bend - ca).r, texture2D(tDiffuse, vUv + bend).g, texture2D(tDiffuse, vUv + bend + ca).b);
      col *= mix(vec3(1.0), vec3(0.92, 0.96, 1.05), rr * rr * uAmt);       // the coating: a faint cool cast toward the rim
      float inside = 1.0 - smoothstep(0.995, 1.01, r);
      float fres = smoothstep(0.72, 1.0, rr);
      col += vec3(0.62, 0.68, 0.8) * fres * fres * 0.22 * uAmt;           // fresnel glow round the edge
      float arc = smoothstep(0.6, 0.8, length(q - vec2(0.2, -0.2))) * smoothstep(0.97, 0.84, length(q)) * smoothstep(-0.1, 0.7, (q.y - q.x) * 0.7);
      col += vec3(0.85, 0.9, 1.0) * arc * 0.26 * uAmt;                    // the reflection arc, upper left
      float s = (q.x + q.y) * 0.7071;
      col += vec3(0.9, 0.94, 1.0) * exp(-pow((s - 0.38) / 0.13, 2.0)) * 0.07 * uAmt;   // a faint diagonal sheen
      vec2 gq = q - vec2(-0.44, 0.47);
      col += vec3(1.0) * exp(-dot(gq, gq) / 0.0016) * 0.9 * uAmt;          // a small glint
      gl_FragColor = vec4(mix(base.rgb, col, inside), base.a);
    }`,
};

/* the night view: a looping night-drive video, cover-fitted, through the same lens pass as before
   (distortion, grain, vignette, night-vision divider). Its first frame (a small still) shows at once;
   the video itself (the original file, untouched) loads after the page has finished loading. */
async function nightView(canvas, { poster, video: src }) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.SRGBColorSpace;
  const still = await new THREE.TextureLoader().loadAsync(poster);
  still.colorSpace = THREE.SRGBColorSpace; still.minFilter = THREE.LinearMipmapLinearFilter; still.anisotropy = r.capabilities.getMaxAnisotropy();
  const mat = new THREE.MeshBasicMaterial({ map: still });
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); scene.add(plane);
  const composer = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }));
  composer.addPass(new RenderPass(scene, cam));
  const lens = new ShaderPass(LensShader); composer.addPass(lens);
  const glass = new ShaderPass(GlassShader); composer.addPass(glass);
  composer.addPass(new OutputPass());
  const imgA = still.image.width / still.image.height;

  const el = Object.assign(document.createElement('video'), { muted: true, loop: true, playsInline: true, preload: 'auto' });
  el.setAttribute('muted', ''); el.setAttribute('playsinline', '');
  let live = null, want = false;
  const v = {
    lens, glass, w: 0, h: 0, portrait: false, t: 0,
    render() { lens.uniforms.uTime.value = v.t; composer.render(); },
    play(on) { want = on && !reduced; if (!live) return; if (want) el.play().catch(() => {}); else el.pause(); },
  };
  const fit = (tex) => {
    if (!v.w || !v.h) return;                           // cover on wide screens; on portrait a band (fitScale): crop what overflows, keep it centred
    const iw = imgA * 1080, s = fitScale(v.w, v.h, iw, 1080), dw = iw * s, dh = 1080 * s;
    tex.repeat.set(Math.min(1, v.w / dw), Math.min(1, v.h / dh));
    tex.offset.set((1 - tex.repeat.x) / 2, (1 - tex.repeat.y) / 2);
    plane.scale.set(Math.min(1, dw / v.w), Math.min(1, dh / v.h), 1);
  };
  const load = () => {
    el.addEventListener('canplay', () => {
      if (live) return;
      live = new THREE.VideoTexture(el); live.colorSpace = THREE.SRGBColorSpace; live.minFilter = live.magFilter = THREE.LinearFilter;
      fit(live); mat.map = live; mat.needsUpdate = true; v.play(want);
    }, { once: true });
    el.src = src; el.load();
  };
  if (document.readyState === 'complete') load(); else addEventListener('load', load, { once: true });

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    v.w = w; v.h = h; v.portrait = w / h < 0.8;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);          // full sharpness on retina screens; one flat layer, so this stays cheap
    r.setPixelRatio(dpr); r.setSize(w, h, false); composer.setPixelRatio(dpr); composer.setSize(w, h);
    lens.uniforms.uAspect.value = w / h; glass.uniforms.uRes.value.set(w, h);
    fit(still); if (live) fit(live);
  };
  new ResizeObserver(resize).observe(canvas); resize();
  return v;
}

const frameIn = (id, t) => {
  const segs = PACE[id]; if (!segs) return -1;
  const sum = segs.reduce((s, x) => s + x[2], 0);
  let left = clamp(t) * sum;
  for (const [a, b, w] of segs) { if (left <= w) return a + (b - a) * (left / w); left -= w; }
  return segs[segs.length - 1][1];
};

/* narrow screens (phones, portrait tablets) see only a slice of the wide frame, so for the insurance beat the frame
   shrinks to fit the whole car and the ACKO mark round it across the width (frame x 350–1450), below the headline;
   its top and bottom edges fade into the black. FIT.m goes 0→1 with the camera's move down (frames 410–440). */
const FIT = { m: 0 };
const FIT_AT = [410, 440];
const isNarrow = (w, h) => w / h < 1.2;
const fitBox = (w, h, cover, m) => {
  const s1 = w / 1100, l = (a, b) => a + (b - a) * m, fw = l(cover.w, 1920 * s1);
  return { x: l(cover.x, w / 2 - 900 * s1), y: l(cover.y, h * 0.6 - 585 * s1), w: fw, h: (fw * 1080) / 1920, fade: 0.22 * m };
};

export async function initHighlights({ progress, beats }) {
  const section = document.getElementById('highlights'), canvas = section.querySelector('canvas[data-hx]');
  const $ = (s) => section.querySelector(s), $$ = (s) => [...section.querySelectorAll(s)];
  const world = await nightView(canvas, { poster: new URL('../assets/video/night-drive-poster.webp', import.meta.url).href, video: new URL('../assets/video/night-drive.mp4', import.meta.url).href });
  section.classList.add('ready');

  const seqEl = $('[data-hx-seq]');
  const seq = imageSequence(seqEl, { base: new URL('../assets/seq/full/f_', import.meta.url).href, count: LAST + 1, scale: fitScale, focus: (f) => (MOBILE.matches ? focusAt(f) : 0.5), place: (w, h, cover) => (FIT.m > 0 ? fitBox(w, h, cover, FIT.m) : null) });

  /* ── overlays ── */
  const arts = Object.fromEntries($$('[data-art]').map((a) => [a.dataset.art, a]));
  const rail = $$('.hx-rail li'), sticky = $('.hx-sticky'), wipeEl = $('.hx-wipe'), grip = $('.hx-grip');
  const total = beats.reduce((s, b) => s + b.w, 0);
  const goTo = (id) => { const b = beats.findIndex((x) => x.id === id); let a = 0; for (let j = 0; j < b; j++) a += beats[j].w; window.scrollTo({ top: section.offsetTop + ((a + beats[b].w * 0.62) / total) * (section.offsetHeight - innerHeight), behavior: reduced ? 'auto' : 'smooth' }); };
  rail.forEach((li) => { li.addEventListener('click', () => goTo(li.dataset.beat)); li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goTo(li.dataset.beat); } }); });

  /* ── the night-vision divider: yours to drag. Scrolling never moves it. ── */
  const W = { pos: 0.5, v: 0.5, amt: 0, drag: false, touched: false, since: -1, shownAs: -1 };
  const setFrom = (clientX) => { const r = sticky.getBoundingClientRect(); W.pos = clamp((clientX - r.left) / r.width, 0.06, 0.94); };
  grip.addEventListener('pointerdown', (e) => { W.drag = W.touched = true; section.classList.add('dragging', 'touched'); try { grip.setPointerCapture(e.pointerId); } catch {} setFrom(e.clientX); e.preventDefault(); });
  grip.addEventListener('pointermove', (e) => { if (W.drag) setFrom(e.clientX); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => grip.addEventListener(ev, () => { W.drag = false; section.classList.remove('dragging'); }));
  grip.addEventListener('keydown', (e) => { const d = e.key === 'ArrowLeft' ? -0.05 : e.key === 'ArrowRight' ? 0.05 : 0; if (d) { W.touched = true; section.classList.add('touched'); W.pos = clamp(W.pos + d, 0.06, 0.94); e.preventDefault(); } });

  // frames never compete with the page itself: they start once the page has finished loading
  /* ── the insurance ribbons: the logomark wrapped round the car, drawn in the final frame's own pixels. The canvas is
     placed exactly like that frame (same cover fit and framing); once the frame is on screen they draw themselves
     round the car, then a highlight runs along them ── */
  const loop = $('[data-hx-loop]'), LOOP = { on: false, raf: 0, t0: 0 };
  const placeLoop = () => {   // the same cover fit and framing as the canvas draws frame 489
    const w = sticky.clientWidth, h = sticky.clientHeight; if (!w || !h) return;
    const s = fitScale(w, h, 1920, 1080), iw = 1920 * s, fx = MOBILE.matches ? focusAt(LAST) : 0.5;
    const x = Math.min(0, Math.max(w - iw, w / 2 - fx * iw));
    loop.style.setProperty('--loop-x', iw > w + 0.5 ? `${((x / (w - iw)) * 100).toFixed(3)}%` : '50%');
    loop.style.setProperty('--loop-y', '0px');
    if (FIT.m > 0) {   // narrow screens, insurance beat: the same box the frame is drawn in
      const b = fitBox(w, h, { x, y: (h - 1080 * s) / 2, w: iw, h: 1080 * s }, FIT.m);
      Object.assign(loop.style, { objectFit: 'fill', maxWidth: 'none', inset: 'auto', left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
    } else Object.assign(loop.style, { objectFit: '', maxWidth: '', inset: '', left: '', top: '', width: '', height: '' });
  };
  new ResizeObserver(placeLoop).observe(sticky); placeLoop();
  const GROW = 1.5;   // seconds to wrap round the car
  const ribbonFrame = (now) => {
    const t = (now - LOOP.t0) / 1000, g = Math.min(1, t / GROW);
    drawRibbons(loop, reduced ? 1 : 1 - Math.pow(1 - g, 3), reduced ? 0 : Math.max(0, t - GROW));
    LOOP.raf = LOOP.on && !reduced ? requestAnimationFrame(ribbonFrame) : 0;
  };
  const showLoop = (on) => {
    if (on === LOOP.on) return; LOOP.on = on;
    if (on) { LOOP.t0 = performance.now(); cancelAnimationFrame(LOOP.raf); LOOP.raf = requestAnimationFrame(ribbonFrame); loop.classList.add('on'); }
    else { loop.classList.remove('on'); cancelAnimationFrame(LOOP.raf); LOOP.raf = 0; }
  };

  const start = () => { seq.preload(); };
  if (document.readyState === 'complete') start(); else addEventListener('load', start, { once: true });

  const ZOOM_IN = [410, 436]; let czShown = 0; const ease01 = (x) => x * x * (3 - 2 * x);
  const G = { amt: 0 };
  let visible = false, last = performance.now(), cur = '', text = null, zoomShown = -1, seqO = -1;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; last = performance.now(); if (!visible) { world.playing = false; world.play(false); showLoop(false); } }, { rootMargin: '60px' }).observe(section);

  const frame = (now) => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!visible || !world.w) return;

    let u = progress() * total, i = 0; while (i < beats.length - 1 && u > beats[i].w) { u -= beats[i].w; i++; }
    const id = beats[i].id, t = clamp(u / beats[i].w), f = frameIn(id, t);
    if (id !== cur) { cur = id; section.dataset.beat = id; rail.forEach((li) => li.classList.toggle('on', li.dataset.beat === id)); }

    /* ── the 1440p view: drawn while it is on screen (its own beat, and behind the lens) ── */
    const night = id === 'video' || (id === 'fov' && f <= HOLE);
    if (night !== world.playing) { world.playing = night; world.play(night && visible); }   // the night video runs only while it is on screen
    if (night) {
      world.t += dt;                                     // keeps the sensor grain alive
      world.lens.uniforms.uDistort.value = 0.1; world.lens.uniforms.uVignette.value = 0.5;
    }

    // night vision: the comparison fades in where you left the divider
    const comparing = id === 'video' && t > 0.06 && t < 0.88;
    if (comparing && W.since < 0) W.since = now; if (!comparing) W.since = -1;
    const held = (now - W.since) / 1000, nudge = comparing && !W.touched && held > 0.9 && held < 2.5 ? 0.06 * Math.sin(((held - 0.9) / 1.6) * TAU) : 0;    // a small nudge: it moves
    W.v = W.drag ? W.pos : damp(W.v, W.pos + nudge, 14, dt);
    W.amt = reduced ? (comparing ? 1 : 0) : damp(W.amt, comparing ? 1 : 0, 7, dt);
    world.lens.uniforms.uWipe.value = W.amt > 0.01 ? W.v : -1; world.lens.uniforms.uWipeAmt.value = W.amt;
    // as the video comes in, the 1440p view behind the lens scales down a little: the camera pulling back
    let zoom = id === 'fov' && f <= HOLE ? lerp(1, ZOOM_OUT, io3(clamp(f / HOLE))) : 1;
    if (zoom < 1) {   // on narrow screens the shrunk view must still fill the lens opening (no gap at its sides)
      const rPx = holeAt(clamp(f, 0, HOLE))[2] * 1080 * fitScale(world.w, world.h, 1920, 1080) + 4;
      zoom = Math.max(zoom, Math.min(1, rPx / (world.w / 2)), Math.min(1, rPx / (world.h / 2)));
    }

    // the glass sits exactly in the lens opening of the frame on screen (cover-fitted, then through the zoom above)
    const inLens = id === 'fov' && f <= HOLE;
    G.amt = reduced ? (inLens ? 1 : 0) : damp(G.amt, inLens ? 1 : 0, 10, dt);
    if (G.amt > 0.001) {
      const [hx, hy, hr] = holeAt(clamp(f, 0, HOLE)), s = fitScale(world.w, world.h, 1920, 1080);
      const px = (world.w - 1920 * s) / 2 + hx * 1920 * s, py = (world.h - 1080 * s) / 2 + hy * 1080 * s;
      const cx = world.w / 2 + (px - world.w / 2) / zoom, cy = world.h / 2 + (py - world.h / 2) / zoom;
      world.glass.uniforms.uCenter.value.set(cx / world.w, 1 - cy / world.h); world.glass.uniforms.uRadius.value = hr * 1080 * s / zoom;
    }
    world.glass.uniforms.uAmt.value = G.amt > 0.001 ? G.amt : 0;
    if (night) world.render();

    if (zoom !== zoomShown) { zoomShown = zoom; canvas.style.transform = zoom === 1 ? '' : `scale(${zoom.toFixed(4)})`; }

    /* ── the video, laid straight over the 1440p view (no fade) ── */
    const so = id === 'video' ? 0 : 1;
    if (so !== seqO) { seqO = so; seqEl.style.opacity = String(so); if (so) seq.invalidate(); }
    const narrow = isNarrow(sticky.clientWidth, sticky.clientHeight);
    const m = (id === 'lock' || id === 'cover') && narrow ? ease01(clamp((f - FIT_AT[0]) / (FIT_AT[1] - FIT_AT[0]), 0, 1)) : 0;
    if (Math.abs(m - FIT.m) > 0.0005 || (m === 0) !== (FIT.m === 0)) { FIT.m = m; seq.invalidate(); placeLoop(); }
    if (so) seq.draw(f / LAST);                          // draws only when the frame changes; the nearest loaded frame stands in meanwhile
    showLoop(visible && id === 'cover' && f >= AT.coverText);
    // insurance: as the camera comes down, the car eases lower and to the centre so the headline stays clear of it
    const cz = (id === 'lock' || id === 'cover') && !narrow ? ease01(clamp((f - ZOOM_IN[0]) / (ZOOM_IN[1] - ZOOM_IN[0]), 0, 1)) : 0;   // runs with the footage's own camera move (done while the camera lifts, frames 410–436, before the insurance part starts)
    if (Math.abs(cz - czShown) > 0.0005) { czShown = cz; section.style.setProperty('--cz', cz.toFixed(4)); }   // with the headline, on the final frame

    /* ── text follows the footage ── */
    const textId = id === 'video' ? 'video'
      : id === 'fov' ? (f < AT.videoTextUntil ? 'video' : f >= AT.fovText ? 'fov' : '')
      : f >= AT.swerve && f < AT.clipsEnd ? 'lock' : f >= AT.coverText ? 'cover' : '';
    if (textId !== text) { text = textId; for (const key in arts) arts[key].classList.toggle('on', key === textId); }

    section.style.setProperty('--wipe', W.v.toFixed(4)); wipeEl.classList.toggle('on', comparing);
    const pct = Math.round(W.v * 100); if (pct !== W.shownAs) { W.shownAs = pct; grip.setAttribute('aria-valuenow', pct); }
    section.classList.toggle('pov', id === 'video' || (id === 'fov' && f < AT.videoTextUntil));
  };
  requestAnimationFrame(frame);
}
