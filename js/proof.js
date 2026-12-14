/* ──────────────────────────────────────────────────────────────────────────
 *  Proof — the three moments, played in the same top-down world as Highlights (same road, same cars, same violet view),
 *  inside the dashcam's footage frame. One small canvas; each story loops: ~6 s of action, a short hold, then again.
 *    0  Wrong challan   the signal ahead is green, you cross on it, cross traffic waits
 *    1  The cut-in      a car swings in from the right lane and brakes; the gap is measured
 *    2  Other's story   a car comes across into your lane; impact, clip locks; both paths drawn
 *  Units: metres, +y ahead of the ego car. Positions are functions of progress u (0..1), speeds only move the road.
 * ────────────────────────────────────────────────────────────────────────── */
import { makeTrafficSprites, drawCar } from './topcar.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const map = (v, a, b) => clamp((v - a) / (b - a));
const io3 = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const LANE = 3.6, ROAD = 10.8, PERIOD = 12, DASH = 3, CAR_HALF = 2.4, VIEW_M = 25;
const VIOLET = '111,71,234', VIOLET_HI = '167,139,255', AMBER = '240,178,74';
const DUR = 8.4, PLAY = 0.8;                       // seconds per loop; share of it that is action

/* how fast the road runs past (m per unit u), per story; z is its running total */
const SPEED = [() => 36, (u) => 34 * (1 - 0.9 * io3(map(u, 0.5, 0.85))), (u) => 34 * (1 - io3(map(u, 0.56, 0.78)))];
const Z = SPEED.map((sp) => { const n = 240, t = [0]; for (let i = 1; i <= n; i++) t.push(t[i - 1] + sp((i - 0.5) / n) / n); return (u) => { const f = clamp(u) * n, i = Math.min(n - 1, Math.floor(f)); return lerp(t[i], t[i + 1], f - i); }; });

const J0 = 22;                                      // story 0: the junction's centre, in road metres from the start
const BRAKE = 0.82;

/** every moving part for story k at progress u */
function stateAt(k, u) {
  const z = Z[k](u), s = { z, cars: [], trails: [], burst: 0, since: 0, gap: 0, chip: 0, junction: null, signal: 0, kick: 0, egoBrake: 0, egoY: 0 };
  if (k === 0) {
    const jy = J0 - z;
    s.junction = jy; s.signal = 1;
    s.cars.push({ id: 'a', x: -7.4, y: jy - 1.8, heading: Math.PI / 2, brake: 0.85 }, { id: 'b', x: 8.2, y: jy + 1.8, heading: -Math.PI / 2, brake: 0.85 });
  } else if (k === 1) {
    const sw = io3(map(u, 0.16, 0.5)), brk = io3(map(u, 0.5, 0.8)), y = lerp(lerp(6.6, 10, sw), 6.2, brk);
    s.cars.push({ id: 'a', x: lerp(LANE, 0, sw), y, heading: -0.24 * Math.sin(Math.PI * sw), brake: map(u, 0.5, 0.56) });
    s.egoBrake = map(u, 0.53, 0.6); s.gap = map(u, 0.62, 0.7);
    s.gapM = y - 2 * CAR_HALF;
    s.trails = [{ amber: true, f: (v) => { const w = io3(map(v, 0.16, 0.5)), y2 = lerp(lerp(6.6, 10, w), 6.2, io3(map(v, 0.5, 0.8))); return [lerp(LANE, 0, w), y2 + Z[1](v)]; }, from: 0.0, to: u }];
  } else {
    const imp = 0.56, go = io3(map(u, 0.14, imp)), after = io3(map(u, 0.6, 1));
    const x = u < imp ? lerp(-LANE, -1.75, go) : lerp(-1.75, -2.2, after), y = u < imp ? lerp(-0.6, 3.5, go) : lerp(3.5, 9.5, after);
    const head = u < imp ? 0.3 * Math.sin(Math.PI * go * 0.5) * 1.0 : lerp(0.3, 0, after);
    s.since = Math.max(0, u - imp); const kick = u > imp ? Math.sin(Math.min(1, s.since / 0.03) * Math.PI / 2) * Math.exp(-s.since * 9) : 0;
    s.kick = kick; s.burst = map(u, imp, imp + 0.02) * (1 - map(u, imp + 0.04, imp + 0.22)); s.chip = map(u, 0.64, 0.74);
    s.cars.push({ id: 'a', x: x + 0.25 * kick, y, heading: head + 0.1 * kick, brake: map(u, 0.58, 0.64) * 0.9 });
    s.egoBrake = map(u, imp, imp + 0.04); s.egoX = -0.3 * kick;
    s.trails = [{ amber: true, f: (v) => { const g = io3(map(v, 0.14, imp)), a = io3(map(v, 0.6, 1)); const xx = v < imp ? lerp(-LANE, -1.75, g) : lerp(-1.75, -2.2, a), yy = v < imp ? lerp(-0.6, 3.5, g) : lerp(3.5, 9.5, a); return [xx, yy + Z[2](v)]; }, from: 0.06, to: u }, { amber: false, f: (v) => [0, Z[2](v)], from: 0.0, to: u }];
  }
  return s;
}

