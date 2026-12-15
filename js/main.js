/* ACKO DriveCam — page motion & interactions */
import { driveStills } from './drive.js';
import { enhancePeople } from './people.js';
import { initFooter } from './footer.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const map = (x, a, b) => clamp((x - a) / (b - a));
const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* cubic-bezier easing (same maths as CSS) */
export function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t) => ((ax * t + bx) * t + cx) * t, sy = (t) => ((ay * t + by) * t + cy) * t, dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) { const e = sx(t) - x; if (Math.abs(e) < 1e-5) break; const d = dx(t); if (Math.abs(d) < 1e-6) break; t -= e / d; }
    return sy(clamp(t));
  };
}
export const ease = {
  apple: bezier(0.4, 0, 0.6, 1),        // Apple's dominant UI curve
  out: bezier(0.25, 0.1, 0.3, 1),
  gallery: bezier(0.5, 0.1, 0.5, 1),    // fitted to apple.com highlights gallery (1.0s)
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
};

/* shared state read by the 3D scenes and the story */
export const macroState = { p: 0 };
export const zoomState = { p: 0 };                        // the first fold's zoom into the lens, 0…1 (pinned hero, version 2)
export const heroState = { p: 0, loadedAt: Infinity };   // v2's pinned first fold
export const foldState = { p: 0 };
export const irisState = { p: 0 };                        // the fly through the lens into the road stories, 0…1                        // how far the first fold has scrolled away, 0…1
const storyState = { p: 0 }, hxState = { p: 0 };
const HERO = document.documentElement.dataset.hero || 'v2';
/* the road stories: the first part of their scroll is the fly through the lens, then three chapters, then the close */
const STORY_BOUNDS = [0.19, 0.425, 0.66, 0.895];

/* the highlights shot: beats and their share of the scroll (see highlights.js) */
const BEATS = [{ id: 'video', w: 1.15 }, { id: 'fov', w: 5 }, { id: 'lock', w: 1.6 }, { id: 'cover', w: 1.5 }];   // = the scroll weights of each beat's PACE in highlights.js
const OV = HERO === 'v2' ? 0 : 0.95;                       // option 1 only: Highlights sits pinned under the first fold for this many screens, so the lens opens onto it in place. Default: none, Highlights scrolls in from below
document.getElementById('highlights').style.height = (BEATS.reduce((a, b) => a + b.w, 0) * 105 + 100 + OV * 100) + 'vh';

/* ═══════════════════════════ smoothed scroll engine ═══════════════════════════
 * Scroll-linked scenes read a damped copy of scrollY, which gives scrubbed
 * motion its weight. */
const S = { y: scrollY, last: -1 };
const el = {
  hx: $('#highlights'),
  duo: $('[data-duo]'), localnav: $('.localnav'), fold: $('.fold-switch'),
  h2: HERO === '2' ? $('#hero-track') : null, h2s: $('#hero-track .hero2'), hero: HERO === 'v2' ? $('.hero[data-fold="v2"]') : null, heroSticky: $('.hero[data-fold="v2"] .hero-sticky'), heroEnd: $('.hero[data-fold="v2"] .hero-end'), foldSec: $(`.fold[data-fold="${HERO}"]`),
};

// the ambassadors fade in when they come into view (set up first, so a later error can never leave them hidden)
if (el.duo) new IntersectionObserver(([e], io) => { if (e.isIntersecting) { el.duo.classList.add('in'); io.disconnect(); } }, { threshold: 0.15 }).observe(el.duo);

let L = {};
function measure() {
  const box = (n) => { const r = n.getBoundingClientRect(); return { top: r.top + scrollY, h: n.offsetHeight }; };
  L = { vh: innerHeight, vw: innerWidth, hero: el.hero ? box(el.hero) : null, h2: el.h2 ? box(el.h2) : null, hx: box(el.hx), duo: el.duo ? box(el.duo) : null };
  S.last = -1;
}
const pin = (b, y) => clamp((y - b.top) / Math.max(1, b.h - L.vh));

function render(y) {
  // HIGHLIGHTS — progress through the continuous shot
  hxState.p = clamp((y - L.hx.top - OV * L.vh) / Math.max(1, L.hx.h - L.vh - OV * L.vh));
  // FIRST FOLD
  if (L.hero) {                                           // v2: pinned; the copy and the light follow the scroll
    const raw = pin(L.hero, y), hp = clamp(raw / 0.7), zp = 0;   // the rise and settle use the first 70% of the fold; the last 30% holds the settled frame before the page moves on          // the rise and turn use the whole fold; no push into the lens: the camera scrolls up and Highlights comes in from below
    heroState.p = hp; zoomState.p = reduced ? 0 : zp;
    el.heroSticky.style.setProperty('--intro', (1 - ease.inOutSine(map(hp, 0.0, 0.15))).toFixed(4));
    el.heroSticky.style.setProperty('--beam', ((1 - 0.4 * ease.apple(map(hp, 0.45, 0.95))) * (1 - ease.apple(map(zp, 0, 0.35)))).toFixed(4));
    el.heroSticky.style.setProperty('--floor', (ease.apple(map(hp, 0.5, 0.9)) * (1 - ease.apple(map(zp, 0, 0.35)))).toFixed(4));
    el.heroSticky.style.setProperty('--zq', map(hp, 0.9, 1).toFixed(4));   // the Explore cue fades as the fold ends
    if (el.heroEnd) { const endOn = el.heroEnd.classList.contains('on'); if (!endOn && hp > 0.86) el.heroEnd.classList.add('on'); else if (endOn && hp < 0.8) el.heroEnd.classList.remove('on'); }
  }
  if (L.h2 && !reduced) {                                  // the zoom into the lens: copy leaves first, black arrives last
    const zp = pin(L.h2, y); zoomState.p = zp;
    el.h2s.style.setProperty('--zc', map(zp, 0.02, 0.2).toFixed(4));
  }
  if (L.h2) { const hl = document.getElementById('highlights'), hide = zoomState.p < (L.hero ? 0.5 : 0.62); if (hl.dataset.cover !== String(hide)) { hl.dataset.cover = String(hide); hl.style.visibility = hide ? 'hidden' : ''; } }   // the road scene waits behind the camera until the lens opens onto it
  const gone = clamp(y / L.vh); if (gone !== foldState.p) { foldState.p = gone; el.foldSec?.style.setProperty('--fp', gone.toFixed(4)); }
  const foldEnd = L.hero ? L.hero.top + L.hero.h - L.vh * 0.55 : L.h2 ? L.h2.top + L.h2.h - L.vh * 0.6 : L.vh * 0.7;
  el.localnav.classList.toggle('show', y > foldEnd);
  if (el.fold) el.fold.classList.toggle('away', y > foldEnd - L.vh * 0.1);

  // ambassadors: the pair drifts up a little slower than the page
  if (L.duo) {
    const dp = clamp((y + L.vh - L.duo.top) / (L.vh + L.duo.h));
    el.duo.style.setProperty('--drift', `${((0.5 - dp) * 46).toFixed(1)}px`);
  }
}

