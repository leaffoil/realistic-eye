/*
 * Eye tracking
 * Moves the iris toward the pointer inside a geometry-based range derived
 * from the eye stage (1000x700 units): the iris diameter is 301 units
 * (35% of the 860-unit globe), its centre rests at (500, 345), and the
 * aperture edges at that height sit at x~150 (inner canthus) and x~872
 * (outer canthus). Position is expressed as a percentage of the iris
 * diameter, so it stays correct at every viewport size.
 */
(function () {
  "use strict";

  // Travel limits as a percentage of the iris diameter. Horizontally the
  // iris edge stops ~14 stage units (a thin sclera sliver) short of the
  // canthus: left travel (500-150-150-14)/301 = 62%, right travel
  // (872-150-14-500)/301 = 69%, taken as 68%. Vertically the pupil is
  // allowed to approach each lid margin (slightly occluded at the
  // extreme, as a real lid overlap), not just the iris edge.
  var MAX_X_LEFT = 62;
  var MAX_X_RIGHT = 68;
  var MAX_Y_UP = 16;
  var MAX_Y_DOWN = 26;
  // Superellipse exponent for the gaze boundary. Above 2, a diagonal
  // glance can reach ~82% of both axis extremes at once instead of being
  // scaled down to ~71% by a plain ellipse.
  var BOUNDARY_POWER = 3.5;
  // Critically damped spring (ratio just above 1): fast initial chase,
  // gentle deceleration into the target, no overshoot or oscillation.
  // Integrated with the real frame dt in <=1/120s substeps, so the
  // motion is frame-rate independent and stable at any refresh rate.
  var SPRING_STIFFNESS = 120;
  var SPRING_DAMPING_RATIO = 1.02;
  var SPRING_DAMPING = 2 * SPRING_DAMPING_RATIO * Math.sqrt(SPRING_STIFFNESS);
  var SETTLE_THRESHOLD = 0.015;
  var SETTLE_VELOCITY = 0.05;

  function createEyeTracker(options) {
    var eye = options.eye;
    var iris = options.iris;
    var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    var enabled = !reducedMotion.matches;
    var bounds = eye.getBoundingClientRect();
    var targetX = 0;
    var targetY = 0;
    var currentX = 0;
    var currentY = 0;
    var velocityX = 0;
    var velocityY = 0;
    var frameId = 0;
    var lastFrameTime = 0;
    // Expression-driven responsiveness. 1 keeps the approved spring;
    // the travel limits below are never scaled.
    var responsiveness = 1;
    var lastWrittenX = null;
    var lastWrittenY = null;

    function measure() {
      bounds = eye.getBoundingClientRect();
    }

    function render() {
      var x = currentX.toFixed(3);
      var y = currentY.toFixed(3);
      if (x !== lastWrittenX) {
        lastWrittenX = x;
        eye.style.setProperty("--look-x", x);
      }
      if (y !== lastWrittenY) {
        lastWrittenY = y;
        eye.style.setProperty("--look-y", y);
      }
    }

    function tick(now) {
      frameId = 0;
      var elapsedSeconds = Math.min(Math.max((now - lastFrameTime) / 1000, 0), 0.05);
      lastFrameTime = now;

      // Critically damped spring integration (semi-implicit Euler in
      // substeps of at most 1/120s): natural acceleration/deceleration.
      var steps = Math.max(1, Math.ceil(elapsedSeconds / (1 / 120)));
      var stepSeconds = elapsedSeconds / steps;
      var stiffness = SPRING_STIFFNESS * responsiveness;
      var damping = 2 * SPRING_DAMPING_RATIO * Math.sqrt(stiffness);
      for (var step = 0; step < steps; step++) {
        velocityX += (stiffness * (targetX - currentX) - damping * velocityX) * stepSeconds;
        currentX += velocityX * stepSeconds;
        velocityY += (stiffness * (targetY - currentY) - damping * velocityY) * stepSeconds;
        currentY += velocityY * stepSeconds;
      }

      var settled =
        Math.abs(targetX - currentX) < SETTLE_THRESHOLD &&
        Math.abs(targetY - currentY) < SETTLE_THRESHOLD &&
        Math.abs(velocityX) < SETTLE_VELOCITY &&
        Math.abs(velocityY) < SETTLE_VELOCITY;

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

    function steer(event) {
      if (!enabled) return;

      // Aim from the centre of the eye opening, which sits a little below the
      // centre of the whole stage.
      var centerX = bounds.left + bounds.width / 2;
      var centerY = bounds.top + bounds.height * 0.53;

      var normalizedX = (event.clientX - centerX) / (bounds.width * 0.34);
      var normalizedY = (event.clientY - centerY) / (bounds.height * 0.32);

      // Clamp the vector to a superellipse boundary so diagonal glances
      // can approach the combined horizontal and vertical extremes
      // without overshooting either axis limit.
      var distance = Math.pow(
        Math.pow(Math.abs(normalizedX), BOUNDARY_POWER) +
          Math.pow(Math.abs(normalizedY), BOUNDARY_POWER),
        1 / BOUNDARY_POWER
      );
      if (distance > 1) {
        normalizedX /= distance;
        normalizedY /= distance;
      }

      targetX = normalizedX * (normalizedX < 0 ? MAX_X_LEFT : MAX_X_RIGHT);
      targetY = normalizedY * (normalizedY < 0 ? MAX_Y_UP : MAX_Y_DOWN);
      animate();
    }

    function lookAtCenter() {
      targetX = 0;
      targetY = 0;
      animate();
    }

    function onPointerMove(event) {
      steer(event);
    }

    function onPointerUp(event) {
      if (event.pointerType === "touch") lookAtCenter();
    }

    function onMotionPreferenceChange() {
      enabled = !reducedMotion.matches;

      if (!enabled) {
        window.cancelAnimationFrame(frameId);
        frameId = 0;
        targetX = 0;
        targetY = 0;
        currentX = 0;
        currentY = 0;
        velocityX = 0;
        velocityY = 0;
        render();
      }
    }

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("blur", lookAtCenter);
    document.documentElement.addEventListener("pointerleave", lookAtCenter);
    window.addEventListener("resize", measure);

    if ("ResizeObserver" in window) {
      new ResizeObserver(measure).observe(eye);
    }

    if (typeof reducedMotion.addEventListener === "function") {
      reducedMotion.addEventListener("change", onMotionPreferenceChange);
    }

    render();

    return {
      // Scale spring responsiveness only; boundaries and targeting are
      // unchanged. Used by the expression controller (alert is slightly
      // quicker, neutral is exactly 1).
      setResponsiveness: function (scale) {
        responsiveness = Math.min(1.5, Math.max(0.5, scale));
        return responsiveness;
      },
      getResponsiveness: function () {
        return responsiveness;
      },
    };
  }

  window.EyeTracking = { createEyeTracker: createEyeTracker };
})();
