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

    var expression = DEFAULT_EXPRESSION;
    var destroyed = false;

    function isExpression(name) {
      return Object.prototype.hasOwnProperty.call(EXPRESSIONS, name);
    }

    function applyGaze(name) {
      if (idleGazer && idleGazer.setProfile) idleGazer.setProfile(name);
      if (tracker && tracker.setResponsiveness) {
        tracker.setResponsiveness(RESPONSIVENESS[name]);
      }
    }

    function apply(offsets) {
      eye.style.setProperty("--expression-upper", offsets.upper.toFixed(2));
      eye.style.setProperty("--expression-lower", offsets.lower.toFixed(2));
      eye.style.setProperty("--expression-crease", offsets.crease.toFixed(2));
      if (blinker && blinker.refresh) blinker.refresh();
    }

    // Set an expression immediately. Unknown names are ignored.
    function setExpression(name) {
      if (destroyed || !isExpression(name)) return expression;
      expression = name;
      apply(EXPRESSIONS[name]);
      applyGaze(name);
      return expression;
    }

    apply(EXPRESSIONS[DEFAULT_EXPRESSION]);

    return {
      setExpression: setExpression,
      getExpression: function () {
        return expression;
      },
      getExpressions: function () {
        return Object.keys(EXPRESSIONS);
      },
      destroy: function () {
        destroyed = true;
        eye.style.removeProperty("--expression-upper");
        eye.style.removeProperty("--expression-lower");
        eye.style.removeProperty("--expression-crease");
        if (blinker && blinker.refresh) blinker.refresh();
        applyGaze(DEFAULT_EXPRESSION);
      },
    };
  }

  window.EyeExpression = { createExpressionController: createExpressionController };
})();
