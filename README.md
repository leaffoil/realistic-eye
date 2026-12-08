# Realistic Eye

A single photorealistic-style human eye, built entirely with layered CSS gradients, inline SVG filters and a little procedural grain. The iris and pupil follow the pointer, the corneal reflection moves with the globe, and the eye recentres when you look away.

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
| `js/main.js` | Wires the tracker to the eye |

## How the look is built

- The opening is an SVG `clipPath` (almond in a 10:7 stage). Everything inside it is clipped to the eye shape.
- The globe is a large circle holding the sclera, faint veins, the iris, and the cornea reflections. The iris is a stack of radial gradients, two generated conic-gradient fibre fields, a turbulence-displaced layer, crypts, collarette and limbus.
- Skin-coloured lid overhangs sit inside the aperture clip, above the globe, so their curved lower edges form the real upper and lower lid margins and occlude the iris/pupil at the extremes. Lash lines, wet margins, lashes, crease and skin creases are SVG strokes layered over (and under) the opening; the caruncle sits in the inner canthus.
- Blinking sweeps those same lid layers down/up until they overlap across the aperture (upper lid travels most), holds briefly, and reopens — all on `requestAnimationFrame`, at randomised 3–6s intervals with occasional double blinks. It never touches the gaze variables, pauses while the page is hidden, and is disabled under `prefers-reduced-motion`.
- Turbulence, mottling and grain are inline SVG data URIs, so there are no external assets.

## Tracking

`MAX_X` / `MAX_Y` in `js/eye-tracking.js` cap the travel to a percentage of the iris size. The pointer vector is clamped to an ellipse, so diagonal glances cannot overshoot. Motion uses `requestAnimationFrame` with frame-rate independent exponential easing, then settles exactly on target. The eye returns to centre on pointer leave, window blur and touch release.

`prefers-reduced-motion: reduce` keeps the eye centred (both CSS and JS honour it).

## Tweaking

- Iris size/position: `.iris` in `css/eye.css` (`width`, `top`).
- Eye shape: the `#eye-aperture` path in `index.html`.
- Look range: `MAX_X` and `MAX_Y` in `js/eye-tracking.js`.
- Palette: `.iris-base`, `.sclera-shade`, `.skin` and the SVG stroke colours in `css/eye.css`.
- The two long `--iris-fibers-*` custom properties at the bottom of `eye.css` are fixed-seed generated fields; they are intentionally not hand-edited.

## Browser support

Modern evergreen browsers (CSS custom properties, SVG `clipPath` on HTML via `objectBoundingBox`, `feTurbulence`/`feDisplacementMap`, `ResizeObserver`). Works from `file://`; no server required.
