/* ──────────────────────────────────────────────────────────────────────────
 *  process-model.mjs — turns the raw CAD export into a web-ready product model
 *
 *    node v2/tools/process-model.mjs  <raw.glb>  <out.glb>
 *
 *  The raw file (dashcam_textured.glb) has three problems for real-time use:
 *    1. X and Y are normalised to 0–1 while Z is in millimetres (squashed).
 *    2. It is one welded lump: no way to hide the stand or address the lens.
 *    3. Flat normals, no shading information, one grey material.
 *
 *  This script:
 *    · restores true proportions (scale recovered from the circular features)
 *    · re-orients to Y-up, lens facing +Z, centred on the body
 *    · splits it into  body / stand  (the lens barrel is rebuilt as a lathe at runtime)
 *    · refines big flat triangles so per-vertex shading has resolution
 *    · rebuilds smooth normals with a crease angle
 *    · bakes ambient occlusion into vertex colours
 *    · writes a clean GLB with named nodes
 * ────────────────────────────────────────────────────────────────────────── */
import fs from 'node:fs';

const [, , IN = 'dashcam_textured.glb', OUT = 'v2/assets/model/drivecam.glb'] = process.argv;

/* true scale, recovered from features that must be circular
   (lens barrel in X–Z → SX, swivel collar in X–Y → SY/SX) */
const SX = 61.58, SY = 63.71;
const Y_BODY_FRONT = 0.0694, Y_BODY_BACK = 0.3734, Y_MID = (Y_BODY_FRONT + Y_BODY_BACK) / 2;
const Z_BODY_TOP = 25.0;

const MAX_EDGE = 5.0;      // mm — refine triangles with longer edges
const CREASE = 40;         // degrees
const AO_RAYS = 56, AO_DIST = 16, AO_BIAS = 0.04;

/* ───────────── read ───────────── */
const buf = fs.readFileSync(IN);
const jsonLen = buf.readUInt32LE(12);
const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
const bin = buf.subarray(20 + jsonLen + 8);
const accessor = (i) => {
  const a = gltf.accessors[i], bv = gltf.bufferViews[a.bufferView];
  const off = bin.byteOffset + (bv.byteOffset || 0) + (a.byteOffset || 0);
  const n = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type];
  const T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[a.componentType];
  return new T(bin.buffer.slice(off, off + a.count * n * T.BYTES_PER_ELEMENT));
};
const prim = gltf.meshes[0].primitives[0];
const rawPos = accessor(prim.attributes.POSITION), rawIdx = accessor(prim.indices);
console.log(`raw: ${rawPos.length / 3} verts, ${rawIdx.length / 3} tris`);

/* ───────────── weld + keep raw coords for classification ───────────── */
const weld = new Map(); const W = []; // W[i] = [x,y,z] raw
const remap = new Uint32Array(rawPos.length / 3);
for (let i = 0; i < rawPos.length / 3; i++) {
  const x = rawPos[i * 3], y = rawPos[i * 3 + 1], z = rawPos[i * 3 + 2];
  const k = `${Math.round(x * 2e4)},${Math.round(y * 2e4)},${Math.round(z * 500)}`;
  let id = weld.get(k); if (id === undefined) { id = W.length; W.push([x, y, z]); weld.set(k, id); }
  remap[i] = id;
}
const toModel = ([x, y, z]) => [(x - 0.5) * SX, z, -(y - Y_MID) * SY];
console.log(`welded: ${W.length} verts`);

