/* ──────────────────────────────────────────────────────────────────────────
 *  topcar.js — hand-drawn top-down cars, as layered vector art.
 *
 *  Sprites per car, all in the same frame (nose up):
 *    shadow  a long, soft cast shadow (a wide canvas, so it can reach beyond the car)
 *    tyres   drawn natively on the canvas, so the front pair can steer
 *    body    paint, glass, roof, mirrors, lamps, shaded like a studio photograph
 *    dark    the same body with a night wash, drawn over `body` to "unlight" it
 *
 *  Shapes: 'suv' and 'sedan'. Units: 100.5 units = 1 metre. The body viewBox is 300 x 590, the car 196 wide and
 *  ~498 long, centred on x = 150, y = 281. Inside the SVG the car is drawn about x = 0 (a translate puts it at 150).
 * ────────────────────────────────────────────────────────────────────────── */

export const U_PER_M = 100.5;
export const VB = { w: 300, h: 590, cx: 150, cy: 281 };
export const SVB = { w: 760, h: 590, cx: 380, cy: 281 };      // the shadow sprite is wider: a long shadow has room
export const WHEEL = { x: 90, front: 122 - 281, rear: 413 - 281, w: 26, l: 66 };      // wheel centres, relative to the body centre

const f = (v) => Math.round(v * 100) / 100;
const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgb = (a, al = 1) => `rgba(${a.map((v) => Math.round(Math.max(0, Math.min(255, v)))).join(',')},${al})`;
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

function spline(pts) {
  const n = pts.length; let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d + 'Z';
}
const outline = (half) => spline([...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])]);

/** every dimension that differs between the cars, in one place */
const SHAPES = {
  suv: {
    half: [[0, 32], [34, 33.5], [62, 38], [82, 52], [93, 76], [97.5, 110], [98.5, 160], [98.5, 260], [98, 360], [96.5, 430], [93, 480], [86, 510], [72, 524], [44, 529], [0, 530]],
    sheen: [[0, 112, 76, 84, 1], [0, 330, 74, 96, 0.85], [0, 478, 62, 40, 0.6]],
    shut: 70, crease: [80, 186, 36, 27], scuttle: [182, 197], wipers: 'M-62 190 L-18 186 M62 190 L18 186',
    ws: 'M-79 196 Q0 186.5 79 196 L73 259 Q0 250.5 -73 259 Z', wsRefl: 'M-80 210 L-10 186 L26 186 L-44 262 L-68 262 Z M14 186 L40 186 L-4 262 L-20 262 Z',
    side: 'M-80.5 268 Q-82.5 340 -79 416 L-73 418 Q-76.5 340 -74.5 268 Z', sideHi: 'M-79.5 270 Q-81 340 -78 414',
    rails: [263, 146], roof: [-56, 274, 112, 118, 17, 332], roofRefl: 'M-56 330 L-10 274 L24 274 L-56 368 Z M28 274 L56 274 L56 292 L40 274 Z', spoiler: 402, fin: 418,
    rear: 'M-64 410 Q0 404 64 410 L56 446 Q0 452 -56 446 Z', rearRefl: 'M-60 414 L-8 407 L18 407 L-34 449 L-52 449 Z', wiper: 'M0 446 L-30 439',
    mirror: 'translate(0 0)', camDy: 0,
    head: 'M-86 55 Q-80 42 -56 37 L-50 41 Q-72 46 -80 58 Z', drl: 'M-83 54 Q-76 43 -54 38.4', dot: [-66, 46],
    tailScale: 0.999, bar: 56, lampY: 506, headX: 70,
  },
  sedan: {
    half: [[0, 34], [28, 35], [52, 40], [70, 54], [82, 80], [88, 115], [91, 170], [94, 240], [97, 330], [99, 410], [98.5, 455], [93, 490], [78, 515], [46, 527], [0, 529]],
    sheen: [[0, 120, 70, 88, 1], [0, 372, 70, 104, 0.9], [0, 500, 58, 34, 0.6]],
    shut: 64, crease: [76, 206, 30, 24], scuttle: [196, 212], wipers: 'M-58 205 L-16 200 M58 205 L16 200',
    ws: 'M-77 212 Q0 201 77 212 L67 292 Q0 283 -67 292 Z', wsRefl: 'M-78 232 L-8 202 L30 202 L-44 292 L-66 292 Z M16 202 L44 202 L0 292 L-18 292 Z',
    side: 'M-79 298 Q-81.5 370 -78 430 L-72 432 Q-75.5 370 -73.5 298 Z', sideHi: 'M-78 300 Q-80 370 -77 428',
    rails: [0, 0], roof: [-54, 338, 108, 88, 16, 380], roofRefl: 'M-54 392 L-10 338 L24 338 L-54 420 Z', spoiler: 0, fin: 0,
    rear: 'M-62 432 Q0 426 62 432 L55 468 Q0 474 -55 468 Z', rearRefl: 'M-58 436 L-8 429 L18 429 L-32 471 L-50 471 Z', wiper: 'M0 468 L-28 461',
    mirror: 'translate(6 24)', camDy: 33,
    head: 'M-80 58 Q-72 45 -46 38 L-41 43 Q-64 49 -73 61 Z', drl: 'M-77 56 Q-69 45 -48 39.6', dot: [-60, 48],
    tailScale: 0.9, bar: 50, lampY: 508, headX: 60,
  },
};
SHAPES.sleek = {
  ...SHAPES.suv,
  half: [[0, 30], [26, 31], [50, 36], [68, 48], [80, 70], [87, 100], [91, 140], [93, 200], [94, 290], [93, 370], [91, 430], [85, 475], [72, 505], [48, 522], [0, 526]],
  sheen: [[0, 120, 66, 90, 1], [0, 300, 70, 70, 0.5], [0, 492, 54, 30, 0.6]],
  canopy: [[0, 206], [40, 208], [62, 214], [70, 232], [73, 270], [72, 330], [68, 390], [62, 430], [50, 452], [24, 462], [0, 464]],
  head: 'M-82 76 Q-74 54 -44 42 L-40 46 Q-66 58 -74 80 Z', drl: 'M-78 72 Q-70 54.5 -46 43.6', dot: null,
  camDy: 0, tailScale: 0.68, bar: 40, lampY: 506, headX: 58, wheelX: 85,
};
export const wheelX = (shape = 'suv') => SHAPES[shape].wheelX ?? WHEEL.x;
export const lampsFor = (shape = 'suv') => { const g = SHAPES[shape], y = g.lampY - 281; return { head: [[-g.headX, 44 - 281], [g.headX, 44 - 281]], tail: [[-76 * g.tailScale, y], [76 * g.tailScale, y]] }; };

