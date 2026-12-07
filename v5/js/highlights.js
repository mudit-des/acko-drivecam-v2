/* ──────────────────────────────────────────────────────────────────────────
 *  Highlights (v5) — one full-screen top-down scene, scrubbed by scroll.
 *    video  the view straight ahead, with a 1440p viewfinder
 *    fov    the view opens to 156°; the cars beside you come out of the dark
 *    lock   a car swerves into yours; the clip locks at the impact; you slow to a stop
 *    cover  the scene dims; a loop of light closes round the car; the ACKO shield lands
 *  The road loops and moves the whole time. Positions are functions of scroll (so it scrubs both
 *  ways); only the road and the tyres use time. Units: metres, +y ahead of the ego car.
 * ────────────────────────────────────────────────────────────────────────── */
import { clamp, lerp, damp, map, reduced } from './scene.js';
import { makePhotoSprites, makeTrafficSprites, drawCar } from './topcar.js';

const io3 = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const LANE = 3.6, ROAD = 10.8, CRUISE = 9, DASH = 3, PERIOD = 12, GANTRY = 84;
const APEX = { x: 0, y: 0.2 }, CONE_R = 17, CAR_HALF = 2.3;
const VIOLET = '111,71,234', VIOLET_HI = '167,139,255';
const SHIELD = new Path2D('M60 5c15 9 31 13 47 14v43c0 33-21 56-47 70C34 118 13 95 13 62V19c16-1 32-5 47-14z');
const MARK = [   // the ACKO logomark, back to front: [path, colour]
  [new Path2D('M168.83,44.06v38.35c0,2.94-1.37,5.49-4.14,7.25-34.68,22-60.94,31.24-70.12,33.81-12.67,3.55-19.38,3.18-20.48,3.1-23.13-1.62-62.1-32.45-62.1-32.45,0,0,31.79,7.52,105.26-26.34,13.77-6.35,29.15-13.2,47.02-21.22,0,0,3.9-1.63,4.56-2.5Z'), '#4e29bb'],
  [new Path2D('M166.79,42.99c.44-.27,1.03-.64,1.23-1.37.18-.66.1-1.48-.27-2.07-.68-1.08-1.81-1.8-3.06-2.59C130.01,14.97,103.75,5.72,94.56,3.15,81.89-.4,75.18-.03,74.09.05,50.96,1.67,11.99,32.5,11.99,32.5c0,0,31.79-7.52,105.26,26.34,2.36,1.09,4.78,2.19,7.24,3.32l40.13-18.02s1.48-.71,2.17-1.14Z'), '#926ff3'],
  [new Path2D('M49.22,63.28c.04-8.18,1.1-16.37,3.04-24.46,0,0,.26-1.01.26-1.01-14.47-3.3-25.13-3.99-31.54-3.99-5.29,0-8.09.46-9.05.66-1.72.37-2.94,1.69-3.81,2.81C2.96,43.94,0,53.41,0,63.28H0c0,9.87,2.96,19.34,8.13,25.98.87,1.11,2.08,2.44,3.81,2.81.96.2,3.76.66,9.05.66,6.4,0,17.07-.69,31.54-3.99,0,0-.26-1.01-.26-1.01-1.94-8.09-3-16.28-3.04-24.46Z'), '#b59cf5'],
];
// ambient traffic: [sprite index in sprites.amb (Bus, Truck, Van, Pickup), x (m), rel speed, loop length (m), start (m)]
const AMBIENT = [{ i: 0, x: -2 * LANE, rel: 0.35, span: 80, y0: 30 }, { i: 1, x: 2 * LANE, rel: 0.6, span: 96, y0: 70 }, { i: 2, x: -3 * LANE, rel: 0.45, span: 70, y0: 12 }, { i: 3, x: 3 * LANE, rel: 0.8, span: 62, y0: 40 }];
const PAINT = { ego: '#e8e9ec', a: '#2b2d33', m: '#9296a0' };
const SHADOW = { dir: -1, len: 0.5, dy: 0.2, color: '#000', op: 1 };

/** how much of the speed is lost after the impact (0 = cruising, 1 = stopped), and the distance the traffic gains meanwhile */
const slowing = (t) => io3(map(t, 0.42, 0.85));
const gained = (t) => { let a = 0; const n = 24; for (let i = 0; i < n; i++) a += slowing(((i + 0.5) / n) * t); return (a * t) / n; };