/* ───────────── split into parts ───────────── */
const parts = { body: [], lens: [], stand: [] };
let dropped = 0, degenerate = 0;
for (let t = 0; t < rawIdx.length; t += 3) {
  const a = remap[rawIdx[t]], b = remap[rawIdx[t + 1]], c = remap[rawIdx[t + 2]];
  if (a === b || b === c || a === c) { degenerate++; continue; }
  const A = W[a], B = W[b], C = W[c];
  const zMax = Math.max(A[2], B[2], C[2]), yMin = Math.min(A[1], B[1], C[1]);
  // the CAD lens is capped by a flat blank disc with a pin behind it: remove both so the
  // stepped bore is open, then real optics are built into it at runtime
  const M = [A, B, C].map(toModel);
  const frontDisc = M.every((p) => Math.hypot(p[0], p[1]) <= 9.96 && p[2] >= 13.9);
  const pin = M.every((p) => Math.hypot(p[0], p[1]) <= 1.6 && p[2] > 6);
  if (frontDisc || pin) { dropped++; continue; }
  if (zMax > Z_BODY_TOP + 0.02) parts.stand.push(a, b, c);
  else if (yMin < Y_BODY_FRONT - 4e-4) parts.lens.push(a, b, c);
  else parts.body.push(a, b, c);
}
console.log(`split: body ${parts.body.length / 3}, lens ${parts.lens.length / 3}, stand ${parts.stand.length / 3} tris (lens cap removed: ${dropped}, degenerate: ${degenerate})`);

/* ───────────── mesh helpers ───────────── */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** local compact mesh {P: [[x,y,z]...] in model space, T: [a,b,c,...]} */
function compact(tris) {
  const map = new Map(), P = [], T = [];
  for (const w of tris) { let id = map.get(w); if (id === undefined) { id = P.length; P.push(toModel(W[w])); map.set(w, id); } T.push(id); }
  return { P, T };
}

/** close open boundary loops that lie on a given plane (used for the stand footprint on the body top) */
function capLoops(mesh, test, flip = false) {
  const { P, T } = mesh; const edge = new Map();
  for (let t = 0; t < T.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = T[t + e], b = T[t + (e + 1) % 3];
    const k = a < b ? `${a}_${b}` : `${b}_${a}`;
    const rec = edge.get(k); if (rec) rec.n++; else edge.set(k, { n: 1, a, b });
  }
  const next = new Map();
  for (const { n, a, b } of edge.values()) if (n === 1 && test(P[a]) && test(P[b])) next.set(a, b);
  let caps = 0;
  const seen = new Set();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop = []; let v = start;
    while (v !== undefined && !seen.has(v)) { seen.add(v); loop.push(v); v = next.get(v); }
    if (loop.length < 3 || v !== start) continue;
    const c = [0, 0, 0]; loop.forEach((i) => { c[0] += P[i][0]; c[1] += P[i][1]; c[2] += P[i][2]; });
    const ci = P.length; P.push(c.map((x) => x / loop.length));
    for (let i = 0; i < loop.length; i++) { const a = loop[i], b = loop[(i + 1) % loop.length]; if (flip) T.push(ci, a, b); else T.push(ci, b, a); }
    caps++;
  }
  return caps;
}

/** conforming edge-split refinement until no edge exceeds maxEdge */
function refine(mesh, maxEdge) {
  let { P, T } = mesh;
  for (let pass = 0; pass < 7; pass++) {
    const mid = new Map(); let marked = 0;
    const key = (a, b) => (a < b ? a * 4194304 + b : b * 4194304 + a);
    for (let t = 0; t < T.length; t += 3) for (let e = 0; e < 3; e++) {
      const a = T[t + e], b = T[t + (e + 1) % 3]; const k = key(a, b);
      if (!mid.has(k) && len(sub(P[a], P[b])) > maxEdge) { mid.set(k, P.length); P.push([(P[a][0] + P[b][0]) / 2, (P[a][1] + P[b][1]) / 2, (P[a][2] + P[b][2]) / 2]); marked++; }
    }
    if (!marked) break;
    const out = [];
    for (let t = 0; t < T.length; t += 3) {
      const a = T[t], b = T[t + 1], c = T[t + 2];
      const ab = mid.get(key(a, b)), bc = mid.get(key(b, c)), ca = mid.get(key(c, a));
      const n = (ab !== undefined) + (bc !== undefined) + (ca !== undefined);
      if (n === 0) out.push(a, b, c);
      else if (n === 3) out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      else if (n === 1) {
        if (ab !== undefined) out.push(a, ab, c, ab, b, c);
        else if (bc !== undefined) out.push(a, b, bc, a, bc, c);
        else out.push(a, b, ca, ca, b, c);
      } else {
        if (ab === undefined) out.push(a, b, bc, a, bc, ca, ca, bc, c);
        else if (bc === undefined) out.push(a, ab, ca, ab, b, c, ab, c, ca);
        else out.push(a, ab, c, ab, bc, c, ab, b, bc);
      }
    }
    T = out;
  }
  mesh.T = T; return mesh;
}

