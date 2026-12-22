# ACKO DriveCam — product page

A static marketing site for ACKO DriveCam, the dashcam that comes with ACKO car insurance.
It is plain HTML, CSS and JavaScript (ES modules), with no build step and no npm. The only outside code is
[three.js 0.170](https://threejs.org), loaded from jsDelivr through the import map in `index.html`.

- **Live:** https://mudit-des.github.io/acko-drivecam-v2/
- **Repo:** `mudit-des/acko-drivecam-v2`. `main` holds the source; `gh-pages` is what GitHub Pages serves (same files).

## Run it locally

ES modules don't load from `file://`, so the folder needs a local server:

```sh
python3 -m http.server 8765        # from this folder
# then open http://127.0.0.1:8765/
```

On a Mac you can also double-click `Open website.command`. An internet connection is needed for three.js and the fonts.

## Pages

| File | What it is |
| --- | --- |
| `index.html` | The product page |
| `setup.html` | "Set it up": the setup video, a microSD card guide (requirements and recommended cards, linking to Amazon), then the walkthrough and fix-it videos (YouTube). Linked from the nav |

### `index.html`, top to bottom

1. **First fold** — the camera rises into a beam of light and turns to you as you scroll (3D, pinned). `js/three-scenes.js`
2. **Why a dashcam?** — three proof cards that slide across while pinned; each has a small top-down road scene. `js/proof.js`, `js/topcar.js`
3. **Highlights** — one full-screen shot scrubbed by scroll: a 490-frame image sequence (`assets/seq/full/`) with a night-vision divider, ending on the ACKO logomark wrapping round the car. `js/highlights.js`, `js/sequence.js`, `js/ribbons.js`, `js/world.js`
4. **The app** ("Find it. Clip it. Keep it.") — a hand taps through the real app screens. The hand is a 145-frame AVIF sequence in `assets/app/hand3/`. In `js/main.js`
5. **Insurance** — the ambassadors (`assets/people/`) beside six benefit cards. `js/people.js`
6. **FAQ**
7. **Early access** — the sign-up form, then the footer with its draggable car. `js/footer.js`

## Code map

| File | Role |
| --- | --- |
| `styles.css` | All styles for both pages. `setup.html` adds a short inline `<style>` of its own |
| `js/main.js` | Entry point: the smoothed scroll engine, reveals, the form, FAQ, nav, proof cards, the app section. It lazy-loads the 3D modules after the fonts are ready |
| `js/three-scenes.js` | The first fold's 3D camera (`assets/model/drive-camera-v13.glb`, Draco-compressed) |
| `js/studio.js` | Studio environment, lights and glass for that model |
| `js/scene.js` | Shared three.js helpers (stage, easing, haze) |
| `js/highlights.js`, `sequence.js`, `ribbons.js`, `world.js`, `car.js` | The Highlights shot |
| `js/proof.js`, `topcar.js` | The "Why a dashcam?" cards |
| `js/people.js` | The ambassadors |
| `js/footer.js` | The footer car |

Notes for editing:

- **`<html data-hero="v2">`** (set by a one-line script in `index.html`) switches on the first fold's styles and 3D. Keep it.
- **Highlights' scroll length** is set in `js/main.js`: `BEATS` (the weight of each beat) × `88` vh. A lower number scrubs faster.
- **Cache-busting:** `styles.css` is linked as `styles.css?v=YYYYMMDD`. Bump it in both HTML files whenever the CSS changes.
  Leave `js/main.js` unversioned: `three-scenes.js` imports `./main.js`, and a query string would load it twice.
- **Reduced motion:** `prefers-reduced-motion` is respected throughout. The scrubbed scenes show still frames and the reveals don't move.

## Before going to production

- **The early-access form is not connected to anything.** It checks the registration number, mobile number and pincode,
  then shows the thank-you state. Wire it to the real endpoint in `js/main.js` (search for `TODO: send to the early-access endpoint`).
- **Fonts:** Euclid Circular B is loaded from an R2 bucket (`pub-c050457d48794d5bb9ffc2b4649de2c1.r2.dev`). Move it to ACKO's own CDN if needed.
- **Third-party hosts:** three.js comes from `cdn.jsdelivr.net`, and the Draco decoder from `www.gstatic.com`.
- **Contact details** in the FAQ and footer: `hello@acko.com` and `1800-2662-256`.

## Deploying

Push to `main` and to `gh-pages`. GitHub Pages rebuilds in about a minute:

```sh
git push origin main && git push origin main:gh-pages
```

## Asset credits

- The traffic sprites in `assets/cars/` are renders of free 3D cars. The sources and licences (CC0 / CC-BY 4.0) are noted at the top of `js/topcar.js`.
