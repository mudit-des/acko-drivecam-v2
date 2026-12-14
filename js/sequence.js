/* ──────────────────────────────────────────────────────────────────────────
 *  Image sequence on a canvas, scrubbed by a 0–1 value (cover-fit, like a video).
 *  Frames are 1920×1080 WebP named <base><000>.webp (alpha kept where the source had it).
 *  The canvas is cleared before each frame, so transparency shows through.
 *
 *  Loading never holds up the page: frames go through one shared queue, a few at a time,
 *  coarse to fine (every 16th frame, then every 8th, … then the rest), so the whole clip is
 *  scrubbable early and fills in. While a frame is still loading, the nearest loaded one is shown.
 * ────────────────────────────────────────────────────────────────────────── */
const CONCURRENT = 6;
const queue = [];
let active = 0;
const pump = () => {
  while (active < CONCURRENT && queue.length) {
    const job = queue.shift();
    active++;
    job(() => { active--; pump(); });
  }
};

/** coarse-to-fine order: 0, 16, 32 … then 8, 24 … then 4, 12 … then every remaining frame */
const coarseToFine = (count) => {
  const order = [], seen = new Uint8Array(count);
  for (let step = 16; step >= 1; step >>= 1) for (let i = 0; i < count; i += step) if (!seen[i]) { seen[i] = 1; order.push(i); }
  if (!seen[count - 1]) order.splice(1, 0, count - 1);
  else { order.splice(order.indexOf(count - 1), 1); order.splice(1, 0, count - 1); }   // the last frame early too: holds and loops start there
  return order;
};

export function imageSequence(canvas, { base, count, digits = 3, ext = 'webp', scale = (w, h, iw, ih) => Math.max(w / iw, h / ih), focus = () => 0.5, place = null }) {   // scale: how big the frame is drawn (default: cover); focus(frame): which point across the frame (0–1) stays centred when its sides are cut off
  const ctx = canvas.getContext('2d');
  const frames = new Array(count);
  let w = 0, h = 0, shown = -1, started = false, all = false, want = 0;

  const enqueue = (i) => queue.push((done) => {
    const img = new Image(); img.decoding = 'async';
    img.onload = () => { if (Math.abs(i - want) < Math.abs(shown - want)) shown = -1; done(); };
    img.onerror = done;
    img.src = `${base}${String(i).padStart(digits, '0')}.${ext}`;
    frames[i] = img;
  });
  const nearest = (i) => {
    for (let d = 0; d < count; d++) {
      for (const j of [i - d, i + d]) { const f = frames[j]; if (f && f.complete && f.naturalWidth) return j; }
    }
    return -1;
  };
  const size = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    shown = -1;
  };
  addEventListener('resize', size);

  return {
    /** queue every frame (sequences queued first load first) */
    preload() { if (started) return; started = true; size(); coarseToFine(count).forEach(enqueue); pump(); },
    /** true once every frame has loaded */
    ready() { return all || (all = started && frames.every((f) => f && f.complete && f.naturalWidth)); },
    /** forget what is on the canvas (another sequence drew over it) */
    invalidate() { shown = -1; },
    /** show the frame at p (0–1). Returns false while no frame of this sequence has loaded yet. */
    draw(p) {
      if (!started) return false;
      if (!w) size();
      want = Math.min(count - 1, Math.max(0, Math.round(p * (count - 1))));
      const j = nearest(want);
      if (j < 0) return false;
      if (j === shown) return true;
      const img = frames[j], s = scale(w, h, img.naturalWidth, img.naturalHeight);
      let iw = img.naturalWidth * s, ih = img.naturalHeight * s;
      let x = Math.min(0, Math.max(w - iw, w / 2 - focus(j) * iw)), y = (h - ih) / 2;   // never leaves a gap at either side
      const at = place && place(w, h, { x, y, w: iw, h: ih }, j);   // place: a different box for the frame (it may no longer fill the canvas)
      if (at) ({ x, y, w: iw, h: ih } = at);
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, x, y, iw, ih);
      if (at && at.fade) {   // soften the frame's top and bottom edges into the black
        const f = ih * at.fade, g = (y0, y1) => { const gr = ctx.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); return gr; };
        ctx.save(); ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = g(y, y + f); ctx.fillRect(x, y - 1, iw, f + 1);
        ctx.fillStyle = g(y + ih, y + ih - f); ctx.fillRect(x, y + ih - f, iw, f + 1);
        ctx.restore();
      }
      shown = j;
      return true;
    },
  };
}
