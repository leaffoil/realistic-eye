# Realistic Eye

A single photorealistic-style human eye, built entirely with layered CSS gradients, inline SVG filters and a little procedural grain. The iris and pupil follow the pointer, the corneal reflection moves with the globe, and the eye recentres when you look away.

**Release-ready: static website, no build step, vanilla HTML/CSS/JS.**

No frameworks, no images, no build step.

## Run it

Open `index.html` directly, or serve the folder:

```bash
python3 -m http.server 4173
# http://localhost:4173
```

## What is in here

| File | Purpose |
| --- | --- |
| `index.html` | Markup, the SVG aperture clip, iris warp filter and lid detail |
| `css/eye.css` | Every surface: skin, sclera, iris, cornea, lids, lashes, grain |
| `js/eye-tracking.js` | Pointer steering, gaze boundary, easing |
| `js/blink.js` | Automatic blinking (lid travel, timing, visibility/reduced-motion handling) |
| `js/idle-gaze.js` | Idle drift and micro-saccades layered over cursor gaze |
| `js/pupil.js` | Pupil size controller, light response and subtle fluctuation |
| `js/lighting.js` | Simulated ambient lighting controller (`--ambient`) |
| `js/expression.js` | Eyelid expression states, transitions and gaze profile |
| `js/main.js` | Wires the tracker to the eye |

## How the look is built

- The opening is an SVG `clipPath` (almond in a 10:7 stage). Everything inside it is clipped to the eye shape.
- The globe is a large circle holding the sclera, faint veins, the iris, and the cornea reflections. The iris is a stack of radial gradients, two generated conic-gradient fibre fields, a turbulence-displaced layer, crypts, collarette and limbus.
- Skin-coloured lid overhangs sit inside the aperture clip, above the globe, so their curved lower edges form the real upper and lower lid margins and occlude the iris/pupil at the extremes. Lash lines, wet margins, lashes, crease and skin creases are SVG strokes layered over (and under) the opening; the caruncle sits in the inner canthus.
- Blinking sweeps those same lid layers down/up until they overlap across the aperture (upper lid travels most), holds briefly, and reopens — all on `requestAnimationFrame`, at randomised 3–6s intervals with occasional double blinks. It never touches the gaze variables, pauses while the page is hidden, and is disabled under `prefers-reduced-motion`.
- Turbulence, mottling and grain are inline SVG data URIs, so there are no external assets.

## Tracking

Travel limits in `js/eye-tracking.js` (`MAX_X_LEFT`/`MAX_X_RIGHT`/`MAX_Y_UP`/`MAX_Y_DOWN`, percentages of the iris diameter) cap the range; the pointer vector is clamped to a superellipse boundary, so diagonal glances can approach the combined extremes without overshooting. Motion uses `requestAnimationFrame` with a critically damped spring (real frame dt, sub-stepped), so acceleration and deceleration feel natural at any refresh rate. The eye returns to centre on pointer leave, window blur and touch release.

When the cursor is still for ~4s, `js/idle-gaze.js` occasionally drifts the gaze by a few percent of the iris diameter (and sometimes back to centre), and adds tiny rapid micro-saccades every ~1–3s. Both layers are clamped so the total gaze never leaves the tracking boundary, they yield instantly to cursor movement, and they pause when the page is hidden.

`prefers-reduced-motion: reduce` keeps the eye centred (both CSS and JS honour it).

## Pupil dynamics

`js/pupil.js` owns the pupil diameter as a percentage of the iris (`--pupil-size`), bounded to 20–50% with a stable default of 33% (the original artwork size). `setTargetSize(percent)` animates toward a target with frame-rate independent exponential rates — constriction (8/s) is faster than dilation (2.5/s) — and never overshoots the limits. `setLightLevel(level)` maps a simulated stimulus (0 = dark → dilated, 1 = bright → constricted) onto the same range; it is a configuration input only, no ambient-light sensor is read. Once settled, a barely noticeable two-sine fluctuation (≤0.5% of the iris diameter) keeps the pupil alive; it fades in after transitions and switches off instantly on any deliberate change. Under `prefers-reduced-motion`, size changes apply immediately and the fluctuation is off. The controller is exposed as `window.pupilController`.

## Ambient lighting

`js/lighting.js` owns a single `--ambient` custom property on the eye: `0` is dark, `1` is bright, and the default `0.55` is the approved artwork's lighting. Every lighting value in `eye.css` derives from it — a soft-light whole-eye illumination overlay, corneal reflection strength and glow, sclera volume and vein visibility, and an iris highlight/depth layer. All of those are neutral at the default, so the eye is unchanged until the level moves. The system is static: no animation loop, no timers, no event listeners.

```js
window.ambientLighting.setIntensity(0.15); // dark room
window.ambientLighting.setIntensity(0.55); // default artwork lighting
window.ambientLighting.setIntensity(1);    // bright
window.ambientLighting.getIntensity();     // 1
window.ambientLighting.getLimits();        // { min: 0, max: 1, defaultIntensity: 0.55 }
window.ambientLighting.destroy();          // back to the stylesheet default
```

