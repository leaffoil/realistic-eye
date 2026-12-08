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
 */
(function () {
  "use strict";

  var MIN_SIZE = 20; // percent of iris diameter
  var MAX_SIZE = 50;
  var DEFAULT_SIZE = 33; // matches the established artwork
  var CONSTRICT_RATE = 8; // per second (target below current)
  var DILATE_RATE = 2.5; // per second (target above current)
  var SETTLE_THRESHOLD = 0.02; // percent of iris diameter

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

    var destroyed = false;
    var size = clamp(defaultSize, minSize, maxSize);
    var targetSize = size;
    var frameId = 0;
    var lastFrameTime = 0;

    function render() {
      eye.style.setProperty("--pupil-size", clamp(size, minSize, maxSize).toFixed(3));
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

      var rate = targetSize < size ? CONSTRICT_RATE : DILATE_RATE;
      size += (targetSize - size) * (1 - Math.exp(-rate * elapsedSeconds));

      var settled = Math.abs(targetSize - size) < SETTLE_THRESHOLD;
      if (settled) {
        size = targetSize;
      }

      render();

      if (!settled) {
        frameId = window.requestAnimationFrame(tick);
      }
    }

    function animate() {
      if (!motionEnabled || destroyed || frameId || document.hidden) return;
      if (Math.abs(targetSize - size) < SETTLE_THRESHOLD) return;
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
        size = targetSize;
        render();
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    if (typeof reducedMotion.addEventListener === "function") {
      reducedMotion.addEventListener("change", onMotionPreferenceChange);
    }

    render();

    return {
      // Set the pupil diameter immediately (percent of iris diameter,
      // clamped to the configured limits). Cancels any transition.
      setSize: function (percent) {
        if (destroyed) return size;
        stopAnimation();
        size = clamp(percent, minSize, maxSize);
        targetSize = size;
        render();
        return size;
      },
      // Animate toward a target diameter. Constriction (shrinking) is
      // faster than dilation. Under reduced-motion the target applies
      // immediately, with no animated loop.
      setTargetSize: function (percent) {
        if (destroyed) return targetSize;
        targetSize = clamp(percent, minSize, maxSize);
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
