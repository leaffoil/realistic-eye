/*
 * Pupil size controller
 * Owns the pupil diameter as a percentage of the iris diameter and
 * publishes it as the --pupil-size custom property, which sizes both
 * .pupil and .pupil-ruff in CSS. The pupil stays a centred circle
 * (existing translate(-50%,-50%) + aspect-ratio) and sizing is fully
 * independent of gaze: --look-*, --idle-* and --saccade-* are never
 * touched here, and the corneal reflections are positioned in globe
 * coordinates, so they are unaffected by pupil size.
 *
 * Size changes are animated with frame-rate independent exponential
 * approaches: constriction is faster than dilation, as in a real
 * pupil responding to light. A simulated light level (0 = dark,
 * 1 = bright) can drive the target size; it is a configuration input
 * only — no ambient-light sensor is read.
 *
 * Once settled, a very subtle two-sine fluctuation (pupillary unrest,
 * at most ~0.5% of the iris diameter) keeps the size alive. It fades
 * in only after a transition settles and is switched off instantly
 * by any deliberate size change, so it never interferes with
 * dilation or constriction. Everything runs on one rAF loop.
 */
(function () {
  "use strict";

  var MIN_SIZE = 20; // percent of iris diameter
  var MAX_SIZE = 50;
  var DEFAULT_SIZE = 33; // matches the established artwork
  var CONSTRICT_RATE = 8; // per second (target below current)
  var DILATE_RATE = 2.5; // per second (target above current)
  var SETTLE_THRESHOLD = 0.02; // percent of iris diameter
  // Pupillary unrest: two low-amplitude sines (percent of iris
  // diameter). Combined peak deviation is ~0.53% (~1-2px), barely
  // noticeable. Fades in over ~1s after settling.
  var OSCILLATION_A = 0.35;
  var OSCILLATION_B = 0.18;
  var OSCILLATION_PERIOD_A_MS = 3100;
  var OSCILLATION_PERIOD_B_MS = 1700;
  var OSCILLATION_FADE_IN_RATE = 1.2; // per second
  // Once a transition has settled, the fluctuation is far too subtle to
  // need 60 updates per second. Rendering it at ~30 Hz halves the style
  // recalculations while staying visually smooth (time-based, not
  // frame-count based).
  var OSCILLATION_FRAME_MS = 33;

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function createPupilController(options) {
    var eye = options.eye;
    var minSize = typeof options.minSize === "number" ? options.minSize : MIN_SIZE;
    var maxSize = typeof options.maxSize === "number" ? options.maxSize : MAX_SIZE;
    var defaultSize =
      typeof options.defaultSize === "number" ? options.defaultSize : DEFAULT_SIZE;

    var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    var motionEnabled = !reducedMotion.matches;

    var oscillationEnabled =
      typeof options.oscillation !== "boolean" ? true : options.oscillation;
    var oscillationAmplitude =
      typeof options.oscillationAmplitude === "number"
        ? options.oscillationAmplitude
        : 1;

    var destroyed = false;
    var size = clamp(defaultSize, minSize, maxSize);
    var targetSize = size;
    var frameId = 0;
    var lastFrameTime = 0;
    var oscillationTimeMs = 0;
    var oscillationScale = 0;
    var renderedSize = size;
    var lastRenderAt = 0;
    var lastWritten = "";

    function oscillationOffset() {
      var t = oscillationTimeMs;
      return (
        (OSCILLATION_A * Math.sin((2 * Math.PI * t) / OSCILLATION_PERIOD_A_MS) +
          OSCILLATION_B * Math.sin((2 * Math.PI * t) / OSCILLATION_PERIOD_B_MS + 1.3)) *
        oscillationAmplitude
      );
    }

    function render() {
      renderedSize = clamp(
        size + oscillationOffset() * oscillationScale,
        minSize,
        maxSize
      );
      var value = renderedSize.toFixed(3);
      if (value === lastWritten) return;
      lastWritten = value;
      eye.style.setProperty("--pupil-size", value);
    }

    function stopAnimation() {
      if (frameId) {
        window.cancelAnimationFrame(frameId);
        frameId = 0;
      }
    }

    function tick(now) {
      frameId = 0;
      var elapsedSeconds = Math.min(Math.max((now - lastFrameTime) / 1000, 0), 0.05);
      lastFrameTime = now;
      oscillationTimeMs += elapsedSeconds * 1000;

      var rate = targetSize < size ? CONSTRICT_RATE : DILATE_RATE;
      size += (targetSize - size) * (1 - Math.exp(-rate * elapsedSeconds));

      var transitioning = Math.abs(targetSize - size) >= SETTLE_THRESHOLD;
      if (!transitioning) {
        size = targetSize;
      }

      // Fluctuation fades in only once settled (and only when enabled
      // and motion is allowed); any deliberate change zeroes it first.
      var oscillationDesired = oscillationEnabled && motionEnabled && !transitioning ? 1 : 0;
      oscillationScale +=
        (oscillationDesired - oscillationScale) *
        (1 - Math.exp(-OSCILLATION_FADE_IN_RATE * elapsedSeconds));
      if (Math.abs(oscillationDesired - oscillationScale) < 0.001) {
        oscillationScale = oscillationDesired;
      }

      // Full frame rate while easing to a new size; throttle the subtle
      // fluctuation-only updates below.
      if (transitioning || now - lastRenderAt >= OSCILLATION_FRAME_MS) {
        lastRenderAt = now;
        render();
      }

      var keepRunning =
        transitioning ||
        oscillationScale < 0.999 ||
        (oscillationEnabled && motionEnabled);
      if (keepRunning) {
        frameId = window.requestAnimationFrame(tick);
      }
    }

    function animate() {
      if (!motionEnabled || destroyed || frameId || document.hidden) return;
      var transitioning = Math.abs(targetSize - size) >= SETTLE_THRESHOLD;
      if (!transitioning && !(oscillationEnabled && motionEnabled)) return;
      lastFrameTime = performance.now();
      frameId = window.requestAnimationFrame(tick);
    }

    function onVisibilityChange() {
      if (document.hidden) {
        stopAnimation();
      } else {
        animate();
      }
    }

    function onMotionPreferenceChange() {
      motionEnabled = !reducedMotion.matches;
      if (!motionEnabled) {
        stopAnimation();
        oscillationScale = 0;
        size = targetSize;
        render();
      } else {
        animate();
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    if (typeof reducedMotion.addEventListener === "function") {
      reducedMotion.addEventListener("change", onMotionPreferenceChange);
    }

    render();
    animate();

    return {
      // Set the pupil diameter immediately (percent of iris diameter,
      // clamped to the configured limits). Cancels any transition.
      setSize: function (percent) {
        if (destroyed) return size;
        stopAnimation();
        oscillationScale = 0;
        lastRenderAt = 0;
        size = clamp(percent, minSize, maxSize);
        targetSize = size;
        render();
        animate();
        return size;
      },
      // Animate toward a target diameter. Constriction (shrinking) is
      // faster than dilation. Under reduced-motion the target applies
      // immediately, with no animated loop.
      setTargetSize: function (percent) {
        if (destroyed) return targetSize;
        // Deliberate change: fluctuation switches off immediately so
        // it cannot interfere with the transition.
        oscillationScale = 0;
        lastRenderAt = 0;
        targetSize = clamp(percent, minSize, maxSize);
        render();
        if (!motionEnabled) {
          stopAnimation();
          size = targetSize;
          render();
          return targetSize;
        }
        animate();
        return targetSize;
      },
      // Simulated light stimulus: 0 (dark) dilates to the maximum,
      // 1 (bright) constricts to the minimum. Configuration input
      // only; no sensor is read.
      setLightLevel: function (level) {
        var clamped = clamp(level, 0, 1);
        return this.setTargetSize(maxSize - clamped * (maxSize - minSize));
      },
      getSize: function () {
        return size;
      },
      getTargetSize: function () {
        return targetSize;
      },
      getRenderedSize: function () {
        return renderedSize;
      },
      isAnimating: function () {
        return frameId !== 0;
      },
      getLimits: function () {
        return { min: minSize, max: maxSize, defaultSize: defaultSize };
      },
      destroy: function () {
        destroyed = true;
        stopAnimation();
        document.removeEventListener("visibilitychange", onVisibilityChange);
        if (typeof reducedMotion.removeEventListener === "function") {
          reducedMotion.removeEventListener("change", onMotionPreferenceChange);
        }
        eye.style.removeProperty("--pupil-size");
      },
    };
  }

  window.EyePupil = { createPupilController: createPupilController };
})();