let prevT = performance.now();
function tick(now) {
  const dt = Math.min(0.05, (now - prevT) / 1000); prevT = now;
  const target = scrollY;
  if (reduced || Math.abs(target - S.y) > L.vh * 1.6) S.y = target; else S.y = damp(S.y, target, 11, dt);
  if (Math.abs(S.y - target) < 0.05) S.y = target;
  if (Math.abs(S.y - S.last) > 0.01) { render(S.y); S.last = S.y; }
  requestAnimationFrame(tick);
}
measure(); render(scrollY); requestAnimationFrame(tick);
addEventListener('resize', measure);
new ResizeObserver(measure).observe(document.body);

/* page-load choreography */
const markLoaded = () => { document.documentElement.classList.add('loaded'); heroState.loadedAt = performance.now(); setTimeout(() => { el.h2s?.classList.add('live'); el.heroSticky?.classList.add('live'); }, 2800); };
const fontsReady = Promise.race([Promise.all([document.fonts?.load?.('600 20px Euclid'), document.fonts?.load?.('400 20px Euclid'), document.fonts?.ready]).catch(() => {}), new Promise((r) => setTimeout(r, 1400))]);
fontsReady.then(() => requestAnimationFrame(markLoaded));

/* ═══════════════════════════ reveal (Apple's measured timing) ═══════════════════════════ */
const countUp = (node) => {
  const to = +node.dataset.count;
  if (reduced) { node.textContent = to; return; }
  const t0 = performance.now(), dur = 1500, curve = bezier(0.2, 0.7, 0.2, 1);
  const step = (t) => { const kk = clamp((t - t0) / dur); node.textContent = Math.round(to * curve(kk)); if (kk < 1) requestAnimationFrame(step); };
  node.textContent = '0'; requestAnimationFrame(step);
};
const rio = new IntersectionObserver((entries) => {
  const entering = entries.filter((e) => e.isIntersecting).map((e) => e.target);
  entering.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  entering.forEach((t, i) => {
    t.style.setProperty('--d', `${(i * 0.16).toFixed(2)}s`);
    t.classList.add('in');
    $$('[data-count]', t).forEach((n) => setTimeout(() => countUp(n), i * 160 + 120));
    rio.unobserve(t);
  });
}, { threshold: 0.15, rootMargin: '0px 0px -12% 0px' });
$$('.reveal').forEach((n) => rio.observe(n));

/* ═══════════════════════════ eased horizontal scrolling ═══════════════════════════ */
function scrollToX(track, left, duration = 1000, curve = ease.gallery) {
  if (reduced) { track.scrollLeft = left; return; }
  const from = track.scrollLeft, delta = left - from, t0 = performance.now();
  track.classList.add('animating'); cancelAnimationFrame(track._raf);
  const step = (t) => {
    const kk = clamp((t - t0) / duration); track.scrollLeft = from + delta * curve(kk);
    if (kk < 1) track._raf = requestAnimationFrame(step); else track.classList.remove('animating');
  };
  track._raf = requestAnimationFrame(step);
}

/* ═══════════════════════════ segmented controls ═══════════════════════════ */
function segmented(root, onSelect) {
  const tabs = $$('button', root);
  const pill = document.createElement('span'); pill.className = 'thumb-pill'; root.prepend(pill);
  const place = (btn, animate = true) => {
    if (!animate) pill.style.transition = 'none';
    pill.style.width = `${btn.offsetWidth}px`; pill.style.transform = `translateX(${btn.offsetLeft}px)`;
    if (!animate) { pill.offsetWidth; pill.style.transition = ''; }
  };
  const current = () => tabs.find((t) => t.getAttribute('aria-selected') === 'true') || tabs[0];
  tabs.forEach((b) => b.addEventListener('click', () => {
    if (b === current()) return;
    tabs.forEach((t) => t.setAttribute('aria-selected', t === b)); place(b);
    b.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); onSelect(b);
  }));
  root.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const i = tabs.indexOf(current()); const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); n.click();
  });
  const relayout = () => place(current(), false);
  relayout(); document.fonts?.ready.then(relayout); new ResizeObserver(relayout).observe(root);
}
function swapCaption(node, html) {
  const span = $('span', node); node.classList.add('out'); clearTimeout(node._t);
  node._t = setTimeout(() => { span.innerHTML = html; node.classList.remove('out'); }, 210);
}

