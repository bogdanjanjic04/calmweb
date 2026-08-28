(function () {
  "use strict";
  var api = typeof browser !== "undefined" ? browser : chrome;
  var isFirefox = typeof browser !== "undefined";
  var settings = mergeSettings();
  var activeUrl = "";
  var activeTabId = null;
  var saveTimer = null;
  var messageFrame = null;
  var systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  var checkerFrame = null;
  var checkerStartedAt = 0;
  var checkerBrightness = 0;
  var checkerDuration = 20000;
  var safetyTimer = null;
  var safetyDeadline = 0;
  var elements = {
    globalSwitch: document.getElementById("global-switch"), hostname: document.getElementById("hostname"), siteSwitch: document.getElementById("site-switch"), themeModes: document.getElementById("theme-modes"), stopAnimations: document.getElementById("stop-animations"), pauseAutoplay: document.getElementById("pause-autoplay"), freezeGifs: document.getElementById("freeze-gifs"), desaturate: document.getElementById("desaturate"), desaturateValue: document.getElementById("desaturate-value"), audioLimiter: document.getElementById("audio-limiter"), audioSliderBlock: document.getElementById("audio-slider-block"), maxVolume: document.getElementById("max-volume"), maxVolumeValue: document.getElementById("max-volume-value"), flashDimming: document.getElementById("flash-dimming"), flashRateLimit: document.getElementById("flash-rate-limit"), flashRateLimitValue: document.getElementById("flash-rate-limit-value"), flashBrightness: document.getElementById("flash-brightness"), flashBrightnessValue: document.getElementById("flash-brightness-value"), pageDimming: document.getElementById("page-dimming"), pageSliderBlock: document.getElementById("page-slider-block"), pageBrightness: document.getElementById("page-brightness"), pageBrightnessValue: document.getElementById("page-brightness-value"), statusText: document.getElementById("status-text"), openChecker: document.getElementById("open-dimming-checker"), checker: document.getElementById("dimming-checker"), checkerWarningView: document.getElementById("checker-warning-view"), checkerSensitivityView: document.getElementById("checker-sensitivity-view"), checkerRunningView: document.getElementById("checker-running-view"), checkerAcknowledge: document.getElementById("checker-acknowledge"), checkerStart: document.getElementById("start-dimming-checker"), checkerCancel: document.getElementById("cancel-dimming-checker"), checkerBack: document.getElementById("checker-back"), checkerSensitivity: document.getElementById("checker-sensitivity"), checkerSensitivityValue: document.getElementById("checker-sensitivity-value"), checkerBrightnessStart: document.getElementById("start-brightness-checker"), checkerStop: document.getElementById("stop-dimming-checker"), checkerMeterFill: document.getElementById("checker-meter-fill"), checkerPercent: document.getElementById("checker-percent"), checkerBrightnessResult: document.getElementById("checker-brightness-result"), safetyNotice: document.getElementById("safety-notice"), safetyAcknowledge: document.getElementById("safety-acknowledge"), safetyCountdownNote: document.getElementById("safety-countdown-note")
  };
  function setSwitch(button, enabled) { button.setAttribute("aria-checked", enabled ? "true" : "false"); }
  function setSlider(input, output, value, formatter) { input.value = String(value); var text = formatter ? formatter(value) : value + "%"; output.value = text; output.textContent = text; }
  function formatFlashRate(value) { return value + (value === 1 ? " flash/s" : " flashes/s"); }
  function setPopupInert(enabled) {
    var children = document.body.children;
    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      if (child === elements.safetyNotice || child.tagName === "SCRIPT") continue;
      if (enabled) {
        child.setAttribute("inert", "");
        child.setAttribute("aria-hidden", "true");
      } else {
        child.removeAttribute("inert");
        child.removeAttribute("aria-hidden");
      }
    }
  }
  function updateSafetyCountdown() {
    var remaining = Math.max(0, safetyDeadline - Date.now());
    var seconds = Math.ceil(remaining / 1000);
    if (remaining > 0) {
      elements.safetyAcknowledge.disabled = true;
      elements.safetyAcknowledge.textContent = "I understand (" + seconds + ")";
      elements.safetyCountdownNote.textContent = "The button will unlock after " + seconds + (seconds === 1 ? " second." : " seconds.");
      return;
    }
    clearInterval(safetyTimer);
    safetyTimer = null;
    elements.safetyAcknowledge.disabled = false;
    elements.safetyAcknowledge.textContent = "I understand";
    elements.safetyCountdownNote.textContent = "Read the notice above, then acknowledge it to continue.";
  }
  function showSafetyNotice() {
    clearInterval(safetyTimer);
    safetyDeadline = Date.now() + 10000;
    elements.safetyNotice.hidden = false;
    document.body.dataset.safety = "pending";
    setPopupInert(true);
    updateSafetyCountdown();
    safetyTimer = setInterval(updateSafetyCountdown, 200);
  }
  function hideSafetyNotice() {
    clearInterval(safetyTimer);
    safetyTimer = null;
    elements.safetyNotice.hidden = true;
    delete document.body.dataset.safety;
    setPopupInert(false);
  }
  function acknowledgeSafetyNotice() {
    if (elements.safetyAcknowledge.disabled || Date.now() < safetyDeadline) return;
    elements.safetyAcknowledge.disabled = true;
    var done = function () { hideSafetyNotice(); elements.globalSwitch.focus(); };
    if (isFirefox) {
      api.storage.local.set({ calmwebSafetyNoticeAcknowledged: true }).then(done).catch(function () { elements.safetyAcknowledge.disabled = false; });
      return;
    }
    api.storage.local.set({ calmwebSafetyNoticeAcknowledged: true }, function () {
      if (api.runtime.lastError) {
        elements.safetyAcknowledge.disabled = false;
        return;
      }
      done();
    });
  }
  function applyPopupTheme() { var dark = settings.themeMode === "dark" || settings.themeMode === "system" && systemTheme.matches; document.documentElement.dataset.theme = dark ? "dark" : "light"; }
  function render() {
    var host = parseHostname(activeUrl); applyPopupTheme(); document.body.dataset.global = settings.globalEnabled ? "on" : "off"; elements.hostname.textContent = host || "Current website"; elements.statusText.textContent = settings.globalEnabled ? "Changes apply immediately." : "Site choices remain saved while CalmWeb is paused.";
    setSwitch(elements.globalSwitch, settings.globalEnabled); setSwitch(elements.siteSwitch, isSitePreferenceEnabled(settings, activeUrl)); setSwitch(elements.stopAnimations, settings.stopAnimations); setSwitch(elements.pauseAutoplay, settings.pauseAutoplay); setSwitch(elements.freezeGifs, settings.freezeGifs); setSwitch(elements.audioLimiter, settings.audioLimiterEnabled); setSwitch(elements.flashDimming, settings.flashDimmingEnabled); setSwitch(elements.pageDimming, settings.pageDimmingEnabled);
    var buttons = elements.themeModes.querySelectorAll("button[data-theme-mode]"); for (var i = 0; i < buttons.length; i++) buttons[i].setAttribute("aria-pressed", buttons[i].dataset.themeMode === settings.themeMode ? "true" : "false");
    setSlider(elements.desaturate, elements.desaturateValue, settings.desaturate); setSlider(elements.maxVolume, elements.maxVolumeValue, settings.maxVolume); setSlider(elements.flashRateLimit, elements.flashRateLimitValue, settings.flashRateLimit, formatFlashRate); setSlider(elements.flashBrightness, elements.flashBrightnessValue, settings.flashBrightness); setSlider(elements.pageBrightness, elements.pageBrightnessValue, settings.pageBrightness);
    elements.audioSliderBlock.dataset.disabled = settings.audioLimiterEnabled ? "false" : "true"; elements.maxVolume.disabled = !settings.audioLimiterEnabled; elements.flashRateLimit.disabled = !settings.flashDimmingEnabled; elements.flashBrightness.disabled = !settings.flashDimmingEnabled; elements.pageSliderBlock.dataset.disabled = settings.pageDimmingEnabled ? "false" : "true"; elements.pageBrightness.disabled = !settings.pageDimmingEnabled;
  }
  function sendMessage(message) { if (activeTabId === null) return; if (isFirefox) { api.tabs.sendMessage(activeTabId, message).catch(function () {}); return; } try { api.tabs.sendMessage(activeTabId, message, function () { void api.runtime.lastError; }); } catch (_) {} }
  function sendToActiveTab() { sendMessage({ type: "calmweb-settings", settings: settings }); }
  function queueActiveTabUpdate() { if (messageFrame !== null) return; messageFrame = requestAnimationFrame(function () { messageFrame = null; sendToActiveTab(); }); }
  function persistNow() { clearTimeout(saveTimer); saveTimer = null; api.storage.local.set({ calmwebSettings: settings }); }
  function persistSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(persistNow, 180); }
  function commit(immediateSave) { render(); sendToActiveTab(); if (immediateSave) persistNow(); else persistSoon(); }
  function toggle(key) { settings = Object.assign({}, settings, { [key]: settings[key] !== true }); commit(true); }
  function bindToggle(element, key) { element.addEventListener("click", function () { toggle(key); }); }
  function bindSlider(input, output, key, lo, hi, formatter) { input.addEventListener("input", function () { var value = clampInt(parseInt(input.value, 10), lo, hi); settings = Object.assign({}, settings, { [key]: value }); var text = formatter ? formatter(value) : value + "%"; output.value = text; output.textContent = text; queueActiveTabUpdate(); persistSoon(); }); input.addEventListener("change", persistNow); }
  function setSetupView(view) { elements.checkerWarningView.hidden = view !== "warning"; elements.checkerSensitivityView.hidden = view !== "sensitivity"; elements.checkerRunningView.hidden = view !== "running"; }
  function savedBrightness(value) { return Math.max(0, Math.min(95, Math.round(value) - 5)); }
  function setCheckerBrightness(value) { var rounded = Math.max(0, Math.min(100, Math.round(value))); var saved = savedBrightness(rounded); checkerBrightness = rounded; elements.checkerMeterFill.style.width = rounded + "%"; elements.checkerPercent.value = rounded + "%"; elements.checkerPercent.textContent = rounded + "%"; elements.checkerBrightnessResult.textContent = saved + "%"; }
  function cancelPageCalibration() { sendMessage({ type: "calmweb-brightness-calibration-cancel" }); }
  function resetChecker() { elements.checker.hidden = true; setSetupView("warning"); elements.checkerAcknowledge.checked = false; elements.checkerStart.disabled = true; setCheckerBrightness(0); elements.openChecker.focus(); }
  function closeChecker() { if (checkerFrame !== null) cancelAnimationFrame(checkerFrame); checkerFrame = null; cancelPageCalibration(); resetChecker(); }
  function finishChecker(save) { if (checkerFrame !== null) cancelAnimationFrame(checkerFrame); checkerFrame = null; cancelPageCalibration(); if (save) { var rate = clampInt(parseInt(elements.checkerSensitivity.value, 10), 1, 5); var brightness = savedBrightness(checkerBrightness); settings = Object.assign({}, settings, { flashRateLimit: rate, flashBrightness: brightness }); commit(true); elements.statusText.textContent = "Flash dimming set to " + formatFlashRate(rate) + " and " + brightness + "% brightness."; } resetChecker(); }
  function checkerTick(now) { var progress = Math.min(1, (now - checkerStartedAt) / checkerDuration); setCheckerBrightness(progress * 100); if (progress >= 1) { finishChecker(true); return; } checkerFrame = requestAnimationFrame(checkerTick); }
  function openChecker() { elements.checker.hidden = false; setSetupView("warning"); elements.checkerAcknowledge.checked = false; elements.checkerStart.disabled = true; elements.checkerSensitivity.value = String(settings.flashRateLimit); var text = formatFlashRate(settings.flashRateLimit); elements.checkerSensitivityValue.textContent = text; elements.checkerSensitivityValue.value = text; setCheckerBrightness(0); elements.checkerAcknowledge.focus(); }
  function showSensitivityStep() { if (!elements.checkerAcknowledge.checked) return; setSetupView("sensitivity"); elements.checkerSensitivity.focus(); }
  function startBrightnessChecker() { setSetupView("running"); checkerStartedAt = performance.now(); setCheckerBrightness(0); sendMessage({ type: "calmweb-brightness-calibration-start", duration: checkerDuration }); elements.checkerStop.focus(); checkerFrame = requestAnimationFrame(checkerTick); }
  bindToggle(elements.globalSwitch, "globalEnabled"); bindToggle(elements.stopAnimations, "stopAnimations"); bindToggle(elements.pauseAutoplay, "pauseAutoplay"); bindToggle(elements.freezeGifs, "freezeGifs"); bindToggle(elements.audioLimiter, "audioLimiterEnabled"); bindToggle(elements.flashDimming, "flashDimmingEnabled"); bindToggle(elements.pageDimming, "pageDimmingEnabled");
  elements.siteSwitch.addEventListener("click", function () { settings = toggleSiteEnabled(settings, activeUrl); commit(true); });
  elements.themeModes.addEventListener("click", function (event) { var button = event.target.closest("button[data-theme-mode]"); if (!button) return; settings = Object.assign({}, settings, { themeMode: validThemeMode(button.dataset.themeMode) }); commit(true); });
  bindSlider(elements.desaturate, elements.desaturateValue, "desaturate", 0, 100); bindSlider(elements.maxVolume, elements.maxVolumeValue, "maxVolume", 5, 100); bindSlider(elements.flashRateLimit, elements.flashRateLimitValue, "flashRateLimit", 1, 5, formatFlashRate); bindSlider(elements.flashBrightness, elements.flashBrightnessValue, "flashBrightness", 0, 100); bindSlider(elements.pageBrightness, elements.pageBrightnessValue, "pageBrightness", 10, 100);
  elements.safetyAcknowledge.addEventListener("click", acknowledgeSafetyNotice);
  elements.openChecker.addEventListener("click", openChecker); elements.checkerAcknowledge.addEventListener("change", function () { elements.checkerStart.disabled = !elements.checkerAcknowledge.checked; }); elements.checkerCancel.addEventListener("click", closeChecker); elements.checkerStart.addEventListener("click", showSensitivityStep); elements.checkerBack.addEventListener("click", function () { setSetupView("warning"); elements.checkerAcknowledge.focus(); }); elements.checkerSensitivity.addEventListener("input", function () { var rate = clampInt(parseInt(elements.checkerSensitivity.value, 10), 1, 5); var text = formatFlashRate(rate); elements.checkerSensitivityValue.textContent = text; elements.checkerSensitivityValue.value = text; }); elements.checkerBrightnessStart.addEventListener("click", startBrightnessChecker); elements.checkerStop.addEventListener("click", function () { finishChecker(true); });
  document.addEventListener("keydown", function (event) { if (event.key !== "Escape" || elements.checker.hidden) return; event.preventDefault(); if (checkerFrame !== null) finishChecker(true); else closeChecker(); });
  if (systemTheme.addEventListener) systemTheme.addEventListener("change", applyPopupTheme); else if (systemTheme.addListener) systemTheme.addListener(applyPopupTheme);
  window.addEventListener("pagehide", function () { cancelPageCalibration(); if (saveTimer !== null) persistNow(); });
  api.storage.onChanged.addListener(function (changes, areaName) { if (areaName === "local" && changes.calmwebSafetyNoticeAcknowledged && changes.calmwebSafetyNoticeAcknowledged.newValue === true) hideSafetyNotice(); });
  Promise.resolve(api.tabs.query({ active: true, currentWindow: true })).then(function (tabs) { var tab = tabs && tabs[0] ? tabs[0] : null; activeUrl = tab && tab.url ? tab.url : ""; activeTabId = tab && Number.isInteger(tab.id) ? tab.id : null; return Promise.resolve(api.storage.local.get(["calmwebSettings", "calmwebSafetyNoticeAcknowledged"])); }).then(function (result) { settings = mergeSettings(result && result.calmwebSettings); render(); if (result && result.calmwebSafetyNoticeAcknowledged === true) hideSafetyNotice(); else showSafetyNotice(); document.body.dataset.ready = "true"; }, function () { render(); showSafetyNotice(); document.body.dataset.ready = "true"; });
})();