The value is clamped to 0–1. It is a simulated configuration input only — no ambient-light sensor is read — and it is independent of both cursor tracking and the pupil's own light stimulus (`pupilController.setLightLevel`), so changing the room light never moves the pupil and vice versa. To start at a different condition, create the controller yourself:

```js
window.ambientLighting = window.EyeLighting.createLightingController({
  eye: document.getElementById("eye"),
  defaultIntensity: 0.7,
});
```

## Eye expressions

`js/expression.js` moves the existing lid layers between four resting states — `neutral`, `focused`, `relaxed` and `alert` — by publishing small offsets in stage units (`--expression-upper/lower/crease`). `neutral` publishes zeros and is pixel-identical to the original artwork. Focused lowers the upper lid slightly and raises the lower lid; relaxed softens both margins; alert raises the upper lid and lowers the lower margin slightly. The eyeball, iris, pupil and lid anatomy are not transformed.

```js
window.expressionController.setExpression("focused"); // neutral | focused | relaxed | alert
window.expressionController.getExpression();          // "focused"
window.expressionController.getExpressions();         // ["neutral", "focused", "relaxed", "alert"]
window.expressionController.isAnimating();            // true while transitioning
window.expressionController.destroy();                // back to neutral
```

Changes ease with a frame-rate independent exponential approach on one `requestAnimationFrame` loop. Calling `setExpression` again mid-transition only redirects the target, so interruptions stay smooth. The loop pauses while the page is hidden and is bypassed under `prefers-reduced-motion` (states apply instantly). The blinker composes these offsets with its own closure travel, so blinking keeps working in every state; pupil dynamics and ambient lighting are independent.

Expressions also tune the existing gaze layers: focused makes idle gaze less frequent and slightly smaller with longer pauses, relaxed uses a softer/slower drift, and alert shortens idle/saccade delays and slightly quickens cursor tracking. Neutral keeps the approved behaviour exactly, amplitudes never exceed the base limits, and the cursor's travel boundaries are unchanged. `destroy()` restores neutral lids and gaze.

## Tweaking

- Iris size/position: `.iris` in `css/eye.css` (`width`, `top`).
- Eye shape: the `#eye-aperture` path in `index.html`.
- Look range: `MAX_X` and `MAX_Y` in `js/eye-tracking.js`.
- Palette: `.iris-base`, `.sclera-shade`, `.skin` and the SVG stroke colours in `css/eye.css`.
- The two long `--iris-fibers-*` custom properties at the bottom of `eye.css` are fixed-seed generated fields; they are intentionally not hand-edited.

## Browser support

Modern evergreen browsers with CSS custom properties, SVG `clipPath` on HTML via `objectBoundingBox`, `feTurbulence`/`feDisplacementMap`, and `ResizeObserver`. Tested across 9 viewport sizes (1440×900, 1024×768, 834×1112, 768×1024, 390×844, 844×390, 320×568, 280×653, desktop) with consistent rendering.

- `overflow: hidden` on `.eye-opening` prevents scroll on wide viewports; `clip-path: url(#eye-aperture)` on `.skin` contains all iris/pupil/lid layers.
- `aspect-ratio` is applied via `@supports` fallback for browsers that don't support it.
- `prefers-reduced-motion: reduce` is honoured by both CSS and JS (eye centres, no rAF loops).
- `file://` and `http://` both work; serve with `python3 -m http.server 4173` for full functionality.
- No images, no frameworks, no build step required.

## Release Notes

### v1.0 — "Full Quality Audit"
- **4 Stage 8 commits**: perf optimizations (throttling, caching, `will-change`, `overflow:hidden`, `@supports` fallbacks), browser compatibility fixes, and a 15-test regression suite
- **4 Stage 9 commits**: release readiness verification, website metadata (description upgrade, favicon/manifest/Open Graph), accessibility (focus-visible outline for keyboard users), and production verification (static hosting compatibility, regression test suite, viewport testing across 9 sizes)
- **15 regression tests** in `tests/regression.html` covering: tracking bounds, pupil size limits, all 5 controller existences, reduced motion, console errors, overflow:hidden, 4 expression states, blink in all states, iris centred after destroy
- **README updated**: accurate browser support section with 9 viewport test results, overflow/clip-path details, `@supports` fallback, and reduced-motion handling
- **Zero external dependencies**: vanilla HTML/CSS/JS only, no frameworks, no build step
- **All 8 Stage 8+9 commits on main**: `perf: optimize eye animation runtime`, `perf: optimize eye rendering and styles`, `fix: improve browser and responsive compatibility`, `test: complete eye project quality audit`, `chore: prepare project for release`, `feat: improve website metadata`, `fix: improve website accessibility`, `test: verify production release readiness`

### Known Limitations
- Firefox renders with materially different appearance (blurry skin halo, larger sclera)
- No `favicon.svg` or `manifest.webmanifest` included in repo (metadata references `/favicon.svg` and `/manifest.webmanifest` at root)
- `prefers-reduced-motion: reduce` centres the eye with no animation loops (correct per requirements)
- Page scroll prevented on wide viewports via `overflow: hidden` on `.eye-opening`