/** smooth normals with crease angle; returns expanded vertex arrays */
function shade(mesh, creaseDeg) {
  const { P, T } = mesh; const nT = T.length / 3;
  const fn = new Array(nT), fa = new Float32Array(nT);
  for (let t = 0; t < nT; t++) { const n = cross(sub(P[T[t * 3 + 1]], P[T[t * 3]]), sub(P[T[t * 3 + 2]], P[T[t * 3]])); fa[t] = len(n); fn[t] = norm(n); }
  const inc = P.map(() => []);
  for (let t = 0; t < nT; t++) for (let e = 0; e < 3; e++) inc[T[t * 3 + e]].push(t);
  const cosC = Math.cos((creaseDeg * Math.PI) / 180);
  const pos = [], nor = [], idx = [], src = []; const map = new Map();
  for (let t = 0; t < nT; t++) for (let e = 0; e < 3; e++) {
    const v = T[t * 3 + e]; const acc = [0, 0, 0];
    for (const f of inc[v]) if (dot(fn[f], fn[t]) >= cosC) { acc[0] += fn[f][0] * fa[f]; acc[1] += fn[f][1] * fa[f]; acc[2] += fn[f][2] * fa[f]; }
    const n = norm(acc);
    const k = `${v}|${Math.round(n[0] * 60)},${Math.round(n[1] * 60)},${Math.round(n[2] * 60)}`;
    let id = map.get(k);
    if (id === undefined) { id = pos.length / 3; pos.push(...P[v]); nor.push(...n); src.push(v); map.set(k, id); }
    idx.push(id);
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint32Array(idx), src };
}

/* ───────────── BVH for the AO bake ───────────── */
function buildBVH(tris /* Float32Array of 9 per tri */) {
  const n = tris.length / 9; const order = new Uint32Array(n).map((_, i) => i);
  const cen = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) cen[i * 3 + k] = (tris[i * 9 + k] + tris[i * 9 + 3 + k] + tris[i * 9 + 6 + k]) / 3;
  const nodes = []; // {min,max,left,right,start,count}
  const build = (start, count) => {
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (let i = start; i < start + count; i++) { const t = order[i] * 9; for (let v = 0; v < 9; v += 3) for (let k = 0; k < 3; k++) { const x = tris[t + v + k]; if (x < mn[k]) mn[k] = x; if (x > mx[k]) mx[k] = x; } }
    const node = { mn, mx, left: -1, right: -1, start, count }; const id = nodes.length; nodes.push(node);
    if (count <= 6) return id;
    const ext = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]]; const ax = ext[0] > ext[1] ? (ext[0] > ext[2] ? 0 : 2) : (ext[1] > ext[2] ? 1 : 2);
    const slice = Array.from(order.subarray(start, start + count)).sort((a, b) => cen[a * 3 + ax] - cen[b * 3 + ax]);
    order.set(slice, start);
    const half = count >> 1;
    node.left = build(start, half); node.right = build(start + half, count - half); node.count = 0;
    return id;
  };
  build(0, n);
  return { nodes, order, tris };
}
/** nearest hit distance along ray within tMax (or Infinity) */
function occluded(bvh, o, d, tMax) {
  const { nodes, order, tris } = bvh; const stack = [0]; let best = Infinity;
  const inv = [1 / d[0], 1 / d[1], 1 / d[2]];
  while (stack.length) {
    const nd = nodes[stack.pop()];
    let t0 = 0, t1 = Math.min(tMax, best);
    for (let k = 0; k < 3; k++) { let a = (nd.mn[k] - o[k]) * inv[k], b = (nd.mx[k] - o[k]) * inv[k]; if (a > b) { const s = a; a = b; b = s; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) break; }
    if (t0 > t1) continue;
    if (nd.left >= 0) { stack.push(nd.left, nd.right); continue; }
    for (let i = nd.start; i < nd.start + nd.count; i++) {
      const t = order[i] * 9;
      const e1x = tris[t + 3] - tris[t], e1y = tris[t + 4] - tris[t + 1], e1z = tris[t + 5] - tris[t + 2];
      const e2x = tris[t + 6] - tris[t], e2y = tris[t + 7] - tris[t + 1], e2z = tris[t + 8] - tris[t + 2];
      const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-9) continue;
      const id = 1 / det; const tx = o[0] - tris[t], ty = o[1] - tris[t + 1], tz = o[2] - tris[t + 2];
      const u = (tx * px + ty * py + tz * pz) * id; if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const v = (d[0] * qx + d[1] * qy + d[2] * qz) * id; if (v < 0 || u + v > 1) continue;
      const tt = (e2x * qx + e2y * qy + e2z * qz) * id;
      if (tt > 1e-4 && tt < best && tt < tMax) best = tt;
    }
  }
  return best;
}
const soup = (meshes) => { const out = []; for (const m of meshes) for (let i = 0; i < m.idx.length; i++) { const v = m.idx[i] * 3; out.push(m.pos[v], m.pos[v + 1], m.pos[v + 2]); } return new Float32Array(out); };

