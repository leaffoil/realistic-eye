/*
 * Pupil size controller
 * Owns the pupil diameter as a percentage of the iris diameter and
 * publishes it as the --pupil-size custom property, which sizes both
 * .pupil and .pupil-ruff in CSS. The pupil stays a centred circle
 * (existing translate(-50%,-50%) + aspect-ratio) and sizing is fully
 * independent of gaze: --look-*, --idle-* and --saccade-* are never
 * touched here, and the corneal reflections are positioned in globe
 * coordinates, so they are unaffected by pupil size.
 */
(function () {
  "use strict";

  var MIN_SIZE = 20; // percent of iris diameter
  var MAX_SIZE = 50;
  var DEFAULT_SIZE = 33; // matches the established artwork

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function createPupilController(options) {
    var eye = options.eye;
    var minSize = typeof options.minSize === "number" ? options.minSize : MIN_SIZE;
    var maxSize = typeof options.maxSize === "number" ? options.maxSize : MAX_SIZE;
    var defaultSize =
      typeof options.defaultSize === "number" ? options.defaultSize : DEFAULT_SIZE;

    var destroyed = false;
    var size = clamp(defaultSize, minSize, maxSize);

    function render() {
      eye.style.setProperty("--pupil-size", size.toFixed(3));
    }

    render();

    return {
      // Set the pupil diameter immediately (percent of iris diameter,
      // clamped to the configured limits).
      setSize: function (percent) {
        if (destroyed) return size;
        size = clamp(percent, minSize, maxSize);
        render();
        return size;
      },
      getSize: function () {
        return size;
      },
      getLimits: function () {
        return { min: minSize, max: maxSize, defaultSize: defaultSize };
      },
      destroy: function () {
        destroyed = true;
        eye.style.removeProperty("--pupil-size");
      },
    };
  }

  window.EyePupil = { createPupilController: createPupilController };
})();
