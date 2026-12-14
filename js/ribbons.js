/* ──────────────────────────────────────────────────────────────────────────
 *  ribbons.js — the ACKO logomark wrapped round the car, on the last frame of Highlights (assets/seq/full/f_489.webp).
 *  The whole mark stands round the car in perspective, as glowing glass: its light upper swoosh runs behind the car
 *  (the car hides it), and the dark lower swoosh and the cap pass in front, so the car sits inside the logo.
 *  It is drawn in the frame's own pixels (1920 × 1080), so the canvas is placed exactly like the frame (cover fit,
 *  same zoom) and stays lined up with the car on every screen.
 * ────────────────────────────────────────────────────────────────────────── */
const W = 1920, H = 1080;
const MW = 168.83, MH = 126.62;     // the mark's own box in the logo symbol (#acko-logo)

/* where the mark's box lands in the frame (top-left, top-right, bottom-right, bottom-left): the near (left) end is
   taller than the far end, so it recedes with the car */
const QUAD = [[396, 265], [1404, 290], [1404, 880], [396, 905]];
/* phones see only a narrow slice of the frame (round the front of the car, x ≈ 960–1460), so there the mark is
   smaller, fits that slice under the headline, and sits wholly in front of the car so it still reads as the logo */
const QUAD_PHONE = [[1020, 580], [1410, 600], [1410, 820], [1020, 840]];
/* the car's outline in the frame: where the upper swoosh passes behind the car, the car hides it */
const CAR_OUTLINE = [[503, 820], [455, 731], [455, 662], [466, 552], [517, 483], [558, 435], [661, 414], [812, 405], [1019, 414], [1115, 462], [1177, 506], [1225, 518], [1225, 545], [1307, 566], [1349, 621], [1351, 696], [1328, 779], [1266, 792], [1211, 786], [1170, 724], [1019, 744], [1005, 806], [922, 809], [867, 786], [854, 744], [647, 740], [634, 813]];
/* the three parts of the mark, by their fill in the logo symbol: glass colours (top, bottom of each part) and whether it is behind the car */
const PARTS = [
  { fill: '#926ff3', top: '#b9a2ff', low: '#7a55ee', behind: true },    // upper swoosh
  { fill: '#4e29bb', top: '#7b55f0', low: '#3d1fa8', behind: false },   // lower swoosh
  { fill: '#b59cf5', top: '#d6c8ff', low: '#9c80f2', behind: true  },   // the cap
];
const GLASS = 0.42;   // how solid the glass is (0–1)

function solveHomography(src, dst) {
  const A = [], B = [];
  src.forEach(([x, y], i) => { const [u, v] = dst[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v); });
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; B[r] -= f * B[c]; }
  }
  return B.map((b, i) => b / A[i][i]);
}
const projector = (quad) => { const h = solveHomography([[0, 0], [MW, 0], [MW, MH], [0, MH]], quad); return (x, y) => { const w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; }; };

/* the parts as outlines in the frame, read once from the logo symbol on the page (one set per placement) */
const built = {};
function build(phone) {
  const ns = 'http://www.w3.org/2000/svg', project = projector(phone ? QUAD_PHONE : QUAD);
  return PARTS.map((part) => {
    const src = document.querySelector(`#acko-logo path[fill="${part.fill}"]`); if (!src) return null;
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', src.getAttribute('d'));
    const len = p.getTotalLength(), path = new Path2D(); let y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i <= 480; i++) {
      const q = p.getPointAtLength((len * i) / 480), [u, v] = project(q.x, q.y);
      i ? path.lineTo(u, v) : path.moveTo(u, v); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
    }
    path.closePath();
    return { ...part, path, y0, y1, behind: part.behind && !phone };
  }).filter(Boolean);
}
const carPath = () => { const p = new Path2D(); CAR_OUTLINE.forEach(([u, v], i) => (i ? p.lineTo(u, v) : p.moveTo(u, v))); p.closePath(); return p; };

function paint(x, s) {
  const g = x.createLinearGradient(0, s.y0, 0, s.y1); g.addColorStop(0, s.top); g.addColorStop(1, s.low);
  x.save(); x.shadowColor = 'rgba(140,100,255,.9)'; x.shadowBlur = 40; x.globalAlpha = GLASS; x.fillStyle = g; x.fill(s.path); x.restore();
  x.save(); x.lineWidth = 3; x.shadowColor = 'rgba(190,170,255,1)'; x.shadowBlur = 14; x.strokeStyle = 'rgba(236,230,255,.9)'; x.stroke(s.path); x.restore();
}

/* draws the mark into a 1920 × 1080 canvas. grow: 0–1, how far it has swept in from the left; t: seconds, for the glint;
   phone: the placement for phones */
export function drawRibbons(canvas, grow = 1, t = 0, phone = false) {
  const shapes = built[phone] || (built[phone] = build(phone));
  if (canvas.width !== W) { canvas.width = W; canvas.height = H; }
  const x = canvas.getContext('2d');
  x.clearRect(0, 0, W, H);
  if (grow <= 0) return;
  const lift = Math.sin(t * 0.9) * 4;                     // it floats a little
  const [sx0, sx1] = phone ? [QUAD_PHONE[0][0] - 60, QUAD_PHONE[1][0] + 60] : [-200, W + 200];
  const reveal = () => { x.beginPath(); x.rect(-400, -400, sx0 + grow * (sx1 - sx0) + 400, H + 800); x.clip(); };   // swept in from the cap to the point
  x.save(); x.translate(0, lift);
  x.save(); reveal(); shapes.filter((s) => s.behind).forEach((s) => paint(x, s)); x.restore();
  x.save(); x.translate(0, -lift); x.globalCompositeOperation = 'destination-out'; x.fill(carPath()); x.restore();   // the car hides what is behind it
  x.save(); reveal(); shapes.filter((s) => !s.behind).forEach((s) => paint(x, s)); x.restore();
  // a glint of light that crosses the glass now and then
  const k = ((t * 0.16) % 1.4) - 0.2;
  if (grow >= 1 && k > -0.2 && k < 1.2) {
    const gx = -300 + k * (W + 600), sg = x.createLinearGradient(gx - 260, 0, gx + 260, 120);
    sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,255,.35)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
    x.globalCompositeOperation = 'source-atop'; x.fillStyle = sg; x.fillRect(-400, -400, W + 800, H + 800);
  }
  x.restore();
}
