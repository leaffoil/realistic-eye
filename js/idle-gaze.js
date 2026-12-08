/*
 * Idle gaze
 * When the cursor has been still for a while, the gaze occasionally
 * drifts to a small random target near the current position (or back
 * toward centre) instead of staying perfectly frozen. Offsets are
 * written to --idle-x/--idle-y on #eye and composed with the cursor
 * gaze (--look-x/--look-y) in CSS, so the corneal reflection follows
 * the total gaze. Any pointer movement immediately cancels the idle
 * target back to zero; cursor tracking always wins.
 */
(function () {
  "use strict";

  var POINTER_IDLE_DELAY_MS = 4000; // cursor still this long before drifting
  var SHIFT_DELAY_MS = [2500, 6000]; // randomised pause between shifts
  var RETURN_CHANCE = 0.35; // share of shifts that head back to centre
  var MAX_IDLE_X = 5; // percent of iris diameter
  var MAX_IDLE_Y = 2.5;
  var EASING_PER_SECOND = 4.5; // gentle drift, frame-rate independent
  var SETTLE_THRESHOLD = 0.02;

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function createIdleGazer(options) {
    var eye = options.eye;
    var idleDelayMs =
      typeof options.idleDelayMs === "number" ? options.idleDelayMs : POINTER_IDLE_DELAY_MS;
    var shiftMin =
      typeof options.minShiftMs === "number" ? options.minShiftMs : SHIFT_DELAY_MS[0];
    var shiftMax =
      typeof options.maxShiftMs === "number" ? options.maxShiftMs : SHIFT_DELAY_MS[1];
    var maxIdleX = typeof options.maxIdleX === "number" ? options.maxIdleX : MAX_IDLE_X;
    var maxIdleY = typeof options.maxIdleY === "number" ? options.maxIdleY : MAX_IDLE_Y;
    var returnChance =
      typeof options.returnChance === "number" ? options.returnChance : RETURN_CHANCE;

    var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    var enabled = !reducedMotion.matches;

    var targetX = 0;
    var targetY = 0;
    var currentX = 0;
    var currentY = 0;
    var frameId = 0;
    var timerId = 0;
    var lastFrameTime = 0;
    var lastPointerAt = performance.now();
    var destroyed = false;

    function render() {
      eye.style.setProperty("--idle-x", currentX.toFixed(3));
      eye.style.setProperty("--idle-y", currentY.toFixed(3));
    }

    function tick(now) {
      frameId = 0;
      var elapsedSeconds = Math.min(Math.max((now - lastFrameTime) / 1000, 0), 0.05);
      lastFrameTime = now;

      var blend = 1 - Math.exp(-EASING_PER_SECOND * elapsedSeconds);
      currentX += (targetX - currentX) * blend;
      currentY += (targetY - currentY) * blend;

      var settled =
        Math.abs(targetX - currentX) < SETTLE_THRESHOLD &&
        Math.abs(targetY - currentY) < SETTLE_THRESHOLD;

      if (settled) {
        currentX = targetX;
        currentY = targetY;
      }

      render();

      if (!settled) {
        frameId = window.requestAnimationFrame(tick);
      }
    }

    function animate() {
      if (!enabled || frameId) return;
      lastFrameTime = performance.now();
      frameId = window.requestAnimationFrame(tick);
    }

    function stopAnimation() {
      if (frameId) {
        window.cancelAnimationFrame(frameId);
        frameId = 0;
      }
    }

    function clearTimer() {
      if (timerId) {
        window.clearTimeout(timerId);
        timerId = 0;
      }
    }

    function pickIdleTarget() {
      if (Math.random() < returnChance) {
        targetX = 0;
        targetY = 0;
        return;
      }
      // Uniform point in an ellipse around the current gaze.
      var radius = Math.sqrt(Math.random());
      var angle = Math.random() * Math.PI * 2;
      targetX = Math.cos(angle) * radius * maxIdleX;
      targetY = Math.sin(angle) * radius * maxIdleY;
    }

    function scheduleShift(delay) {
      clearTimer();
      if (destroyed || !enabled || document.hidden) return;
      timerId = window.setTimeout(function () {
        timerId = 0;
        if (destroyed || !enabled || document.hidden) return;
        var idleFor = performance.now() - lastPointerAt;
        if (idleFor < idleDelayMs) {
          scheduleShift(idleDelayMs - idleFor);
          return;
        }
        pickIdleTarget();
        animate();
        scheduleShift(randomBetween(shiftMin, shiftMax));
      }, delay);
    }

    function onPointerMove() {
      lastPointerAt = performance.now();
      // Cursor wins immediately: drift back to zero offset and restart
      // the stillness countdown.
      targetX = 0;
      targetY = 0;
      animate();
      scheduleShift(idleDelayMs);
    }

    function onVisibilityChange() {
      if (document.hidden) {
        clearTimer();
        stopAnimation();
      } else {
        scheduleShift(randomBetween(shiftMin, shiftMax));
      }
    }

    function onMotionPreferenceChange() {
      enabled = !reducedMotion.matches;
      if (!enabled) {
        clearTimer();
        stopAnimation();
        targetX = 0;
        targetY = 0;
        currentX = 0;
        currentY = 0;
        render();
      } else {
        scheduleShift(idleDelayMs);
      }
    }

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    if (typeof reducedMotion.addEventListener === "function") {
      reducedMotion.addEventListener("change", onMotionPreferenceChange);
    }

    render();
    scheduleShift(idleDelayMs);

    return {
      getIdle: function () {
        return { x: currentX, y: currentY, targetX: targetX, targetY: targetY };
      },
      destroy: function () {
        destroyed = true;
        clearTimer();
        stopAnimation();
        window.removeEventListener("pointermove", onPointerMove);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        if (typeof reducedMotion.removeEventListener === "function") {
          reducedMotion.removeEventListener("change", onMotionPreferenceChange);
        }
        eye.style.removeProperty("--idle-x");
        eye.style.removeProperty("--idle-y");
      },
    };
  }

  window.EyeIdle = { createIdleGazer: createIdleGazer };
})();
