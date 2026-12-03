/* ──────────────────────────────────────────────────────────────────────────
 *  build-car.mjs — turns the reference SUV (Premium_SUV.glb) into the car used on the site.
 *
 *    node v4/tools/build-car.mjs Premium_SUV.glb v4/assets/model/suv.glb [--lod] [--colour=#rrggbb] [--style=lc]
 *
 *  The reference is a careful parts list (275 named parts: skins, glazing, lamps, wheels, brakes, interior) but
 *  the form is a box with rounded corners, the materials are flat, and at 900,000 triangles in 315 draw calls
 *  it cannot be put on a web page fifteen times. This script keeps the parts and their layout — the skeleton —
 *  and rebuilds the rest:
 *
 *    1. SHAPE      one smooth deformation of the whole body (so every part still meets its neighbours):
 *                  a bowed nose and tail in plan, a tapering tail, a leaning face, a falling roofline, crowned
 *                  bonnet and roof, barrelled body sides, tighter wheel arches, wheels flush with the body
 *    2. SURFACES   normals rebuilt from the new shape, angle-weighted, with real creases kept crisp
 *    3. MATERIALS  physically based: clear-coated metallic paint, see-through tinted glass, satin and gloss
 *                  black trim, bright alloy, emissive lamps
 *    4. WEIGHT     flat areas lose the triangles they do not need (quadric edge collapse); parts are merged
 *                  by material; the four wheels share one set of meshes
 *    5. RIGGING    nose along +Z, wheels on the ground, wheels as separate nodes named Wheel_FL/FR/RL/RR that
 *                  spin about X, brake calipers that stay still, paint material named "paint"
 *
 *  Reference frame of the source: +X forward, +Y up, +Z to the car's right. Metres.
 * ────────────────────────────────────────────────────────────────────────── */
import fs from 'node:fs';

const args = process.argv.slice(2), flags = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const [k, v = true] = a.slice(2).split('='); return [k, v]; }));
const [SRC, OUT] = args.filter((a) => !a.startsWith('--'));
if (!SRC || !OUT) { console.error('usage: node build-car.mjs <reference.glb> <out.glb> [--lod] [--keep-shape] [--colour=#rrggbb]'); process.exit(1); }
const STYLE = flags.style === 'lc' ? 'lc' : 'rr';     // rr (default): the rework in use on the site, which keeps the reference's own design · lc: the Land Cruiser attempt, not used
const LOD = !!flags.lod, KEEP_SHAPE = !!flags['keep-shape'], DENSE = !!flags.dense;      // --dense: skip the thinning (to judge the shape on its own)

/* ═══════════════════════════ read the reference ═══════════════════════════ */
const glb = fs.readFileSync(SRC);
const jsonLen = glb.readUInt32LE(12), J = JSON.parse(glb.toString('utf8', 20, 20 + jsonLen)), BIN = glb.subarray(20 + jsonLen + 8);
const TYPE_N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }, CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
function accessor(i) {
  const a = J.accessors[i], bv = J.bufferViews[a.bufferView], n = TYPE_N[a.type], T = CT[a.componentType], off = (bv.byteOffset || 0) + (a.byteOffset || 0), stride = bv.byteStride || n * T.BYTES_PER_ELEMENT;
  const out = new (T === Float32Array ? Float32Array : Uint32Array)(a.count * n), dv = new DataView(BIN.buffer, BIN.byteOffset + off);
  const get = { 5126: (o) => dv.getFloat32(o, true), 5125: (o) => dv.getUint32(o, true), 5123: (o) => dv.getUint16(o, true), 5121: (o) => dv.getUint8(o), 5122: (o) => dv.getInt16(o, true), 5120: (o) => dv.getInt8(o) }[a.componentType];
  for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = get(k * stride + c * T.BYTES_PER_ELEMENT);
  return out;
}
/* node matrices */
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const trs = (n) => {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], [tx, ty, tz] = n.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0, 2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
};
const parent = new Map(); J.nodes.forEach((n, i) => (n.children || []).forEach((c) => parent.set(c, i)));
const world = (i) => (parent.has(i) ? mul(world(parent.get(i)), trs(J.nodes[i])) : trs(J.nodes[i]));

/** every drawable piece of the reference, in world space */
const parts = [];
J.nodes.forEach((node, ni) => {
  if (node.mesh == null) return;
  const M = world(ni), det = M[0] * (M[5] * M[10] - M[6] * M[9]) - M[4] * (M[1] * M[10] - M[2] * M[9]) + M[8] * (M[1] * M[6] - M[2] * M[5]);
  const group = parent.has(ni) ? J.nodes[parent.get(ni)].name : null;
  J.meshes[node.mesh].primitives.forEach((p) => {
    const src = accessor(p.attributes.POSITION), pos = new Float32Array(src.length);
    for (let k = 0; k < src.length; k += 3) { const x = src[k], y = src[k + 1], z = src[k + 2]; pos[k] = M[0] * x + M[4] * y + M[8] * z + M[12]; pos[k + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; pos[k + 2] = M[2] * x + M[6] * y + M[10] * z + M[14]; }
    let idx = p.indices != null ? accessor(p.indices) : Uint32Array.from({ length: src.length / 3 }, (_, k) => k);
    if (det < 0) { idx = Uint32Array.from(idx); for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; } }
    parts.push({ name: node.name, group, mat: J.materials[p.material].name, pos, idx });
  });
});
const WHEELS = Object.fromEntries(J.nodes.filter((n) => /^Wheel_/.test(n.name)).map((n) => [n.name, n.translation]));
console.log(`read ${parts.length} pieces, ${(parts.reduce((s, p) => s + p.idx.length, 0) / 3).toLocaleString()} triangles; wheels at`, Object.entries(WHEELS).map(([k, t]) => `${k.slice(6)}(${t.map((v) => v.toFixed(2))})`).join(' '));

if (flags.probe) {      // measure the reference's panels (used when designing new parts)
  const find = (re) => parts.filter((p) => re.test(p.name));
  const table = (label, list, ua, va, wa, pick, us, vs) => { console.log(label); for (const u of us) { const row = vs.map((v) => { let best = null; for (const p of list) for (let k = 0; k < p.pos.length; k += 3) if (Math.abs(p.pos[k + ua] - u) < 0.02 && Math.abs(p.pos[k + va] - v) < 0.02) best = best === null ? p.pos[k + wa] : pick(best, p.pos[k + wa]); return best === null ? '  -  ' : best.toFixed(2).padStart(5); }); console.log(String(u.toFixed(2)).padStart(6), row.join(' ')); } };
  const zs = [0, 0.3, 0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95, 1.0];
  console.log('          z=', zs.map((z) => z.toFixed(2).padStart(5)).join(' '));
  table('front fascia: forward-most x by height (rows y)', find(/front bumper and fascia skin/i), 1, 2, 0, Math.max, [0.36, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95, 1.05, 1.1, 1.15, 1.18], zs);
  table('tailgate: rear-most x by height (rows y)', find(/rear tailgate and bumper skin/i), 1, 2, 0, Math.min, [0.36, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95, 1.05, 1.15, 1.25, 1.32], zs);
  const xs = [-2.5, -2.3, -2.1, -1.5, -0.8, 0, 0.3, 0.7, 1.0, 1.45, 2.0, 2.3, 2.42];
  console.log('          x=', xs.map((x) => x.toFixed(2).padStart(5)).join(' '));
  table('top surfaces (roof, bonnet): highest y by width (rows z)', find(/floating roof|clamshell bonnet|roof shoulder|panoramic/i), 2, 0, 1, Math.max, [0, 0.3, 0.6, 0.7, 0.75, 0.9], xs);
  table('body side: widest z by height (rows y)', find(/Right flowing body skin/i), 1, 0, 2, Math.max, [0.36, 0.5, 0.7, 0.9, 1.1, 1.25, 1.31], xs);
  for (const re of [/mirror housing/i, /Integrated roof spoiler/i, /Shark/i, /panoramic/i, /sill/i, /window lower reveal/i, /A-pillar/i, /D-pillar/i, /B pillar/i, /C pillar/i, /side glazing/i, /reflector/i, /plate recessed/i, /lower valance/i, /parking sensor reveal 0/i]) for (const p of find(re).slice(0, 1)) { const mn = [9, 9, 9], mx = [-9, -9, -9]; for (let k = 0; k < p.pos.length; k += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], p.pos[k + c]); mx[c] = Math.max(mx[c], p.pos[k + c]); } console.log(p.name.padEnd(40), p.mat.padEnd(14), 'x', mn[0].toFixed(2), mx[0].toFixed(2), 'y', mn[1].toFixed(2), mx[1].toFixed(2), 'z', mn[2].toFixed(2), mx[2].toFixed(2)); }
  process.exit(0);
}

