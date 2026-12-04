# ACKO DriveCam — product page, v4

Static site, no build step. Serve the project folder with any static server:

```sh
python3 -m http.server 5173        # run from "Dashcam website/"
# v4:  http://127.0.0.1:5173/v4/
# v3:  http://127.0.0.1:5173/v3/     (untouched)
# v2:  http://127.0.0.1:5173/v2/     (untouched)
# v1:  http://127.0.0.1:5173/        (untouched)
```

## Reviewing

- **Five first folds, camera only.** Add `?hero=` to the address, or use the "First fold" control at the bottom
  left (it only shows over the first fold):

  | `?hero=` | What it is |
  | --- | --- |
  | `v2` | **Default** ("Default" in the control): the camera rises into a beam of light and turns to you by itself, then scrolling pushes into the lens |
  | `2` | Option 1: the camera on its stand beside large type, with three specs |
  | `a` | Option 2, the wordmark: the camera stands in front of a giant "DriveCam", outlined where the camera covers it |
  | `b` | Option 3, the lens: opens on the glass, pulls back, and a slow ring of type settles round the camera |
  | `c` | Option 4, the spec sheet: the camera on its stand with 1440p, 156° and auto-lock pinned to it by fine lines |

  Once one is chosen: set the default in the inline script at the top of `<head>`, delete the other
  `data-fold` sections and `.fold-switch` from `index.html`, and the matching blocks in `js/three-scenes.js`.
- **Desktop and phone side by side:** `http://127.0.0.1:5173/v4/tools/preview.html?hero=2`
  (add `&w=2560&h=1080` to check a wide screen).

## Page order

First fold → highlights → **"Sees what you saw"** (the lens zooms in, the road footage appears inside the glass
and you go through it) → the three road stories → take a closer look → recording → privacy → insurance →
benefits → early access → FAQ.

The join between the lens and the stories: the stories section starts two screens early (`margin-top: -200vh`),
so it is pinned over the camera for the camera's last screen of scroll, masked to the circle of the lens opening.
The size of that circle (`--iris-r`) is measured from the 3D scene every frame in `js/three-scenes.js`; the
scroll maths is in `render()` in `js/main.js` (`irisState`, `STORY_BOUNDS`).

Removed in this version: the "Everyone remembers an incident differently" statement, and the specifications
fold that used to follow "Sees what you saw" (both are still in v3 if wanted back).

## Highlights: one continuous shot

The highlights are a single camera move through the night road, driven by the scroll position. There are no
cuts: each feature is the same shot moving on (`js/highlights.js`).

| Beat | What happens |
| --- | --- |
| Quad HD | Dash-cam view at night. **Drag the divider** left and right (or focus it and use the arrow keys) to compare with a sensor without night vision. Scrolling never moves the divider |
| 156° | The camera lifts out of the car and the field of view opens on a dark road; the cars it reaches come out of the dark. Framed far enough back that the whole wedge is in the picture |
| Footage locks on impact | A car swerves into yours (a simulation recorded at load, scrubbed by scroll). The clip at the moment of impact is lifted out of the loop and locked; you slow down and pull over to the left |
| Insurance | The camera comes down to a low angle beside the parked car; a loop of purple light closes round it and the ACKO shield appears above |

The purple here is the only use of ACKO's brand colour on the page; it is taken from the logo.
The share of scroll each beat gets is set by `BEATS` in `js/main.js`.

## The footer game

The car in the footer is a pull-back toy: drag it backwards (to the right) and let go; it runs forward, slows down
and stops in its place. Enter or Space does it from the keyboard. Its headlight keeps flashing **DRIVE SAFE** in
Morse code, and a small readout under the road spells the message out as it is sent (`js/footer.js`). To change
the message, edit `data-morse` on `.footer-morse` in `index.html`; the pace is `UNIT` and the car's feel is
`ACCEL` / `BRAKE` in the script. To drop the readout, delete the `.footer-morse` element. With reduced motion the
light stays steady.

## The car

Every car on the page is `assets/model/suv.glb`: the reference SUV (`Premium_SUV.glb` in the project root: 275
named parts, but a box-shaped body, flat materials and 900,000 triangles in 315 draw calls) reworked by
`tools/build-car.mjs`. It keeps the reference's parts and design and rebuilds form, surfaces, materials and weight.