/* ═══════════════════════════ closer look: the feature list ═══════════════════════════
 * Pills open into cards (Apple's product-viewer pattern). The 3D side listens for
 * `drivecam:viewer` events, so this works even before / without WebGL. */
(() => {
  const root = $('[data-viewer]'); if (!root) return;       // v5: the 3D viewer is gone from the page
  const list = $('.viewer-list', root), items = $$('.v-item', root);
  const caption = document.createElement('div'); caption.className = 'viewer-caption'; $('.viewer-controls', root).append(caption);
  const mobile = matchMedia('(max-width: 860px)');             // stacked under the camera on phones; features on the left, camera on the right above that
  let active = null, sub = 'layers';

  const emit = () => document.dispatchEvent(new CustomEvent('drivecam:viewer', { detail: { feature: active?.dataset.feature ?? null, sub } }));
  const size = () => items.forEach((it) => {
    const pill = $('.v-pill', it), card = $('.v-card', it);
    if (mobile.matches) { it.style.width = it.style.height = ''; return; }
    const open = it === active;
    it.style.width = `${open ? card.offsetWidth : pill.offsetWidth}px`;
    it.style.height = `${open ? card.offsetHeight : pill.offsetHeight}px`;
  });
  const syncSub = () => $$('[data-sub]', root).forEach((b) => b.setAttribute('aria-pressed', b.dataset.sub === sub));
  const select = (it, { keepSub = false } = {}) => {
    active = it === active ? null : it;
    if (!keepSub) sub = 'layers';
    items.forEach((i) => { const on = i === active; i.classList.toggle('open', on); $('.v-pill', i).setAttribute('aria-expanded', on); });
    root.classList.toggle('has-active', !!active);
    caption.innerHTML = active ? $('.v-card', active).innerHTML : '';
    syncSub(); size(); emit();
    if (active && list.scrollWidth > list.clientWidth) list.scrollTo({ left: active.offsetLeft - (list.clientWidth - active.offsetWidth) / 2, behavior: 'smooth' });
  };
  /* no tour, but the first time the viewer comes into view, open the first pill on its own
     so it's clear the pills open. Only once, and never over a choice the visitor already made. */
  let touched = false, hintTimer = 0;
  new IntersectionObserver(([e], io) => {
    if (!e.isIntersecting) { clearTimeout(hintTimer); return; }
    hintTimer = setTimeout(() => { io.disconnect(); if (!touched && !active) select(items[0]); }, 900);
  }, { threshold: 0.5 }).observe(root);
  items.forEach((it) => $('.v-pill', it).addEventListener('click', () => { touched = true; clearTimeout(hintTimer); select(it); }));
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sub]'); if (!b) return;
    sub = b.dataset.sub; syncSub(); emit();
  });
  $('.viewer-close', root).addEventListener('click', () => { if (active) select(active); });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && active) select(active); });
  const relayout = () => { root.classList.add('no-anim'); size(); requestAnimationFrame(() => root.classList.remove('no-anim')); };
  relayout(); fontsReady.then(relayout); addEventListener('resize', relayout); mobile.addEventListener('change', relayout);
})();

