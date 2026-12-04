/* ──────────────────────────────────────────────────────────────────────────
 *  The view through the lens — the night road from behind the windscreen (the same 3D world as the Proof section),
 *  which then lifts out of the car to look straight down. `lift` 0 is the windscreen, 1 is the top-down shot.
 *  highlights.js draws it as the first beat and crossfades to its 2D top-down scene at the end of the lift.
 * ────────────────────────────────────────────────────────────────────────── */
import * as THREE from 'three';
import { RoadWorld, CRUISE } from './world.js';
import { loadCar } from './car.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const io3 = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

export async function createPov(canvas) {
  await loadCar();
  const world = new RoadWorld(canvas), ego = world.ego;
  Object.assign(ego, { x: 0, v: CRUISE, psi: 0, steer: 0, slip: 0, yawRate: 0, roll: 0, pitch: 0, rollV: 0, pitchV: 0 });
  ego.lead = null; ego.targetV = CRUISE; ego.targetX = 0; ego.maxBrake = 7.6; ego.hazard = false;
  world.setJunction(null);

  const p0 = new THREE.Vector3(), q0 = new THREE.Quaternion(), p1 = new THREE.Vector3(), q1 = new THREE.Quaternion();
  const cam = world.camera;

  /** advance the simulation and set the camera; lift blends the windscreen view into the overhead one */
  function frame(dt, lift) {
    const sub = reduced ? 0 : 3; for (let i = 0; i < sub; i++) ego.step(dt / sub, world.t);
    world.step(dt); world.sync();
    const portrait = world.portrait, L = io3(clamp(lift));
    world.pov({ fov: portrait ? 66 : 54 });
    if (L > 0.001) {
      p0.copy(cam.position); q0.copy(cam.quaternion); const f0 = cam.fov;
      world.aerial({ az: 0, el: 1.42, d: 30.8, tz: 5, fov: 30, light: 1 });
      p1.copy(cam.position); q1.copy(cam.quaternion);
      cam.position.lerpVectors(p0, p1, L); cam.quaternion.copy(q0).slerp(q1, L);
      cam.fov = lerp(f0, 30, L); cam.updateProjectionMatrix();
      world.hood.visible = L < 0.12; ego.car.group.visible = L >= 0.12; world.drone.intensity = L;
      // the overhead shot puts the car right of centre and low, as the 2D scene does
      const w = world.w, h = world.h; cam.setViewOffset(w, h, -w * 0.18 * L, -h * 0.2 * L, w, h);
    } else cam.clearViewOffset();
    world.render();
  }
  return { world, frame, canvas };
}