/* ═══════════════════════════ 1. shape ═══════════════════════════ */
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const AX_F = WHEELS.Wheel_FL[0], AX_R = WHEELS.Wheel_RL[0], AX_Y = WHEELS.Wheel_FL[1];
const SHAPE = {
  roofDrop: 0.05, roofFall: 0.07,                 // greenhouse a little lower, and lower still towards the tail
  barrel: 0.036,                                  // body side is fullest at the shoulder, tucks in to the sill
  taperF: 0.055, taperR: 0.09,                    // narrower nose, boat-tail
  bowF: 0.17, bowR: 0.12,                         // nose and tail are curved in plan, corners pulled back
  rakeF: 0.10, chinF: 0.10, rakeR: 0.07, chinR: 0.09,   // the face leans back, the valances tuck under
  bonnetDrop: 0.055, bonnetCrown: 0.022, roofCrown: 0.018,
  arch: 0.066,                                    // wheel-arch openings close in round the tyres
  shoulder: 0.007, scallop: 0.009, haunch: 0.011, // a shoulder line, a light-catching hollow low on the doors, fuller arches
  bonnetEdge: 0.006,                              // the bonnet's edges stand a little proud of its centre
  spoiler: 0.55,                                  // the roof spoiler was a plank
};
/** the one deformation applied to every body vertex (never to the wheels) */
function shape(p) {
  let [x, y, z] = p; const S = SHAPE, az = Math.abs(z);
  // greenhouse height and falling roofline
  if (y > 1.30) y = 1.30 + (y - 1.30) * (1 - S.roofDrop - S.roofFall * ss(0.2, -2.3, x));
  // roof and bonnet crown; bonnet falls towards the nose
  y += S.roofCrown * (1 - Math.min(1, (az / 0.78) ** 2)) * ss(1.62, 1.76, y);
  const onBonnet = ss(1.05, 1.2, y) * (1 - ss(1.34, 1.42, y)) * ss(0.62, 0.95, x);
  y += onBonnet * (S.bonnetCrown * (1 - Math.min(1, (az / 0.95) ** 2)) - S.bonnetDrop * ss(0.9, 2.45, x) ** 1.3 + S.bonnetEdge * Math.exp(-(((az - 0.74) / 0.07) ** 2)));
  // surface on the body side: a shoulder just under the glass, a shallow hollow low on the doors, fullness over the wheels
  if (y < 1.34 && az > 0.7) {
    const g = (c, w) => Math.exp(-(((y - c) / w) ** 2)), mid = ss(-1.0, -0.6, x) * (1 - ss(0.6, 1.0, x));
    let d = S.shoulder * g(1.16, 0.075) - S.scallop * g(0.66, 0.15) * mid;
    for (const cx of [AX_F, AX_R]) { const r = Math.hypot(x - cx, y - AX_Y); d += S.haunch * (1 - ss(0.5, 0.86, r)) * ss(0.3, 0.5, y); }
    z += Math.sign(z) * d * ss(0.7, 0.85, az);
  }
  // body side: barrelled below the belt
  if (y < 1.34) z *= 1 - S.barrel * Math.min(1.2, ((y - 0.95) / 0.6) ** 2) * (1 - ss(1.24, 1.34, y));
  // plan: narrower nose, tapering tail
  z *= 1 - S.taperF * ss(1.3, 2.45, x) ** 1.5 - S.taperR * ss(-1.2, -2.6, x) ** 1.5;
  // nose: bowed in plan, leaning back, chin tucked under
  const nose = ss(1.95, 2.45, x), tail = ss(-2.1, -2.6, x), w = Math.min(1.15, az / 0.95);
  x -= nose * (S.bowF * w ** 2.4 + S.rakeF * Math.max(0, (y - 0.72) / 0.6) + S.chinF * Math.max(0, (0.62 - y) / 0.3) ** 1.5);
  x += tail * (S.bowR * w ** 2.4 + S.rakeR * Math.max(0, (y - 0.9) / 0.45) + S.chinR * Math.max(0, (0.6 - y) / 0.3) ** 1.5);
  // wheel arches close in round the tyres
  for (const cx of [AX_F, AX_R]) {
    const dx = x - cx, dy = y - AX_Y, r = Math.hypot(dx, dy);
    if (r > 0.44 && r < 0.82 && dy > -0.2) { const k = (r < 0.56 ? ss(0.44, 0.56, r) : 1 - ss(0.56, 0.82, r)) * S.arch * ss(-0.2, 0, dy) / r; x -= dx * k; y -= dy * k; }
  }
  return [x, y, z];
}
/* ── the Land Cruiser form ──
   Taller, squarer and more upright than the reference: a high flat bonnet with a hollow down its centre, an upright face, squared and flared
   wheel arches, a cabin with near-vertical sides and an upright tailgate, a belt line that kicks up at the rear quarter window, a shorter
   wheelbase with a longer tail. Everything is still one smooth deformation, so the reference's parts keep meeting each other. */
const LC = {
  width: 0.98,                                     // 2.02 m → 1.98 m
  cabinRise: 0.085, cabinWiden: 0.085, roofFall: 0.03, roofCrown: 0.02,
  rearUpright: 0.13, beltKick: 0.068,
  bonnetDrop: 0.02, bonnetValley: 0.032, bonnetEdge: 0.013,
  shoulder: 0, scallop: 0, barrel: 0.012,                 // flat, firm sides: the character comes from hard-edged parts, not swellings
  taperF: 0.03, taperR: 0.018, bowF: 0.10, bowR: 0.03, rakeF: 0.045, chinF: 0.07, rakeR: 0.02, chinR: 0.085,
  arch: 0.045, square: 1, squareN: 3.7, flare: 0,          // the flares are built as parts (see 'LC arch flare')
  cornerR: 5,                                       // rear corners: from a 22 cm radius to about 10
  spoiler: 0.36,
  wheelbase: -0.10, frontOverhang: -0.04, rearOverhang: 0.08,
};
/* lengthways proportions: the stretch and squeeze happen between and beyond the wheel arches, never across them, so the arches stay true */
const STRETCH = (() => {
  const seg = [[-9, -2.12, 1 + LC.rearOverhang / 0.48], [-2.12, -0.88, 1], [-0.88, 0.83, 1 + LC.wheelbase / 1.71], [0.83, 2.07, 1], [2.07, 9, 1 + LC.frontOverhang / 0.38]], blend = 0.1;
  const scaleAt = (x) => { let k = seg[0][2]; for (let i = 1; i < seg.length; i++) k += (seg[i][2] - seg[i - 1][2]) * ss(seg[i][0] - blend, seg[i][0] + blend, x); return k; };
  const x0 = -4, step = 0.005, n = 1700, table = new Float64Array(n + 1); for (let i = 1; i <= n; i++) table[i] = table[i - 1] + scaleAt(x0 + (i - 0.5) * step) * step;
  const raw = (x) => { const f = Math.min(n - 1e-9, Math.max(0, (x - x0) / step)), i = Math.floor(f); return table[i] + (table[i + 1] - table[i]) * (f - i); }, pin = raw(AX_R);
  return (x) => AX_R + raw(x) - pin;                // the rear axle stays where it is
})();
const stretch = (x) => (STYLE === 'lc' && !KEEP_SHAPE ? STRETCH(x) : x);
function shapeLC(p) {
  let [x, y, z] = p; const S = LC; let az = Math.abs(z);
  // cabin: taller, its sides more upright; the rear glass stood up; the belt line kicking up behind the rear doors
  if (y > 1.30) { const h = y - 1.30; x -= S.rearUpright * Math.min(1.1, h / 0.47) * ss(-1.1, -2.19, x); y = 1.30 + h * (1 + S.cabinRise - S.roofFall * ss(0.2, -2.3, x)); z *= 1 + S.cabinWiden * Math.min(1, h / 0.5); }
  // the kick is a straight ramp with a corner at each end, and it shears whole bands of height, so every edge it touches stays a straight line
  y += S.beltKick * Math.min(1, Math.max(0, (-1.7 - x) / 0.32)) * Math.min(1, Math.max(0, (y - 1.02) / 0.2), Math.max(0, (1.8 - y) / 0.38));
  y += S.roofCrown * (1 - Math.min(1, (az / 0.8) ** 2)) * ss(1.66, 1.8, y);
  // bonnet: high and flat, a broad hollow down the middle, the wing tops standing proud either side
  const onBonnet = ss(1.05, 1.2, y) * (1 - ss(1.34, 1.42, y)) * ss(0.62, 0.95, x);
  y += onBonnet * (-S.bonnetDrop * ss(0.9, 2.45, x) ** 1.3 - S.bonnetValley * Math.exp(-((az / 0.36) ** 4)) * ss(0.72, 1.15, x) * (1 - 0.45 * ss(2.0, 2.42, x)) + S.bonnetEdge * Math.exp(-(((az - 0.74) / 0.1) ** 2)));
  // wheel arches: squarer, and a little closer to the tyre
  for (const cx of [AX_F, AX_R]) {
    const dx = x - cx, dy = y - AX_Y, r = Math.hypot(dx, dy);
    if (r > 0.4 && r < 0.98 && dy > -0.25) {
      const c = Math.abs(dx / r), sn = Math.abs(dy / r), f = 1 / (c ** S.squareN + sn ** S.squareN) ** (1 / S.squareN), w = (r < 0.56 ? ss(0.4, 0.56, r) : 1 - ss(0.56, 0.98, r)) * ss(-0.25, 0.05, dy);
      const k = ((0.56 * (f - 1) * S.square - S.arch) * w) / r; x += dx * k; y += dy * k;
    }
  }
  // body side: a shoulder under the glass, a crease low on the doors, and flares standing out round the arches
  if (y < 1.4 && az > 0.7) {
    const g = (c, w) => Math.exp(-(((y - c) / w) ** 2)), mid = ss(-1.0, -0.6, x) * (1 - ss(0.6, 1.0, x));
    let d = S.shoulder * g(1.17, 0.07) - S.scallop * g(0.6, 0.13) * mid;
    for (const cx of [AX_F, AX_R]) { const dx = x - cx, dy = y - AX_Y, r = Math.hypot(dx, dy) || 1, c = Math.abs(dx / r), sn = Math.abs(dy / r), edge = 0.56 / (c ** S.squareN + sn ** S.squareN) ** (1 / S.squareN) - S.arch; if (dy > -0.12) d += S.flare * (1 - ss(edge + 0.035, edge + 0.185, r)) * ss(edge - 0.06, edge - 0.01, r) * ss(-0.12, 0.05, dy); }
    z += Math.sign(z) * d * ss(0.7, 0.85, az);
  }
  if (y < 1.34) z *= 1 - S.barrel * Math.min(1.2, ((y - 0.95) / 0.6) ** 2) * (1 - ss(1.24, 1.34, y));
  // rear corners squared off in plan
  { const u = -2.38 - x, v = az - 0.78; if (u > 0 && v > 0) { const r = Math.hypot(u, v), c = u / r, sn = v / r, f = 1 / (c ** S.cornerR + sn ** S.cornerR) ** (1 / S.cornerR), k = 1 + (f - 1) * ss(0.06, 0.16, r) * (1 - ss(0.3, 0.42, r)) * (1 - ss(1.26, 1.4, y)); x = -2.38 - u * k; z = Math.sign(z) * (0.78 + v * k); } }
  z *= S.width * (1 - S.taperF * ss(1.5, 2.45, x) ** 1.5 - S.taperR * ss(-1.6, -2.6, x) ** 1.5); az = Math.abs(z);
  // nose and tail: nearly upright, lightly bowed in plan, the bumpers tucked under for clearance
  const nose = ss(1.95, 2.45, x), tail = ss(-2.1, -2.6, x), w = Math.min(1.15, az / 0.93);
  x -= nose * (S.bowF * w ** 3 + S.rakeF * Math.max(0, (y - 0.72) / 0.6) + S.chinF * Math.max(0, (0.66 - y) / 0.3) ** 1.4);
  x += tail * (S.bowR * w ** 3 + S.rakeR * Math.max(0, (y - 0.9) / 0.45) + S.chinR * Math.max(0, (0.68 - y) / 0.32) ** 1.4);
  return [STRETCH(x), y, z];
}
const reshape = STYLE === 'lc' ? shapeLC : shape;
const isWheel = (p) => /^Wheel_/.test(p.group || '');

