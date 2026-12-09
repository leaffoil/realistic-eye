(function () {
  "use strict";

  var eye = document.getElementById("eye");
  var iris = document.getElementById("iris");

  if (!eye) return;

  if (iris && window.EyeTracking) {
    window.eyeTracker = window.EyeTracking.createEyeTracker({ eye: eye, iris: iris });
  }

  if (window.EyeBlink) {
    window.eyeBlink = window.EyeBlink.createBlinker({ eye: eye });
  }

  if (window.EyeIdle) {
    window.idleGaze = window.EyeIdle.createIdleGazer({ eye: eye });
  }

  if (window.EyePupil) {
    window.pupilController = window.EyePupil.createPupilController({ eye: eye });
  }

  if (window.EyeLighting) {
    window.ambientLighting = window.EyeLighting.createLightingController({ eye: eye });
  }

  if (window.EyeExpression) {
    window.expressionController = window.EyeExpression.createExpressionController({
      eye: eye,
      blinker: window.eyeBlink,
      idleGazer: window.idleGaze,
      tracker: window.eyeTracker,
    });
  }
})();
