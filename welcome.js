(function () {
  "use strict";
  var api = typeof browser !== "undefined" ? browser : chrome;
  var isFirefox = typeof browser !== "undefined";
  var button = document.getElementById("acknowledge");
  var waitNote = document.getElementById("wait-note");
  var savedMessage = document.getElementById("saved-message");
  var deadline = Date.now() + 10000;
  var timer = null;

  function updateCountdown() {
    var remaining = Math.max(0, deadline - Date.now());
    var seconds = Math.ceil(remaining / 1000);
    if (remaining > 0) {
      button.disabled = true;
      button.textContent = "I understand (" + seconds + ")";
      waitNote.textContent = "The button will unlock after " + seconds + (seconds === 1 ? " second." : " seconds.");
      return;
    }
    clearInterval(timer);
    timer = null;
    button.disabled = false;
    button.textContent = "I understand";
    waitNote.textContent = "Read the notice above, then acknowledge it to continue.";
  }

  function finish() {
    button.disabled = true;
    button.textContent = "Acknowledged";
    waitNote.hidden = true;
    savedMessage.hidden = false;
  }

  function saveAcknowledgement() {
    if (button.disabled || Date.now() < deadline) return;
    if (isFirefox) {
      api.storage.local.set({ calmwebSafetyNoticeAcknowledged: true }).then(finish).catch(function () { button.disabled = false; });
      return;
    }
    api.storage.local.set({ calmwebSafetyNoticeAcknowledged: true }, function () {
      if (api.runtime.lastError) {
        button.disabled = false;
        return;
      }
      finish();
    });
  }

  button.addEventListener("click", saveAcknowledgement);
  updateCountdown();
  timer = setInterval(updateCountdown, 200);
})();
