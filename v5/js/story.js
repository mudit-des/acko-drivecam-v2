/* ──────────────────────────────────────────────────────────────────────────
 *  "Proof" — the road film tells three stories as you scroll, in real 3D.
 *    01  Wrong challan            → you cross a signal on green
 *    02  Road rage                → overtake, cut-in, brake check; plate captured
 *    03  The other driver's story → opens on the impact as they come across; clip locked
 *  Each incident is played by simulated drivers (see world.js), so the motion
 *  comes from steering, braking and grip rather than from hand-placed keyframes.
 * ────────────────────────────────────────────────────────────────────────── */
import { RoadWorld, Vehicle, collide, LANE, CRUISE } from './world.js';
import { loadCar } from './car.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));
const pad = (n) => String(n).padStart(2, '0');
const clock = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const PLATE = 'KA 01 AB 1234';

export async function initStory({ progress, bounds = [0.17, 0.41, 0.65, 0.88] }) {
  const section = document.getElementById('story'); if (!section) return;
  const canvas = section.querySelector('canvas[data-story]');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const marks = Object.fromEntries([...section.querySelectorAll('.mark')].map((m) => [m.dataset.mark, m]));
  const logs = [...section.querySelectorAll('.story-log li')];
  const chapters = [...section.querySelectorAll('.chapter')];
  const dots = [...section.querySelectorAll('.story-progress li')];
  const timeEl = section.querySelector('[data-crossed]'), impactEl = section.querySelector('[data-impact]');

  // build the world only when the section is near (it is a second WebGL scene)
  await new Promise((res) => { const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); res(); } }, { rootMargin: '150% 0px' }); io.observe(section); });
  await loadCar();
  const world = new RoadWorld(canvas), ego = world.ego;
  const rage = new Vehicle(world, { paint: 0x2b2f38, plate: PLATE }), merge = new Vehicle(world, { paint: 0x3b1418, plate: 'MH 02 CD 5678' });
  world.staged.push(rage, merge);
  const park = (v) => { v.reset({ x: 40, z: ego.z - 400, v: 0, targetV: 0, targetX: 40 }); v.car.group.visible = false; };
  const clearRoad = () => world.ambient.forEach((v) => { if (v.z - ego.z < 190) v.z += 260; });
  const cruise = () => { ego.lead = null; ego.targetV = CRUISE; ego.targetX = 0; ego.maxBrake = 7.6; ego.hazard = false; };
  // every story starts from the same place: straight, in lane, at speed (the cut between stories hides the reset)
  const settle = () => { cruise(); Object.assign(ego, { x: 0, v: CRUISE, psi: 0, steer: 0, slip: 0, yawRate: 0, roll: 0, pitch: 0, rollV: 0, pitchV: 0 }); };

  /* ───────────── the three incidents ─────────────
     setup() arranges the cars; tick(k) is each driver deciding what to do at k seconds in.
     Returns what to mark on screen and whether the evidence has been logged. */
  let phase = 0, mark0 = 0, hitAt = -1;
  const CH = [
    { T: 9.8,
      setup() { park(rage); park(merge); settle(); clearRoad(); world.setJunction(ego.z + 178); },
      tick() { const d = world.junctionZ - ego.z; return { mark: d < 125 && d > 15 ? 'signal' : null, log: d < 8 }; } },

    { T: 12.4,
      setup() { park(merge); settle(); clearRoad(); world.setJunction(null); phase = 0;
        rage.car.group.visible = true; rage.reset({ x: -LANE, z: ego.z - 15, v: CRUISE + 7, targetV: CRUISE + 7, targetX: -LANE, grip: 6.2, kp: 2.4, kd: 2.8, steerRate: 3.4, maxAccel: 4.2 }); },
      tick(k) {
        const gap = rage.z - ego.z;
        if (phase === 0 && gap > 5.8) { phase = 1; rage.targetX = -0.1; rage.targetV = CRUISE + 0.8; }                       // swerves across your nose
        if (phase === 1 && Math.abs(rage.x) < 0.55) { phase = 2; mark0 = k; rage.brakeHold = 0.95; ego.lead = rage; }      // …and stamps on the brakes
        if (phase === 2 && k - mark0 > 0.85) { phase = 3; rage.targetV = CRUISE - 8.5; rage.hazard = true; }
        if (phase === 3 && k - mark0 > 2.5) { phase = 4; rage.brakeHold = 0.4; }                                           // a second jab
        if (phase === 4 && k - mark0 > 4.3) { phase = 5; rage.hazard = false; rage.targetV = CRUISE + 13; rage.maxAccel = 4.6; }
        if (phase === 5 && gap > 30) { ego.lead = null; ego.targetV = CRUISE; }
        return { mark: phase >= 1 && phase <= 5 && gap < 19 && gap > 5 ? 'rage:plate' : null, log: phase >= 2 && k - mark0 > 0.7, follow: rage };
      } },

    { T: 6.2,
      setup() { park(rage); settle(); clearRoad(); world.setJunction(null); phase = 1; hitAt = -1; snap = true;
        // no lead-up: the story opens with the other car already coming across, a moment before it hits your wing
        merge.car.group.visible = true; merge.reset({ x: -3.15, z: ego.z + 4.5, psi: 0.09, v: CRUISE - 2, targetV: CRUISE - 2, targetX: -0.05, grip: 3.4, kp: 1.7, kd: 2.3, steerRate: 3 }); },
      tick(k) {
        if (phase === 1) {
          const hit = collide(ego, merge);
          if (hit) {
            phase = 2; hitAt = k; world.burst(hit.x, hit.z, -1); world.knock(0.9, 0.5, 0.5); world.lens.uniforms.uFlash.value = 0.16;
            merge.targetX = -LANE * 0.85; merge.grip = 4; merge.kp = 1.4; merge.kd = 2.2;                      // flinches back towards its own lane
          }
        }
        if (phase === 2 && k - hitAt > 0.45 && ego.targetV > 0) { ego.targetV = 0; ego.maxBrake = 7.4; ego.targetX = 0.5; ego.hazard = true; }   // you react half a second later
        if (phase === 2 && k - hitAt > 0.8 && merge.targetV > 0) { merge.targetV = 0; merge.maxBrake = 4.6; merge.hazard = true; }                  // …and only then brakes
        if (phase >= 2) collide(ego, merge);
        return { mark: null, log: phase === 2, impact: phase === 2 ? (k - hitAt > 0.7 ? 2 : 1) : 0, follow: merge };
      } },
  ];

  let snap = false, chapter = -2, k0 = 0, visible = false, last = performance.now(), logged = [false, false, false], cutUntil = 0, yaw = 0, started = false;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; last = performance.now(); }).observe(section);

  /* A cut between stories (and when one loops): the old picture fades right out, the next story is staged
     while it is dark, then it fades in — so the end of one and the start of the next are never seen together. */
  const CUT_OUT = 170, CUT_HOLD = 60; let stageAt = 0;
  const cut = (now) => { cutUntil = now + CUT_OUT + 400; section.classList.add('cut'); };
  const setChapter = (c, now) => {
    if (c === chapter) return;
    const prev = chapter; chapter = c; k0 = now; started = false; stageAt = 0;
    section.dataset.chapter = c;
    chapters.forEach((el, i) => el.classList.toggle('on', i === c));
    dots.forEach((el, i) => { el.classList.toggle('on', i === c); el.classList.toggle('done', i < c); });
    Object.values(marks).forEach((m) => m.classList.remove('on'));
    section.classList.remove('locked');
    if (prev >= 0 && c >= 0 && c <= 2) cut(now);
    if (c < 0) { logged = [false, false, false]; logs.forEach((l) => l.classList.remove('on')); }
    if (c < 0 || c > 2) { park(rage); park(merge); cruise(); world.setJunction(null); }
  };

  const rect = {};
  const loop = (now) => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!visible || !world.w) return;
    setChapter(((p) => (p < bounds[0] ? -1 : p < bounds[1] ? 0 : p < bounds[2] ? 1 : p < bounds[3] ? 2 : 3))(progress()), now);
    if (cutUntil && now > cutUntil) { cutUntil = 0; section.classList.remove('cut'); }

    let res = { mark: null };
    if (chapter >= 0 && chapter <= 2 && !reduced) {
      const ch = CH[chapter];
      if (!stageAt && (!started || (now - k0) / 1000 > ch.T)) { if (started) cut(now); stageAt = cutUntil ? now + CUT_OUT : now; }      // wait for the dark
      if (stageAt && now >= stageAt) { stageAt = 0; k0 = now; started = true; ch.setup(); section.classList.remove('locked'); logged[chapter] = false; logs[chapter].classList.remove('on'); if (cutUntil) cutUntil = now + CUT_HOLD; }
      if (started) res = ch.tick((now - k0) / 1000);
      if (res.log && !logged[chapter]) { logged[chapter] = true; logs[chapter].classList.add('on'); if (chapter === 0) timeEl.textContent = clock(); }
      if (chapter === 2 && started) { section.classList.toggle('locked', res.impact === 2); if (res.impact) impactEl.textContent = res.impact === 2 ? 'Clip locked' : 'Impact detected'; }
    }
    if (chapter >= 1 && !logged[0]) { logged[0] = true; timeEl.textContent = clock(); }
    if (chapter >= 0) logs.forEach((l, i) => { if (i < chapter) l.classList.add('on'); else if (i > chapter) { logged[i] = false; l.classList.remove('on'); } });

    // physics: a few fixed sub-steps keep collisions crisp
    const sub = reduced ? 0 : 3; for (let i = 0; i < sub; i++) { const h = dt / sub; ego.step(h, world.t); world.staged.forEach((v) => { if (v.car.group.visible) v.step(h, world.t); }); }
    world.step(dt);
    world.lens.uniforms.uFlash.value = damp(world.lens.uniforms.uFlash.value, 0, 9, dt);
    world.sync();
    // on a tall screen the frame follows the action, the way a vertical crop of dash-cam footage would
    const f = res.follow; const want = world.portrait && f && f.z - ego.z > 0.4 ? clamp(Math.atan2(f.x - ego.x, f.z - ego.z + 1.6) * 0.66, -0.45, 0.45) : 0;
    yaw = snap ? want : damp(yaw, want, 3.5, dt); snap = false;       // a story that opens mid-action starts already framed
    world.pov({ yaw, fov: world.portrait ? 66 : 54 });
    world.render();

    // evidence brackets
    for (const key in marks) {
      const el = marks[key]; let box = null;
      if (key === res.mark) {
        if (key === 'signal') box = world.rect(0, 5.5, world.junctionZ, 0.52, 1.3, 0.1, rect);
        else if (key === 'rage:plate') box = world.rect(rage.x, rage.car.plateY - 0.07, rage.z - rage.car.dims.l / 2, 0.52, 0.14, 0.02, rect);
      }
      if (box && box.ok && box.w > 5 && box.x + box.w > 0 && box.x < world.w) {
        const m = Math.max(5, Math.min(14, box.w * 0.14)), x0 = Math.max(6, box.x - m), y0 = Math.max(6, box.y - m), x1 = Math.min(world.w - 6, box.x + box.w + m), y1 = Math.min(world.h * (world.portrait ? 0.64 : 1) - 6, box.y + box.h + m);
        el.style.transform = `translate3d(${x0.toFixed(1)}px, ${y0.toFixed(1)}px, 0)`; el.style.width = `${(x1 - x0).toFixed(1)}px`; el.style.height = `${(y1 - y0).toFixed(1)}px`;
        el.classList.add('on');
      } else el.classList.remove('on');
    }
  };
  requestAnimationFrame(loop);
}