/** every moving part of the scene for one beat at progress t (0..1). Values meet at the beat boundaries. */
function stateAt(id, t) {
  const s = { h: 14, cone: 1, view: 0, arc: 0, vf: 1, a: { x: -LANE, y: 9 }, m: { x: LANE, y: 6.5, head: 0, steer: 0 }, burst: 0, ring: 0, chip: 0, fade: 1, dim: 0, shield: 0, box: 0, lit: false, brake: 0, mBrake: 0, jolt: 0, since: 0, kick: 0, egoX: 0, mark: 0, markA: 1, split: 0, film: 0, zoom: 0 };
  if (id === 'video') { s.vf = 0.35 + 0.65 * map(t, 0, 0.3); s.cone = map(t, 0, 0.2); s.view = 0; s.split = 1 - io3(map(t, 0.1, 0.9)); }
  else if (id === 'fov') { s.h = lerp(14, 78, io3(map(t, 0.2, 0.8))); s.arc = map(t, 0.3, 0.5) * (1 - map(t, 0.9, 1)); }
  else if (id === 'lock') {
    s.h = lerp(78, 14, io3(map(t, 0, 0.2))); s.lit = true; s.vf = 1 - slowing(t);
    const sw = io3(map(t, 0.1, 0.42)), away = io3(map(t, 0.5, 0.92)), d = 22 * gained(t);
    s.a.y = 9 + d;
    s.m.x = lerp(lerp(LANE, 0.15, sw), LANE, away); s.m.y = lerp(lerp(6.5, 2 * CAR_HALF - 0.05, sw), 8, away) + d;
    s.m.head = -0.3 * Math.sin(Math.PI * sw) * (1 - away); s.m.steer = -0.32 * Math.sin(Math.PI * sw);
    const k = t - 0.42; s.since = Math.max(0, k); s.kick = k > 0 ? Math.sin(Math.min(1, k / 0.04) * Math.PI / 2) * Math.exp(-k * 9) : 0;
    s.jolt = k > 0 ? 0.05 * Math.exp(-k * 12) * Math.sin(k * 70) : 0; s.egoX = -0.32 * s.kick; s.m.x += 0.4 * s.kick; s.m.head += 0.12 * s.kick;
    s.burst = map(t, 0.42, 0.44) * (1 - map(t, 0.46, 0.7)); s.chip = map(t, 0.5, 0.6);
    s.brake = map(t, 0.42, 0.46) * (1 - 0.15 * map(t, 0.85, 1)); s.mBrake = map(t, 0.45, 0.5) * 0.9;
  } else if (id === 'see') {
    // the traffic comes back, the car pulls away again, the view opens wide and becomes the dashcam's footage frame
    const d = 22 * (gained(1) + 1 + 0.6 * t); s.lit = true; s.mark = 1; s.markA = 1 - io3(map(t, 0, 0.3));
    s.vf = io3(map(t, 0.05, 0.4)); s.fade = io3(map(t, 0.1, 0.4)); s.a.y = 9 + d; s.m.x = LANE; s.m.y = 8 + d;
    s.h = lerp(14, 78, io3(map(t, 0.15, 0.6))); s.cone = io3(map(t, 0.1, 0.35)); s.arc = map(t, 0.5, 0.65) * (1 - map(t, 0.85, 1)); s.film = 0; s.dim = 0; s.zoom = 0;
  } else {
    const d = 22 * (gained(1) + t); s.h = lerp(14, 0, io3(map(t, 0, 0.3))); s.cone = 1 - map(t, 0, 0.3); s.lit = true; s.vf = 0;
    s.a.y = 9 + d; s.m.x = LANE; s.m.y = 8 + d; s.fade = 1 - map(t, 0, 0.3); s.chip = 1 - map(t, 0, 0.3);
    s.dim = map(t, 0, 0.5) * 0.4; s.mark = map(t, 0.22, 0.92); s.brake = 0.15 * (1 - map(t, 0, 0.5));
  }
  return s;
}