function bakeAO(mesh, bvh) {
  const n = mesh.pos.length / 3; const ao = new Float32Array(n);
  // fixed cosine-weighted sample set (Hammersley)
  const S = []; for (let i = 0; i < AO_RAYS; i++) { let b = 0, f = 0.5, k = i; while (k) { if (k & 1) b += f; f /= 2; k >>= 1; } const u = (i + 0.5) / AO_RAYS, r = Math.sqrt(u), th = 2 * Math.PI * b; S.push([r * Math.cos(th), r * Math.sin(th), Math.sqrt(1 - u)]); }
  for (let i = 0; i < n; i++) {
    const N = [mesh.nor[i * 3], mesh.nor[i * 3 + 1], mesh.nor[i * 3 + 2]];
    const up = Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; const Tn = norm(cross(up, N)), B = cross(N, Tn);
    const o = [mesh.pos[i * 3] + N[0] * AO_BIAS, mesh.pos[i * 3 + 1] + N[1] * AO_BIAS, mesh.pos[i * 3 + 2] + N[2] * AO_BIAS];
    const rot = (i * 0.61803398875) % 1 * Math.PI * 2, cr = Math.cos(rot), sr = Math.sin(rot);
    let occ = 0;
    for (const s of S) {
      const sx = s[0] * cr - s[1] * sr, sy = s[0] * sr + s[1] * cr;
      const d = [Tn[0] * sx + B[0] * sy + N[0] * s[2], Tn[1] * sx + B[1] * sy + N[1] * s[2], Tn[2] * sx + B[2] * sy + N[2] * s[2]];
      const t = occluded(bvh, o, d, AO_DIST);
      if (t < AO_DIST) { const f = 1 - t / AO_DIST; occ += f * f * (3 - 2 * f) * 0.5 + 0.5 * f; }
    }
    ao[i] = 1 - occ / AO_RAYS;
  }
  // two passes of neighbour smoothing (only along smooth connectivity) to remove sampling noise
  const nb = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < mesh.idx.length; t += 3) { const a = mesh.idx[t], b = mesh.idx[t + 1], c = mesh.idx[t + 2]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  for (let pass = 0; pass < 2; pass++) { const next = new Float32Array(n); for (let i = 0; i < n; i++) { let s = ao[i] * 2, w = 2; for (const j of nb[i]) { s += ao[j]; w++; } next[i] = s / w; } ao.set(next); }
  mesh.ao = ao; return mesh;
}

/* ───────────── run ───────────── */
console.time('process');
const body = compact(parts.body), lens = compact(parts.lens), stand = compact(parts.stand);
const caps = capLoops(body, (p) => Math.abs(p[1] - Z_BODY_TOP) < 0.03 && Math.hypot(p[0], p[2] + 2) < 12);
console.log(`capped ${caps} opening(s) on the body top (stand footprint)`);
[body, lens, stand].forEach((m) => refine(m, MAX_EDGE));
const B = shade(body, CREASE), L = shade(lens, CREASE), S = shade(stand, CREASE);
console.log(`shaded: body ${B.pos.length / 3}v/${B.idx.length / 3}t, lens ${L.pos.length / 3}v/${L.idx.length / 3}t, stand ${S.pos.length / 3}v/${S.idx.length / 3}t`);