const open = (inner, vb = VB, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vb.w} ${vb.h}" ${extra}>${inner}</svg>`;

/** a long, soft cast shadow. dir: -1 casts to the left, +1 to the right. len: metres of throw. dy: how much it also falls down the page. */
export function shadowSVG({ shape = 'suv', dir = 1, len = 0.14, dy = 0.5, color = '#000', op = 1 } = {}) {
  const P = outline(SHAPES[shape].half), D = len * U_PER_M;
  const sweep = (n, max) => Array.from({ length: n }, (_, i) => { const k = n > 1 ? i / (n - 1) : 0; return `<path d="${P}" transform="translate(${f(dir * max * k)} ${f(dy * max * k)})"/>`; }).join('');
  const reg = 'filterUnits="userSpaceOnUse" x="-380" y="-60" width="760" height="720"';
  return open(`<defs><filter id="far" ${reg}><feGaussianBlur stdDeviation="${f(10 + len * 7)}"/></filter><filter id="mid" ${reg}><feGaussianBlur stdDeviation="5"/></filter><filter id="near" ${reg}><feGaussianBlur stdDeviation="2.4"/></filter></defs>
    <g transform="translate(${SVB.cx} 0)" fill="${color}">
      <g opacity="${f(0.34 * op)}" filter="url(#far)">${sweep(20, D)}</g>
      <g opacity="${f(0.3 * op)}" filter="url(#mid)">${sweep(10, D * 0.45)}</g>
      <g opacity="${f(0.5 * op)}" filter="url(#near)"><path d="${P}" transform="translate(${f(dir * 3)} 4)"/></g>
    </g>`, SVB);
}

