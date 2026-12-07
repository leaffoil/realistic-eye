/*
 * Eye tracking
 * Moves the iris toward the pointer inside an elliptical, anatomically
 * restrained range. Position is expressed as a percentage of the iris size,
 * so it stays correct at every viewport size.
 */
(function () {
  "use strict";

  var MAX_X = 30; // percent of iris width
  var MAX_Y = 13; // percent of iris height
  var EASING_PER_SECOND = 9;
  var SETTLE_THRESHOLD = 0.015;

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
    var frameId = 0;
    var lastFrameTime = 0;

    function measure() {
      bounds = eye.getBoundingClientRect();
    }

    function render() {
      eye.style.setProperty("--look-x", currentX.toFixed(3));
      eye.style.setProperty("--look-y", currentY.toFixed(3));
    }

    function tick(now) {
      frameId = 0;
      var elapsedSeconds = Math.min(Math.max((now - lastFrameTime) / 1000, 0), 0.05);
      lastFrameTime = now;

      // Frame-rate independent exponential easing.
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

    function steer(event) {
      if (!enabled) return;

      // Aim from the centre of the eye opening, which sits a little below the
      // centre of the whole stage.
      var centerX = bounds.left + bounds.width / 2;
      var centerY = bounds.top + bounds.height * 0.53;

      var normalizedX = (event.clientX - centerX) / (bounds.width * 0.34);
      var normalizedY = (event.clientY - centerY) / (bounds.height * 0.32);

      // Clamp the vector to an ellipse so diagonal glances never overshoot.
      var distance = Math.hypot(normalizedX, normalizedY);
      if (distance > 1) {
        normalizedX /= distance;
        normalizedY /= distance;
      }

      targetX = normalizedX * MAX_X;
      targetY = normalizedY * MAX_Y;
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
  }

  window.EyeTracking = { createEyeTracker: createEyeTracker };
})();
