/* ──────────────────────────────────────────────────────────────────────────
 *  Footer — the car on the road.
 *    · it drives in when the footer comes into view, headlight on, lighting the end of the line
 *    · a small game: pull the car back and let go. It runs forward, slows down and stops in its place,
 *      like a pull-back toy. As often as you like.
 *    · its light belongs to it: pull it back and the glow slides off the words and fades with distance;
 *      let go and it sweeps back across them.
 * ────────────────────────────────────────────────────────────────────────── */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function initFooter() {
  const road = document.querySelector('[data-footer-road]'); if (!road) return;
  const car = road.querySelector('.footer-car'), handle = car.querySelector('svg');

  /* ───────────── the pull-back car ───────────── */
  const ACCEL = 2600, BRAKE = 560;             // px/s²: it gets away quickly and takes its time stopping
  let x = 0, speed = 0, pulled = 0, mode = 'idle', grabX = 0, grabAt = 0, maxPull = 200, pitch = 0, pitchV = 0, lean = 0, auto = 0;
  const place = () => {
    road.style.setProperty('--car-x', `${x.toFixed(1)}px`); road.style.setProperty('--car-tilt', `${pitch.toFixed(2)}deg`);
    road.style.setProperty('--car-far', clamp(x / (maxPull * 0.7), 0, 1).toFixed(3));       // 0 at rest, 1 pulled right back: how far its light has left the words
  };
  const measure = () => { const r = handle.getBoundingClientRect(); maxPull = clamp(innerWidth - (r.right - x) + r.width * 0.5, 80, 240); };
  const rubber = (raw) => (raw >= 0 ? maxPull * (1 - Math.exp(-raw / (maxPull * 0.8))) : -10 * (1 - Math.exp(raw / 40)));      // it resists more the further you pull
  const release = () => {
    if (mode !== 'drag' && mode !== 'auto') return;
    road.classList.remove('grab'); pulled = Math.max(0, x); speed = 0;
    if (reduced) { x = 0; mode = 'idle'; place(); return; }
    mode = 'run';
  };
  handle.addEventListener('pointerdown', (e) => {
    if (!road.classList.contains('live') || mode === 'auto' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    measure(); mode = 'drag'; grabX = e.clientX; grabAt = x; speed = 0;
    road.classList.add('grab', 'played'); road.classList.remove('hint');
    try { handle.setPointerCapture(e.pointerId); } catch {}
    e.preventDefault(); wake();
  });
  handle.addEventListener('pointermove', (e) => { if (mode === 'drag') { x = rubber(grabAt + e.clientX - grabX); place(); } });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => handle.addEventListener(ev, release));
  // keyboard: Enter or Space pulls it back for you and lets go
  car.addEventListener('keydown', (e) => {
    if ((e.key !== 'Enter' && e.key !== ' ') || !road.classList.contains('live') || mode !== 'idle') return;
    e.preventDefault(); measure(); mode = 'auto'; auto = 0; road.classList.add('played'); road.classList.remove('hint'); wake();
  });

  /* ───────────── the clock ───────────── */
  let running = false, last = 0;
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (mode === 'auto') { auto += dt; x = maxPull * 0.72 * (1 - Math.pow(1 - clamp(auto / 0.45, 0, 1), 3)); if (auto > 0.62) release(); }
    if (mode === 'run') {
      const dist = Math.abs(x), dir = -Math.sign(x), before = speed, want = Math.min(380 + pulled * 5.5, Math.sqrt(2 * BRAKE * dist));
      speed = speed < want ? Math.min(want, speed + ACCEL * dt) : want;
      x += dir * speed * dt; lean = dir < 0 ? (speed - before) / dt : 0;
      if (dist < 0.6 || Math.sign(x) === dir) { x = 0; speed = 0; lean = 0; mode = 'idle'; }
    } else lean = 0;
    // the body squats as it gets away and dips as it brakes, then settles
    const want = clamp(lean / ACCEL, -1, 1) * 1.7; pitchV += ((want - pitch) * 190 - pitchV * 17) * dt; pitch += pitchV * dt;
    if (mode !== 'idle' || Math.abs(pitch) > 0.01 || Math.abs(pitchV) > 0.05) place(); else if (pitch !== 0) { pitch = 0; pitchV = 0; place(); }
    if (mode !== 'idle' || Math.abs(pitch) > 0.01 || Math.abs(pitchV) > 0.05) requestAnimationFrame(frame); else running = false;     // nothing to draw while it sits still
  };
  const wake = () => { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } };

  /* ───────────── arrival ───────────── */
  const live = () => {
    if (road.classList.contains('live')) return;
    road.classList.add('live'); place();
    road.classList.add('hint'); setTimeout(() => road.classList.remove('hint'), 4200);        // say once that it can be pulled
    wake();
  };
  new IntersectionObserver(([e]) => {
    if (e.intersectionRatio >= 0.6 && !road.classList.contains('in')) { road.classList.add('in'); setTimeout(live, reduced ? 0 : 2100); }
  }, { threshold: [0, 0.6] }).observe(road);
}