```sh
node v4/tools/build-car.mjs Premium_SUV.glb v4/assets/model/suv.glb               # the car: 360,000 triangles, 49 draw calls, 6.4 MB
node v4/tools/build-car.mjs Premium_SUV.glb v4/assets/model/suv-lod.glb --lod     # light build: 73,000 triangles, 1.1 MB
node v4/tools/build-car.mjs Premium_SUV.glb out.glb --colour=#16181c              # another paint colour baked in
```

- **Before and after:** `http://127.0.0.1:5173/v4/tools/car-review.html` (the supplied GLB on the left, the car in use
  on the right, a divider to drag; paint / clay / wireframe). One model alone: `tools/car-lab.html?file=../assets/model/suv.glb`.
- **On the page (`js/car.js`):** cars near the camera use `suv.glb`; traffic in the distance and across the median
  uses `suv-lod.glb`, and on phones every car does. Wheels (`Wheel_FL/FR/RL/RR`) spin and the front pair steer;
  the tail lamps are the model's own `lamp-red` material and brighten under braking; each car gets its own colour
  through the `paint` material; the number plate is laid on the model's plate. If the model fails to load, a
  simple built-in SUV stands in.
- **Shape:** one deformation applied to every body vertex; its amounts are the `SHAPE` table at the top of the build
  script. New parts (tail lamps, tyres) are made in the reference's simple box-shaped space and carried onto the
  new surfaces by that same deformation.
- `--style=lc` builds an abandoned attempt at a Land Cruiser form (from the screenshots in `Land cruiser reference/`).
  It is not used: bending the reference's soft panels could not give that car's flat faces and hard edges.

## The road and the driving

`js/world.js` is a real 3D road at night, laid out for India: traffic keeps left, the median and oncoming
carriageway are on the right. Looking down the road, **+X is the left of the picture**.

Cars are not hand-animated. Each one is a small vehicle model: a bicycle model for steering, lateral acceleration
capped by tyre grip (so nothing can swerve harder than a real car at that speed), a driver who follows the car
ahead after a reaction delay, body roll and pitch on springs, and a side-swipe response when two cars touch.
An incident is written as what each driver decides, in `js/story.js`:

| Story | What the drivers do | Measured |
| --- | --- | --- |
| Wrong challan | You cross a junction; the signal is green with a countdown | |
| Road rage | Passes on the right at +25 km/h, cuts in about 6 m ahead, brake-checks twice | You slow from 79 to 36 km/h; closest gap 4.1 m, no contact |
| The other driver's story | Opens on the impact: the other car is already coming across and hits your wing within half a second | Both cars pull up with hazards on, the other one ahead in frame |

To change an incident, change the numbers in its `setup()` and `tick()`; `DRIVER` in `world.js` holds the default
driver (grip, steering gains, acceleration and braking limits). The highlights use the same simulation: the
incident is simulated once at load and scrubbed by scroll in the "locks on impact" beat.

## Swapping in real footage

The road story (`<canvas data-story>`) and the highlights (`<canvas data-hx>`) are rendered live. To use real
clips instead, replace `js/story.js` with a version that switches video sources per chapter and positions the
`.mark` brackets from your own tracking data.
The footer says the footage is a simulation. Remove that line when it no longer is.

## Motion spec (measured from apple.com)

| Token | Value | Source |
| --- | --- | --- |
| Reveal fade | `0.8s cubic-bezier(0.45, 0.3, 0.55, 1)` | Fitted to frame samples of apple.com reveals |
| Reveal rise | `30px`, `0.6s cubic-bezier(0.35, 0.2, 0.5, 1)` | Same |
| Stagger | `160ms` between siblings | Same |
| Viewer pill → card | `0.64s cubic-bezier(0.3, 1.3, 0.5, 1)` (≈3% overshoot) | Sampled from apple.com's product viewer |
| UI transitions | `cubic-bezier(0.4, 0, 0.6, 1)` | Apple's most-used curve |
| Scroll scenes | Driven by a damped copy of `scrollY` (λ = 11) | Gives scrubbed motion its weight |

## Still to wire up

- Early-access form: see the `TODO` in `js/main.js`. Validation is client-side only; nothing is sent.
- "Terms and Conditions" and "More questions" links point to `#`.
- Benefit photos in `assets/benefits/` come from the first build. Replace with owned photography.
- Number plates in the footage (`KA 01 AB 1234`, `MH 02 CD 5678`) are samples.
- The car is a stand-in until `assets/model/car.glb` is supplied (see above).
- The ambassador photographs and the ACKO logo come from the earlier build of this page.
- The privacy section states four facts (stored on the card, not on ACKO servers, shared only by you, can be
  switched off). Have them confirmed before launch.