// The body only occludes itself: the stand can be hidden, and the lens barrel is rebuilt
// as a lathe at runtime (its contact shadow is added analytically in the shader, which
// stays perfectly round instead of following the triangulation).
const bvhBody = buildBVH(soup([B]));
const bvhAll = buildBVH(soup([B, L, S]));
bakeAO(B, bvhBody); bakeAO(S, bvhAll);
console.timeEnd('process');

/* ───────────── measurements the runtime needs ───────────── */
const bounds = (m) => { const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let i = 0; i < m.pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = m.pos[i + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; } return { min: mn.map((v) => +v.toFixed(2)), max: mx.map((v) => +v.toFixed(2)) }; };
const anchors = {
  units: 'mm',
  body: bounds(B), lens: bounds(L), stand: bounds(S),
  swivelAxis: { x: 0, z: +(-(0.2527 - Y_MID) * SY).toFixed(2) },
  bore: { r: 9.9, front: 14.01, floor: 9.74, innerR: 6, innerFloor: 6.76 },
  slot: { x: 30.79, y: -6.08, z: -2.12, h: 12.1, w: 2.3 },
  button: { x: 30.79, y: 12.4, z: -2.6, r: 5.4 },
  leds: { z: -9.68, y: -16.0, camera: 5.96, mic: 0, wifi: -5.96 },
};
console.log('anchors', JSON.stringify(anchors));

/* ───────────── write GLB ───────────── */
const chunks = []; let offset = 0; const bufferViews = [], accessors = [];
const push = (typed, target) => { const b = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength); const pad = (4 - (b.length % 4)) % 4; bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: b.length, target }); chunks.push(b, Buffer.alloc(pad)); offset += b.length + pad; return bufferViews.length - 1; };
const meshes = [], nodes = [];
for (const [name, m] of [['body', B], ['stand', S]]) {
  const n = m.pos.length / 3; const col = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { const v = Math.round(Math.max(0, Math.min(1, m.ao[i])) * 255); col[i * 4] = col[i * 4 + 1] = col[i * 4 + 2] = v; col[i * 4 + 3] = 255; }
  const b = bounds(m);
  const aPos = accessors.push({ bufferView: push(m.pos, 34962), componentType: 5126, count: n, type: 'VEC3', min: b.min, max: b.max }) - 1;
  const aNor = accessors.push({ bufferView: push(m.nor, 34962), componentType: 5126, count: n, type: 'VEC3' }) - 1;
  const aCol = accessors.push({ bufferView: push(col, 34962), componentType: 5121, normalized: true, count: n, type: 'VEC4' }) - 1;
  const aIdx = accessors.push({ bufferView: push(m.idx, 34963), componentType: 5125, count: m.idx.length, type: 'SCALAR' }) - 1;
  meshes.push({ name, primitives: [{ attributes: { POSITION: aPos, NORMAL: aNor, COLOR_0: aCol }, indices: aIdx, material: 0 }] });
  nodes.push({ name, mesh: meshes.length - 1 });
}
nodes.push({ name: 'drivecam', children: [0, 1], extras: anchors });
const out = {
  asset: { version: '2.0', generator: 'acko-drivecam process-model' },
  scene: 0, scenes: [{ nodes: [2] }], nodes, meshes,
  materials: [{ name: 'base', pbrMetallicRoughness: { baseColorFactor: [0.05, 0.05, 0.055, 1], metallicFactor: 0.1, roughnessFactor: 0.55 } }],
  accessors, bufferViews, buffers: [{ byteLength: offset }],
};
let json = Buffer.from(JSON.stringify(out)); json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
const binOut = Buffer.concat(chunks);
const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + json.length + 8 + binOut.length, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(binOut.length, 0); bh.writeUInt32LE(0x004e4942, 4);
fs.writeFileSync(OUT, Buffer.concat([head, jh, json, bh, binOut]));
console.log(`wrote ${OUT} (${(fs.statSync(OUT).size / 1e6).toFixed(2)} MB)`);