export async function initHighlights({ progress, beats }) {
  const section = document.getElementById('highlights');
  const $ = (q) => section.querySelector(q), $$ = (q) => [...section.querySelectorAll(q)];
  const canvas = $('canvas.hx-scene'), sticky = $('.hx-sticky'), ctx = canvas.getContext('2d');
  const loopBar = document.querySelector('.loopbar'), loopSegs = loopBar ? [...loopBar.querySelectorAll('.loopbar-segs i')] : null;
  const arts = Object.fromEntries($$('[data-art]').map((a) => [a.dataset.art, a]));
  const rail = $$('.hx-rail li'), numFov = $('[data-hx-num="fov"]');
  const total = beats.reduce((s, b) => s + b.w, 0);
  section.classList.add('ready');
  // the first beat is the view through the lens (3D, windscreen), lifting out to this 2D top-down scene; if it can't load, the top-down scene opens the section as before
  let pov = null; const povCanvas = $('canvas.hx-pov');
  if (false && povCanvas) import('./pov.js').then((m) => m.createPov(povCanvas)).then((p) => { pov = p; }).catch((e) => console.warn('[DriveCam] lens view unavailable', e));

  /* ── layout, in CSS pixels ── */
  const V = { W: 0, H: 0, dpr: 1, s: 40, cx: 0, ey: 0 };
  let sprites = null, spriteKey = '', building = false, grain = null;
  const grainTile = () => {            // asphalt grain: one tile, repeated
    const n = Math.round(256 * V.dpr), c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d');
    x.fillStyle = '#1a1b1d'; x.fillRect(0, 0, n, n); const id = x.getImageData(0, 0, n, n), d = id.data;
    for (let i = 0; i < d.length; i += 4) { const g = (Math.random() - 0.5) * 20 + (Math.random() < 0.012 ? 22 : 0); d[i] += g; d[i + 1] += g; d[i + 2] += g; } x.putImageData(id, 0, 0);
    return c;
  };
  let bgC = null, fxC = null;
  const buildLayers = () => {            // the parts of the road that never move are painted once
    const { W, H, dpr } = V, mk = () => { const c = document.createElement('canvas'); c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); const x = c.getContext('2d'); x.scale(dpr, dpr); return [c, x]; };
    let x; [bgC, x] = mk(); x.fillStyle = '#16171a'; x.fillRect(0, 0, W, H); x.save(); x.scale(1 / dpr, 1 / dpr); x.fillStyle = x.createPattern(grain, 'repeat'); x.fillRect(0, 0, W * dpr, H * dpr); x.restore();
    [fxC, x] = mk(); x.globalCompositeOperation = 'lighter'; const pl = x.createRadialGradient(V.cx, V.ey - 2 * V.s, 0, V.cx, V.ey - 2 * V.s, 9 * V.s); pl.addColorStop(0, 'rgba(255,255,255,.07)'); pl.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = pl; x.fillRect(0, 0, W, H); x.globalCompositeOperation = 'source-over';
    const vg = x.createRadialGradient(W * 0.65, H * 0.55, H * 0.3, W * 0.65, H * 0.55, Math.max(W, H) * 0.72); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.6)'); x.fillStyle = vg; x.fillRect(0, 0, W, H);
  };
  const layout = () => {
    const W = sticky.clientWidth, H = sticky.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2), wide = W > 800;
    if (!W || !H) return;
    const changed = W !== V.W || H !== V.H || dpr !== V.dpr;
    V.W = W; V.H = H; V.dpr = dpr;
    V.s = wide ? Math.min(0.0606 * H, (W * 0.44) / ROAD) : Math.min(0.0606 * H, W / 10);
    V.cx = wide ? W * 0.68 : W / 2; V.ey = (wide ? 0.7 : 0.5) * H;
    if (changed) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); grain = grainTile(); }
    if (changed || !bgC) buildLayers();
    const key = `${V.s.toFixed(1)}|${dpr}`;
    if (key !== spriteKey && !building) {
      building = true;
      Promise.all([makeTrafficSprites({ name: 'Sedan', s: V.s, cam: true }), ...['Taxi', 'SUV', 'Bus', 'Pickup', 'Taxi', 'SUV'].map((name) => makeTrafficSprites({ name, s: V.s }))])
        .then(([ego, a, m, ...amb]) => { sprites = { ego, a, m, amb }; spriteKey = key; })
        .catch((e) => console.warn('[DriveCam] car art failed', e)).finally(() => { building = false; });
    }
  };
  new ResizeObserver(layout).observe(sticky); layout();

  /* the last beat shrinks the scene into a box that lands exactly where Proof's footage frame sits, then becomes it.
     The Proof section is pulled up under the end of this one so the two line up at the moment this section lets go. */
  const story = null, pframe = null;   // the Sees-what-you-saw hand-off into Proof is gone: this section just ends and the page scrolls on
  const dock = { x: 0, y: 0, w: 0, h: 0, ok: false, S: null };
  const pcv = story && story.querySelector('.ptl-canvas');   // Proof's own canvas: the shrinking box turns into its first story
  const boxEl = document.createElement('div'); boxEl.className = 'hx-box'; boxEl.setAttribute('aria-hidden', 'true'); sticky.appendChild(boxEl);
  const layoutDock = () => {
    if (!story || !pframe || !V.H) return;
    const fr = pframe.getBoundingClientRect(), sr = story.getBoundingClientRect(); if (!fr.width) return;
    const off = fr.top - sr.top, top = Math.max(110, V.H - fr.height - 28);
    Object.assign(dock, { x: fr.left, y: top, w: fr.width, h: fr.height, ok: true });
    story.style.marginTop = `-${Math.round(V.H + off - top)}px`;
  };
  new ResizeObserver(layoutDock).observe(document.documentElement); addEventListener('load', layoutDock); layoutDock();
  const shrink = (box) => {
    const c = canvas.style;
    if (box < 0.001 || !dock.ok) { dock.S = null; c.transform = ''; c.clipPath = ''; boxEl.style.opacity = 0; return; }
    const { W, H } = V, asp = dock.w / dock.h, sw = Math.min(W, H * asp), sh = sw / asp, sx = clamp(V.cx - sw / 2, 0, W - sw), sy = clamp(V.ey - 0.74 * sh, 0, H - sh);
    const D = { x: lerp(0, dock.x, box), y: lerp(0, dock.y, box), w: lerp(W, dock.w, box), h: lerp(H, dock.h, box) }, k = D.w / lerp(W, sw, box);
    const S = { x: lerp(0, sx, box), y: lerp(0, sy, box), w: lerp(W, sw, box) }; S.h = S.w * D.h / D.w; dock.S = S; const r = 18 * box;
    c.transformOrigin = '0 0'; c.transform = `translate(${(D.x - S.x * k).toFixed(2)}px, ${(D.y - S.y * k).toFixed(2)}px) scale(${k.toFixed(5)})`;
    c.clipPath = `inset(${S.y.toFixed(1)}px ${(W - S.x - S.w).toFixed(1)}px ${(H - S.y - S.h).toFixed(1)}px ${S.x.toFixed(1)}px round ${(r / k).toFixed(2)}px)`;
    Object.assign(boxEl.style, { left: D.x + 'px', top: D.y + 'px', width: D.w + 'px', height: D.h + 'px', borderRadius: r + 'px', opacity: box });
  };

  const shade = $('.hx-shade');

  /* Past the milestone in the last beat the zoom-out is a move of its own, not a scrub: it plays on a clock (about 1.1 s) while the page is carried
     down to where Proof's frame sits. Scrolling back up well clear of the end plays it in reverse. */
  const MILESTONE = 0.6, DOCK_MS = 1100, UNDOCK_MS = 700;
  let lastY = 0, dockOn = false, armed = true, boxV = 0, boxFrom = 0, boxT0 = 0, lock = 0;
  const endY = () => section.offsetTop + section.offsetHeight - V.H;
  const block = (e) => { if (performance.now() < lock) e.preventDefault(); };
  addEventListener('wheel', block, { passive: false }); addEventListener('touchmove', block, { passive: false });
  addEventListener('keydown', (e) => { if (performance.now() < lock && [' ', 'ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'End', 'Home'].includes(e.key)) e.preventDefault(); });
  const carry = () => {                                        // scroll to the end of this section on the same clock and curve as the zoom-out
    const from = scrollY, to = endY(), t0 = performance.now(), dur = reduced ? 1 : DOCK_MS; lock = t0 + dur + 60;
    const step = (now) => { const k = clamp((now - t0) / dur); scrollTo({ top: from + (to - from) * io3(k), behavior: 'instant' }); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };
  const setDock = (on, quiet) => {
    if (on === dockOn) return; dockOn = on; if (on) dispatchEvent(new CustomEvent('drivecam:dock')); boxFrom = boxV; boxT0 = performance.now();
    if (quiet) { boxV = on ? 1 : 0; boxFrom = boxV; boxT0 = -1e9; } else if (on) carry();
  };
  const goTo = (id) => { const b = beats.findIndex((x) => x.id === id); let a = 0; for (let j = 0; j < b; j++) a += beats[j].w; window.scrollTo({ top: section.offsetTop + ((a + beats[b].w * 0.62) / total) * (section.offsetHeight - innerHeight), behavior: reduced ? 'auto' : 'smooth' }); };
  rail.forEach((li) => { li.addEventListener('click', () => goTo(li.dataset.beat)); li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goTo(li.dataset.beat); } }); });

  /* ── drawing helpers: world metres to screen pixels ── */
  const rp = (v) => Math.round(v * V.dpr) / V.dpr;
  const X = (m) => V.cx + m * V.s, Y = (m) => V.ey - m * V.s;
  const lit = { a: 0, m: 0 };
  let zEgo = 0, last = performance.now(), visible = false, cur = '', lastDeg = -1, prevId = '', prevT = 0, shake = 0, pS = 0, first = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; last = performance.now(); }, { rootMargin: '60px' }).observe(section);

  const road = () => {
    const { W, H, s, ey } = V;
    ctx.drawImage(bgC, 0, 0, W, H);                                                                       // asphalt, edge to edge
    const aheadM = ey / s + PERIOD, behindM = (H - ey) / s + PERIOD, off = zEgo % PERIOD;
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    for (let k = -6; k <= 4; k++) {
      const lx = k * LANE + LANE / 2, edge = Math.abs(lx) > ROAD / 2 - 0.2 && Math.abs(lx) < ROAD / 2 + 0.2;
      if (edge) { ctx.fillRect(X(lx) - 0.09 * s, 0, 0.18 * s, H); continue; }
      if (X(lx) < (W > 800 ? W * 0.36 : -s) || X(lx) > W + s) continue;   // keep the copy side clean
      for (let my = -off - PERIOD * Math.ceil(behindM / PERIOD); my < aheadM; my += PERIOD) ctx.fillRect(Math.round((X(lx) - 0.07 * s) * V.dpr) / V.dpr, Math.round(Y(my + DASH) * V.dpr) / V.dpr, 0.14 * s, DASH * s);
    }
    // the shadow of an overhead gantry, now and then
    const gOff = ((zEgo % GANTRY) + GANTRY) % GANTRY;
    for (let my = -gOff - GANTRY; my < aheadM; my += GANTRY) { const top = Y(my + 4), h = 4 * s, g = ctx.createLinearGradient(0, top, 0, top + h); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.35, 'rgba(0,0,0,.3)'); g.addColorStop(0.65, 'rgba(0,0,0,.3)'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, top, W, h); }
    ctx.drawImage(fxC, 0, 0, W, H);
  };

  const cone = (st, jolt) => {
    if (st.cone < 0.002 || st.h < 0.5) return;
    const ax = X(APEX.x), ay = Y(APEX.y), R = CONE_R * V.s;
    const sector = (h) => { const r = (h * Math.PI) / 180 + jolt; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.arc(ax, ay, R, -Math.PI / 2 - (h * Math.PI) / 180 + jolt, -Math.PI / 2 + (h * Math.PI) / 180 + jolt); ctx.closePath(); };
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const [h, a] of [[st.h, 0.28], [st.h * 0.5, 0.22]]) { const g = ctx.createRadialGradient(ax, ay, 0, ax, ay, R); g.addColorStop(0, `rgba(${VIOLET},${a * st.cone})`); g.addColorStop(0.6, `rgba(${VIOLET},${a * 0.4 * st.cone})`); g.addColorStop(1, `rgba(${VIOLET},0)`); ctx.fillStyle = g; sector(h); ctx.fill(); }
    // the edges of the view
    const e = ctx.createRadialGradient(ax, ay, 0, ax, ay, R); e.addColorStop(0, `rgba(${VIOLET_HI},${0.6 * st.cone})`); e.addColorStop(1, `rgba(${VIOLET_HI},0)`); ctx.strokeStyle = e; ctx.lineWidth = 1.1;
    for (const sg of [-1, 1]) { const a = -Math.PI / 2 + sg * (st.h * Math.PI) / 180 + jolt; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + Math.cos(a) * R, ay + Math.sin(a) * R); ctx.stroke(); }
    ctx.restore();
    if (st.arc > 0.01) { const r = 5.4 * V.s, h = (st.h * Math.PI) / 180; ctx.save(); ctx.strokeStyle = `rgba(255,255,255,${0.5 * st.arc})`; ctx.lineWidth = 1.2; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(ax, ay, r, -Math.PI / 2 - h, -Math.PI / 2 + h); ctx.stroke(); ctx.restore(); }
  };

  const viewfinder = (st) => {
    if (st.view < 0.01) return;
    const w = 5.6 * V.s, h = 3.4 * V.s, x = X(0) - w / 2, y = Y(12) - h / 2, c = 0.7 * V.s;
    ctx.save(); ctx.globalAlpha = st.view; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y + c); ctx.lineTo(x, y); ctx.lineTo(x + c, y); ctx.moveTo(x + w - c, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + c); ctx.moveTo(x, y + h - c); ctx.lineTo(x, y + h); ctx.lineTo(x + c, y + h); ctx.moveTo(x + w - c, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - c); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.font = `400 ${Math.max(12, 0.42 * V.s)}px Euclid, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('1440p', x + w / 2, y + h / 2); ctx.restore();
  };

  const impact = (st) => {
    if (st.burst < 0.01 && st.since > 0.2) return;
    if (st.since <= 0) return;
    const px = X(0.1 + st.egoX * 0.5), py = Y(CAR_HALF), q = st.since, e = 1 - Math.exp(-q * 14);   // q: scroll since the impact; e: how far the shock has travelled
    ctx.save(); ctx.translate(px, py);
    ctx.globalCompositeOperation = 'lighter';
    const flash = Math.exp(-q * 28), R = 2.2 * V.s, g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);    // one soft flash
    g.addColorStop(0, `rgba(255,255,255,${0.42 * flash})`); g.addColorStop(0.4, `rgba(190,170,255,${0.18 * flash})`); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    const fade = 1 - map(q, 0.02, 0.2);                                                                  // two rings of shock, thin
    ctx.lineWidth = 1.2; ctx.strokeStyle = `rgba(255,255,255,${0.55 * fade})`; ctx.beginPath(); ctx.arc(0, 0, V.s * (0.4 + 3.4 * e), 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = `rgba(${VIOLET_HI},${0.5 * fade})`; ctx.beginPath(); ctx.arc(0, 0, V.s * (0.2 + 2.2 * e), 0, Math.PI * 2); ctx.stroke();
    ctx.lineCap = 'round'; ctx.lineWidth = 1.5;                                                          // sparks: short streaks that fly out and cool
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + Math.sin(i * 12.9) * 0.35, v = 1.2 + 2.6 * ((Math.sin(i * 78.2) + 1) / 2), d = V.s * v * e, len = V.s * 0.5 * (1 - e) * (0.5 + ((i * 7) % 5) / 5), al = (1 - map(q, 0.03, 0.2)) * 0.9;
      if (al <= 0) continue; ctx.strokeStyle = i % 3 ? `rgba(255,255,255,${al})` : `rgba(${VIOLET_HI},${al})`;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * d, Math.sin(a) * d); ctx.lineTo(Math.cos(a) * (d - len), Math.sin(a) * (d - len)); ctx.stroke();
    }
    ctx.restore();
  };

  const chip = (st) => {
    if (st.chip < 0.01) return;
    const f = Math.max(12, 0.34 * V.s), w = f * 8.4, h = f * 2.5, x = Math.max(10, X(-2.4) - w), y = V.ey - h / 2 + 0.3 * V.s, ee = io3(st.chip);
    ctx.save(); ctx.globalAlpha = st.chip; ctx.translate((1 - ee) * 14, 0);
    ctx.fillStyle = 'rgba(24,25,29,.74)'; ctx.beginPath(); ctx.roundRect(x, y, w, h, h / 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1; ctx.stroke();
    const ix = x + h * 0.5, iy = y + h / 2, lw = f * 0.78, lh = f * 0.6, close = io3(map(st.chip, 0.35, 1));      // a padlock that clicks shut
    ctx.strokeStyle = `rgb(${VIOLET_HI})`; ctx.lineWidth = f * 0.13; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(ix - lw * 0.28, iy - lh * 0.05 - close * 0 ); ctx.lineTo(ix - lw * 0.28, iy - lh * (0.45 + 0.25 * (1 - close))); ctx.arc(ix, iy - lh * (0.45 + 0.25 * (1 - close)), lw * 0.28, Math.PI, 0); ctx.lineTo(ix + lw * 0.28, iy - lh * (0.05 - 0.3 * (1 - close))); ctx.stroke();
    ctx.fillStyle = `rgb(${VIOLET_HI})`; ctx.beginPath(); ctx.roundRect(ix - lw / 2, iy - lh * 0.05, lw, lh, f * 0.14); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.font = `400 ${f}px Euclid, system-ui, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('Clip locked', x + h * 0.95, iy + 1); ctx.restore();
  };

  const pool = (st) => {                            // a faint violet pool of light under the car
    if (st.mark < 0.01) return;
    const g = ctx.createRadialGradient(V.cx, V.ey, 0, V.cx, V.ey, 6 * V.s); ctx.save(); ctx.globalCompositeOperation = 'lighter';
    g.addColorStop(0, `rgba(${VIOLET},${0.26 * st.mark})`); g.addColorStop(1, `rgba(${VIOLET},0)`); ctx.fillStyle = g; ctx.fillRect(V.cx - 7 * V.s, V.ey - 7 * V.s, 14 * V.s, 14 * V.s); ctx.restore();
  };

  /* The ACKO logomark, turned to point up the road, assembles round the car: its three pieces fly in from three sides, trace, fill, then a light sweeps across. */
  const FROM = [[0.9, 1.0], [-0.2, -1.1], [-1.0, 0.25]];        // where each piece starts (in mark widths), relative to its place
  const cover = (st) => {
    const p = st.mark; if (p < 0.002) return;
    const k = (8.6 * V.s * (1 + 0.3 * (1 - st.markA))) / 169, cx = V.cx, cy = V.ey - 0.3 * V.s;
    if (st.markA < 0.003) return;
    ctx.save(); ctx.globalAlpha = st.markA; ctx.translate(cx, cy); ctx.rotate(-Math.PI / 2); ctx.scale(k, k); ctx.translate(-84.5, -63.3);
    const done = map(p, 0.7, 1), glow = ctx.createRadialGradient(84, 63, 0, 84, 63, 190); glow.addColorStop(0, `rgba(${VIOLET},${0.34 * done})`); glow.addColorStop(1, `rgba(${VIOLET},0)`); ctx.fillStyle = glow; ctx.fillRect(-160, -160, 480, 400);
    MARK.forEach(([path, col], i) => {
      const come = io3(map(p, 0.0 + i * 0.07, 0.55 + i * 0.07)), fill = io3(map(p, 0.3 + i * 0.1, 0.72 + i * 0.1)), rest = 1 - come;
      ctx.save(); ctx.translate(84.5 + FROM[i][0] * 170 * rest * 0.55 - 84.5, 63.3 + FROM[i][1] * 130 * rest * 0.55 - 63.3); ctx.translate(84.5, 63.3); ctx.rotate(rest * (i - 1) * 0.5); ctx.translate(-84.5, -63.3);
      if (fill > 0) { ctx.globalAlpha = fill * 0.9; ctx.fillStyle = col; ctx.fill(path); }
      ctx.globalAlpha = (1 - fill * 0.8) * Math.min(1, come * 3); ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1.3 / k; ctx.lineJoin = 'round'; ctx.stroke(path);
      const sw = map(p, 0.82, 1);                                                                    // one sweep of light across the piece
      if (sw > 0 && sw < 1) { ctx.save(); ctx.clip(path); ctx.globalCompositeOperation = 'lighter'; const gx = -50 + 270 * sw, sg = ctx.createLinearGradient(gx - 36, 0, gx + 36, 0); sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,255,.3)'); sg.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = sg; ctx.fillRect(-60, -10, 300, 150); ctx.restore(); }
      ctx.restore();
    });
    ctx.restore();
  };

  /* 1440p: the left of a moving line is the footage at a poor quality (soft, blocky, grey, grainy); the right is sharp. Scrolling pulls the line left. */
  const small = document.createElement('canvas'), sctx = small.getContext('2d');
  const noise = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), id = x.createImageData(128, 128); for (let i = 0; i < id.data.length; i += 4) { const v = Math.random() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; } x.putImageData(id, 0, 0); return c; })();
  const splitFX = (frac, src = canvas) => {
    const cw = canvas.width, ch = canvas.height, dx = Math.round(V.W * frac * V.dpr), px = 7 * V.dpr;
    small.width = Math.ceil(cw / px); small.height = Math.ceil(ch / px); sctx.imageSmoothingEnabled = true; sctx.drawImage(src, 0, 0, src.width, src.height, 0, 0, small.width, small.height);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.beginPath(); ctx.rect(0, 0, dx, ch); ctx.clip();
    ctx.imageSmoothingEnabled = false; ctx.drawImage(small, 0, 0, small.width, small.height, 0, 0, cw, ch);
    ctx.globalCompositeOperation = 'saturation'; ctx.globalAlpha = 0.75; ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, dx, ch);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 0.16; ctx.fillStyle = ctx.createPattern(noise, 'repeat'); ctx.fillRect(0, 0, dx, ch);
    ctx.restore();
    ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
    const x = Math.round(V.W * frac), mid = V.H * 0.5;
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(x - 0.75, 0, 1.5, V.H);
    if (frac < 0.995) {
      ctx.fillStyle = 'rgba(20,21,25,.8)'; ctx.beginPath(); ctx.arc(x, mid, 17, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 4, mid - 5); ctx.lineTo(x - 9, mid); ctx.lineTo(x - 4, mid + 5); ctx.moveTo(x + 4, mid - 5); ctx.lineTo(x + 9, mid); ctx.lineTo(x + 4, mid + 5); ctx.stroke();
      ctx.font = '400 13px Euclid, system-ui, sans-serif'; ctx.textBaseline = 'middle'; const ly = V.H * 0.2;
      if (x > 90) { ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillText('480p', x - 12, ly); }
      if (x < V.W - 90) { ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.fillText('1440p', x + 12, ly); }
    }
  };

  /* the dashcam's footage frame: starts as the view the camera has, ends as the full-screen frame the road stories open into */
  const clockStr = () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`; };
  const filmFrame = (st) => {
    const f = st.film; if (f < 0.01) return;
    const { W, H } = V, mx = lerp(W * 0.3, 18, f), my = lerp(H * 0.34, 18, f), x = mx, y = my, w = W - mx * 2, h = H - my * 2, c = Math.min(34, w * 0.05);
    ctx.save(); ctx.globalAlpha = f;
    ctx.fillStyle = `rgba(0,0,0,${0.5 * (1 - f)})`; ctx.fillRect(0, 0, W, my); ctx.fillRect(0, H - my, W, my); ctx.fillRect(0, my, mx, H - my * 2); ctx.fillRect(W - mx, my, mx, H - my * 2);   // the world outside the frame goes dark
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.4; ctx.lineCap = 'round'; ctx.beginPath();
    ctx.moveTo(x, y + c); ctx.lineTo(x, y); ctx.lineTo(x + c, y); ctx.moveTo(x + w - c, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + c);
    ctx.moveTo(x, y + h - c); ctx.lineTo(x, y + h); ctx.lineTo(x + c, y + h); ctx.moveTo(x + w - c, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - c); ctx.stroke();
    const hud = io3(map(f, 0.5, 1)), fs = Math.max(11, Math.min(14, W * 0.011)); ctx.globalAlpha = hud * f; ctx.font = `400 ${fs}px Euclid, system-ui, sans-serif`; ctx.textBaseline = 'middle';
    const ty = y + c * 0.9 + 6; ctx.fillStyle = '#ff4a42'; ctx.beginPath(); ctx.arc(x + c + 6, ty, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.textAlign = 'left'; ctx.fillText('REC', x + c + 16, ty); ctx.textAlign = 'center'; ctx.fillText(clockStr(), W / 2, ty); ctx.textAlign = 'right'; ctx.fillText('1440p · 156° · Night', x + w - c - 6, ty);
    ctx.restore();
  };

  const frame = (now) => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!visible) {                                          // scrolled clear past (or above): leave the handoff in its settled state, never half-way
      if (story) { const done = progress() > 0.999; story.style.setProperty('--dock', done ? '1' : '0'); if (done) { canvas.style.opacity = 0; boxEl.style.opacity = 0; } }
      return;
    }
    if (!V.W || !grain) return;

    pS = first ? progress() : (Math.abs(progress() - pS) < 1e-4 ? progress() : damp(pS, progress(), 16, dt)); first = false;
    let u = pS * total, i = 0; while (i < beats.length - 1 && u > beats[i].w) { u -= beats[i].w; i++; }
    const id = beats[i].id, t = clamp(u / beats[i].w), st = stateAt(id, t);
    if (id !== cur) { cur = id; section.dataset.beat = id; rail.forEach((li) => li.classList.toggle('on', li.dataset.beat === id)); }
    if (id === 'lock' && loopSegs) {       // loop recording: the write head sweeps the strip, then the impact locks the clip it is on (amber)
      const head = t < 0.46 ? ((t / 0.46) * 12) % 10 : 2, lk = map(t, 0.44, 0.54);
      loopSegs.forEach((sg, i) => { const behind = (head - i + 10) % 10; sg.style.setProperty('--v', (t < 0.02 ? 0.55 : Math.max(0.55, 1 - behind / 4)).toFixed(3)); });
      loopBar.style.setProperty('--lk', lk.toFixed(3));
    }
    for (const key in arts) { // the words are scrubbed too: they come in and go out with the scroll
      const on = key === id, e = on ? io3(map(t, 0, 0.16)) * (id === 'cover' ? 1 : id === 'see' ? 1 - io3(map(t, 0.48, 0.64)) : 1 - io3(map(t, 0.84, 1))) : 0, st2 = arts[key].style;
      st2.opacity = e.toFixed(3); st2.transform = `translate3d(0, calc(-50% + ${((1 - e) * (on && t > 0.5 ? -22 : 22)).toFixed(1)}px), 0)`; st2.visibility = e > 0.002 ? 'visible' : 'hidden';
    }
        prevId = id; prevT = t; shake = Math.max(0, shake - dt);

    if (!reduced) zEgo += CRUISE * st.vf * dt;
    const sh = 0;

    // the lens view: windscreen for the first beat, lifting out of the car at the start of the second; the 2D scene fades in over its last part
    let top = 1;
    if (pov) {
      const lift = id === 'video' ? 0 : id === 'fov' ? io3(map(t, 0, 0.32)) : 1;
      top = map(lift, 0.7, 1); canvas.style.opacity = id === 'video' ? 1 : top.toFixed(3);
      if (lift < 0.999) pov.frame(dt, lift);
      if (top < 0.002) {
        ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0); ctx.clearRect(0, 0, V.W, V.H);
        if (st.split > 0.001) splitFX(st.split, pov.canvas);
        return;
      }
    } else canvas.style.opacity = 1;

    ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
    ctx.save(); const pz = (1 + 0.018 * st.kick) * Math.exp(st.zoom * Math.log(11)), zy = V.ey - 0.7 * V.s; ctx.translate(V.cx, zy); ctx.scale(pz, pz); ctx.translate(-V.cx, -zy);   // a small punch at impact; at the end the view pushes into the camera   // a small punch at the moment of impact
    road(); cone(st, st.jolt); pool(st);

    if (sprites) {
      const ang = (c) => (Math.atan2(Math.abs(c.x - APEX.x), c.y - APEX.y) * 180) / Math.PI;
      lit.a = damp(lit.a, st.lit || st.h > ang(st.a) ? 1 : 0, 9, dt); lit.m = damp(lit.m, st.lit || st.h > ang(st.m) ? 1 : 0, 9, dt);
      const lo = 0.12;
      AMBIENT.forEach((v, i) => {                       // the other lanes: slower and faster traffic drifting past, dim, decorative
        const sp = sprites.amb[v.i]; if (!sp) return;
        const y = ((((v.y0 - zEgo * v.rel) % v.span) + v.span) % v.span) - v.span * 0.35 + (st.a.y - 9) * 0.0;
        if (Y(y) < -sp.len * V.s || Y(y) > V.H + sp.len * V.s || X(v.x) < -3 * V.s || X(v.x) > V.W + 3 * V.s) return;
        drawCar(ctx, sp, { x: rp(X(v.x)), y: rp(Y(y)), lit: v.lit ?? 0.6, alpha: st.fade });
      });
      drawCar(ctx, sprites.a, { x: rp(X(st.a.x)), y: rp(Y(st.a.y)), lit: lerp(lo, 1, lit.a), alpha: st.fade });
      drawCar(ctx, sprites.m, { x: rp(X(st.m.x)), y: rp(Y(st.m.y)), heading: st.m.head, steer: st.m.steer, lit: lerp(lo, 1, lit.m), alpha: st.fade, brake: st.mBrake });
      if (st.dim > 0.001) { ctx.fillStyle = `rgba(0,0,0,${st.dim})`; ctx.fillRect(-20, -20, V.W + 40, V.H + 40); }
      cover(st);
      drawCar(ctx, sprites.ego, { x: rp(X(st.egoX)), y: rp(Y(0)), heading: st.jolt, lit: 1, brake: st.brake });
    }
    impact(st);   // the 'Clip locked' pill is gone: the loop-recording strip says it now
    ctx.restore();

    if (st.zoom > 0.5) { ctx.fillStyle = `rgba(0,0,0,${io3(map(st.zoom, 0.55, 1))})`; ctx.fillRect(0, 0, V.W, V.H); }   // the lens goes dark as we arrive
    if (st.split > 0.001) splitFX(st.split);
    filmFrame(st);
    // the box hands over to Proof's own frame once this section lets go (they move together from there, so the swap never jumps)
    const eY = endY(), over = scrollY - eY;
    if (id === 'see') {
      if (t < MILESTONE - 0.08 || scrollY > lastY + 3) armed = true;   // free again once the user is clearly before the milestone, or heads back down
      if (!dockOn && armed && t > MILESTONE) setDock(true, over >= 0);          // arrived already past the end (a link, a reload): no ride
      else if (dockOn && over < -0.35 * V.H) { setDock(false); armed = false; }   // back-scrolled: stay free until the user is clearly before the milestone again
    } else { armed = true; if (dockOn) setDock(false, true); }
    lastY = scrollY;
    boxV = lerp(boxFrom, dockOn ? 1 : 0, io3(clamp((performance.now() - boxT0) / (dockOn ? (reduced ? 1 : DOCK_MS) : UNDOCK_MS))));
    const handoff = id === 'see' && dockOn ? map(over, 4, 0.3 * V.H) : 0, box = id === 'see' || boxV > 0 ? boxV : 0;
    shrink(box);
    if (dock.S && pcv && pcv.width > 1 && boxV > 0.05) {          // as soon as it leaves full screen, the footage becomes the red-light story
      const a = io3(map(boxV, 0.06, 0.3)), S = dock.S; ctx.save(); ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0); ctx.globalAlpha = a; ctx.drawImage(pcv, S.x, S.y, S.w, S.h); ctx.restore();
    }
    canvas.style.opacity = 1 - handoff; boxEl.style.opacity = box * (1 - handoff); if (rail[0]) rail[0].parentElement.style.opacity = 1 - box; if (shade) shade.style.opacity = 1 - box;
    if (story) story.style.setProperty('--dock', handoff.toFixed(3));

    const deg = Math.round(id === 'fov' ? st.h * 2 : 156); if (numFov && deg !== lastDeg) { lastDeg = deg; numFov.textContent = deg; }
  };
  requestAnimationFrame(frame);
}
