/*
 * Blinking
 * Periodically closes the existing eyelid layers over the globe and
 * reopens them. The upper lid does most of the travelling (its margin
 * and lash line sweep down 225 stage units), the lower lid rises
 * slightly (32 units), creases follow part-way, and the upper lashes
 * fade as the lid folds them under. Fully closed, the two skin
 * occluders overlap across the aperture, so no iris or sclera shows.
 *
 * Gaze variables (--look-x/--look-y) are never touched: the eye keeps
 * its position through a blink and resumes tracking as it reopens.
 */
(function () {
  "use strict";

  var MIN_INTERVAL_MS = 3000;
  var MAX_INTERVAL_MS = 6000;
  var DOUBLE_BLINK_CHANCE = 0.12;
  var DOUBLE_BLINK_GAP = [180, 340]; // ms between the two blinks
  var CLOSE_MS = 110;
  var HOLD_MS = [50, 110]; // brief closed-eye moment, randomised
  var OPEN_MS = 170;

  // Lid travel in SVG viewBox units (stage is 1000x700). The upper
  // margin rests at y~256 and the lower at y~498; travelling +225/-32
  // overlaps them around y~470, below the aperture centre.
  var UPPER_TRAVEL = 225;
  var LOWER_TRAVEL = -32;
  var CREASE_TRAVEL = 70;
  var LOWER_DETAIL_TRAVEL = -20;
  var LASH_FADE_START = 0.25; // upper lashes fade out past this closure

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function easeInQuad(u) {
    return u * u;
  }

  function easeOutCubic(u) {
    return 1 - Math.pow(1 - u, 3);
  }

  function clamp01(value) {
    return Math.min(1, Math.max(0, value));
  }

  function createBlinker(options) {
    var eye = options.eye;
    var doubleChance =
      typeof options.doubleBlinkChance === "number"
        ? options.doubleBlinkChance
        : DOUBLE_BLINK_CHANCE;
    var minInterval =
      typeof options.minInterval === "number" ? options.minInterval : MIN_INTERVAL_MS;
    var maxInterval =
      typeof options.maxInterval === "number" ? options.maxInterval : MAX_INTERVAL_MS;

    var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    var motionEnabled = !reducedMotion.matches;

    var upperOccluder = eye.querySelector(".occluder--upper");
    var lowerOccluder = eye.querySelector(".occluder--lower");
    var upperDetail = eye.querySelector(".blink-upper");
    var creaseDetail = eye.querySelector(".blink-crease");
    var lashDetail = eye.querySelector(".blink-lashes");
    var lowerDetails = eye.querySelectorAll(".blink-lower, .blink-lower-fold");
    var openingLines = eye.querySelector(".opening-lines");
    var grain = eye.querySelector(".blink-grain");
    var seam = eye.querySelector(".blink-seam");
    var caruncle = eye.querySelector(".caruncle");

    var destroyed = false;
    var animating = false;
    var frameId = 0;
    var timerId = 0;
    var currentProgress = 0;
    // Last values actually written, so repeated frames (the closed hold,
    // or an expression refresh that only moves the lids) skip redundant
    // style/attribute writes.
    var travelP = null;
    var closureP = null;

    function setTravel(element, units) {
      if (!element) return;
      if (units === 0) {
        element.removeAttribute("transform");
      } else {
        element.setAttribute("transform", "translate(0 " + units.toFixed(2) + ")");
      }
    }

    // Resting lid offsets set by the expression controller (stage units).
    // Absent means neutral (0), so the approved appearance is untouched.
    function expressionOffset(property) {
      var value = parseFloat(eye.style.getPropertyValue(property));
      return isNaN(value) ? 0 : value;
    }

    // p: 0 = fully open, 1 = fully closed. Travel depends on the resting
    // expression offsets, so it can be refreshed independently of the
    // closure styling below.
    function applyTravel(p, force) {
      if (!force && p === travelP) return;
      travelP = p;
      var upperOffset = expressionOffset("--expression-upper");
      var lowerOffset = expressionOffset("--expression-lower");
      var creaseOffset = expressionOffset("--expression-crease");

      setTravel(upperOccluder, UPPER_TRAVEL * p + upperOffset);
      setTravel(upperDetail, UPPER_TRAVEL * p + upperOffset);
      setTravel(lashDetail, UPPER_TRAVEL * p + upperOffset);
      setTravel(creaseDetail, CREASE_TRAVEL * p + creaseOffset);
      setTravel(lowerOccluder, LOWER_TRAVEL * p + lowerOffset);
      for (var i = 0; i < lowerDetails.length; i++) {
        setTravel(lowerDetails[i], LOWER_DETAIL_TRAVEL * p + lowerOffset);
      }
    }

    function applyClosure(p) {
      if (p === closureP) return;
      closureP = p;

      // The moving lash line hands over to the drawn seam near full
      // closure, and the panels darken slightly like skin in shadow.
      if (upperDetail) {
        upperDetail.style.opacity =
          p === 0 ? "" : String(1 - clamp01((p - 0.55) / 0.4));
      }
      var shade = p === 0 ? "" : "brightness(" + (1 - 0.16 * p).toFixed(3) + ")";
      if (upperOccluder) upperOccluder.style.filter = shade;
      if (lowerOccluder) lowerOccluder.style.filter = shade;
      if (lashDetail) {
        lashDetail.style.opacity =
          p === 0 ? "" : String(clamp01(1 - (p - LASH_FADE_START) / (1 - LASH_FADE_START)));
      }
      if (creaseDetail) {
        creaseDetail.style.opacity = p === 0 ? "" : String(1 - 0.65 * p);
      }
      if (openingLines) {
        openingLines.style.opacity = p === 0 ? "" : String(1 - p);
      }
      if (grain) {
        grain.style.opacity = p === 0 ? "" : String(0.55 * p);
      }
      if (seam) {
        seam.style.opacity =
          p === 0 ? "0" : String(clamp01((p - 0.5) / 0.45) * 0.9);
      }
      if (caruncle) {
        caruncle.style.opacity = p === 0 ? "" : String(0.62 * (1 - p));
      }
    }

    function applyProgress(p) {
      currentProgress = p;
      applyTravel(p);
      applyClosure(p);
    }

    function stopAnimation() {
      if (frameId) {
        window.cancelAnimationFrame(frameId);
        frameId = 0;
      }
      animating = false;
    }

    function clearTimer() {
      if (timerId) {
        window.clearTimeout(timerId);
        timerId = 0;
      }
    }

    function animateBlink(onDone) {
      animating = true;
      var start = performance.now();
      var holdMs = randomBetween(HOLD_MS[0], HOLD_MS[1]);
      var openStart = CLOSE_MS + holdMs;
      var total = openStart + OPEN_MS;

      function tick(now) {
        frameId = 0;
        var elapsed = now - start;
        var progress;

        if (elapsed < CLOSE_MS) {
          progress = easeInQuad(elapsed / CLOSE_MS);
        } else if (elapsed < openStart) {
          progress = 1;
        } else if (elapsed < total) {
          progress = 1 - easeOutCubic((elapsed - openStart) / OPEN_MS);
        } else {
          applyProgress(0);
          animating = false;
          if (onDone) onDone();
          return;
        }

        applyProgress(progress);
        frameId = window.requestAnimationFrame(tick);
      }

      frameId = window.requestAnimationFrame(tick);
    }

    function schedule(delay) {
      clearTimer();
      if (destroyed || !motionEnabled || document.hidden) return;
      timerId = window.setTimeout(runBlink, delay);
    }

    function scheduleNext() {
      schedule(randomBetween(minInterval, maxInterval));
    }

    function afterBlink() {
      if (destroyed || !motionEnabled) return;
      if (Math.random() < doubleChance) {
        timerId = window.setTimeout(function () {
          timerId = 0;
          if (destroyed || !motionEnabled || document.hidden || animating) {
            scheduleNext();
            return;
          }
          animateBlink(scheduleNext);
        }, randomBetween(DOUBLE_BLINK_GAP[0], DOUBLE_BLINK_GAP[1]));
      } else {
        scheduleNext();
      }
    }

    function runBlink() {
      timerId = 0;
      if (destroyed || !motionEnabled || animating) return;
      if (document.hidden) {
        scheduleNext();
        return;
      }
      animateBlink(afterBlink);
    }

    function onVisibilityChange() {
      if (document.hidden) {
        clearTimer();
        if (animating) {
          stopAnimation();
          applyProgress(0);
        }
      } else {
        applyProgress(0);
        scheduleNext();
      }
    }

    function onMotionPreferenceChange() {
      motionEnabled = !reducedMotion.matches;
      if (!motionEnabled) {
        clearTimer();
        stopAnimation();
        applyProgress(0);
      } else {
        scheduleNext();
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    if (typeof reducedMotion.addEventListener === "function") {
      reducedMotion.addEventListener("change", onMotionPreferenceChange);
    }

    scheduleNext();

    return {
      // Re-apply the current closure after the resting expression offsets
      // changed. Used by the expression controller while it animates.
      refresh: function () {
        applyTravel(currentProgress, true);
      },
      // Blink on demand (also used by the test harness). No-op while a
      // blink is already running, so animations never overlap.
      blinkNow: function () {
        if (destroyed || !motionEnabled || animating) return false;
        clearTimer();
        animateBlink(afterBlink);
        return true;
      },
      // Set the closure amount immediately (0 open, 1 closed). Cancels
      // any running animation and pending schedule.
      setClosedAmount: function (amount) {
        clearTimer();
        stopAnimation();
        currentProgress = clamp01(amount);
        applyTravel(currentProgress, true);
        applyClosure(currentProgress);
      },
      isBlinking: function () {
        return animating;
      },
      destroy: function () {
        destroyed = true;
        clearTimer();
        stopAnimation();
        currentProgress = 0;
        applyTravel(0, true);
        applyClosure(0);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        if (typeof reducedMotion.removeEventListener === "function") {
          reducedMotion.removeEventListener("change", onMotionPreferenceChange);
        }
      },
    };
  }

  window.EyeBlink = { createBlinker: createBlinker };
})();