/** the car. paint: '#rrggbb'. cam: the dashcam on the windscreen (the ego car only). night: wash it dark. */
export function bodySVG({ paint = '#e8e9ec', cam = false, night = false, shape = 'suv' } = {}) {
  const G = SHAPES[shape], BODY = outline(G.half);
  const base = hex(paint), lum = (0.2126 * base[0] + 0.7152 * base[1] + 0.0722 * base[2]) / 255;
  const dk = mix(base, [0, 0, 0], 0.55), md = mix(base, [0, 0, 0], 0.2), lt = mix(base, [255, 255, 255], 0.1);
  const sheen = lum > 0.6 ? 0.34 : 0.5, glass = ['#05070b', '#141b27', '#0a0d13'];
  const R = (x, y, w, h, r, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`;
  const mirrored = (s) => `<g>${s}</g><g transform="scale(-1 1)">${s}</g>`;
  const [rx, ry, rw, rh, rr, split] = G.roof;

  const defs = `<defs>
    <clipPath id="body"><path d="${BODY}"/></clipPath>
    <linearGradient id="paintH" gradientUnits="userSpaceOnUse" x1="-98" y1="0" x2="98" y2="0">
      <stop offset="0" stop-color="${rgb(dk)}"/><stop offset=".08" stop-color="${rgb(md)}"/><stop offset=".3" stop-color="${rgb(base)}"/><stop offset=".5" stop-color="${rgb(lt)}"/><stop offset=".7" stop-color="${rgb(base)}"/><stop offset=".92" stop-color="${rgb(md)}"/><stop offset="1" stop-color="${rgb(dk)}"/></linearGradient>
    <linearGradient id="diag" gradientUnits="userSpaceOnUse" x1="-98" y1="30" x2="98" y2="530"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient>
    <radialGradient id="soft"><stop offset="0" stop-color="#fff" stop-opacity="${sheen}"/><stop offset=".55" stop-color="#fff" stop-opacity="${sheen * 0.25}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <linearGradient id="streakH"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity="${lum > 0.6 ? 0.9 : 0.8}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="fadeV" gradientUnits="userSpaceOnUse" x1="0" y1="62" x2="0" y2="498"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".12" stop-color="#fff"/><stop offset=".88" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <mask id="streakMask"><rect x="-120" y="62" width="240" height="436" fill="url(#fadeV)"/></mask>
    <linearGradient id="glassV" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${glass[1]}"/><stop offset=".5" stop-color="${glass[2]}"/><stop offset="1" stop-color="${glass[0]}"/></linearGradient>
    <linearGradient id="nose" gradientUnits="userSpaceOnUse" x1="0" y1="30" x2="0" y2="66"><stop offset="0" stop-color="#000" stop-opacity=".62"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>
    <linearGradient id="tail" gradientUnits="userSpaceOnUse" x1="0" y1="474" x2="0" y2="530"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></linearGradient>
    <linearGradient id="lampR" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff4038"/><stop offset=".5" stop-color="#a8101a"/><stop offset="1" stop-color="#3f060b"/></linearGradient>
    <linearGradient id="rail" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2a2c30"/><stop offset=".5" stop-color="#8d9199"/><stop offset="1" stop-color="#2a2c30"/></linearGradient>
    <filter id="blur2"><feGaussianBlur stdDeviation="2"/></filter><filter id="blur4"><feGaussianBlur stdDeviation="4"/></filter>
  </defs>`;

  const paintLayers = `
    <path d="${BODY}" fill="url(#paintH)"/>
    <g clip-path="url(#body)">
      <path d="${BODY}" fill="url(#diag)"/>
      ${G.sheen.map(([cx, cy, ex, ey, o]) => `<ellipse cx="${cx}" cy="${cy}" rx="${ex}" ry="${ey}" fill="url(#soft)" opacity="${o}"/>`).join('')}
      <g mask="url(#streakMask)"><rect x="-94" y="62" width="26" height="436" fill="url(#streakH)"/><rect x="68" y="62" width="26" height="436" fill="url(#streakH)" opacity=".75"/></g>
      <path d="${BODY}" fill="none" stroke="#000" stroke-width="14" opacity=".4" filter="url(#blur4)"/>
      <rect x="-110" y="28" width="220" height="40" fill="url(#nose)"/><rect x="-110" y="474" width="220" height="60" fill="url(#tail)"/>
      <path d="${BODY}" fill="none" stroke="#fff" stroke-width="1.4" opacity=".35" transform="translate(-0.8 -0.8)"/>
    </g>`;

  const [c0, c1, cx0, cx1] = G.crease, [s0, s1] = G.scuttle;
  const bonnet = `<g clip-path="url(#body)">
    <path d="M-86 ${G.shut} Q0 ${G.shut - 12} 86 ${G.shut}" fill="none" stroke="#000" stroke-width="1.2" opacity=".5"/><path d="M-86 ${G.shut + 1.6} Q0 ${G.shut - 10.4} 86 ${G.shut + 1.6}" fill="none" stroke="#fff" stroke-width="1" opacity=".22"/>
    ${mirrored(`<path d="M-${cx0} ${c0} Q-${(cx0 + cx1) / 2 + 2} ${(c0 + c1) / 2} -${cx1} ${c1}" fill="none" stroke="#000" stroke-width="1.1" opacity=".16"/><path d="M-${cx0 - 1.5} ${c0} Q-${(cx0 + cx1) / 2 + 0.5} ${(c0 + c1) / 2} -${cx1 - 1.5} ${c1}" fill="none" stroke="#fff" stroke-width="1.6" opacity=".14"/>`)}
    <path d="M-86 ${s0} Q0 ${s0 - 10} 86 ${s0} L84 ${s1} Q0 ${s1 - 10} -84 ${s1} Z" fill="#0a0b0d" opacity=".92"/>
    <path d="${G.wipers}" stroke="#2c2f35" stroke-width="2.4" stroke-linecap="round" fill="none"/>
  </g>`;

  const windscreen = `<path d="${G.ws}" fill="url(#glassV)"/><path d="${G.ws}" fill="none" stroke="#000" stroke-width="3.2" opacity=".8"/>
    <clipPath id="ws"><path d="${G.ws}"/></clipPath><g clip-path="url(#ws)"><path d="${G.wsRefl}" fill="#fff" opacity=".1"/></g>`;
  const rearWindow = `<path d="${G.rear}" fill="url(#glassV)"/><path d="${G.rear}" fill="none" stroke="#000" stroke-width="3" opacity=".8"/>
    <path d="${G.rearRefl}" fill="#fff" opacity=".09"/><path d="${G.wiper}" stroke="#000" stroke-width="1.4" opacity=".6"/>`;
  const sideGlass = mirrored(`<path d="${G.side}" fill="#0b0f16"/><path d="${G.sideHi}" stroke="#fff" stroke-width=".8" fill="none" opacity=".28"/>`);
  const roof = `
    ${G.rails[1] ? mirrored(`<rect x="-71.5" y="${G.rails[0]}" width="5" height="${G.rails[1]}" rx="2.5" fill="url(#rail)"/><rect x="-70" y="${G.rails[0] + 3}" width="1.4" height="${G.rails[1] - 8}" rx=".7" fill="#fff" opacity=".4"/>`) : ''}
    ${R(rx, ry, rw, rh, rr, 'url(#glassV)')}${R(rx, ry, rw, rh, rr, 'none', 'stroke="#000" stroke-width="2.4" opacity=".85"')}
    <clipPath id="sr"><rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" rx="${rr}"/></clipPath>
    <g clip-path="url(#sr)"><path d="${G.roofRefl}" fill="#fff" opacity=".13"/><rect x="${rx}" y="${split}" width="${rw}" height="2.2" fill="${rgb(md)}"/></g>
    ${G.spoiler ? `<rect x="-60" y="${G.spoiler}" width="120" height="9" rx="4" fill="${rgb(md)}"/><rect x="-58" y="${G.spoiler + 0.6}" width="116" height="1.8" rx=".9" fill="#fff" opacity=".35"/>` : ''}
    ${G.fin ? `<ellipse cx="0" cy="${G.fin}" rx="6" ry="11" fill="#07080a"/><ellipse cx="-1.6" cy="${G.fin - 4}" rx="2" ry="5" fill="#fff" opacity=".22"/>` : ''}`;

  const frontLamps = mirrored(`
    <path d="${G.head}" fill="#0a0c10"/>
    <path d="${G.drl}" fill="none" stroke="#e9f2ff" stroke-width="2.6" stroke-linecap="round"/>
    <path d="${G.drl}" fill="none" stroke="#bcd8ff" stroke-width="7" stroke-linecap="round" opacity=".35" filter="url(#blur2)"/>
    ${G.dot ? `<circle cx="${G.dot[0]}" cy="${G.dot[1]}" r="3" fill="#fff" opacity=".9"/>` : ''}`);
  const ly = G.lampY - 506;
  const rearLamps = `${mirrored(`<g transform="translate(0 ${ly}) scale(${G.tailScale} 1)">
    <path d="M-93 486 Q-86 483.5 -60 486.5 L-56 506 Q-68 517 -84 518 Q-93 508 -94 492 Z" fill="#14070a"/>
    <path d="M-91 488 Q-85 486 -62 488.6 L-58.6 505 Q-69 514 -83 515 Q-91 506 -92 493 Z" fill="url(#lampR)"/>
    <path d="M-87 491 Q-76 489.4 -63 491.4" fill="none" stroke="#ffc2bc" stroke-width="1.6" opacity=".8"/>
    <path d="M-84 507 Q-74 509.6 -62 504" fill="none" stroke="#ff2a22" stroke-width="2.2" opacity=".9"/></g>`)}
    <path d="M-${G.bar} ${G.lampY} L${G.bar} ${G.lampY}" stroke="#ff2f27" stroke-width="3.4" stroke-linecap="round"/><path d="M-${G.bar} ${G.lampY} L${G.bar} ${G.lampY}" stroke="#ff2f27" stroke-width="8" stroke-linecap="round" opacity=".4" filter="url(#blur2)"/>`;

  const mirrorsSVG = mirrored(`<g transform="${G.mirror}">
    <path d="M-95 202 L-117 199 Q-125 207 -119 219 L-95 221 Z" fill="#000" opacity=".35" transform="translate(2 4)" filter="url(#blur2)"/>
    <path d="M-95 199 L-120 195 Q-130 205 -122 219 L-95 221 Z" fill="url(#paintH)"/>
    <path d="M-95 199 L-120 195 Q-130 205 -122 219 L-95 221 Z" fill="${rgb(lt, 0.5)}" opacity=".55"/>
    <path d="M-120 196.5 Q-128 205 -121 217.5" fill="none" stroke="#fff" stroke-width="1.2" opacity=".5"/>
    <path d="M-100 218 L-119 216.5 Q-124 211 -121 206 L-100 209 Z" fill="#0a0c10" opacity=".9"/>
    <circle cx="-110" cy="198" r="1.8" fill="#ffb347"/></g>`);

  const dashcam = cam ? `<g transform="translate(0 ${G.camDy})">
    <rect x="-17" y="259" width="34" height="14" rx="5" fill="#07070a"/><rect x="-16" y="259.6" width="32" height="2" rx="1" fill="#fff" opacity=".18"/>
    <circle cx="0" cy="266.5" r="9" fill="#6f47ea" opacity=".35" filter="url(#blur2)"/><circle cx="0" cy="266.5" r="4.4" fill="#0b0b10" stroke="#8f6bff" stroke-width="1.2"/><circle cx="0" cy="266.5" r="1.6" fill="#b79cff"/>
  </g>` : '';

  if (G.canopy) {                                   // the sleek car: a flowing body, one pane of dark glass, almost nothing else
    const CAN = outline(G.canopy);
    const eo = f(sheen * 0.9);
    const sleek = `<defs><linearGradient id="envF" gradientUnits="userSpaceOnUse" x1="0" y1="34" x2="0" y2="204"><stop offset="0" stop-color="#e6eeff" stop-opacity="0"/><stop offset=".35" stop-color="#e6eeff" stop-opacity="${eo * 0.55}"/><stop offset="1" stop-color="#9db4e6" stop-opacity="0"/></linearGradient>
      <linearGradient id="envR" gradientUnits="userSpaceOnUse" x1="0" y1="440" x2="0" y2="526"><stop offset="0" stop-color="#e6eeff" stop-opacity="${eo * 0.45}"/><stop offset="1" stop-color="#e6eeff" stop-opacity="0"/></linearGradient>
      <linearGradient id="sky" gradientUnits="userSpaceOnUse" x1="-70" y1="210" x2="70" y2="450"><stop offset="0" stop-color="#9fb8e8" stop-opacity=".34"/><stop offset=".45" stop-color="#9fb8e8" stop-opacity=".05"/><stop offset="1" stop-color="#fff" stop-opacity=".16"/></linearGradient></defs>
      <g clip-path="url(#body)"><rect x="-100" y="34" width="200" height="170" fill="url(#envF)"/><rect x="-100" y="440" width="200" height="86" fill="url(#envR)"/>
        ${mirrored('<path d="M-84 90 Q-90 200 -90 300 Q-90 380 -84 450" fill="none" stroke="#fff" stroke-width="5" opacity=".42" filter="url(#blur2)"/><path d="M-93 110 Q-97 230 -97 330 Q-97 400 -90 452" fill="none" stroke="#000" stroke-width="9" opacity=".2" filter="url(#blur2)"/><path d="M-74 66 Q-66 130 -62 200" fill="none" stroke="#fff" stroke-width="2" opacity=".2"/>')}
        <path d="M-64 203 Q0 194 64 203" fill="none" stroke="#000" stroke-width="5" opacity=".28" filter="url(#blur2)"/></g>
      <path d="${CAN}" fill="url(#glassV)"/><path d="${CAN}" fill="none" stroke="#000" stroke-width="2.6" opacity=".85"/>
      <clipPath id="cn"><path d="${CAN}"/></clipPath>
      <g clip-path="url(#cn)"><rect x="-80" y="200" width="160" height="270" fill="url(#sky)"/><path d="M-80 262 L80 240 L80 250 L-80 272 Z" fill="#cfe0ff" opacity=".1"/><path d="M-72 330 L-14 206 L26 206 L-72 400 Z M34 206 L58 206 L-20 380 L-44 380 Z" fill="#fff" opacity=".09"/>
        <path d="M-66 297 Q0 288 66 297" fill="none" stroke="${rgb(md)}" stroke-width="4" opacity=".9"/><path d="M-62 421 Q0 415 62 421" fill="none" stroke="${rgb(md)}" stroke-width="4" opacity=".9"/>
        </g>
      <path d="${CAN}" fill="none" stroke="#fff" stroke-width="1.2" opacity=".32" transform="translate(-0.7 -0.9)"/>
      ${mirrored('<path d="M-94 232 L-112 229 Q-118 236 -112 244 L-94 246 Z" fill="#000" opacity=".3" transform="translate(2 3)" filter="url(#blur2)"/><path d="M-94 229 L-113 226 Q-120 235 -113 245 L-94 247 Z" fill="url(#paintH)"/><path d="M-112 227.5 Q-118 235 -112 243.5" fill="none" stroke="#fff" stroke-width="1" opacity=".45"/>')}`;
    const tail = `${mirrored('<path d="M-67 497 Q-50 503 -20 506 L-20 511.5 Q-50 510 -69 505 Z" fill="url(#lampR)"/>')}<path d="M-40 510.5 Q0 514 40 510.5" fill="none" stroke="#ff2f27" stroke-width="2.4" stroke-linecap="round"/><path d="M-40 510.5 Q0 514 40 510.5" fill="none" stroke="#ff2f27" stroke-width="7" stroke-linecap="round" opacity=".35" filter="url(#blur2)"/>`;
    return open(`${defs}<g transform="translate(150 0)">${paintLayers}${sleek}${frontLamps}${tail}${dashcam}${night ? `<g clip-path="url(#body)"><path d="${BODY}" fill="#040509" opacity=".66"/></g>` : ''}</g>`);
  }

  const wash = night ? `<g clip-path="url(#body)"><path d="${BODY}" fill="#040509" opacity=".66"/></g>` : '';
  return open(`${defs}<g transform="translate(150 0)">${paintLayers}${bonnet}${windscreen}${sideGlass}${roof}${rearWindow}${frontLamps}${rearLamps}${mirrorsSVG}${dashcam}${wash}</g>`);
}

/** rasterise an SVG string to an image of w x h device pixels */
export function raster(svg, w, h) {
  return new Promise((resolve, reject) => {
    const img = new Image(); img.width = w; img.height = h; img.onload = () => resolve(img); img.onerror = reject;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', `<svg width="${w}" height="${h}" `));
  });
}

/** every sprite a car needs, at `s` pixels per metre on a screen of the given pixel ratio */
export async function makeSprites({ paint, cam = false, s, dpr = 1, shape = 'suv', shadow = {} }) {
  const k = (s / U_PER_M) * dpr, w = Math.round(VB.w * k), h = Math.round(VB.h * k), sw = Math.round(SVB.w * k);
  const [body, dark, sh] = await Promise.all([raster(bodySVG({ paint, cam, shape }), w, h), raster(bodySVG({ paint, cam, night: true, shape }), w, h), raster(shadowSVG({ shape, ...shadow }), sw, h)]);
  return { body, dark, shadow: sh, s, lamps: lampsFor(shape), wheelX: wheelX(shape) };
}

/* ── photographic cars ──────────────────────────────────────────────────────────────────────────────
 *  The sprites in assets/cars/ are renders of a free 3D concept car (Khronos glTF "Car Concept", CC-BY 4.0, from the public-domain
 *  Sketchfab model by Unity Fan), shot top-down by tools/render-car.html. Each is 560 x 1120 px for a 3.1 x 6.2 m frame; the car is
 *  4.36 m long in it, so it is drawn 1.124x to make a 4.9 m car. The shadow sprite is 1120 x 1120 and falls to the left. */
const PHOTO = { pxm: 560 / 3.1, z: 4.9 / 4.36 };
const imgCache = {};
const load = (src) => (imgCache[src] ||= new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = new URL(src, import.meta.url).href; }));
/** the free low-poly traffic (Rgsdev, CC0): assets/cars/lp-NAME.png, 90 px per metre, shadow 2x as wide */
export async function makeTrafficSprites({ name, s, prefix = 'mt', cam = false }) {
  const [body, shadow] = await Promise.all([load(`../assets/cars/${prefix}-${name}.png`), load(`../assets/cars/${prefix}-${name}-shadow.png`)]);
  const dark = document.createElement('canvas'); dark.width = body.width; dark.height = body.height; const x = dark.getContext('2d'); x.drawImage(body, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(4,5,9,.66)'; x.fillRect(0, 0, dark.width, dark.height);
  return { photo: true, pxm: 90, z: 1, body, dark, shadow, s, cam, lamps: cam ? { head: [[-58, -222], [58, -222]], tail: [[-52, 222], [52, 222]] } : { head: [], tail: [] }, len: body.height / 90 };
}
export async function makePhotoSprites({ paint = 'pearl', cam = false, s }) {
  const [body, shadow] = await Promise.all([load(`../assets/cars/${paint}.png`), load('../assets/cars/shadow.png')]);
  const dark = document.createElement('canvas'); dark.width = body.width; dark.height = body.height; const x = dark.getContext('2d'); x.drawImage(body, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(4,5,9,.66)'; x.fillRect(0, 0, dark.width, dark.height);
  return { photo: true, pxm: PHOTO.pxm, z: PHOTO.z, body, dark, shadow, s, cam, lamps: { head: [[-62, -232], [62, -232]], tail: [[-56, 230], [56, 230]] } };
}

/** draw one car. st: { x, y } = body centre in CSS px; heading (rad, clockwise); steer (rad); lit 0..1; brake 0..1 */
export function drawCar(ctx, sp, st) {
  const u = sp.s / U_PER_M, { x, y, heading = 0, steer = 0, lit = 1, brake = 0, alpha = 1 } = st;
  ctx.save(); ctx.translate(x, y); ctx.globalAlpha = alpha;
  if (sp.photo) {
    const k = (sp.s * sp.z) / sp.pxm, w = sp.body.width * k, h = sp.body.height * k;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sp.shadow, -w, -h / 2, 2 * w, h);                                      // the shadow stays put as the car turns: the light does not
    ctx.rotate(heading);
    ctx.drawImage(sp.body, -w / 2, -h / 2, w, h);
    if (lit < 0.999) { ctx.globalAlpha = alpha * (1 - lit); ctx.drawImage(sp.dark, -w / 2, -h / 2, w, h); ctx.globalAlpha = alpha; }
    if (sp.cam) { const cy = -0.9 * sp.s, g = ctx.createRadialGradient(0, cy, 0, 0, cy, 0.34 * sp.s); g.addColorStop(0, 'rgba(143,107,255,.55)'); g.addColorStop(1, 'rgba(143,107,255,0)'); ctx.fillStyle = g; ctx.fillRect(-0.4 * sp.s, cy - 0.4 * sp.s, 0.8 * sp.s, 0.8 * sp.s); ctx.fillStyle = '#0a0a0e'; ctx.beginPath(); ctx.roundRect(-0.2 * sp.s, cy - 0.07 * sp.s, 0.4 * sp.s, 0.14 * sp.s, 0.05 * sp.s); ctx.fill(); ctx.fillStyle = '#b79cff'; ctx.beginPath(); ctx.arc(0, cy, 0.035 * sp.s, 0, Math.PI * 2); ctx.fill(); }
    if (st.lamps !== false) {
      ctx.globalCompositeOperation = 'lighter';
      const glow = (px, py, r, rgbs, a) => { const g = ctx.createRadialGradient(px * u, py * u, 0, px * u, py * u, r * u); g.addColorStop(0, `rgba(${rgbs},${a})`); g.addColorStop(1, `rgba(${rgbs},0)`); ctx.fillStyle = g; ctx.fillRect((px - r) * u, (py - r) * u, 2 * r * u, 2 * r * u); };
      for (const [px, py] of sp.lamps.tail) glow(px, py, 26 + 26 * brake, '255,32,24', (0.3 + 0.6 * brake) * alpha);
      for (const [px, py] of sp.lamps.head) glow(px, py, 22, '200,224,255', 0.28 * alpha * lit);
    }
    ctx.restore(); return;
  }
  ctx.drawImage(sp.shadow, -SVB.cx * u, -SVB.cy * u, SVB.w * u, SVB.h * u);          // the shadow stays put as the car turns: the light does not
  ctx.rotate(heading);
  for (const [wx, wy, front] of (() => { const wx = sp.wheelX ?? WHEEL.x; return [[-wx, WHEEL.front, 1], [wx, WHEEL.front, 1], [-wx, WHEEL.rear, 0], [wx, WHEEL.rear, 0]]; })()) {
    ctx.save(); ctx.translate(wx * u, wy * u); if (front) ctx.rotate(steer);
    const w = WHEEL.w * u, l = WHEEL.l * u, g = ctx.createLinearGradient(-w / 2, 0, w / 2, 0); g.addColorStop(0, '#050506'); g.addColorStop(0.5, '#17181b'); g.addColorStop(1, '#050506');
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-w / 2, -l / 2, w, l, w * 0.34); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.lineWidth = Math.max(1, u * 0.9); for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(-w * 0.36, i * l * 0.17); ctx.lineTo(w * 0.36, i * l * 0.17); ctx.stroke(); }
    ctx.restore();
  }
  ctx.drawImage(sp.body, -VB.cx * u, -VB.cy * u, VB.w * u, VB.h * u);
  if (lit < 0.999) { ctx.globalAlpha = alpha * (1 - lit); ctx.drawImage(sp.dark, -VB.cx * u, -VB.cy * u, VB.w * u, VB.h * u); ctx.globalAlpha = alpha; }
  if (st.lamps !== false) {                         // lamps: soft light laid over the art
    ctx.globalCompositeOperation = 'lighter';
    const glow = (px, py, r, rgbs, a) => { const g = ctx.createRadialGradient(px * u, py * u, 0, px * u, py * u, r * u); g.addColorStop(0, `rgba(${rgbs},${a})`); g.addColorStop(1, `rgba(${rgbs},0)`); ctx.fillStyle = g; ctx.fillRect((px - r) * u, (py - r) * u, 2 * r * u, 2 * r * u); };
    const L = sp.lamps;
    for (const [px, py] of L.tail) glow(px, py, 30 + 26 * brake, '255,32,24', (0.3 + 0.6 * brake) * alpha);
    for (const [px, py] of L.head) glow(px, py, 22, '200,224,255', 0.28 * alpha * lit);
  }
  ctx.restore();
}
