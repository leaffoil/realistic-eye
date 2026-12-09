/*
 * Eye expression controller
 * Adjusts the resting eyelid position by publishing expression offsets
 * (in stage units, the same units as the blink travel) as
 * --expression-upper/lower/crease. The blinker composes them with its
 * closure travel, so an expression never fights a blink: blinking
 * continues from whatever resting position is set, in every state.
 *
 * Neutral publishes zeros, which restores the approved appearance
 * exactly. The eyeball, iris, pupil and lower lid anatomy are not
 * transformed; only the existing lid layers move a few units.
 *
 * Changes animate with a frame-rate independent exponential approach on
 * one requestAnimationFrame loop. A new expression only redirects the
 * target, so interrupting a transition is smooth. The loop stops while
 * the page is hidden, resumes on show, and is bypassed entirely under
 * prefers-reduced-motion. It also drives the gaze profile switch.
 */
(function () {
  "use strict";

  // Positive upper/crease values lower the lids; negative raise them.
  // Lower values are positive downwards: negative raises the lower lid.
  var EXPRESSIONS = {
    neutral: { upper: 0, lower: 0, crease: 0 },
    focused: { upper: 14, lower: -4, crease: 8 },
    relaxed: { upper: 6, lower: 4, crease: 3 },
    alert: { upper: -13, lower: 4, crease: -7 },
  };
  var DEFAULT_EXPRESSION = "neutral";
  var TRANSITION_RATE = 9; // per second (exponential approach)
  var SETTLE_THRESHOLD = 0.05; // stage units

  // Cursor spring multiplier per expression. Boundaries are untouched;
  // only alert is a little quicker, everything else keeps the approved
  // tracking feel. Idle/micro-saccade timing lives in idle-gaze.js.
  var RESPONSIVENESS = {
    neutral: 1,
    focused: 1,
    relaxed: 1,
    alert: 1.12,
  };

  function createExpressionController(options) {
    var eye = options.eye;
    var blinker = options.blinker || null;
    var idleGazer = options.idleGazer || null;
    var tracker = options.tracker || null;

    var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    var motionEnabled = !reducedMotion.matches;

    var expression = DEFAULT_EXPRESSION;
    var current = { upper: 0, lower: 0, crease: 0 };
    var target = EXPRESSIONS[DEFAULT_EXPRESSION];
    var frameId = 0;
    var lastFrameTime = 0;
    var lastWritten = { upper: null, lower: null, crease: null };
    var destroyed = false;

    function isExpression(name) {
      return Object.prototype.hasOwnProperty.call(EXPRESSIONS, name);
    }

    function writeOffsets() {
      var upper = current.upper.toFixed(2);
      var lower = current.lower.toFixed(2);
      var crease = current.crease.toFixed(2);
      var changed = false;

      if (upper !== lastWritten.upper) {
        lastWritten.upper = upper;
        eye.style.setProperty("--expression-upper", upper);
        changed = true;
      }
      if (lower !== lastWritten.lower) {
        lastWritten.lower = lower;
        eye.style.setProperty("--expression-lower", lower);
        changed = true;
      }
      if (crease !== lastWritten.crease) {
        lastWritten.crease = crease;
        eye.style.setProperty("--expression-crease", crease);
        changed = true;
      }

      // The lids only need recomposing when a resting offset changed.
      if (changed && blinker && blinker.refresh) blinker.refresh();
    }

    function settled() {
      return (
        Math.abs(target.upper - current.upper) < SETTLE_THRESHOLD &&
        Math.abs(target.lower - current.lower) < SETTLE_THRESHOLD &&
        Math.abs(target.crease - current.crease) < SETTLE_THRESHOLD
      );
    }

    function snapToTarget() {
      current.upper = target.upper;
      current.lower = target.lower;
      current.crease = target.crease;
      writeOffsets();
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

      var factor = 1 - Math.exp(-TRANSITION_RATE * elapsedSeconds);
      current.upper += (target.upper - current.upper) * factor;
      current.lower += (target.lower - current.lower) * factor;
      current.crease += (target.crease - current.crease) * factor;

      if (settled()) {
        snapToTarget();
        return;
      }

      writeOffsets();
      frameId = window.requestAnimationFrame(tick);
    }

    function animate() {
      if (destroyed || !motionEnabled || frameId || document.hidden) return;
      if (settled()) {
        snapToTarget();
        return;
      }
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
        snapToTarget();
      } else {
        animate();
      }
    }

    function applyGaze(name) {
      if (idleGazer && idleGazer.setProfile) idleGazer.setProfile(name);
      if (tracker && tracker.setResponsiveness) {
        tracker.setResponsiveness(RESPONSIVENESS[name]);
      }
    }

    // Set an expression. Unknown names are ignored. A new call redirects
    // the current transition instead of starting a second loop.
    function setExpression(name) {
      if (destroyed || !isExpression(name)) return expression;
      expression = name;
      target = EXPRESSIONS[name];
      applyGaze(name);
      if (!motionEnabled) {
        stopAnimation();
        snapToTarget();
      } else {
        animate();
      }
      return expression;
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    if (typeof reducedMotion.addEventListener === "function") {
      reducedMotion.addEventListener("change", onMotionPreferenceChange);
    }

    writeOffsets();

    return {
      setExpression: setExpression,
      getExpression: function () {
        return expression;
      },
      getExpressions: function () {
        return Object.keys(EXPRESSIONS);
      },
      isAnimating: function () {
        return frameId !== 0;
      },
      destroy: function () {
        destroyed = true;
        stopAnimation();
        document.removeEventListener("visibilitychange", onVisibilityChange);
        if (typeof reducedMotion.removeEventListener === "function") {
          reducedMotion.removeEventListener("change", onMotionPreferenceChange);
        }
        current.upper = 0;
        current.lower = 0;
        current.crease = 0;
        target = EXPRESSIONS[DEFAULT_EXPRESSION];
        eye.style.removeProperty("--expression-upper");
        eye.style.removeProperty("--expression-lower");
        eye.style.removeProperty("--expression-crease");
        lastWritten.upper = lastWritten.lower = lastWritten.crease = null;
        if (blinker && blinker.refresh) blinker.refresh();
        applyGaze(DEFAULT_EXPRESSION);
      },
    };
  }

  window.EyeExpression = { createExpressionController: createExpressionController };
})();
