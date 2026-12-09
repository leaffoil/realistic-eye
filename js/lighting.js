/*
 * Ambient lighting controller
 * Publishes a single --ambient custom property (0 = dark, 1 = bright)
 * on the eye. CSS derives every lighting value from it, so the module
 * owns no colours and never touches gaze or pupil state: ambient
 * appearance and the pupil's simulated light stimulus stay independent.
 * It is a configuration input only — no ambient-light sensor is read.
 *
 * The default (0.55) is the approved artwork's lighting; overlays are
 * neutral there, so the eye looks unchanged until the level is moved.
 */
(function () {
  "use strict";

  var MIN_INTENSITY = 0;
  var MAX_INTENSITY = 1;
  var DEFAULT_INTENSITY = 0.55;

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function createLightingController(options) {
    var eye = options.eye;
    var minIntensity =
      typeof options.minIntensity === "number" ? options.minIntensity : MIN_INTENSITY;
    var maxIntensity =
      typeof options.maxIntensity === "number" ? options.maxIntensity : MAX_INTENSITY;
    var defaultIntensity =
      typeof options.defaultIntensity === "number"
        ? options.defaultIntensity
        : DEFAULT_INTENSITY;

    var destroyed = false;
    var intensity = clamp(defaultIntensity, minIntensity, maxIntensity);

    function render() {
      eye.style.setProperty("--ambient", intensity.toFixed(3));
    }

    render();

    return {
      // Set ambient intensity, 0 (dark) to 1 (bright); clamped.
      setIntensity: function (value) {
        if (destroyed) return intensity;
        intensity = clamp(value, minIntensity, maxIntensity);
        render();
        return intensity;
      },
      getIntensity: function () {
        return intensity;
      },
      getLimits: function () {
        return {
          min: minIntensity,
          max: maxIntensity,
          defaultIntensity: defaultIntensity,
        };
      },
      destroy: function () {
        destroyed = true;
        eye.style.removeProperty("--ambient");
      },
    };
  }

  window.EyeLighting = { createLightingController: createLightingController };
})();