/* ═══════════════════════════ parts the reference lacks ═══════════════════════════ */
/** a thin slab lying on a face of the reference body; `face` is the axis it faces along ('x-' = rearwards) */
function slab(name, mat, [x0, x1], [y0, y1], [z0, z1], n = 3) {
  const pos = [], idx = [], grid = (ax, at, flip) => {                        // one subdivided face of the box
    const [u0, u1, v0, v1] = ax === 0 ? [y0, y1, z0, z1] : ax === 1 ? [x0, x1, z0, z1] : [x0, x1, y0, y1], nu = Math.max(1, Math.round(((u1 - u0) / 0.03) * (n / 3))), nv = Math.max(1, Math.round(((v1 - v0) / 0.03) * (n / 3))), base = pos.length / 3;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const u = u0 + ((u1 - u0) * i) / nu, v = v0 + ((v1 - v0) * j) / nv; pos.push(...(ax === 0 ? [at, u, v] : ax === 1 ? [u, at, v] : [u, v, at])); }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a0 = base + i * (nv + 1) + j, b0 = a0 + 1, c0 = a0 + nv + 1, d0 = c0 + 1; if (flip) idx.push(a0, c0, b0, b0, c0, d0); else idx.push(a0, b0, c0, b0, d0, c0); }
  };
  grid(0, x0, true); grid(0, x1, false); grid(1, y0, false); grid(1, y1, true); grid(2, z0, true); grid(2, z1, false);
  return { name, group: null, mat, pos: Float32Array.from(pos), idx: Uint32Array.from(idx) };
}
/** lay a slab on the rear face of a skin: each vertex keeps its depth in the slab but takes the skin's own x at that height and width, so it follows the corners */
function drape(part, skin, flatX) {
  const cell = 0.012, map = new Map(), key = (y, z) => `${Math.round(y / cell)},${Math.round(z / cell)}`;
  for (let k = 0; k < skin.pos.length; k += 3) { const q = key(skin.pos[k + 1], skin.pos[k + 2]); if (!map.has(q) || skin.pos[k] < map.get(q)) map.set(q, skin.pos[k]); }
  const at = (y, z) => { let best = Infinity; for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) { const v = map.get(`${Math.round(y / cell) + dy},${Math.round(z / cell) + dz}`); if (v !== undefined && v < best) best = v; } return best; };
  for (let k = 0; k < part.pos.length; k += 3) { const sx = at(part.pos[k + 1], part.pos[k + 2]); if (sx !== Infinity) part.pos[k] += sx - flatX; }
  return part;
}
/** generalised draping: move each vertex along `axis` by the difference between the skin's surface there and the flat datum it was drawn against */
function drapeOn(part, skins, axis, pick, flat) {
  const [ua, va] = axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1], cell = 0.012, map = new Map();
  for (const skin of skins) for (let k = 0; k < skin.pos.length; k += 3) { const q = `${Math.round(skin.pos[k + ua] / cell)},${Math.round(skin.pos[k + va] / cell)}`, v = skin.pos[k + axis]; if (!map.has(q) || pick(v, map.get(q)) === v) map.set(q, v); }
  const at = (u, v) => { let best = null; for (let du = -2; du <= 2; du++) for (let dv = -2; dv <= 2; dv++) { const w = map.get(`${Math.round(u / cell) + du},${Math.round(v / cell) + dv}`); if (w !== undefined && (best === null || pick(w, best) === w)) best = w; } return best; };
  const hit = [], miss = [];
  for (let k = 0; k < part.pos.length; k += 3) { const sv = at(part.pos[k + ua], part.pos[k + va]); if (sv !== null) { hit.push([part.pos[k + ua], part.pos[k + va], sv - flat]); part.pos[k + axis] += sv - flat; } else miss.push(k); }
  for (const k of miss) { let best = Infinity, d = 0; for (const [u, v, off] of hit) { const q = (u - part.pos[k + ua]) ** 2 + (v - part.pos[k + va]) ** 2; if (q < best) { best = q; d = off; } } part.pos[k + axis] += d; }
  return part;
}
const num = (f) => (typeof f === 'function' ? f : () => f);
/** a plate on the front (face = 1) or rear (face = -1) of the car: between heights y0…y1, its sides at zA(y)…zB(y), standing p0…p1 metres off the skin */
function plate(name, mat, face, skin, [y0, y1], zA, zB, [p0, p1]) {
  const flat = face > 0 ? 2.45 : -2.6, part = slab(name, mat, face > 0 ? [flat + p0, flat + p1] : [flat - p1, flat - p0], [y0, y1], [0, 1], 2), a = num(zA), b = num(zB);
  for (let k = 0; k < part.pos.length; k += 3) { const yy = part.pos[k + 1], t = part.pos[k + 2]; part.pos[k + 2] = a(yy) + (b(yy) - a(yy)) * t; }
  if (a((y0 + y1) / 2) > b((y0 + y1) / 2)) for (let k = 0; k < part.idx.length; k += 3) { const t = part.idx[k + 1]; part.idx[k + 1] = part.idx[k + 2]; part.idx[k + 2] = t; }      // mirrored plates keep facing out
  return drapeOn(part, [skin], 0, face > 0 ? Math.max : Math.min, flat);
}
/** a section carried along a path: frames are [origin, axisP, axisQ]; the section is [p, q] pairs. Hard-surface parts with real edges. */
function sweep(name, mat, frames, section, closed = false) {
  const pos = [], idx = [], n = section.length;
  for (const [o, a, b] of frames) for (const [pp, qq] of section) pos.push(o[0] + a[0] * pp + b[0] * qq, o[1] + a[1] * pp + b[1] * qq, o[2] + a[2] * pp + b[2] * qq);
  for (let f = 0; f < frames.length - 1; f++) for (let k = 0; k < (closed ? n : n - 1); k++) { const a0 = f * n + k, a1 = f * n + ((k + 1) % n), b0 = a0 + n, b1 = a1 + n; idx.push(a0, b0, a1, a1, b0, b1); }
  return { name, group: null, mat, pos: Float32Array.from(pos), idx: Uint32Array.from(idx) };
}
/** a plate on the side of the car (sg = 1 right, -1 left): between x0…x1, its edges at yA(x)…yB(x), standing p0…p1 off the skin */
function sidePlate(name, mat, sg, skins, [x0, x1], yA, yB, [p0, p1]) {
  const part = slab(name, mat, [x0, x1], [0, 1], sg > 0 ? [1 + p0, 1 + p1] : [-1 - p1, -1 - p0], 2), a = num(yA), b = num(yB);
  for (let k = 0; k < part.pos.length; k += 3) { const xx = part.pos[k], t = part.pos[k + 1]; part.pos[k + 1] = a(xx) + (b(xx) - a(xx)) * t; }
  return drapeOn(part, skins, 2, sg > 0 ? Math.max : Math.min, sg);
}
/** a surface of revolution about the wheel's axle (local Z); profile is [radius, z] pairs */
function lathe(name, mat, profile, seg = 72) {
  const pos = [], idx = [], n = profile.length;
  for (let s = 0; s < seg; s++) { const a = (s / seg) * Math.PI * 2; for (const [r, z] of profile) pos.push(Math.cos(a) * r, Math.sin(a) * r, z); }
  for (let s = 0; s < seg; s++) for (let k = 0; k < n - 1; k++) { const a0 = s * n + k, b0 = ((s + 1) % seg) * n + k; idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1); }
  return { name, group: 'Wheel_FL', mat, pos: Float32Array.from(pos), idx: Uint32Array.from(idx), local: true };
}
if (!KEEP_SHAPE) {
  const tailgate = parts.find((p) => /rear tailgate and bumper skin/i.test(p.name));
  // tail lamps: the reference has only the horizontal bar. A dark red lens down each side of the tailgate, with a lit blade inside it.
  if (STYLE === 'rr') for (const sgn of [-1, 1]) {
    const z = (a, b) => (sgn < 0 ? [-b, -a] : [a, b]);
    parts.push(drape(slab('Vertical tail lamp lens', 'Deep Red Optical', [-2.607, -2.596], [0.735, 1.122], z(0.79, 0.915)), tailgate, -2.596));
    parts.push(drape(slab('Vertical tail lamp blade', 'LED Red', [-2.6095, -2.605], [0.775, 1.085], z(0.842, 0.86)), tailgate, -2.596));
  }
  if (STYLE === 'lc') {
    const fascia = parts.find((p) => /front bumper and fascia skin/i.test(p.name));
    const gone = /radiator grille|radiator vane|headlamp|LED signature|projector|lower intake|intake recessed vane|central satin lower detail|rear lamp housing|red rear light signature|reflector|parking sensor/i;
    for (let i = parts.length - 1; i >= 0; i--) if (gone.test(parts[i].name)) parts.splice(i, 1);
    const add = (...a) => parts.push(plate(...a)), both = (fn) => { fn(1); fn(-1); };
    const lin = (pts) => (y) => { for (let i = 1; i < pts.length; i++) if (y <= pts[i][0] || i === pts.length - 1) { const [y0, v0] = pts[i - 1], [y1, v1] = pts[i]; return v0 + ((v1 - v0) * Math.min(1, Math.max(0, (y - y0) / (y1 - y0)))); } };

    /* FRONT ─ the grille: a broad six-sided opening, widest a third of the way up, with four heavy bright bars and a bright surround. No emblem. */
    const gw = lin([[0.665, 0.47], [0.98, 0.6], [1.165, 0.555]]), neg = (f, d = 0) => (y) => -(f(y) + d), off = (f, d) => (y) => f(y) + d;
    add('LC grille field', 'Intake Satin', 1, fascia, [0.665, 1.165], neg(gw), gw, [0.002, 0.006]);
    for (const [yc, h] of [[1.106, 0.062], [0.996, 0.056], [0.886, 0.056], [0.776, 0.056]]) add('LC grille bar', 'Chrome', 1, fascia, [yc - h / 2, yc + h / 2], neg(gw, -0.04), off(gw, -0.04), [0.006, 0.026]);
    for (const [yc, h] of [[1.051, 0.012], [0.941, 0.012], [0.831, 0.012]]) add('LC grille fin', 'Grille Titanium', 1, fascia, [yc - h / 2, yc + h / 2], neg(gw, -0.05), off(gw, -0.05), [0.006, 0.014]);
    add('LC grille surround bottom', 'Chrome', 1, fascia, [0.665, 0.708], neg(gw), gw, [0.006, 0.03]);
    add('LC grille surround top', 'Chrome', 1, fascia, [1.135, 1.165], neg(gw), gw, [0.006, 0.03]);
    both((sg) => add('LC grille surround side', 'Chrome', 1, fascia, [0.665, 1.165], (y) => sg * (gw(y) - 0.048), (y) => sg * gw(y), [0.006, 0.03]));
    /* headlamps: a dark lens wrapping the corner; three square projectors above a running light that hooks up at its outer end */
    both((sg) => {
      const o = (v) => sg * v;
      add('LC headlamp lens', 'Smoked Optical Lens', 1, fascia, [1.05, 1.168], o(0.585), (y) => o(0.905 + (y - 1.05) * 0.32), [0.003, 0.011]);
      for (const z0 of [0.62, 0.7, 0.78]) add('LC headlamp projector', 'Lens Clear', 1, fascia, [1.108, 1.152], o(z0), o(z0 + 0.064), [0.011, 0.015]);
      add('LC running light', 'LED White', 1, fascia, [1.06, 1.076], o(0.6), o(0.885), [0.011, 0.016]);
      add('LC running light hook', 'LED White', 1, fascia, [1.06, 1.15], o(0.872), o(0.89), [0.011, 0.016]);
      /* the stacked vents under each lamp */
      add('LC side vent field', 'Intake Satin', 1, fascia, [0.705, 1.03], (y) => o(gw(y) + 0.022), o(0.8), [0.002, 0.006]);
      for (const yc of [0.75, 0.83, 0.91, 0.99]) add('LC side vent blade', 'Body Paint', 1, fascia, [yc - 0.014, yc + 0.014], (y) => o(gw(y) + 0.03), o(0.795), [0.006, 0.022]);
      /* fog lamp pods low in the bumper corners */
      add('LC fog lamp pod', 'Intake Satin', 1, fascia, [0.5, 0.612], o(0.6), o(0.84), [0.002, 0.006]);
      add('LC fog lamp', 'Lens Clear', 1, fascia, [0.536, 0.582], o(0.69), o(0.77), [0.006, 0.01]);
    });
    add('LC lower grille', 'Intake Satin', 1, fascia, [0.475, 0.615], -0.52, 0.52, [0.002, 0.006]);
    add('LC front plate', 'Plate Charcoal', 1, fascia, [0.49, 0.6], -0.26, 0.26, [0.008, 0.014]);
    add('LC front skid plate', 'Silver Satin', 1, fascia, [0.365, 0.447], neg(lin([[0.365, 0.42], [0.447, 0.5]])), lin([[0.365, 0.42], [0.447, 0.5]]), [0.004, 0.012]);

    /* REAR ─ drawn from the reference's rear view. Lamps high under the glass, running in from each corner to a slanted inner end and wrapping
       onto the side; the tailgate's shut lines; the plate higher up; a dark band where tailgate meets bumper; a silver valance with red
       reflectors in dark housings; body-colour pillars either side of the glass; a wiper. */
    const sides = parts.filter((p) => /flowing body skin/i.test(p.name)), rearGlass = parts.filter((p) => /Rear curved windscreen/i.test(p.name));
    for (const p of parts) if (/Rear plate recessed surround|Rear display plate/i.test(p.name)) for (let k = 1; k < p.pos.length; k += 3) p.pos[k] += 0.1;
    both((sg) => {
      const o = (v) => sg * v, inner = lin([[1.088, 0.585], [1.245, 0.5]]);
      add('LC tail lamp lens', 'Deep Red Optical', -1, tailgate, [1.088, 1.245], (y) => o(inner(y)), o(0.985), [0.003, 0.014]);
      add('LC tail lamp light', 'LED Red', -1, tailgate, [1.186, 1.232], (y) => o(inner(y) + 0.022), o(0.965), [0.014, 0.018]);                 // the broad lit band
      add('LC tail lamp light', 'LED Red', -1, tailgate, [1.156, 1.168], (y) => o(inner(y) + 0.022), o(0.965), [0.014, 0.018]);                 // a fine line under it
      add('LC reversing lamp', 'Lens Clear', -1, tailgate, [1.1, 1.138], o(0.66), o(0.955), [0.014, 0.017]);
      parts.push(sidePlate('LC tail lamp lens', 'Deep Red Optical', sg, sides, [-2.386, -2.17], lin([[-2.386, 1.1], [-2.17, 1.19]]), 1.245, [0.003, 0.014]));
      parts.push(sidePlate('LC tail lamp light', 'LED Red', sg, sides, [-2.38, -2.2], lin([[-2.38, 1.186], [-2.2, 1.208]]), 1.232, [0.014, 0.018]));
      add('LC tailgate shut line', 'Panel Gap', -1, tailgate, [0.79, 1.3], o(0.829), o(0.837), [0.0185, 0.0195]);
      add('LC reflector housing', 'Intake Satin', -1, tailgate, [0.535, 0.628], o(0.7), o(0.975), [0.002, 0.006]);
      add('LC rear reflector', 'Deep Red Optical', -1, tailgate, [0.553, 0.608], o(0.725), o(0.955), [0.006, 0.011]);
      for (const g of rearGlass) parts.push(plate('LC rear pillar', 'Body Paint', -1, g, [1.325, 1.765], (y) => o(lin([[1.325, 0.8], [1.765, 0.64]])(y)), (y) => o(lin([[1.325, 0.868], [1.765, 0.775]])(y)), [0.002, 0.007]));
    });
    add('LC bumper band', 'Panel Gap', -1, tailgate, [0.735, 0.79], -0.836, 0.836, [0.002, 0.006]);
    add('LC rear valance', 'Silver Satin', -1, tailgate, [0.44, 0.6], neg(lin([[0.44, 0.6], [0.6, 0.86]])), lin([[0.44, 0.6], [0.6, 0.86]]), [0.004, 0.012]);
    for (const g of rearGlass) parts.push(plate('LC rear wiper', 'Graphite', -1, g, [1.352, 1.37], -0.05, 0.43, [0.008, 0.02]));

    /* ARCHES ─ each flare is a part of its own: a flat face 10 cm wide standing 2.6 cm off the body side, a chamfered outer edge, and a lip
       turned in to the wheel well. One section carried round the arch, so its edges are true all the way. */
    const drop = /arch moulding/i; for (let i = parts.length - 1; i >= 0; i--) if (drop.test(parts[i].name)) parts.splice(i, 1);
    for (const sg of [-1, 1]) for (const cx of [AX_F, AX_R]) {
      const frames = []; for (let i = 0; i <= 56; i++) { const th = ((-9 + (198 * i) / 56) * Math.PI) / 180; frames.push([[cx, AX_Y, sg], [Math.cos(th), Math.sin(th), 0], [0, 0, sg]]); }
      parts.push(drapeOn(sweep('LC arch flare', 'Body Paint', frames, [[0.682, -0.004], [0.66, 0.026], [0.556, 0.026], [0.548, 0.019], [0.548, -0.028]]), sides, 2, sg > 0 ? Math.max : Math.min, sg));
    }

    /* SIDES AND ROOF ─ running boards under the doors; roof rails of rounded section that sweep down to the roof at each end; a sunroof; bigger mirrors */
    const roof = parts.filter((p) => /floating roof|roof shoulder/i.test(p.name));
    for (const sg of [-1, 1]) {
      const zz = (a, b) => (sg < 0 ? [-b, -a] : [a, b]), zc = sg * 0.63;
      parts.push(slab('LC running board', 'Graphite', [-0.86, 0.8], [0.272, 0.322], zz(0.93, 1.075)));
      parts.push(slab('LC running board tread', 'Brushed Alloy', [-0.82, 0.76], [0.322, 0.329], zz(0.965, 1.06)));
      const oct = [[1, 0.42], [0.42, 1], [-0.42, 1], [-1, 0.42], [-1, -0.42], [-0.42, -1], [0.42, -1], [1, -0.42]], frames = [];
      for (let i = 0; i <= 60; i++) { const x = -2.04 + (1.98 * i) / 60, e = Math.min(ss(-2.04, -1.8, x), 1 - ss(-0.3, -0.06, x)), k = 0.55 + 0.45 * e; frames.push([[x, 1.83 + 0.008 + 0.05 * e, zc], [0, 0.015 * k, 0], [0, 0, 0.019 * k]]); }
      parts.push(drapeOn(sweep('LC roof rail', 'Gloss Black', frames, oct, true), roof, 1, Math.max, 1.83));
      for (const xf of [-1.42, -0.72]) parts.push(drapeOn(slab('LC roof rail foot', 'Gloss Black', [xf, xf + 0.07], [1.83 - 0.006, 1.83 + 0.05], zz(0.619, 0.641)), roof, 1, Math.max, 1.83));
    }
    for (const p of parts) {
      if (/panoramic glass/i.test(p.name)) for (let k = 0; k < p.pos.length; k += 3) p.pos[k] = -0.2 + (p.pos[k] + 0.16) * 0.46;                       // a sunroof over the front seats
      if (/mirror (housing|satin cap|glass|indicator)/i.test(p.name)) { const sg = Math.sign(p.pos[2]) || 1; for (let k = 0; k < p.pos.length; k += 3) { p.pos[k] = 0.46 + (p.pos[k] - 0.46) * 1.2; p.pos[k + 1] = 1.3 + (p.pos[k + 1] - 1.3) * 1.25; p.pos[k + 2] = sg * (0.96 + (Math.abs(p.pos[k + 2]) - 0.96) * 1.12); } }
      // body-colour roof, front pillars, arch flares and mirror caps, as on the car
      if (/floating roof|roof shoulder|roof header|A-pillar|roof spoiler|arch moulding|mirror satin cap/i.test(p.name)) p.mat = 'Body Paint';
    }
  }
  // the tyre: the reference's is a smooth doughnut of 77,000 triangles. A real section — bead, bulging sidewall, square shoulder, four grooves — in 9,000.
  const side = [[0.2885, 0.119], [0.2925, 0.1275], [0.305, 0.1345], [0.33, 0.1395], [0.3555, 0.142], [0.38, 0.1405], [0.398, 0.136], [0.41, 0.1285], [0.4175, 0.119], [0.4215, 0.108], [0.4238, 0.096]];
  const tread = [[0.4246, 0.0815], [0.4168, 0.0803], [0.4168, 0.0692], [0.4248, 0.068], [0.425, 0.0372], [0.4172, 0.036], [0.4172, 0.025], [0.425, 0.0238]];
  const half = [...side, ...tread], profile = [...half.map(([r, z]) => [r, -z]), [0.425, 0], ...half.slice().reverse()];
  for (let i = parts.length - 1; i >= 0; i--) if (/Tyre \/ continuous/.test(parts[i].name)) parts.splice(i, 1);
  const tyre = lathe('Tyre / procedural', 'Tire Sidewall', profile, 80), wc0 = WHEELS.Wheel_FL;
  for (let k = 0; k < tyre.pos.length; k += 3) { tyre.pos[k] += wc0[0]; tyre.pos[k + 1] += wc0[1]; tyre.pos[k + 2] += wc0[2]; }
  parts.push(tyre);
}

