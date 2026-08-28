(function () {
  "use strict";
  var api = typeof browser !== "undefined" ? browser : chrome;
  var isFirefox = typeof browser !== "undefined";

  function getStoredAcknowledgement(callback) {
    if (isFirefox) {
      api.storage.local.get("calmwebSafetyNoticeAcknowledged").then(callback).catch(function () { callback({}); });
      return;
    }
    api.storage.local.get("calmwebSafetyNoticeAcknowledged", callback);
  }

  function setAcknowledgement(value, callback) {
    if (isFirefox) {
      api.storage.local.set({ calmwebSafetyNoticeAcknowledged: value }).then(callback).catch(callback);
      return;
    }
    api.storage.local.set({ calmwebSafetyNoticeAcknowledged: value }, callback);
  }

  function openWelcomePage() {
    var options = { url: api.runtime.getURL("welcome.html") };
    if (isFirefox) {
      api.tabs.create(options).catch(function () {});
      return;
    }
    api.tabs.create(options, function () { void api.runtime.lastError; });
  }

  api.runtime.onInstalled.addListener(function (details) {
    if (!details || details.reason !== "install" && details.reason !== "update") return;
    getStoredAcknowledgement(function (result) {
      var acknowledged = result && result.calmwebSafetyNoticeAcknowledged === true;
      if (details.reason !== "install" && acknowledged) return;
      setAcknowledgement(false, openWelcomePage);
    });
  });
})();