export async function initProofScenes(canvas) {
  const frame = canvas.parentElement, ctx = canvas.getContext('2d');
  const V = { W: 0, H: 0, dpr: 1, s: 30, cx: 0, ey: 0 };
  let sprites = null, key = '', building = false, grain = null, vg = null;
  let cur = 0, t0 = performance.now(), visible = false, raf = 0, forced = false, ftimer = 0;

  const makeGrain = () => {
    const n = Math.round(160 * V.dpr), c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d');
    x.fillStyle = '#1a1b1d'; x.fillRect(0, 0, n, n); const id = x.getImageData(0, 0, n, n), d = id.data;
    for (let i = 0; i < d.length; i += 4) { const g = (Math.random() - 0.5) * 20 + (Math.random() < 0.012 ? 22 : 0); d[i] += g; d[i + 1] += g; d[i + 2] += g; } x.putImageData(id, 0, 0);
    return c;
  };
  const layout = () => {
    const W = frame.clientWidth, H = frame.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2); if (!W || !H) return;
    const changed = W !== V.W || H !== V.H || dpr !== V.dpr; V.W = W; V.H = H; V.dpr = dpr;
    V.s = H / VIEW_M; V.cx = W / 2; V.ey = H * 0.74;
    if (changed) {
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); grain = makeGrain();
      vg = ctx.createRadialGradient(W / 2, H * 0.55, H * 0.32, W / 2, H * 0.55, Math.max(W, H) * 0.7); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.62)');
    }
    const k = `${V.s.toFixed(1)}|${dpr}`;
    if (k !== key && !building) {
      building = true;
      Promise.all([makeTrafficSprites({ name: 'Sedan', s: V.s, cam: true }), makeTrafficSprites({ name: 'Taxi', s: V.s }), makeTrafficSprites({ name: 'SUV', s: V.s })])
        .then(([ego, taxi, suv]) => { sprites = { ego, taxi, suv }; key = k; })
        .catch((e) => console.warn('[DriveCam] proof art failed', e)).finally(() => { building = false; });
    }
  };
  new ResizeObserver(layout).observe(frame); layout();

  const X = (m) => V.cx + m * V.s, Y = (m) => V.ey - m * V.s;

  const road = (st) => {
    const { W, H, s } = V;
    ctx.fillStyle = '#16171a'; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.scale(1 / V.dpr, 1 / V.dpr); ctx.fillStyle = ctx.createPattern(grain, 'repeat'); ctx.fillRect(0, 0, W * V.dpr, H * V.dpr); ctx.restore();
    const off = st.z % PERIOD, ahead = V.ey / s + PERIOD, behind = (H - V.ey) / s + PERIOD;
    if (st.junction != null) {                       // the cross road, wider and a touch lighter, with its own lane marks
      const jy = st.junction, top = Y(jy + 3.6), h = 7.2 * s;
      ctx.fillStyle = 'rgba(255,255,255,.035)'; ctx.fillRect(0, top, W, h);
      ctx.fillStyle = 'rgba(255,255,255,.4)';
      for (let mx = -40; mx < 40; mx += PERIOD) { const px = X(mx + (0)); if (Math.abs(mx) < ROAD / 2 + 1) continue; ctx.fillRect(px, Y(jy + 0.07), DASH * s, 0.14 * s); }
      ctx.fillRect(0, Y(jy + 3.6) - 0.09 * s, W, 0.18 * s); ctx.fillRect(0, Y(jy - 3.6) - 0.09 * s, W, 0.18 * s);
      ctx.fillStyle = 'rgba(16,17,19,1)'; ctx.fillRect(X(-ROAD / 2 + 0.2), top, (ROAD - 0.4) * s, h);   // the junction box: lane marks stop here
      ctx.fillStyle = 'rgba(255,255,255,.035)'; ctx.fillRect(X(-ROAD / 2 + 0.2), top, (ROAD - 0.4) * s, h);
    }
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    for (const lx of [-ROAD / 2, ROAD / 2]) {                                                              // road edges, broken by the junction
      if (st.junction == null) { ctx.fillRect(X(lx) - 0.09 * s, 0, 0.18 * s, H); continue; }
      const t = Y(st.junction + 3.6), b = Y(st.junction - 3.6);
      ctx.fillRect(X(lx) - 0.09 * s, 0, 0.18 * s, Math.max(0, t)); ctx.fillRect(X(lx) - 0.09 * s, b, 0.18 * s, Math.max(0, H - b));
    }
    for (const lx of [-LANE / 2 * 0 - LANE / 2, LANE / 2]) {
      for (let my = -off - PERIOD * Math.ceil(behind / PERIOD); my < ahead; my += PERIOD) {
        const y0 = my + DASH; if (st.junction != null && y0 > st.junction - 4.4 && my < st.junction + 4.4) continue;
        ctx.fillRect(X(lx) - 0.07 * s, Y(y0), 0.14 * s, DASH * s);
      }
    }
    if (st.junction != null) {                       // stop line and crossing
      const jy = st.junction;
      ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.fillRect(X(0), Y(jy - 4.6), ROAD / 2 * s, 0.45 * s);
      ctx.fillStyle = 'rgba(255,255,255,.28)'; for (let i = 0; i < 12; i++) ctx.fillRect(X(-ROAD / 2 + 0.4 + i * 0.87), Y(jy - 5.2), 0.5 * s, 1.8 * s);
    }
  };

  const signalHead = (x, y, flip) => {              // a signal seen from above: a housing and one lit lamp, green
    const w = 0.9 * V.s, h = 2.4 * V.s, px = X(x), py = Y(y);
    ctx.save(); ctx.translate(px, py);
    ctx.fillStyle = '#0a0a0c'; ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, w * 0.3); ctx.fill(); ctx.stroke();
    const lamps = ['#3a1512', '#3a2c10', '#46e07a'], order = flip ? [2, 1, 0] : [0, 1, 2];
    order.forEach((li, i) => { const ly = (-0.8 + i * 0.8) * V.s; ctx.fillStyle = lamps[li]; ctx.beginPath(); ctx.arc(0, ly, 0.27 * V.s, 0, Math.PI * 2); ctx.fill(); });
    const gy = (-0.8 + order.indexOf(2) * 0.8) * V.s;
    ctx.globalCompositeOperation = 'lighter'; const g = ctx.createRadialGradient(0, gy, 0, 0, gy, 3.6 * V.s); g.addColorStop(0, 'rgba(70,224,122,.55)'); g.addColorStop(1, 'rgba(70,224,122,0)'); ctx.fillStyle = g; ctx.fillRect(-4 * V.s, gy - 4 * V.s, 8 * V.s, 8 * V.s);
    ctx.restore();
  };

  const cone = (apexY) => {
    const ax = X(0), ay = Y(apexY), R = 17 * V.s, h = (78 * Math.PI) / 180;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const [hh, a] of [[h, 0.26], [h * 0.5, 0.2]]) { const g = ctx.createRadialGradient(ax, ay, 0, ax, ay, R); g.addColorStop(0, `rgba(${VIOLET},${a})`); g.addColorStop(0.6, `rgba(${VIOLET},${a * 0.4})`); g.addColorStop(1, `rgba(${VIOLET},0)`); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.arc(ax, ay, R, -Math.PI / 2 - hh, -Math.PI / 2 + hh); ctx.closePath(); ctx.fill(); }
    const e = ctx.createRadialGradient(ax, ay, 0, ax, ay, R); e.addColorStop(0, `rgba(${VIOLET_HI},.55)`); e.addColorStop(1, `rgba(${VIOLET_HI},0)`); ctx.strokeStyle = e; ctx.lineWidth = 1.1;
    for (const sg of [-1, 1]) { const a = -Math.PI / 2 + sg * h; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + Math.cos(a) * R, ay + Math.sin(a) * R); ctx.stroke(); }
    ctx.restore();
  };

  const trail = (tr, u, st) => {                    // the path a car took, as dots left on the road
    ctx.save(); ctx.fillStyle = tr.amber ? `rgba(${AMBER},.85)` : 'rgba(255,255,255,.55)';
    const n = 46, zNow = st.z, kz = tr.kz;
    for (let i = 0; i <= n; i++) {
      const v = lerp(tr.from, tr.to, i / n); if (v > tr.to) break; const [wx, wy] = tr.f(v), px = X(wx), py = Y(wy - zNow);
      if (py < -4 || py > V.H + 4) continue; const fade = 0.25 + 0.75 * (i / n);
      ctx.globalAlpha = fade; ctx.beginPath(); ctx.arc(px, py, Math.max(1.4, 0.1 * V.s), 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  };

  const gapMark = (st) => {                         // the measured gap between the two cars
    if (st.gap < 0.01) return;
    const x = X(1.9), y1 = Y(CAR_HALF), y2 = Y(st.gapM + CAR_HALF);
    ctx.save(); ctx.globalAlpha = st.gap; ctx.strokeStyle = `rgba(${AMBER},.95)`; ctx.fillStyle = `rgb(${AMBER})`; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x, y2); ctx.moveTo(x - 5, y1); ctx.lineTo(x + 5, y1); ctx.moveTo(x - 5, y2); ctx.lineTo(x + 5, y2); ctx.stroke();
    const f = Math.max(11, 0.42 * V.s); ctx.font = `500 ${f}px Euclid, system-ui, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(`${st.gapM.toFixed(1)} m`, x + 10, (y1 + y2) / 2);
    ctx.restore();
  };

  const impact = (st) => {
    if (st.since <= 0 || st.since > 0.3) return;
    const px = X(-0.85 + (st.egoX || 0) * 0.5), py = Y(CAR_HALF - 0.1), q = st.since, e = 1 - Math.exp(-q * 14);
    ctx.save(); ctx.translate(px, py); ctx.globalCompositeOperation = 'lighter';
    const flash = Math.exp(-q * 28), R = 2.2 * V.s, g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
    g.addColorStop(0, `rgba(255,255,255,${0.42 * flash})`); g.addColorStop(0.4, `rgba(190,170,255,${0.18 * flash})`); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = 'source-over'; const fade = 1 - map(q, 0.02, 0.2);
    ctx.lineWidth = 1.2; ctx.strokeStyle = `rgba(255,255,255,${0.55 * fade})`; ctx.beginPath(); ctx.arc(0, 0, V.s * (0.4 + 3.4 * e), 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = `rgba(${VIOLET_HI},${0.5 * fade})`; ctx.beginPath(); ctx.arc(0, 0, V.s * (0.2 + 2.2 * e), 0, Math.PI * 2); ctx.stroke();
    ctx.lineCap = 'round'; ctx.lineWidth = 1.5;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + Math.sin(i * 12.9) * 0.35, v = 1.2 + 2.6 * ((Math.sin(i * 78.2) + 1) / 2), d = V.s * v * e, len = V.s * 0.5 * (1 - e) * (0.5 + ((i * 7) % 5) / 5), al = (1 - map(q, 0.03, 0.2)) * 0.9;
      if (al <= 0) continue; ctx.strokeStyle = i % 3 ? `rgba(255,255,255,${al})` : `rgba(${VIOLET_HI},${al})`;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * d, Math.sin(a) * d); ctx.lineTo(Math.cos(a) * (d - len), Math.sin(a) * (d - len)); ctx.stroke();
    }
    ctx.restore();
  };

  const chip = (st) => {
    if (st.chip < 0.01) return;
    const f = Math.max(11, 0.46 * V.s), w = f * 8.4, h = f * 2.5, x = Math.max(10, X(-4.2) - w), y = V.ey - h / 2 - 2 * V.s, ee = io3(st.chip);
    ctx.save(); ctx.globalAlpha = st.chip; ctx.translate((1 - ee) * 14, 0);
    ctx.fillStyle = 'rgba(24,25,29,.78)'; ctx.beginPath(); ctx.roundRect(x, y, w, h, h / 2); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1; ctx.stroke();
    const ix = x + h * 0.5, iy = y + h / 2, lw = f * 0.78, lh = f * 0.6, close = io3(map(st.chip, 0.35, 1));
    ctx.strokeStyle = `rgb(${VIOLET_HI})`; ctx.lineWidth = f * 0.13; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(ix - lw * 0.28, iy - lh * 0.05); ctx.lineTo(ix - lw * 0.28, iy - lh * (0.45 + 0.25 * (1 - close))); ctx.arc(ix, iy - lh * (0.45 + 0.25 * (1 - close)), lw * 0.28, Math.PI, 0); ctx.lineTo(ix + lw * 0.28, iy - lh * (0.05 - 0.3 * (1 - close))); ctx.stroke();
    ctx.fillStyle = `rgb(${VIOLET_HI})`; ctx.beginPath(); ctx.roundRect(ix - lw / 2, iy - lh * 0.05, lw, lh, f * 0.14); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.font = `400 ${f}px Euclid, system-ui, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('Clip locked', x + h * 0.95, iy + 1); ctx.restore();
  };

  const render = (k, u, cycle) => {
    if (!V.W || !sprites) return;
    ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
    const st = stateAt(k, u); st.trails.forEach((t) => { t.kz = 1; });
    road(st);
    for (const t of st.trails) trail(t, u, st);
    if (st.junction != null) { const jy = st.junction; signalHead(ROAD / 2 + 1.1, jy - 6.6, false); signalHead(-ROAD / 2 - 1.1, jy + 6.6, true); }
    cone(CAR_HALF);
    const sp = { a: k === 0 ? sprites.taxi : sprites.suv };
    for (const c of st.cars) drawCar(ctx, c.id === 'b' ? sprites.suv : sp.a, { x: X(c.x), y: Y(c.y), heading: c.heading, brake: c.brake, lit: 1 });
    drawCar(ctx, sprites.ego, { x: X(st.egoX || 0), y: V.ey, heading: 0, brake: st.egoBrake, lit: 1 });
    if (k === 1) gapMark(st);
    if (k === 2) { impact(st); chip(st); }
    ctx.fillStyle = vg; ctx.fillRect(0, 0, V.W, V.H);
    const dark = Math.max(1 - map(cycle, 0, 0.02), map(cycle, 0.97, 1)); if (dark > 0.002) { ctx.fillStyle = `rgba(8,9,12,${dark})`; ctx.fillRect(0, 0, V.W, V.H); }
  };

  const tick = () => {
    raf = 0; if (!visible && !forced) return;
    const cycle = reduced ? 0.5 : (((performance.now() - t0) / 1000) / DUR) % 1;
    render(cur, reduced ? 0.62 : clamp(cycle / PLAY), cycle);
    raf = requestAnimationFrame(tick);
  };
  const kick = () => { if (!raf && (visible || forced)) raf = requestAnimationFrame(tick); };
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; kick(); }, { rootMargin: '80px' }).observe(frame);

  // force(): draw even while off-screen (the Highlights box borrows this canvas on its way down); restart(): play the story from its first frame
  const force = () => { forced = true; clearTimeout(ftimer); ftimer = setTimeout(() => { forced = false; }, 2600); layout(); kick(); };
  const restart = () => { t0 = performance.now(); };
  return { force, restart, set(k) { cur = k; t0 = performance.now(); if (visible && reduced) { raf = 0; kick(); } }, canvas };
}