if (!KEEP_SHAPE) {
  // the spoiler: shorten it about its leading edge before the body deformation
  const sp = parts.filter((p) => /roof spoiler|High-level stop lamp/i.test(p.name)); let front = -1e9; sp.forEach((p) => { for (let k = 0; k < p.pos.length; k += 3) front = Math.max(front, p.pos[k]); });
  sp.forEach((p) => { for (let k = 0; k < p.pos.length; k += 3) { p.pos[k] = front + (p.pos[k] - front) * (STYLE === 'lc' ? LC : SHAPE).spoiler; if (STYLE === 'lc') p.pos[k + 2] *= 0.9; } });
  for (const p of parts) { if (isWheel(p)) continue; for (let k = 0; k < p.pos.length; k += 3) { const q = reshape([p.pos[k], p.pos[k + 1], p.pos[k + 2]]); p.pos[k] = q[0]; p.pos[k + 1] = q[1]; p.pos[k + 2] = q[2]; } }
}
/* wheels: a touch larger and wider, pulled in flush with the new body side */
const WHEEL = KEEP_SHAPE ? { r: 1, w: 1, track: 0 } : STYLE === 'lc' ? { r: 0.965, w: 1.0, track: -0.035 } : { r: 1.03, w: 1.07, track: -0.022 };      // lc: a smaller rim and taller sidewall, off-roader fashion

