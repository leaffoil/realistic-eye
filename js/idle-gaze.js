/*
 * Idle gaze
 * When the cursor has been still for a while, the gaze occasionally
 * drifts to a small random target near the current position (or back
 * toward centre) instead of staying perfectly frozen. Offsets are
 * written to --idle-x/--idle-y on #eye and composed with the cursor
 * gaze (--look-x/--look-y) in CSS, so the corneal reflection follows
 * the total gaze. Any pointer movement immediately cancels the idle
 * target back to zero; cursor tracking always wins.
 *
 * A second, faster layer adds micro-saccades: tiny (~1-2% of the iris
 * diameter) rapid adjustments every ~1-3 seconds, written to
 * --saccade-x/--saccade-y and clamped at render time so the total
 * gaze never leaves the tracking boundary. They share no state with
 * the blink module (pure gaze offsets), so they cannot conflict with
 * blinking.
 */
(function () {
  "use strict";

  var POINTER_IDLE_DELAY_MS = 4000; // cursor still this long before drifting
  var SHIFT_DELAY_MS = [2500, 6000]; // randomised pause between shifts
  var RETURN_CHANCE = 0.35; // share of shifts that head back to centre
  var MAX_IDLE_X = 5; // percent of iris diameter
  var MAX_IDLE_Y = 2.5;
  // Gentle critically damped spring for idle drift (same integrator
  // style as the cursor tracker, tuned slower): soft acceleration
  // into each drift target with a natural settle, no overshoot.
  var DRIFT_STIFFNESS = 26;
  var DRIFT_DAMPING_RATIO = 1.05;
  var DRIFT_DAMPING = 2 * DRIFT_DAMPING_RATIO * Math.sqrt(DRIFT_STIFFNESS);
  var SETTLE_THRESHOLD = 0.02;
  var SETTLE_VELOCITY = 0.02;
  var SACCADE_DELAY_MS = [900, 2600]; // randomised pause between saccades
  var MAX_SACCADE_X = 2; // percent of iris diameter
  var MAX_SACCADE_Y = 1.2;
  var SACCADE_DURATION_MS = [80, 140]; // rapid smoothstep jump
  // Gaze boundary mirrored from eye-tracking.js travel limits, used to
  // clamp the total (cursor + idle + saccade) position at render time.
  var BOUND_X_LEFT = -62;
  var BOUND_X_RIGHT = 68;
  var BOUND_Y_UP = -16;
  var BOUND_Y_DOWN = 26;

  // Expression profiles scale the established idle behaviour. Neutral is
  // exactly 1 everywhere, so the approved behaviour is untouched. Amplitudes
  // never exceed the base limits; the render clamp still enforces the gaze
  // boundary for every profile.
  var PROFILES = {
    neutral: {
      idleDelay: 1,
      shift: 1,
      stiffness: 1,
      damping: 1,
      saccadeDelay: 1,
      saccadeDuration: 1,
      idleAmplitude: 1,
      saccadeAmplitude: 1,
    },
    focused: {
      idleDelay: 1.8,
      shift: 1.7,
      stiffness: 0.85,
      damping: 1,
      saccadeDelay: 1.6,
      saccadeDuration: 1,
      idleAmplitude: 0.8,
      saccadeAmplitude: 0.75,
    },
    relaxed: {
      idleDelay: 1.1,
      shift: 1.3,
      stiffness: 0.5,
      damping: 1.15,
      saccadeDelay: 1.1,
      saccadeDuration: 1.45,
      idleAmplitude: 1,
      saccadeAmplitude: 1,
    },
    alert: {
      idleDelay: 0.75,
      shift: 0.7,
      stiffness: 1.3,
      damping: 1,
      saccadeDelay: 0.6,
      saccadeDuration: 0.8,
      idleAmplitude: 1,
      saccadeAmplitude: 1,
    },
  };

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
    var saccadeMinMs =
      typeof options.minSaccadeMs === "number" ? options.minSaccadeMs : SACCADE_DELAY_MS[0];
    var saccadeMaxMs =
      typeof options.maxSaccadeMs === "number" ? options.maxSaccadeMs : SACCADE_DELAY_MS[1];
    var maxSaccadeX =
      typeof options.maxSaccadeX === "number" ? options.maxSaccadeX : MAX_SACCADE_X;
    var maxSaccadeY =
      typeof options.maxSaccadeY === "number" ? options.maxSaccadeY : MAX_SACCADE_Y;

    var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    var enabled = !reducedMotion.matches;
    var profileName = "neutral";
    var profile = PROFILES.neutral;

    var targetX = 0;
    var targetY = 0;
    var currentX = 0;
    var currentY = 0;
    var velocityX = 0;
    var velocityY = 0;
    var saccadeTargetX = 0;
    var saccadeTargetY = 0;
    var saccadeX = 0;
    var saccadeY = 0;
    var saccadeFromX = 0;
    var saccadeFromY = 0;
    var saccadeStart = 0;
    var saccadeDuration = 0;
    var saccadeActive = false;
    var frameId = 0;
    var timerId = 0;
    var saccadeTimerId = 0;
    var lastFrameTime = 0;
    var lastPointerAt = performance.now();
    var lastWritten = { idleX: null, idleY: null, saccadeX: null, saccadeY: null };
    var destroyed = false;

    function clamp(value, min, max) {
      return Math.min(max, Math.max(min, value));
    }

    function scaledRandom(min, max, scale) {
      return randomBetween(min * scale, max * scale);
    }

    function currentIdleDelay() {
      return idleDelayMs * profile.idleDelay;
    }

    function currentStiffness() {
      return DRIFT_STIFFNESS * profile.stiffness;
    }

    function currentDamping() {
      return 2 * DRIFT_DAMPING_RATIO * profile.damping * Math.sqrt(currentStiffness());
    }

    function render() {
      // Clamp the rendered offsets (idle first, then saccade within
      // the remaining room) so cursor + idle + saccade never leaves
      // the gaze boundary, wherever the cursor currently is. At an
      // extreme gaze this simply leaves no drift room in the outward
      // direction; inward drift still works.
      var lookX = parseFloat(eye.style.getPropertyValue("--look-x")) || 0;
      var lookY = parseFloat(eye.style.getPropertyValue("--look-y")) || 0;
      var effectiveIdleX = clamp(currentX, BOUND_X_LEFT - lookX - saccadeX, BOUND_X_RIGHT - lookX - saccadeX);
      var effectiveIdleY = clamp(currentY, BOUND_Y_UP - lookY - saccadeY, BOUND_Y_DOWN - lookY - saccadeY);
      var effectiveX = clamp(saccadeX, BOUND_X_LEFT - lookX - effectiveIdleX, BOUND_X_RIGHT - lookX - effectiveIdleX);
      var effectiveY = clamp(saccadeY, BOUND_Y_UP - lookY - effectiveIdleY, BOUND_Y_DOWN - lookY - effectiveIdleY);

      // Only write variables that actually changed. While a saccade runs
      // the drift layer is usually still, so this removes two redundant
      // style invalidations per frame.
      var idleXText = effectiveIdleX.toFixed(3);
      var idleYText = effectiveIdleY.toFixed(3);
      var saccadeXText = effectiveX.toFixed(3);
      var saccadeYText = effectiveY.toFixed(3);
      if (idleXText !== lastWritten.idleX) {
        lastWritten.idleX = idleXText;
        eye.style.setProperty("--idle-x", idleXText);
      }
      if (idleYText !== lastWritten.idleY) {
        lastWritten.idleY = idleYText;
        eye.style.setProperty("--idle-y", idleYText);
      }
      if (saccadeXText !== lastWritten.saccadeX) {
        lastWritten.saccadeX = saccadeXText;
        eye.style.setProperty("--saccade-x", saccadeXText);
      }
      if (saccadeYText !== lastWritten.saccadeY) {
        lastWritten.saccadeY = saccadeYText;
        eye.style.setProperty("--saccade-y", saccadeYText);
      }
    }

    // Advance the running saccade (if any). Returns true when done.
    function updateSaccade(now) {
      if (!saccadeActive) return true;
      var u = (now - saccadeStart) / saccadeDuration;
      if (u >= 1) {
        saccadeX = saccadeTargetX;
        saccadeY = saccadeTargetY;
        saccadeActive = false;
        return true;
      }
      var eased = u * u * (3 - 2 * u);
      saccadeX = saccadeFromX + (saccadeTargetX - saccadeFromX) * eased;
      saccadeY = saccadeFromY + (saccadeTargetY - saccadeFromY) * eased;
      return false;
    }

    function tick(now) {
      frameId = 0;
      var elapsedSeconds = Math.min(Math.max((now - lastFrameTime) / 1000, 0), 0.05);
      lastFrameTime = now;

      var steps = Math.max(1, Math.ceil(elapsedSeconds / (1 / 120)));
      var stepSeconds = elapsedSeconds / steps;
      var stiffness = currentStiffness();
      var damping = currentDamping();
      for (var step = 0; step < steps; step++) {
        velocityX += (stiffness * (targetX - currentX) - damping * velocityX) * stepSeconds;
        currentX += velocityX * stepSeconds;
        velocityY += (stiffness * (targetY - currentY) - damping * velocityY) * stepSeconds;
        currentY += velocityY * stepSeconds;
      }

      var saccadeDone = updateSaccade(now);
      var settled =
        Math.abs(targetX - currentX) < SETTLE_THRESHOLD &&
        Math.abs(targetY - currentY) < SETTLE_THRESHOLD &&
        Math.abs(velocityX) < SETTLE_VELOCITY &&
        Math.abs(velocityY) < SETTLE_VELOCITY &&
        saccadeDone;

      if (settled) {
        currentX = targetX;
        currentY = targetY;
        velocityX = 0;
        velocityY = 0;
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

    function clearSaccadeTimer() {
      if (saccadeTimerId) {
        window.clearTimeout(saccadeTimerId);
        saccadeTimerId = 0;
      }
    }

    function pickSaccadeTarget() {
      var radius = Math.sqrt(Math.random());
      var angle = Math.random() * Math.PI * 2;
      saccadeTargetX = Math.cos(angle) * radius * maxSaccadeX * profile.saccadeAmplitude;
      saccadeTargetY = Math.sin(angle) * radius * maxSaccadeY * profile.saccadeAmplitude;
    }

    function scheduleSaccade(delay) {
      clearSaccadeTimer();
      if (destroyed || !enabled || document.hidden) return;
      saccadeTimerId = window.setTimeout(function () {
        saccadeTimerId = 0;
        if (destroyed || !enabled || document.hidden) return;
        saccadeFromX = saccadeX;
        saccadeFromY = saccadeY;
        pickSaccadeTarget();
        saccadeStart = performance.now();
        saccadeDuration =
          randomBetween(SACCADE_DURATION_MS[0], SACCADE_DURATION_MS[1]) *
          profile.saccadeDuration;
        saccadeActive = true;
        animate();
        scheduleSaccade(scaledRandom(saccadeMinMs, saccadeMaxMs, profile.saccadeDelay));
      }, delay);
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
      targetX = Math.cos(angle) * radius * maxIdleX * profile.idleAmplitude;
      targetY = Math.sin(angle) * radius * maxIdleY * profile.idleAmplitude;
    }

    function scheduleShift(delay) {
      clearTimer();
      if (destroyed || !enabled || document.hidden) return;
      timerId = window.setTimeout(function () {
        timerId = 0;
        if (destroyed || !enabled || document.hidden) return;
        var idleFor = performance.now() - lastPointerAt;
        if (idleFor < currentIdleDelay()) {
          scheduleShift(currentIdleDelay() - idleFor);
          return;
        }
        pickIdleTarget();
        animate();
        scheduleShift(scaledRandom(shiftMin, shiftMax, profile.shift));
      }, delay);
    }

    function onPointerMove() {
      lastPointerAt = performance.now();
      // Cursor wins immediately: drift back to zero offset and restart
      // the stillness countdown.
      targetX = 0;
      targetY = 0;
      animate();
      scheduleShift(currentIdleDelay());
    }

    function onVisibilityChange() {
      if (document.hidden) {
        clearTimer();
        clearSaccadeTimer();
        stopAnimation();
      } else {
        scheduleShift(scaledRandom(shiftMin, shiftMax, profile.shift));
        scheduleSaccade(scaledRandom(saccadeMinMs, saccadeMaxMs, profile.saccadeDelay));
      }
    }

    function onMotionPreferenceChange() {
      enabled = !reducedMotion.matches;
      if (!enabled) {
        clearTimer();
        clearSaccadeTimer();
        stopAnimation();
        targetX = 0;
        targetY = 0;
        currentX = 0;
        currentY = 0;
        saccadeTargetX = 0;
        saccadeTargetY = 0;
        saccadeX = 0;
        saccadeY = 0;
        saccadeActive = false;
        velocityX = 0;
        velocityY = 0;
        render();
      } else {
        scheduleShift(currentIdleDelay());
        scheduleSaccade(scaledRandom(saccadeMinMs, saccadeMaxMs, profile.saccadeDelay));
      }
    }

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    if (typeof reducedMotion.addEventListener === "function") {
      reducedMotion.addEventListener("change", onMotionPreferenceChange);
    }

    render();
    scheduleShift(currentIdleDelay());
    scheduleSaccade(scaledRandom(saccadeMinMs, saccadeMaxMs, profile.saccadeDelay));

    return {
      // Switch the expression profile. Neutral restores the approved
      // timings exactly; amplitudes are rescaled in place without ever
      // exceeding the base limits.
      setProfile: function (name) {
        if (destroyed || !PROFILES[name] || name === profileName) return profileName;
        profileName = name;
        profile = PROFILES[name];
        if (!enabled || document.hidden) return profileName;
        clearTimer();
        clearSaccadeTimer();
        var idleFor = performance.now() - lastPointerAt;
        scheduleShift(Math.max(0, currentIdleDelay() - idleFor));
        scheduleSaccade(scaledRandom(saccadeMinMs, saccadeMaxMs, profile.saccadeDelay));
        return profileName;
      },
      getProfile: function () {
        return {
          name: profileName,
          idleDelay: currentIdleDelay(),
          shift: [shiftMin * profile.shift, shiftMax * profile.shift],
          stiffness: currentStiffness(),
          saccadeDelay: [saccadeMinMs * profile.saccadeDelay, saccadeMaxMs * profile.saccadeDelay],
          saccadeDuration: [
            SACCADE_DURATION_MS[0] * profile.saccadeDuration,
            SACCADE_DURATION_MS[1] * profile.saccadeDuration,
          ],
          idleAmplitude: [maxIdleX * profile.idleAmplitude, maxIdleY * profile.idleAmplitude],
          saccadeAmplitude: [maxSaccadeX * profile.saccadeAmplitude, maxSaccadeY * profile.saccadeAmplitude],
        };
      },
      getIdle: function () {
        return {
          x: currentX,
          y: currentY,
          targetX: targetX,
          targetY: targetY,
          saccadeX: saccadeX,
          saccadeY: saccadeY,
          saccadeTargetX: saccadeTargetX,
          saccadeTargetY: saccadeTargetY,
        };
      },
      destroy: function () {
        destroyed = true;
        clearTimer();
        clearSaccadeTimer();
        stopAnimation();
        window.removeEventListener("pointermove", onPointerMove);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        if (typeof reducedMotion.removeEventListener === "function") {
          reducedMotion.removeEventListener("change", onMotionPreferenceChange);
        }
        eye.style.removeProperty("--idle-x");
        eye.style.removeProperty("--idle-y");
        eye.style.removeProperty("--saccade-x");
        eye.style.removeProperty("--saccade-y");
        lastWritten.idleX = lastWritten.idleY = null;
        lastWritten.saccadeX = lastWritten.saccadeY = null;
      },
    };
  }

  window.EyeIdle = { createIdleGazer: createIdleGazer };
})();