/* ═══════════════════════════ recording explainer ═══════════════════════════ */
(() => {
  const panel = $('.rec-panel'); if (!panel) return;        // v5: the recording explainer is gone from the page
  const caption = $('.rec-caption'), track = $('.strip-track'), fill = $('.storage .bar i');
  const copy = {
    always: '<strong>Always recording.</strong> It starts when your car does. Nothing to press, nothing to remember.',
    impact: '<strong>Locks on impact.</strong> The instant it senses an impact, the footage is protected from being recorded over.',
    offline: '<strong>No internet needed.</strong> It records without the internet. Connect your phone over Wi‑Fi to browse, clip and download videos in the ACKO app.',
  };
  const stills = driveStills([2, 7.5, 13, 18.5, 24, 29.5, 35, 40.5, 46, 51.5], 352, 198);
  $$('.phone-list .thumb').forEach((img, i) => { img.src = stills[(i * 3 + 1) % stills.length]; });

  let minute = 31, hour = 22, n = 0;
  const label = () => { const s = `${hour}:${String(minute).padStart(2, '0')}`; minute++; if (minute > 59) { minute = 0; hour = (hour + 1) % 24; } return s; };
  const makeClip = () => { const c = document.createElement('div'); c.className = 'clip'; c.innerHTML = `<img alt="" src="${stills[n++ % stills.length]}" /><span class="lock-label">Locked</span><time>${label()}</time>`; return c; };
  for (let i = 0; i < 12; i++) track.append(makeClip());

  let state = 'always', offset = 0, speed = 42, visible = false, lockTimer;
  segmented($('[data-rec-tabs]'), (btn) => {
    state = btn.dataset.state; panel.dataset.recState = state; swapCaption(caption, copy[state]);
    clearTimeout(lockTimer); $$('.clip.locked', track).forEach((c) => c.classList.remove('locked'));
    if (state === 'impact') lockTimer = setTimeout(() => {
      const mid = track.parentElement.getBoundingClientRect(), cx = mid.left + mid.width / 2; let best = null, bd = Infinity;
      $$('.clip', track).forEach((c) => { const r = c.getBoundingClientRect(); const d = Math.abs(r.left + r.width / 2 - cx); if (d < bd) { bd = d; best = c; } });
      best?.classList.add('locked');
    }, 700);
  });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(panel);
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (visible && !reduced) {
      speed = damp(speed, state === 'always' ? 42 : 0, state === 'always' ? 2 : 3.2, dt); offset += speed * dt;
      const first = track.firstElementChild, w = first.offsetWidth + 12;
      if (offset >= w) { offset -= w; first.remove(); track.append(makeClip()); }
      track.style.transform = `translate3d(${-offset}px,0,0)`;
      fill.style.setProperty('--fill', (0.74 + Math.sin(now / 2400) * 0.03).toFixed(3));
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
})();

/* ═══════════════════════════ privacy toggles ═══════════════════════════ */
$$('.toggle').forEach((t) => {
  const input = $('input', t), small = $('small', t);
  input.addEventListener('change', () => { small.textContent = input.checked ? small.dataset.on : small.dataset.off; });
});

/* ═══════════════════════════ benefits scroller ═══════════════════════════ */
(() => {
  const root = $('[data-scroller]'); if (!root) return;
  const track = $('.scroller-track', root), prev = $('.prev', root), next = $('.next', root), cards = $$('.b-card', track);
  const pl = () => parseFloat(getComputedStyle(track).paddingLeft);
  const idx = () => { let best = 0, bd = Infinity; cards.forEach((c, i) => { const d = Math.abs(c.offsetLeft - pl() - track.scrollLeft); if (d < bd) { bd = d; best = i; } }); return best; };
  const max = () => track.scrollWidth - track.clientWidth;
  const go = (i) => scrollToX(track, clamp(cards[clamp(i, 0, cards.length - 1)].offsetLeft - pl(), 0, max()), 900);
  const update = () => { prev.disabled = track.scrollLeft < 8; next.disabled = track.scrollLeft > max() - 8; };
  prev.addEventListener('click', () => go(idx() - 1)); next.addEventListener('click', () => go(idx() + 1));
  track.addEventListener('scroll', update, { passive: true }); addEventListener('resize', update); update();
})();

/* ═══════════════════════════ early access form ═══════════════════════════ */
(() => {
  const form = $('.early-form'), done = $('.early-done');
  const rules = {
    reg: (v) => /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(v) || /^\d{2}BH\d{4}[A-Z]{1,2}$/.test(v),
    mobile: (v) => /^[6-9]\d{9}$/.test(v),
    pincode: (v) => /^[1-9]\d{5}$/.test(v),
  };
  const clean = { reg: (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ''), mobile: (v) => v.replace(/\D/g, ''), pincode: (v) => v.replace(/\D/g, '') };
  $$('input', form).forEach((input) => {
    const field = input.closest('.field');
    input.addEventListener('input', () => {
      const c = clean[input.name](input.value); if (c !== input.value) input.value = c;
      field.classList.toggle('filled', !!input.value);
      if (field.classList.contains('invalid') && rules[input.name](input.value)) field.classList.remove('invalid');
    });
    input.addEventListener('blur', () => { if (input.value) field.classList.toggle('invalid', !rules[input.name](input.value)); });
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault(); let firstBad = null;
    $$('input', form).forEach((input) => {
      const field = input.closest('.field'), ok = rules[input.name](input.value);
      field.classList.toggle('invalid', !ok);
      if (!ok) { firstBad ??= input; field.classList.remove('shake'); void field.offsetWidth; field.classList.add('shake'); }
    });
    if (firstBad) { firstBad.focus(); return; }
    const data = Object.fromEntries(new FormData(form));
    // TODO: send to the early-access endpoint, e.g.
    // await fetch('/api/drivecam/early-access', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    void data;
    form.classList.add('leaving'); setTimeout(() => { form.hidden = true; done.hidden = false; }, 420);
  });
})();

/* ═══════════════════════════ FAQ ═══════════════════════════ */
$$('.faq-list details').forEach((d) => {
  const summary = $('summary', d), body = $('div', d);
  summary.addEventListener('click', (e) => {
    if (reduced) return; e.preventDefault(); body.getAnimations().forEach((a) => a.cancel());
    if (d.open) {
      const a = body.animate([{ height: `${body.offsetHeight}px`, opacity: 1 }, { height: '0px', opacity: 0 }], { duration: 380, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' });
      a.onfinish = () => { d.open = false; };
    } else {
      d.open = true;
      body.animate([{ height: '0px', opacity: 0 }, { height: `${body.offsetHeight}px`, opacity: 1 }], { duration: 480, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' });
    }
  });
});

/* "More questions" shows the rest of the list, then hides itself */
(() => {
  const btn = $('[data-faq-more]'); if (!btn) return;
  btn.addEventListener('click', () => {
    $$('.faq-list .faq-more').forEach((d, i) => { d.hidden = false; if (!reduced) d.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: i * 40, easing: 'cubic-bezier(0.2, 0, 0, 1)', fill: 'backwards' }); });
    btn.setAttribute('aria-expanded', 'true'); btn.hidden = true;
  });
})();

/* ═══════════════════════════ local nav: active link + eased anchor scroll ═══════════════════════════ */
(() => {
  const links = $$('.localnav-links a');
  const byId = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
  const io = new IntersectionObserver((entries) => {
    entries.forEach(({ target, isIntersecting }) => { if (isIntersecting) links.forEach((a) => a.classList.toggle('active', a === byId.get(target.id))); });
  }, { rootMargin: '-45% 0px -50% 0px' });
  byId.forEach((_, id) => { const s = document.getElementById(id); if (s) io.observe(s); });

  // pinned sections: land where the scene has already resolved
  const into = { highlights: 0 };
  $$('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
    const id = a.getAttribute('href').slice(1); if (!id) return;
    const target = id === 'top' ? document.body : document.getElementById(id); if (!target) return;
    e.preventDefault();
    let top = id === 'top' ? 0 : target.getBoundingClientRect().top + scrollY;
    if (into[id]) top += (target.offsetHeight - innerHeight) * into[id]; else if (id !== 'top') top -= 20;
    if (reduced) { scrollTo(0, top); return; }
    const from = scrollY, dist = top - from, dur = clamp(Math.abs(dist) / 3, 700, 1400), t0 = performance.now();
    const step = (t) => { const kk = clamp((t - t0) / dur); scrollTo(0, from + dist * ease.apple(kk)); if (kk < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }));
})();

/* ═══════════════════════════ proof: three cards, swipe between them ═══════════════════════════ */
(() => {
  const track = $('[data-pc]'); if (!track) return;
  const cards = $$('.pc-card', track), prev = $('[data-pc-prev]'), next = $('[data-pc-next]');
  // each card plays its own moment
  fontsReady.then(() => import('./proof.js')).then((m) => cards.forEach((c, i) => m.initProofScenes($('.ptl-canvas', c)).then((sc) => sc.set(i)))).catch((e) => console.warn('[DriveCam] proof scenes unavailable', e));
  // the cards slide in from the right the first time the row comes into view
  // the cards slide in from the right once the row is well into view. Snapping is off while they travel, so the
  // off-screen cards can't drag the row's scroll position along; it starts again at the first card when they settle.
  new IntersectionObserver(([e], o) => {
    if (!e.isIntersecting) return; o.disconnect();
    track.scrollLeft = 0; track.classList.add('in');
    setTimeout(() => { track.classList.remove('pre'); track.scrollLeft = pinned ? cur : 0; ends(); }, reduced ? 0 : 1400);
  }, { rootMargin: '0px 0px -30% 0px' }).observe(track);
  const step = () => cards[0].offsetWidth + (parseFloat(getComputedStyle(track).columnGap) || 0);
  const maxL = () => {                                       // from layout, so the cards' slide-in transform doesn't count
    const cs = getComputedStyle(track), a = cards[0], z = cards.at(-1);
    return Math.max(0, z.offsetLeft - a.offsetLeft + z.offsetWidth + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) - track.clientWidth);
  };

  // pinned: the section holds still while the page scroll slides the cards across, then lets the page move on.
  // A short hold at each end lets the first card settle before it moves and the last one land before the page goes.
  const sec = track.closest('.pc'), pin = $('.pc-pin', sec), HOLD = 0.1;
  let pinned = false, travel = 0, cur = 0, want = 0, raf = 0, lastW = 0;
  const span = () => sec.offsetHeight - pin.offsetHeight;
  const toP = (x) => HOLD + (1 - 2 * HOLD) * (travel ? x / travel : 0);           // card offset -> section progress
  const scrub = () => {
    raf = 0; cur += (want - cur) * (reduced ? 1 : 0.12);
    if (Math.abs(want - cur) < 0.5) cur = want; else raf = requestAnimationFrame(scrub);
    track.scrollLeft = cur; ends();
  };
  const onScroll = () => {
    if (!pinned) return;
    const p = clamp((-sec.getBoundingClientRect().top / (span() || 1) - HOLD) / (1 - 2 * HOLD));
    want = p * travel; if (!raf) raf = requestAnimationFrame(scrub);
  };
  const layout = () => {
    if (innerWidth === lastW && pinned) return; lastW = innerWidth;            // phones: ignore the address bar resizing the height
    sec.classList.remove('pinned', 'fit'); sec.style.removeProperty('--pc-travel'); sec.style.removeProperty('--pc-card');
    const kids = [...pin.children], tall = () => kids.at(-1).getBoundingClientRect().bottom - kids[0].getBoundingClientRect().top;
    const room = innerHeight - 56 - 36;                                           // under the nav bar, with a little air below
    const over = tall() - room;
    if (over > 0) {                                                               // short screens: narrow the cards until the row fits
      const fr = $('.pc-frame', cards[0]), w = cards[0].offsetWidth, k = fr.offsetWidth / fr.offsetHeight;
      sec.style.setProperty('--pc-card', `${Math.max(240, Math.floor(w - over * k))}px`); sec.classList.add('fit');
    }
    travel = maxL();
    pinned = travel > 4 && tall() <= room + 2;                                    // pins whenever the whole row fits
    if (!pinned) { sec.classList.remove('fit'); sec.style.removeProperty('--pc-card'); travel = maxL(); }
    sec.classList.toggle('pinned', pinned);
    if (pinned) { sec.style.setProperty('--pc-travel', `${Math.round(Math.max(travel * 3, innerHeight * 2.4))}px`); cur = want; onScroll(); }
    ends();
  };
  const go = (d) => {
    const m = maxL(), stops = [...new Set(cards.map((_, i) => Math.min(i * step(), m)))], at = pinned ? want : track.scrollLeft;   // each card's resting spot; the last one ends flush right
    const near = stops.reduce((b, v, i) => (Math.abs(v - at) < Math.abs(stops[b] - at) ? i : b), 0), x = stops[clamp(near + d, 0, stops.length - 1)];
    if (!pinned) { track.scrollTo({ left: x, behavior: reduced ? 'auto' : 'smooth' }); return; }
    scrollTo({ top: sec.getBoundingClientRect().top + scrollY + toP(x) * span(), behavior: reduced ? 'auto' : 'smooth' });
  };
  prev.addEventListener('click', () => go(-1)); next.addEventListener('click', () => go(1));
  const ends = () => { const l = pinned ? cur : track.scrollLeft; prev.disabled = l < 4; next.disabled = l > maxL() - 4; };
  track.addEventListener('scroll', () => { if (!pinned) ends(); }, { passive: true });
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', layout); fontsReady.then(layout); addEventListener('load', layout); layout();
  track.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') { e.preventDefault(); go(1); } if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); } });
  // mouse drag to swipe when the row isn't pinned (touch and trackpads scroll natively); it snaps to the next card
  let down = null;
  track.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' || pinned) return; down = { x: e.clientX, l: track.scrollLeft }; track.classList.add('drag'); });
  addEventListener('pointermove', (e) => { if (down) track.scrollLeft = down.l - (e.clientX - down.x); });
  addEventListener('pointerup', () => {
    if (!down) return; const moved = track.scrollLeft - down.l, from = down.l; down = null;
    const n = Math.abs(moved) > 40 ? Math.sign(moved) : 0, s = step();
    track.classList.remove('drag');
    track.scrollTo({ left: Math.round(from / s + n) * s, behavior: reduced ? 'auto' : 'smooth' });
  });
})();

/* ═══════════════════════════ HUD clock ═══════════════════════════ */
(() => {
  const clocks = $$('[data-clock]'); const pad = (x) => String(x).padStart(2, '0');
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const tickClock = () => { const d = new Date(); const s = `${pad(d.getDate())} ${months[d.getMonth()]} ${d.getFullYear()}  ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; clocks.forEach((c) => { c.textContent = s; }); };
  tickClock(); setInterval(tickClock, 1000);
})();

/* ═══════════════════════════ footage, people, 3D ═══════════════════════════ */
enhancePeople();
fontsReady.then(() => import('./highlights.js')).then((m) => m.initHighlights({ progress: () => hxState.p, beats: BEATS })).catch((err) => console.warn('[DriveCam] highlights unavailable', err));
fontsReady.then(() => import('./three-scenes.js')).catch((err) => console.warn('[DriveCam] 3D unavailable', err));

/* footer: the line lights up, the car drives in; then it can be pulled back, and its headlight flashes Morse (footer.js) */
initFooter();
/* review control */
/* the v1 / v2 pills mark their own page in the markup */

/* ═══════════════════════════ the app: a finger taps through the real screens ═══════════════════════════
   Plays only while the section is on screen. Reduced motion gets the trips screen, still. */
(() => {
  const root = $('#appx'); if (!root) return;
  const scr = $('.appx-scr', root), imgs = $$('img', scr), fg = $('.appx-finger', root), rp = $('.appx-ripple', root);
  const cap = $('.appx-cap', root), num = $('.appx-num', root), bars = $$('.appx-bar b', root), rail = $$('.appx-rail li', root), tilt = $('.appx-tilt', root);
  const tt = $('.appx-t', root), pp = $('.appx-p', root), copy = $('.appx-copy', root);
  const STEPS = [
    { label: 'Browse every trip',     t: 'Every trip, tagged.', p: 'Browse, clip and save from your phone.' },
    { label: 'Pick the trip',         t: 'Every impact, flagged.', p: 'Open a trip to see what happened.',       tap: [.42, .32] },
    { label: 'Download it',           t: 'Clip the moment.', p: 'Tap download to trim.',                   tap: [.91, .364] },
    { label: 'Choose the length',     t: 'Pick the length.', p: 'A few seconds to five minutes.',               tap: [.19, .847] },
    { label: 'Saving to your phone',  t: 'Straight to your phone.', p: 'Over the camera’s own Wi‑Fi. No internet needed.', tap: [.5, .926] },
    { label: 'Saved',                 t: 'Saved. Yours to keep.', p: 'Ready to share from your gallery.' },
  ];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let k = -1, run = 0;
  const words = (s) => {
    copy.classList.add('swap');
    setTimeout(() => { cap.textContent = s.label; tt.innerHTML = s.t.replace('<br>', ' '); pp.textContent = s.p; copy.classList.remove('swap'); }, 120);
  };
  const paint = (j) => {
    imgs.forEach((im, i) => im.classList.toggle('on', i === j));
    bars.forEach((b, i) => { b.classList.toggle('on', i === j); b.classList.toggle('done', i < j); });
    rail.forEach((li, i) => { li.classList.toggle('on', i === j); li.classList.toggle('done', i < j); });
    const ol = rail[j]?.parentElement; if (ol && ol.scrollWidth > ol.clientWidth) ol.scrollTo({ left: rail[j].offsetLeft - (ol.clientWidth - rail[j].offsetWidth) / 2, behavior: 'smooth' });   // phones: keep the current step in view
    num.textContent = String(j + 1).padStart(2, '0') + ' / 06';
  };
  // entering a step by scrolling forward: the finger taps the previous screen, then the next one opens
  const go = async (j, from) => {
    const id = ++run, s = STEPS[j];
    words(s);
    if (reduced || from !== j - 1 || !s.tap) { fg.style.opacity = 0; paint(j); return; }
    fg.style.left = s.tap[0] * scr.clientWidth + 'px'; fg.style.top = s.tap[1] * scr.clientHeight + 'px'; fg.style.opacity = 1;
    await wait(380); if (id !== run) return;
    rp.style.left = fg.style.left; rp.style.top = fg.style.top; rp.classList.remove('go'); void rp.offsetWidth; rp.classList.add('go');
    fg.classList.add('tap'); await wait(160); fg.classList.remove('tap'); fg.style.opacity = 0; if (id !== run) return;
    paint(j);
  };
  // plays on its own while on screen: one step every couple of seconds, then round again; the step list is clickable
  const DWELL = [2400, 2300, 2300, 2300, 2100, 2800];
  let loop = 0;
  async function play(id, j0) {
    for (let j = j0; id === loop; j = (j + 1) % STEPS.length) {
      const from = k; k = j; go(j, from);
      await wait(DWELL[j] + (STEPS[j].tap && from === j - 1 ? 560 : 0));
    }
  }
  paint(0); k = 0;

  // scroll zoom-out (reference: we.mp4). 0: headline on top, the phone large and cropped below it; 1: the phone at rest in
  // the middle, the step bar and the line of copy under it, the headline gone
  const sec = root.closest('.appx'), head = $('.appx-h', root), stage = $('.appx-stage', root), cv = $('.appx-cv', root), railEl = $('.appx-rail', root), glowCv = $('.appx-glow', root), bgEl = $('.appx-bg', root);
  const ease = (t) => t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t), span = (t, a, b) => ease((t - a) / (b - a));
  // the hand: the raw clip as frames with the screen cut out (fingers and bezel stay in front); the app screen sits
  // under it, warped in 3D onto the phone's screen corners, tracked frame by frame
  // the screen lives in a wrapper that is clipped to the glass every frame
  const clipEl = document.createElement('div'); clipEl.className = 'appx-clip'; tilt.parentNode.insertBefore(clipEl, tilt); clipEl.appendChild(tilt);
  // one frame per image (the clip, its bezel and the screen hole already combined). The files are fetched once and kept
  // compressed; only the frames near the current one are decoded, off the main thread, so scrolling never waits on a decode
  const DIR = 'assets/app/hand3/', SW = 1440, SH = 3148, N = 145, BL = [], BM = new Map(), PEND = new Set();
  let track = null, shown = -1, loading = false;
  const blob = (i) => BL[i] || (BL[i] = fetch(`${DIR}f/${String(i + 1).padStart(3, '0')}.avif`).then((r) => r.blob()));
  const need = (i) => {
    if (i < 0 || i >= N || BM.has(i) || PEND.has(i)) return; PEND.add(i);
    blob(i).then((b) => createImageBitmap(b)).then((bm) => { PEND.delete(i); BM.set(i, bm); if (shown < 0 || Math.abs(i - want) < Math.abs(shown - want)) zr(); }, () => PEND.delete(i));   // a frame nearer the scroll is ready: move the phone and its screen to it
  };
  const keep = (c) => {
    for (let d = 0; d <= 16; d++) { need(c + d); need(c - d); }
    for (const [i, bm] of BM) if (Math.abs(i - c) > 26) { bm.close(); BM.delete(i); }
  };
  const load = () => {
    if (loading) return; loading = true;
    fetch(DIR + 'track.json').then((r) => r.json()).then((j) => { track = j; zoom(); });
    keep(want); (async () => { for (let i = 0; i < N; i++) await blob(i).catch(() => {}); })();
  };
  new IntersectionObserver(([e]) => { if (e.isIntersecting) load(); }, { rootMargin: '1500px 0px' }).observe(sec);
  const homo = (q) => {   // the screen rectangle (SW x SH) onto the quad tl, tr, br, bl
    const [x0, y0, x1, y1, x2, y2, x3, y3] = q, dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    const det = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / det, h = (dx1 * dy3 - dx3 * dy1) / det;
    const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
    return `matrix3d(${a / SW},${d / SW},0,${g / SW},${b / SH},${e / SH},0,${h / SH},0,0,1,0,${x0},${y0},0,1)`;
  };
  let want = 0, playing = false, tCur = null, railRight = 0, bS = 0, geo = '';
  const measure = () => { railRight = railEl.offsetLeft + railEl.offsetWidth; };
  measure(); addEventListener('resize', measure);
  const zoom = () => {
    const r = sec.getBoundingClientRect(), len = sec.offsetHeight - innerHeight, tT = reduced ? 1 : Math.min(1, Math.max(0, -r.top / Math.max(1, len * 0.8)));
    // eased toward the scroll position, so the zoom glides instead of stepping with the wheel
    tCur = tCur == null || reduced ? tT : tCur + (tT - tCur) * 0.09; if (Math.abs(tT - tCur) < 0.0005) tCur = tT; else zr();
    const t = tCur;
    const e = span(t, 0, 0.62), narrow = innerWidth < 761, vw = innerWidth, vh = innerHeight;
    // the headline scrolls up and out with the page while the phone shrinks into place
    const hu = span(t, 0, 0.3);
    head.style.opacity = (1 - span(t, 0.1, 0.3)).toFixed(3);
    head.style.transform = `translate3d(0, ${(-hu * innerHeight * 0.32).toFixed(1)}px, 0)`;
    const cp = span(t, 0.45, 0.7), rb = span(t, 0.55, 0.8);
    copy.style.opacity = cp.toFixed(3); copy.style.translate = `0 ${((1 - cp) * 18).toFixed(1)}px`;
    railEl.style.opacity = rb.toFixed(3); railEl.style.translate = `0 ${((1 - rb) * 18).toFixed(1)}px`;
    // the grey backdrop and the rim light hold for the first half of the clip, then fade to black by its last frame
    const lit = (1 - span(t, 0.31, 0.62)).toFixed(3); if (bgEl) bgEl.style.opacity = lit; if (glowCv) glowCv.style.opacity = lit;
    // placement measured from the reference frames (2000 x 1125): first frame, the screen's top edge is 64.1% of the
    // height wide, centred at 52.9% across and 36.7% down; last frame, the screen is 74.2% of the height tall, centred at
    // 68.9% across, its top 14.2% down. The clip's own screen corners (first and last frame) anchor both.
    const T0 = { mid: 1013.25, top: 338, w: 664.7 }, T1 = { mid: 966.45, top: 46, h: 864.8 };
    let s0, x0, y0, s1, x1, y1;
    if (!narrow) {
      y0 = vh * 0.367; s0 = Math.max(vh * 0.641 / T0.w, (vh - y0 + 4) / (1072 - T0.top)); x0 = vw * 0.5;   // centred   // the clip always reaches the bottom
      s1 = vh * 0.742 / T1.h; y1 = vh * 0.142;
      x1 = Math.max(vw * 0.689, railRight + 48 + s1 * 230);   // never on the menu
    } else {
      y0 = vh * 0.3; s0 = Math.max(Math.min(vh * 0.5, vw * 0.78) / T0.w, (vh - y0 + 4) / (1072 - T0.top)); x0 = vw * 0.5;
      s1 = vh * 0.5 / T1.h; x1 = vw * 0.5; y1 = vh * 0.1;
    }
    const sc = s0 + (s1 - s0) * e, tx = (x0 - s0 * T0.mid) + ((x1 - s1 * T1.mid) - (x0 - s0 * T0.mid)) * e, ty = (y0 - s0 * T0.top) + ((y1 - s1 * T1.top) - (y0 - s0 * T0.top)) * e;
    const B = Math.max(s0, s1), s = B;
    if (B !== bS) { bS = B; stage.style.width = `${(1928 * B).toFixed(1)}px`; stage.style.height = `${(1072 * B).toFixed(1)}px`; }
    stage.style.transform = `translate3d(${tx.toFixed(2)}px,${ty.toFixed(2)}px,0) scale(${(sc / B).toFixed(5)})`;
    want = Math.round(e * 144); keep(want);
    // the frame on screen: the one scrolled to, or the nearest one already decoded while a fast scroll catches up
    let f = -1; for (let d = 0; d <= 26 && f < 0; d++) { if (BM.has(want - d)) f = want - d; else if (BM.has(want + d)) f = want + d; }
    // the app screen is laid onto that same frame, so the phone and its screen can never drift apart
    const fq = f >= 0 ? f : want, gk = fq + ':' + B;
    if (track && gk !== geo) { geo = gk;
      const q = track.q[fq], m = [(q[0] + q[2] + q[4] + q[6]) / 4, (q[1] + q[3] + q[5] + q[7]) / 4];
      tilt.style.transform = homo(q.map((v, i) => (m[i % 2] + (v - m[i % 2]) * 1.02) * s));   // a little larger than the hole
      // ...and clipped to the phone's screen shape (the tracked corners, rounded like the glass), so it can never
      // show past the bezel, whatever the frame's edges do
      const p = q.map((v, i) => (m[i % 2] + (v - m[i % 2]) * 1.004) * s), P = (j) => [p[j * 2], p[j * 2 + 1]];
      const at = (A, B, f) => [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f], fx = 0.085, fy = 0.039;
      let d = '';
      for (let j = 0; j < 4; j++) {
        const C = P(j), Pr = P((j + 3) % 4), Nx = P((j + 1) % 4);
        const fin = j % 2 ? fx : fy, fout = j % 2 ? fy : fx;   // tl: from the left edge (vertical) to the top edge
        const a1 = at(C, Pr, fin), a2 = at(C, Nx, fout);
        d += `${j ? 'L' : 'M'}${a1[0].toFixed(1)},${a1[1].toFixed(1)} Q${C[0].toFixed(1)},${C[1].toFixed(1)} ${a2[0].toFixed(1)},${a2[1].toFixed(1)} `;
      }
      clipEl.style.clipPath = `path('${d}Z')`;
    }
    // the screens hold on the trips list while scrolling, and start playing once the phone has settled
    if (e > 0.995 && !playing) { playing = true; k = -1; play(++loop, 0); }
    else if (e < 0.98 && playing) { playing = false; loop++; run++; fg.style.opacity = 0; k = 0; paint(0); words(STEPS[0]); }
    // the clip is never cut out: the grey backdrop is painted into the canvas and the untouched frame is laid over it
    // keyed by its own brightness (its black background becomes the backdrop, so the hand and phone have no cut edge);
    // the dark bezel goes back on top as it is, and the screen is cut out last
    if (f >= 0 && f !== shown) {
      if (cv.width !== 1928) { cv.width = 1928; cv.height = 1072; }
      const c = cv.getContext('2d'); c.clearRect(0, 0, 1928, 1072); c.drawImage(BM.get(f), 0, 0); shown = f;
    }
  };
  let zq = 0; const zr = () => { if (!zq) zq = requestAnimationFrame(() => { zq = 0; zoom(); }); };
  addEventListener('scroll', zr, { passive: true }); addEventListener('resize', zr); zoom();
  new IntersectionObserver(([e]) => { if (!e.isIntersecting && playing) { playing = false; loop++; run++; fg.style.opacity = 0; k = 0; paint(0); words(STEPS[0]); } }, { threshold: 0.2 }).observe(root);
  rail.forEach((li, i) => { li.addEventListener('click', () => { playing = true; k = -1; play(++loop, i); }); });

})();