/* ═══════════════════════════ 2. surfaces ═══════════════════════════ */
/** weld coincident vertices, drop degenerate triangles */
function weld(pos, idx, eps = 1e-4) {
  const map = new Map(), out = [], remap = new Uint32Array(pos.length / 3), inv = 1 / eps;
  for (let i = 0; i < pos.length / 3; i++) { const key = `${Math.round(pos[i * 3] * inv)},${Math.round(pos[i * 3 + 1] * inv)},${Math.round(pos[i * 3 + 2] * inv)}`; let v = map.get(key); if (v === undefined) { v = out.length / 3; map.set(key, v); out.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); } remap[i] = v; }
  const tri = []; for (let k = 0; k < idx.length; k += 3) { const a = remap[idx[k]], b = remap[idx[k + 1]], c = remap[idx[k + 2]]; if (a !== b && b !== c && a !== c) tri.push(a, b, c); }
  return { pos: Float32Array.from(out), idx: Uint32Array.from(tri) };
}
/** the dense surface's normals: every face at a vertex within `crease` degrees contributes, weighted by area and corner angle */
function denseNormals({ pos, idx }, crease = 38) {
  const nf = idx.length / 3, fn = new Float32Array(nf * 3), cosC = Math.cos((crease * Math.PI) / 180), nv = pos.length / 3;
  const cw = new Float32Array(idx.length);       // weight of each corner: area × angle
  for (let f = 0; f < nf; f++) {
    const a = idx[f * 3] * 3, b = idx[f * 3 + 1] * 3, c = idx[f * 3 + 2] * 3;
    const e1 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], e2 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]], e3 = [pos[c] - pos[b], pos[c + 1] - pos[b + 1], pos[c + 2] - pos[b + 2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...n) || 1e-20;
    fn[f * 3] = n[0] / l; fn[f * 3 + 1] = n[1] / l; fn[f * 3 + 2] = n[2] / l;
    const ang = (u, v) => Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / ((Math.hypot(...u) || 1e-20) * (Math.hypot(...v) || 1e-20)))));
    cw[f * 3] = l * ang(e1, e2); cw[f * 3 + 1] = l * ang(e3, e1.map((v) => -v)); cw[f * 3 + 2] = l * ang(e2.map((v) => -v), e3.map((v) => -v));
  }
  // faces round each vertex
  const deg = new Uint32Array(nv + 1); for (let k = 0; k < idx.length; k++) deg[idx[k] + 1]++; for (let v = 0; v < nv; v++) deg[v + 1] += deg[v];
  const fill = deg.slice(0, nv), ring = new Uint32Array(idx.length); for (let k = 0; k < idx.length; k++) ring[fill[idx[k]]++] = k;
  // each vertex keeps the distinct normals found round it (one on a smooth surface, more on a crease)
  const at = Array.from({ length: nv }, () => []), seen = new Set();
  for (let k = 0; k < idx.length; k++) {
    const v = idx[k], f = (k / 3) | 0; let nx = 0, ny = 0, nz = 0;
    for (let r = deg[v]; r < deg[v + 1]; r++) { const g = (ring[r] / 3) | 0; if (fn[f * 3] * fn[g * 3] + fn[f * 3 + 1] * fn[g * 3 + 1] + fn[f * 3 + 2] * fn[g * 3 + 2] >= cosC) { const wgt = cw[ring[r]]; nx += fn[g * 3] * wgt; ny += fn[g * 3 + 1] * wgt; nz += fn[g * 3 + 2] * wgt; } }
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const key = v * 2097152 + (Math.round(nx * 60) + 64) * 16384 + (Math.round(ny * 60) + 64) * 128 + (Math.round(nz * 60) + 64);
    if (!seen.has(key)) { seen.add(key); at[v].push(nx, ny, nz); }
  }
  return at;
}
/** give a thinned mesh the normals of the dense surface it came from: each corner takes, from its vertex's own normals, the one nearest its face */
function dress({ pos, idx, orig }, at) {
  const oPos = [], oNrm = [], oIdx = new Uint32Array(idx.length), seen = new Map();
  for (let f = 0; f < idx.length; f += 3) {
    const a = idx[f] * 3, b = idx[f + 1] * 3, c = idx[f + 2] * 3;
    const e1 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], e2 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const l = Math.hypot(...n) || 1; n = n.map((v) => v / l);
    for (let j = 0; j < 3; j++) {
      const v = idx[f + j], list = at[orig[v]]; let best = -2, bi = -1;
      for (let q = 0; q < list.length; q += 3) { const d = list[q] * n[0] + list[q + 1] * n[1] + list[q + 2] * n[2]; if (d > best) { best = d; bi = q; } }
      const use = best > 0.25 ? [list[bi], list[bi + 1], list[bi + 2]] : n, key = `${v}|${best > 0.25 ? bi : 'f' + Math.round(n[0] * 30) + ',' + Math.round(n[1] * 30) + ',' + Math.round(n[2] * 30)}`;
      let o = seen.get(key); if (o === undefined) { o = oPos.length / 3; seen.set(key, o); oPos.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); oNrm.push(...use); }
      oIdx[f + j] = o;
    }
  }
  return { pos: Float32Array.from(oPos), nrm: Float32Array.from(oNrm), idx: oIdx };
}

