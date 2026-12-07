(function () {
  "use strict";

  var eye = document.getElementById("eye");
  var iris = document.getElementById("iris");

  if (!eye || !iris || !window.EyeTracking) return;

  window.EyeTracking.createEyeTracker({ eye: eye, iris: iris });
})();
