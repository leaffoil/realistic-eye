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

  function createExpressionController(options) {
    var eye = options.eye;
    var blinker = options.blinker || null;

    var expression = DEFAULT_EXPRESSION;
    var destroyed = false;

    function isExpression(name) {
      return Object.prototype.hasOwnProperty.call(EXPRESSIONS, name);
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
      },
    };
  }

  window.EyeExpression = { createExpressionController: createExpressionController };
})();