/* ═══════════════════════════ 4. weight: quadric edge collapse ═══════════════════════════ */
/** Garland–Heckbert simplification with boundary preservation. `tol` is the largest surface error allowed, in metres.
    `at` holds the dense surface's normals per vertex and `bend` the most a triangle's corners may differ in direction (degrees):
    without that limit, a glossy curved panel thins into long triangles and its reflections turn into saw-teeth. */
function simplify({ pos, idx }, tol, at, bend, maxEdge) {
  const cosBend = Math.cos((bend * Math.PI) / 180), maxE2 = maxEdge * maxEdge;
  const pick = (list, n) => { let best = -2, bi = 0; for (let q = 0; q < list.length; q += 3) { const d = list[q] * n[0] + list[q + 1] * n[1] + list[q + 2] * n[2]; if (d > best) { best = d; bi = q; } } return bi; };
  const nv = pos.length / 3, Q = new Float64Array(nv * 10), P = Float64Array.from(pos);
  let tris = Array.from({ length: idx.length / 3 }, (_, f) => [idx[f * 3], idx[f * 3 + 1], idx[f * 3 + 2]]);
  const addQ = (v, a, b, c, d, wgt) => { const q = Q, o = v * 10; q[o] += a * a * wgt; q[o + 1] += a * b * wgt; q[o + 2] += a * c * wgt; q[o + 3] += a * d * wgt; q[o + 4] += b * b * wgt; q[o + 5] += b * c * wgt; q[o + 6] += b * d * wgt; q[o + 7] += c * c * wgt; q[o + 8] += c * d * wgt; q[o + 9] += d * d * wgt; };
  const plane = (a, b, c) => { const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz); if (l < 1e-14) return null; nx /= l; ny /= l; nz /= l; return [nx, ny, nz, -(nx * P[a * 3] + ny * P[a * 3 + 1] + nz * P[a * 3 + 2]), l / 2]; };
  const edgeCount = new Map(), ekey = (a, b) => (a < b ? a * nv + b : b * nv + a);
  for (const [a, b, c] of tris) { const pl = plane(a, b, c); if (!pl) continue; for (const v of [a, b, c]) addQ(v, pl[0], pl[1], pl[2], pl[3], 1); for (const [u, v] of [[a, b], [b, c], [c, a]]) edgeCount.set(ekey(u, v), (edgeCount.get(ekey(u, v)) || 0) + 1); }
  // open edges get a plane through the edge, perpendicular to the face, so outlines keep their shape
  const border = new Uint8Array(nv);
  for (const [a, b, c] of tris) { const pl = plane(a, b, c); if (!pl) continue; for (const [u, v] of [[a, b], [b, c], [c, a]]) if (edgeCount.get(ekey(u, v)) === 1) { border[u] = border[v] = 1; const ex = P[v * 3] - P[u * 3], ey = P[v * 3 + 1] - P[u * 3 + 1], ez = P[v * 3 + 2] - P[u * 3 + 2]; let nx = ey * pl[2] - ez * pl[1], ny = ez * pl[0] - ex * pl[2], nz = ex * pl[1] - ey * pl[0]; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; const d = -(nx * P[u * 3] + ny * P[u * 3 + 1] + nz * P[u * 3 + 2]); addQ(u, nx, ny, nz, d, 40); addQ(v, nx, ny, nz, d, 40); } }
  const err = (qa, qb, x, y, z) => { const q = (i) => Q[qa * 10 + i] + Q[qb * 10 + i]; return q(0) * x * x + 2 * q(1) * x * y + 2 * q(2) * x * z + 2 * q(3) * x + q(4) * y * y + 2 * q(5) * y * z + 2 * q(6) * y + q(7) * z * z + 2 * q(8) * z + q(9); };
  const owner = Uint32Array.from({ length: nv }, (_, i) => i);
  const alive = new Uint8Array(nv).fill(1), vt = Array.from({ length: nv }, () => new Set()); tris.forEach((t, f) => t.forEach((v) => vt[v].add(f)));
  const live = new Uint8Array(tris.length).fill(1), stamp = new Uint32Array(nv), limit = tol * tol;
  // candidate: collapse u→v, v→u or to the midpoint, whichever costs least
  const cost = (u, v) => { let best = Infinity, bx = 0, by = 0, bz = 0; const cands = border[u] && !border[v] ? [u] : border[v] && !border[u] ? [v] : [u, v]; for (const c of cands) { const x = c < 0 ? (P[u * 3] + P[v * 3]) / 2 : P[c * 3], y = c < 0 ? (P[u * 3 + 1] + P[v * 3 + 1]) / 2 : P[c * 3 + 1], z = c < 0 ? (P[u * 3 + 2] + P[v * 3 + 2]) / 2 : P[c * 3 + 2]; const e = err(u, v, x, y, z); if (e < best) { best = e; bx = x; by = y; bz = z; } }
    const l2 = (P[u * 3] - P[v * 3]) ** 2 + (P[u * 3 + 1] - P[v * 3 + 1]) ** 2 + (P[u * 3 + 2] - P[v * 3 + 2]) ** 2;
    return [Math.max(0, best), bx, by, bz, l2]; };
  // binary heap of [cost, u, v, stampU, stampV, x, y, z]
  const heap = []; const up = (i) => { const it = heap[i]; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= it[0]) break; heap[i] = heap[p]; i = p; } heap[i] = it; };
  const down = (i) => { const n = heap.length, it = heap[i]; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= it[0]) break; heap[i] = heap[c]; i = c; } heap[i] = it; };
  const pushE = (u, v) => { const [c, x, y, z, l2] = cost(u, v); if (c <= limit && l2 <= maxE2) { heap.push([c + (l2 / maxE2) * limit, u, v, stamp[u], stamp[v], x, y, z]); up(heap.length - 1); } };
  for (const k of edgeCount.keys()) pushE(Math.floor(k / nv), k % nv);
  const nrmOf = (a, b, c, ox, oy, oz, moved) => { const g = (v, i) => (v === moved ? [ox, oy, oz][i] : P[v * 3 + i]); const ux = g(b, 0) - g(a, 0), uy = g(b, 1) - g(a, 1), uz = g(b, 2) - g(a, 2), vx = g(c, 0) - g(a, 0), vy = g(c, 1) - g(a, 1), vz = g(c, 2) - g(a, 2); return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; };
  while (heap.length) {
    const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; down(0); }
    const [, u, v, su, sv, x, y, z] = top; if (!alive[u] || !alive[v] || stamp[u] !== su || stamp[v] !== sv) continue;
    // refuse a collapse that would flip or squash a neighbouring triangle
    let ok = true;
    const takes = x === P[v * 3] && y === P[v * 3 + 1] && z === P[v * 3 + 2] ? owner[v] : owner[u];      // whose normals the merged vertex will carry
    for (const w of [u, v]) { for (const f of vt[w]) { if (!live[f]) continue; const t = tris[f]; if (t.includes(u) && t.includes(v)) continue; const n0 = nrmOf(t[0], t[1], t[2], 0, 0, 0, -1), n1 = nrmOf(t[0], t[1], t[2], x, y, z, w); const d = n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2], l0 = Math.hypot(...n0), l1 = Math.hypot(...n1); if (d < 0.2 * l0 * l1 || l1 < 1e-12) { ok = false; break; }
        // no new edge much longer than the limit, and the corners of the new triangle must not point too far apart
        for (const q of t) { if (q === w) continue; const ex = P[q * 3] - x, ey = P[q * 3 + 1] - y, ez = P[q * 3 + 2] - z; if (ex * ex + ey * ey + ez * ez > maxE2 * 2.2) { ok = false; break; } } if (!ok) break;
        const nn = [n1[0] / l1, n1[1] / l1, n1[2] / l1], L = t.map((q) => at[q === w ? takes : owner[q]]), I = L.map((list) => pick(list, nn));
        for (let a = 0; a < 3 && ok; a++) { const b = (a + 1) % 3; if (L[a][I[a]] * L[b][I[b]] + L[a][I[a] + 1] * L[b][I[b] + 1] + L[a][I[a] + 2] * L[b][I[b] + 2] < cosBend) ok = false; }
        if (!ok) break; } if (!ok) break; }
    if (!ok) continue;
    // merge v into u; u takes whichever of the two positions was chosen, and remembers whose it was
    if (x === P[v * 3] && y === P[v * 3 + 1] && z === P[v * 3 + 2]) owner[u] = owner[v];
    P[u * 3] = x; P[u * 3 + 1] = y; P[u * 3 + 2] = z; for (let i = 0; i < 10; i++) Q[u * 10 + i] += Q[v * 10 + i]; border[u] |= border[v]; alive[v] = 0; stamp[u]++;
    for (const f of vt[v]) { if (!live[f]) continue; const t = tris[f]; if (t.includes(u)) { live[f] = 0; t.forEach((w) => vt[w].delete(f)); } else { t[t.indexOf(v)] = u; vt[u].add(f); } }
    vt[v].clear();
    const nb = new Set(); for (const f of vt[u]) if (live[f]) tris[f].forEach((w) => { if (w !== u) nb.add(w); });
    for (const w of nb) pushE(u, w);
  }
  const remap = new Int32Array(nv).fill(-1), oPos = [], oIdx = [], orig = [];
  tris.forEach((t, f) => { if (!live[f]) return; for (const v of t) { if (remap[v] < 0) { remap[v] = oPos.length / 3; oPos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); orig.push(owner[v]); } oIdx.push(remap[v]); } });
  return { pos: Float32Array.from(oPos), idx: Uint32Array.from(oIdx), orig: Uint32Array.from(orig) };
}

/* ═══════════════════════════ 3. materials ═══════════════════════════ */
const hex = (h) => { const n = parseInt(h.replace('#', ''), 16), lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return [lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)]; };
const PAINT = hex(typeof flags.colour === 'string' ? flags.colour : STYLE === 'lc' ? '#e4e5e7' : '#1f4a3d');
const cc = (f, r = 0.04) => ({ KHR_materials_clearcoat: { clearcoatFactor: f, clearcoatRoughnessFactor: r } });
const mat = (name, rgb, metal, rough, extra = {}) => ({ name, pbrMetallicRoughness: { baseColorFactor: [...rgb, extra.alpha ?? 1], metallicFactor: metal, roughnessFactor: rough }, ...(extra.alpha != null ? { alphaMode: 'BLEND' } : {}), ...(extra.emissive ? { emissiveFactor: extra.emissive, extensions: { ...(extra.ext || {}), KHR_materials_emissive_strength: { emissiveStrength: extra.strength || 1 } } } : extra.ext ? { extensions: extra.ext } : {}), doubleSided: extra.single ? false : true });
/* reference material → the material it becomes */
const MATERIALS = {
  'Body Paint': mat('paint', PAINT, STYLE === 'lc' ? 0.3 : 0.5, 0.36, { ext: cc(1, 0.03) }),
  'Graphite': mat('trim-satin', [0.022, 0.024, 0.026], 0.25, 0.5),
  'Rubber': mat('rubber', [0.012, 0.012, 0.013], 0, 0.88),
  'Panel Gap': mat('shut-line', [0.002, 0.002, 0.002], 0, 0.95),
  'Gloss Black': mat('gloss-black', [0.006, 0.006, 0.007], 0.1, 0.1, { ext: cc(1, 0.03) }),
  'Brushed Alloy': mat('alloy', [0.62, 0.64, 0.66], 1, 0.24),
  'Dark Glass': STYLE === 'lc' ? mat('glass', [0.012, 0.018, 0.02], 0, 0.03, { alpha: 0.8, ext: { KHR_materials_specular: { specularFactor: 0.55 } } }) : mat('glass', [0.012, 0.018, 0.02], 0, 0.03, { alpha: 0.78 }),
  'LED Red': mat('lamp-red', [0.45, 0.002, 0.004], 0, 0.3, { emissive: [1, 0.012, 0.006], strength: 1.25 }),
  'Chrome': STYLE === 'lc' ? mat('bright-trim', [0.86, 0.87, 0.88], 1, 0.3) : mat('bright-trim', [0.72, 0.74, 0.76], 1, 0.12),
  'Lens Clear': mat('lens', [0.5, 0.56, 0.6], 0.2, 0.04, { alpha: 0.4, ext: cc(1, 0.01) }),
  'Cabin Black': mat('cabin', [0.014, 0.014, 0.015], 0, 0.72),
  'Brake Steel': mat('brake-disc', [0.4, 0.41, 0.42], 1, 0.36),
  'Tire Sidewall': mat('tyre', [0.014, 0.014, 0.015], 0, 0.82),
  'Intake Satin': mat('intake', [0.008, 0.008, 0.009], 0.1, 0.55),
  'Grille Titanium': mat('grille', [0.13, 0.135, 0.14], 0.85, 0.34),
  'Smoked Optical Lens': mat('lamp-smoked', [0.008, 0.01, 0.012], 0.2, 0.05, { ext: cc(1, 0.01) }),
  'LED White': mat('lamp-white', [0.9, 0.95, 1], 0, 0.2, { emissive: [0.82, 0.92, 1], strength: 3 }),
  'Plate Charcoal': mat('plate-surround', [0.02, 0.02, 0.022], 0.1, 0.4),
  'Plate White': mat('plate', [0.6, 0.6, 0.58], 0, 0.5),
  'Silver Satin': mat('silver-trim', [0.5, 0.51, 0.52], 0.35, 0.45),
  'Deep Red Optical': STYLE === 'lc' ? mat('lamp-red-lens', [0.2, 0.008, 0.01], 0, 0.14, { emissive: [0.5, 0.01, 0.01], strength: 0.32, ext: cc(1, 0.03) }) : mat('lamp-red-lens', [0.09, 0.003, 0.006], 0.1, 0.08, { ext: cc(1, 0.02) }),
};

/* ═══════════════════════════ assemble ═══════════════════════════ */
/* what stays, and how much surface error each kind of part may take when it is thinned (metres) */
const DROP = LOD ? /lettering|hex bolt|bolt socket|valve stem|parking sensor|radiator vane|intake recessed vane|Wiper|Steering|head restraint|backrest|seat cushion|console|dashboard|luggage|Suspension|handle recess|rotor ventilation|centre-cap rim|centre inset|bead protector|mirror indicator|projector|Shark|fuel flap|cabin floor|undertray/i : /lettering/i;
/* parts that lie on top of another surface (lamps, shut lines, the black band round the glass…): in the reference they sit about a millimetre proud,
   which thinning would turn into flicker where the two cross — so they are thinned very little and lifted clear by OVERLAY_LIFT */
const OVERLAY = /^LC (?!running board|roof rail|arch flare)|tail lamp|LED signature|headlamp|projector|optic|reflector|lamp housing|light signature|stop lamp|plate|parking sensor|handle|bonding|window frame|window lower reveal|door front|doors divide|door trailing|door lower reveal|fine gap|fuel flap|radiator|intake|lower detail|mirror indicator|belt return|leading edge|arch moulding|satin sill|scuttle|header|cowl/i, OVERLAY_LIFT = 0.0014;
/* …and parts that lie on top of those (the lit strip on the lamp lens, the vanes on the grille, the handle in its recess) go one step further out.
   In the reference several of these share exactly the same surface as what they sit on. */
const TOPMOST = /LED signature|projector|optic|light signature|tail lamp blade|display plate|flush handle|painted parking sensor|radiator vane|intake recessed vane|lower detail|window lower reveal|mirror indicator|reflector/i;
const tolOf = (p) => { const big = /body skin|bonnet|bumper|tailgate|roof$|floating roof|glazing|windscreen|panoramic/i.test(p.name); return LOD ? (big ? 0.004 : 0.006) : isWheel(p) ? 0.0007 : OVERLAY.test(p.name) ? 0.00012 : big ? 0.0004 : 0.0008; };
const GLOSSY = /Body Paint|Gloss Black|Dark Glass|Smoked|Lens|Deep Red/;
const bendOf = (p) => (LOD ? (GLOSSY.test(p.mat) ? 22 : 40) : isWheel(p) ? 26 : GLOSSY.test(p.mat) ? 3.5 : 20);
const edgeOf = (p) => (isWheel(p) ? (LOD ? 0.2 : 0.07) : LOD ? (GLOSSY.test(p.mat) ? 0.16 : 0.4) : GLOSSY.test(p.mat) ? 0.04 : 0.1);
const toSite = (x, y, z) => [-z, y, x];        // reference (+X forward, +Z right) → site (+Z forward, +X left)

const bodyBy = new Map(), wheelBy = new Map(), caliperBy = new Map(); let before = 0, after = 0; const stats = [];
const WREF = 'Wheel_FL', wc = WHEELS[WREF];
for (const p of parts) {
  if (DROP.test(p.name)) continue;
  const wheel = isWheel(p), caliper = wheel && /caliper/i.test(p.name);
  if (wheel && p.group !== WREF) continue;                                   // one wheel is built, the other three reuse it
  const dense = weld(p.pos, p.idx); before += dense.idx.length / 3;
  const at = denseNormals(dense, /Tyre/.test(p.name) ? 32 : /glazing|windscreen|body skin|bonnet|roof|bumper|tailgate/i.test(p.name) ? 50 : 36);
  const exact = DENSE || (!LOD && (STYLE === 'lc' ? /smoked headlamp|front bumper and fascia skin|rear lamp housing|window frame|window lower reveal|belt return|pillar|glass flush bonding|roof header|cowl|LC arch flare|LC roof rail|LC tail lamp|LC rear pillar/i : /smoked headlamp|front bumper and fascia skin|rear lamp housing/i).test(p.name));      // surfaces that cross at a shallow angle must not move at all
  const thin = exact ? { ...dense, orig: Uint32Array.from({ length: dense.pos.length / 3 }, (_, i) => i) } : simplify(dense, tolOf(p), at, bendOf(p), edgeOf(p)); after += thin.idx.length / 3;
  const m = dress(thin, at), N = m.nrm;
  stats.push([thin.idx.length / 3, dense.idx.length / 3, p.name, p.mat]);
  if (!wheel && OVERLAY.test(p.name) && !/^LC /.test(p.name)) { const lift = OVERLAY_LIFT * (TOPMOST.test(p.name) ? 2.1 : 1); for (let k = 0; k < m.pos.length; k++) m.pos[k] += N[k] * lift; }
  if (wheel) for (let k = 0; k < m.pos.length; k += 3) {                      // wheel-local, sized, in the site's axes (outer face towards +X)
    const lx = (m.pos[k] - wc[0]) * WHEEL.r, ly = (m.pos[k + 1] - wc[1]) * WHEEL.r, lz = (m.pos[k + 2] - wc[2]) * WHEEL.w; const q = toSite(lx, ly, lz); m.pos[k] = q[0]; m.pos[k + 1] = q[1]; m.pos[k + 2] = q[2];
    const n = toSite(N[k] / WHEEL.r, N[k + 1] / WHEEL.r, N[k + 2] / WHEEL.w), l = Math.hypot(...n) || 1; N[k] = n[0] / l; N[k + 1] = n[1] / l; N[k + 2] = n[2] / l;
  } else for (let k = 0; k < m.pos.length; k += 3) { const q = toSite(m.pos[k], m.pos[k + 1], m.pos[k + 2]); m.pos[k] = q[0]; m.pos[k + 1] = q[1]; m.pos[k + 2] = q[2]; const n = toSite(N[k], N[k + 1], N[k + 2]); N[k] = n[0]; N[k + 1] = n[1]; N[k + 2] = n[2]; }
  const bucket = caliper ? caliperBy : wheel ? wheelBy : bodyBy; if (!bucket.has(p.mat)) bucket.set(p.mat, []); bucket.get(p.mat).push(m);
}
if (flags.stats) stats.sort((x, y) => y[0] - x[0]).slice(0, 26).forEach(([n, d, name, m]) => console.log(String(n).padStart(7), String(d).padStart(7), m.padEnd(16), name.slice(0, 60)));
console.log(`thinned ${before.toLocaleString()} → ${after.toLocaleString()} triangles in the pieces kept (one wheel counted once)`);

/* ═══════════════════════════ write ═══════════════════════════ */
const out = { asset: { version: '2.0', generator: 'DriveCam build-car.mjs' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }], extensionsUsed: ['KHR_materials_clearcoat', 'KHR_materials_emissive_strength', 'KHR_materials_specular'] };
const chunks = []; let offset = 0;
const view = (typed, target) => { const b = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength), padLen = (4 - (b.length % 4)) % 4; out.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: b.length, target }); chunks.push(b, Buffer.alloc(padLen)); offset += b.length + padLen; return out.bufferViews.length - 1; };
const matIndex = new Map(); const useMat = (ref) => { if (!matIndex.has(ref)) { matIndex.set(ref, out.materials.length); out.materials.push(MATERIALS[ref]); } return matIndex.get(ref); };
function meshFrom(by, label) {
  const prims = [];
  for (const [ref, list] of by) {
    const nV = list.reduce((s, m) => s + m.pos.length / 3, 0), nI = list.reduce((s, m) => s + m.idx.length, 0); if (!nI) continue;
    const pos = new Float32Array(nV * 3), nrm = new Float32Array(nV * 3), idx = new Uint32Array(nI); let vo = 0, io = 0; const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (const m of list) { pos.set(m.pos, vo * 3); nrm.set(m.nrm, vo * 3); for (let k = 0; k < m.idx.length; k++) idx[io + k] = m.idx[k] + vo; vo += m.pos.length / 3; io += m.idx.length; }
    for (let k = 0; k < pos.length; k += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], pos[k + c]); mx[c] = Math.max(mx[c], pos[k + c]); }
    const small = nV < 65535, ia = small ? Uint16Array.from(idx) : idx;
    out.accessors.push({ bufferView: view(pos, 34962), componentType: 5126, count: nV, type: 'VEC3', min: mn, max: mx }, { bufferView: view(nrm, 34962), componentType: 5126, count: nV, type: 'VEC3' }, { bufferView: view(ia, 34963), componentType: small ? 5123 : 5125, count: nI, type: 'SCALAR' });
    const a = out.accessors.length; prims.push({ attributes: { POSITION: a - 3, NORMAL: a - 2 }, indices: a - 1, material: useMat(ref) });
  }
  out.meshes.push({ name: label, primitives: prims }); return out.meshes.length - 1;
}
/* glTF wants one material per primitive; three.js makes one Mesh per primitive, named after the mesh — so give each material its own mesh node */
const perMaterial = (by, label) => [...by.keys()].map((ref) => { const one = new Map([[ref, by.get(ref)]]); return { name: `${label}/${MATERIALS[ref].name}`, mesh: meshFrom(one, `${label}/${MATERIALS[ref].name}`) }; });
const root = { name: 'SUV', children: [] }; out.nodes.push(root);
const add = (n) => { out.nodes.push(n); return out.nodes.length - 1; };
root.children.push(add({ name: 'body', children: perMaterial(bodyBy, 'body').map(add) }));
const wheelMeshes = perMaterial(wheelBy, 'rim'), caliperMeshes = perMaterial(caliperBy, 'caliper');
for (const [name, t] of Object.entries(WHEELS)) {
  const left = t[2] < 0, tz = t[2] + (left ? -1 : 1) * WHEEL.track, [X, Y, Z] = toSite(stretch(t[0]), t[1] * WHEEL.r, tz), turn = left ? undefined : [0, 1, 0, 0];     // right-hand wheels are the same wheel turned round
  const inner = (list, label) => add({ name: label, ...(turn ? { rotation: turn } : {}), children: list.map((m) => add({ ...m })) });
  root.children.push(add({ name, translation: [X, Y, Z], children: [inner(wheelMeshes, 'spin')] }));
  if (caliperMeshes.length) root.children.push(add({ name: name.replace('Wheel', 'Brake'), translation: [X, Y, Z], children: [inner(caliperMeshes, 'fixed')] }));
}
// stand the car on the ground, centred on its length
{ let minY = 1e9, minZ = 1e9, maxZ = -1e9; for (const a of out.accessors) if (a.min) { minZ = Math.min(minZ, a.min[2]); maxZ = Math.max(maxZ, a.max[2]); } minY = Math.min(...Object.values(WHEELS).map((t) => t[1] * WHEEL.r)) - 0.425 * WHEEL.r; root.translation = [0, -minY, 0]; out.extras = { length: +(maxZ - minZ).toFixed(3) }; }
const bin = Buffer.concat(chunks); out.buffers[0].byteLength = bin.length;
let json = Buffer.from(JSON.stringify(out)); json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4); const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
fs.writeFileSync(OUT, Buffer.concat([head, jh, json, bh, bin]));
const tri = out.meshes.reduce((s, m) => s + m.primitives.reduce((q, p) => q + out.accessors[p.indices].count / 3, 0), 0);
console.log(`wrote ${OUT}: ${(fs.statSync(OUT).size / 1e6).toFixed(2)} MB, ${out.meshes.length} meshes, ${out.materials.length} materials, ${Math.round(tri).toLocaleString()} triangles stored (wheel ×1), ${Math.round(tri + (wheelMeshes.length ? 3 * [...wheelBy.values()].flat().reduce((s, m) => s + m.idx.length / 3, 0) : 0)).toLocaleString()} drawn`);
