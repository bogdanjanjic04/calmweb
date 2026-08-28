(function () {
  "use strict";

  var api = typeof browser !== "undefined" ? browser : chrome;
  var settings = mergeSettings();
  var settingsKey = "";
  var receivedLiveSettings = false;
  var style = null;
  var dimOverlay = null;
  var dimOpacity = 0;
  var pageDark = false;
  var themeTimer = null;
  var lastThemeCheck = 0;
  var mediaListenersActive = false;
  var gifLoadListenerActive = false;
  var contentObserver = null;
  var themeObserver = null;
  var pendingRoots = new Set();
  var idleHandle = null;
  var gifObserver = null;
  var gifSeen = new WeakSet();
  var frozenGifs = new WeakSet();
  var flashObserver = null;
  var flashCandidates = new Set();
  var visibleFlashCandidates = new Set();
  var flashTimer = null;
  var flashEvents = [];
  var pendingFlashDirection = 0;
  var pendingFlashTime = 0;
  var previousBrightness = null;
  var flashActiveUntil = 0;
  var previewBrightness = null;
  var calibrationAnimation = null;
  var calibrationFallbackTimer = null;
  var calibrationActive = false;
  var sampleCanvas = document.createElement("canvas");
  var sampleContext = null;
  var sampleTainted = false;
  var blockedFlashCandidates = new WeakMap();
  var lastAudioState = "";
  var previousFeatureState = {
    enabled: false,
    pauseAutoplay: false,
    audioLimiter: false,
    freezeGifs: false,
    flashDimming: false
  };

  function parseColour(value) {
    var match = String(value || "").match(/rgba?\(([^)]+)\)/i);
    if (!match) return null;
    var values = match[1].match(/[\d.]+/g);
    if (!values || values.length < 3) return null;
    var r = Number(values[0]);
    var g = Number(values[1]);
    var b = Number(values[2]);
    var a = values.length > 3 ? Number(values[3]) : 1;
    if (![r, g, b, a].every(Number.isFinite)) return null;
    return { r: r, g: g, b: b, a: a };
  }

  function channel(value) {
    var n = value / 255;
    return n <= 0.04045 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  }

  function luminance(colour) {
    return 0.2126 * channel(colour.r) + 0.7152 * channel(colour.g) + 0.0722 * channel(colour.b);
  }

  function backgroundAt(element, depth) {
    var current = element;
    var limit = depth || 5;
    for (var i = 0; current && i < limit; i++, current = current.parentElement) {
      var computed = getComputedStyle(current);
      var colour = parseColour(computed.backgroundColor);
      if (colour && colour.a > 0.6) return luminance(colour);
    }
    return null;
  }

  function detectPageDark() {
    var root = document.documentElement;
    var body = document.body;
    var candidates = body ? [body, root] : [root];

    for (var i = 0; i < candidates.length; i++) {
      var computed = getComputedStyle(candidates[i]);
      var background = parseColour(computed.backgroundColor);
      if (background && background.a > 0.6) return luminance(background) < 0.38;
      var scheme = String(computed.colorScheme || "").toLowerCase();
      if (scheme.indexOf("dark") !== -1 && scheme.indexOf("light") === -1) return true;
    }

    var text = parseColour(getComputedStyle(body || root).color);
    return text ? luminance(text) > 0.62 : false;
  }

  function ensureStyle() {
    if (style && style.isConnected) return style;
    style = document.createElement("style");
    style.id = "calmweb-override-style";
    document.documentElement.appendChild(style);
    return style;
  }

  function setStyleText(css) {
    var target = ensureStyle();
    if (target.textContent !== css) target.textContent = css;
  }

  function currentAppearance() {
    var target = resolveThemeMode(settings);
    if (!target) return { target: null, invert: false };
    return { target: target, invert: (target === "dark") !== pageDark };
  }

  function refreshTheme() {
    themeTimer = null;
    lastThemeCheck = Date.now();
    if (!isEnabledForSite(settings, location.href)) return;
    if (settings.themeMode === "system") {
      setStyleText(buildOverrideCSS(settings, currentAppearance()));
      return;
    }
    var disabled = style ? style.disabled : false;
    if (style) style.disabled = true;
    pageDark = detectPageDark();
    if (style) style.disabled = disabled;
    setStyleText(buildOverrideCSS(settings, currentAppearance()));
  }

  function scheduleThemeRefresh(immediate) {
    clearTimeout(themeTimer);
    var elapsed = Date.now() - lastThemeCheck;
    var delay = immediate ? 0 : Math.max(80, 450 - elapsed);
    themeTimer = setTimeout(refreshTheme, delay);
  }

  function observeThemeRoots() {
    if (!themeObserver) {
      themeObserver = new MutationObserver(function () {
        scheduleThemeRefresh(false);
      });
    }
    themeObserver.disconnect();
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme", "data-color-mode", "data-darkreader-mode"]
    });
    if (document.body) {
      themeObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ["class", "style", "data-theme", "data-color-mode"]
      });
    }
  }

  function updateThemeObserver() {
    if (!isEnabledForSite(settings, location.href) || settings.themeMode === "system") {
      if (themeObserver) themeObserver.disconnect();
      return;
    }
    observeThemeRoots();
  }

  function ensureDimOverlay() {
    if (dimOverlay && dimOverlay.isConnected) return dimOverlay;
    dimOverlay = document.createElement("div");
    dimOverlay.id = "calmweb-dim-overlay";
    dimOverlay.setAttribute("aria-hidden", "true");
    dimOverlay.style.cssText = "position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important;background:#000!important;opacity:0!important;will-change:opacity!important;contain:strict!important;transform:translateZ(0)!important;";
    document.documentElement.appendChild(dimOverlay);
    return dimOverlay;
  }

  function effectiveBrightness() {
    var target = 100;
    if (isEnabledForSite(settings, location.href)) {
      target = settings.pageDimmingEnabled ? settings.pageBrightness : 100;
      if (Date.now() < flashActiveUntil) target = Math.min(target, settings.flashBrightness);
    }
    if (previewBrightness !== null) target = Math.min(target, previewBrightness);
    return target;
  }

  function updateDimOverlay() {
    if (calibrationActive) return;
    var opacity = Math.max(0, Math.min(1, 1 - effectiveBrightness() / 100));
    if (opacity === 0 && !dimOverlay) return;
    var overlay = ensureDimOverlay();
    overlay.style.transition = opacity > dimOpacity ? "opacity 70ms linear" : "opacity 650ms ease-out";
    overlay.style.opacity = String(opacity);
    dimOpacity = opacity;
  }

  function removeDimOverlay() {
    if (dimOverlay && dimOverlay.parentNode) dimOverlay.parentNode.removeChild(dimOverlay);
    dimOverlay = null;
    dimOpacity = 0;
  }

  function cancelCalibrationAnimation() {
    if (calibrationAnimation) {
      try { calibrationAnimation.cancel(); } catch (_) {}
    }
    calibrationAnimation = null;
    if (calibrationFallbackTimer !== null) clearTimeout(calibrationFallbackTimer);
    calibrationFallbackTimer = null;
  }

  function clearDimmingPreview() {
    cancelCalibrationAnimation();
    calibrationActive = false;
    previewBrightness = null;
    if (dimOverlay) dimOverlay.style.transition = "none";
    updateDimOverlay();
  }

  function startBrightnessCalibration(duration) {
    var milliseconds = Math.max(5000, Math.min(60000, Number(duration) || 20000));
    cancelCalibrationAnimation();
    calibrationActive = true;
    previewBrightness = null;
    var overlay = ensureDimOverlay();
    overlay.style.transition = "none";
    overlay.style.opacity = "1";
    dimOpacity = 1;
    void overlay.offsetWidth;
    if (typeof overlay.animate === "function") {
      calibrationAnimation = overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: milliseconds, easing: "linear", fill: "forwards" });
      calibrationAnimation.onfinish = function () {
        calibrationAnimation = null;
        calibrationActive = false;
        previewBrightness = 100;
        overlay.style.transition = "none";
        overlay.style.opacity = "0";
        dimOpacity = 0;
        updateDimOverlay();
      };
      return;
    }
    requestAnimationFrame(function () { overlay.style.transition = "opacity " + milliseconds + "ms linear"; overlay.style.opacity = "0"; });
    calibrationFallbackTimer = setTimeout(function () {
      calibrationFallbackTimer = null;
      calibrationActive = false;
      previewBrightness = 100;
      overlay.style.transition = "none";
      overlay.style.opacity = "0";
      dimOpacity = 0;
      updateDimOverlay();
    }, milliseconds + 80);
  }

  function stopBrightnessCalibration(value) {
    cancelCalibrationAnimation();
    calibrationActive = false;
    previewBrightness = Math.max(0, Math.min(100, Number(value) || 0));
    var overlay = ensureDimOverlay();
    overlay.style.transition = "none";
    dimOpacity = Math.max(0, Math.min(1, 1 - previewBrightness / 100));
    overlay.style.opacity = String(dimOpacity);
  }

  function sendAudioSettings() {
    var root = document.documentElement;
    if (!root) return;
    var enabled = isEnabledForSite(settings, location.href) && settings.audioLimiterEnabled;
    var state = (enabled ? "1" : "0") + ":" + settings.maxVolume;
    if (state === lastAudioState) return;
    lastAudioState = state;
    root.setAttribute("data-calmweb-audio-enabled", enabled ? "1" : "0");
    root.setAttribute("data-calmweb-audio-maximum", String(settings.maxVolume / 100));
    document.dispatchEvent(new Event("calmweb-audio-update"));
  }

  function capMediaVolume(media) {
    if (!isEnabledForSite(settings, location.href) || !settings.audioLimiterEnabled) return;
    var maximum = settings.maxVolume / 100;
    try {
      if (media.volume > maximum) media.volume = maximum;
    } catch (_) {}
  }

  function pauseMedia(media) {
    if (!isEnabledForSite(settings, location.href) || !settings.pauseAutoplay) return;
    if (shouldPauseMedia({
      tagName: media.tagName,
      hasAutoplay: media.autoplay === true || media.hasAttribute("autoplay"),
      paused: media.paused
    })) {
      try {
        media.pause();
      } catch (_) {}
    }
  }

  function handleMediaPlay(event) {
    var media = event.target;
    if (!media || (media.tagName !== "VIDEO" && media.tagName !== "AUDIO")) return;
    capMediaVolume(media);
    pauseMedia(media);
    if (media.tagName === "VIDEO" && settings.flashDimmingEnabled) registerFlashCandidate(media);
  }

  function handleVolumeChange(event) {
    var media = event.target;
    if (!media || (media.tagName !== "VIDEO" && media.tagName !== "AUDIO")) return;
    capMediaVolume(media);
  }

  function updateMediaListeners() {
    var needed = isEnabledForSite(settings, location.href) && (settings.pauseAutoplay || settings.audioLimiterEnabled);
    if (needed === mediaListenersActive) return;
    mediaListenersActive = needed;
    if (needed) {
      document.addEventListener("play", handleMediaPlay, true);
      document.addEventListener("volumechange", handleVolumeChange, true);
    } else {
      document.removeEventListener("play", handleMediaPlay, true);
      document.removeEventListener("volumechange", handleVolumeChange, true);
    }
  }


  function handleImageLoad(event) {
    var image = event.target;
    if (image && image.tagName === "IMG") registerGif(image);
  }

  function updateGifLoadListener() {
    var needed = isEnabledForSite(settings, location.href) && settings.freezeGifs;
    if (needed === gifLoadListenerActive) return;
    gifLoadListenerActive = needed;
    if (needed) document.addEventListener("load", handleImageLoad, true);
    else document.removeEventListener("load", handleImageLoad, true);
  }

  function scanMedia(root) {
    var media = [];
    if (root && root.matches && root.matches("video, audio")) media.push(root);
    if (root && root.querySelectorAll) {
      var found = root.querySelectorAll("video, audio");
      for (var i = 0; i < found.length; i++) media.push(found[i]);
    }
    for (var j = 0; j < media.length; j++) {
      capMediaVolume(media[j]);
      pauseMedia(media[j]);
    }
  }

  function isGif(image) {
    var source = image.currentSrc || image.src || "";
    return /\.gif(?:$|[?#])/i.test(source);
  }

  function freezeGif(image) {
    if (!settings.freezeGifs || !isEnabledForSite(settings, location.href) || frozenGifs.has(image) || !image.isConnected) return;
    if (!image.complete || !image.naturalWidth || !image.naturalHeight) {
      image.addEventListener("load", function () {
        freezeGif(image);
      }, { once: true });
      return;
    }

    var rect = image.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;

    try {
      var scale = Math.min(2, window.devicePixelRatio || 1);
      var width = Math.max(1, Math.round(rect.width * scale));
      var height = Math.max(1, Math.round(rect.height * scale));
      var area = width * height;
      if (area > 2000000) {
        var reduction = Math.sqrt(2000000 / area);
        width = Math.max(1, Math.round(width * reduction));
        height = Math.max(1, Math.round(height * reduction));
      }

      var canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(image, 0, 0, width, height);
      canvas.style.cssText = image.style.cssText;
      canvas.style.width = rect.width + "px";
      canvas.style.height = rect.height + "px";
      canvas.className = image.className;
      canvas.title = image.title || "";
      canvas.setAttribute("data-calmweb-frozen-gif", "");
      if (image.alt) {
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", image.alt);
      }
      frozenGifs.add(image);
      if (image.parentNode) image.parentNode.replaceChild(canvas, image);
    } catch (_) {}
  }

  function ensureGifObserver() {
    if (gifObserver || typeof IntersectionObserver === "undefined") return;
    gifObserver = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (!entries[i].isIntersecting) continue;
        gifObserver.unobserve(entries[i].target);
        freezeGif(entries[i].target);
      }
    }, { rootMargin: "120px" });
  }

  function registerGif(image) {
    if (!image || gifSeen.has(image) || !isGif(image)) return;
    gifSeen.add(image);
    ensureGifObserver();
    if (gifObserver) gifObserver.observe(image);
    else freezeGif(image);
  }

  function registerFlashCandidate(element) {
    if (!element || flashCandidates.has(element)) return;
    flashCandidates.add(element);
    if (flashObserver) flashObserver.observe(element);
    else visibleFlashCandidates.add(element);
  }

  function ensureFlashObserver() {
    if (flashObserver || typeof IntersectionObserver === "undefined") return;
    flashObserver = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        var element = entries[i].target;
        if (entries[i].isIntersecting && entries[i].intersectionRatio > 0) visibleFlashCandidates.add(element);
        else visibleFlashCandidates.delete(element);
      }
    }, { threshold: 0.01 });
  }

  function processRoot(root) {
    if (!root || !root.querySelectorAll) return;

    if (settings.freezeGifs) {
      if (root.matches && root.matches("img") && isGif(root)) registerGif(root);
      var gifs = root.querySelectorAll('img[src*=".gif" i], img[srcset*=".gif" i]');
      for (var i = 0; i < gifs.length; i++) registerGif(gifs[i]);
    }

    if (settings.flashDimmingEnabled) {
      ensureFlashObserver();
      if (root.matches && root.matches("video, canvas")) registerFlashCandidate(root);
      var visuals = root.querySelectorAll("video, canvas");
      for (var j = 0; j < visuals.length; j++) registerFlashCandidate(visuals[j]);
    }
  }

  function requestIdleWork(callback) {
    if (typeof requestIdleCallback === "function") return requestIdleCallback(callback, { timeout: 300 });
    return setTimeout(function () {
      callback({ didTimeout: true, timeRemaining: function () { return 8; } });
    }, 60);
  }

  function cancelIdleWork(handle) {
    if (typeof cancelIdleCallback === "function") cancelIdleCallback(handle);
    else clearTimeout(handle);
  }

  function runPendingRoots(deadline) {
    idleHandle = null;
    var roots = Array.from(pendingRoots);
    var processed = 0;
    for (var i = 0; i < roots.length; i++) {
      if (processed >= 16 && !deadline.didTimeout && deadline.timeRemaining() < 2) break;
      pendingRoots.delete(roots[i]);
      processRoot(roots[i]);
      processed++;
    }
    if (pendingRoots.size) idleHandle = requestIdleWork(runPendingRoots);
  }

  function queueRoot(root) {
    if (!root || root.nodeType !== 1 && root.nodeType !== 9) return;
    pendingRoots.add(root);
    if (idleHandle === null) idleHandle = requestIdleWork(runPendingRoots);
  }

  function updateContentObserver() {
    var needed = isEnabledForSite(settings, location.href) && settings.flashDimmingEnabled;
    if (!contentObserver) {
      contentObserver = new MutationObserver(function (mutations) {
        for (var i = 0; i < mutations.length; i++) {
          var nodes = mutations[i].addedNodes;
          for (var j = 0; j < nodes.length; j++) {
            if (nodes[j].nodeType === 1 && nodes[j] !== dimOverlay && nodes[j] !== style) queueRoot(nodes[j]);
          }
        }
      });
    }
    contentObserver.disconnect();
    if (needed) contentObserver.observe(document.documentElement, { childList: true, subtree: true });
    else {
      pendingRoots.clear();
      if (idleHandle !== null) {
        cancelIdleWork(idleHandle);
        idleHandle = null;
      }
    }
  }

  function selectFlashCandidate() {
    var chosen = null;
    var chosenArea = 0;
    var checked = 0;

    visibleFlashCandidates.forEach(function (element) {
      if (checked >= 24) return;
      checked++;
      if (!element.isConnected) {
        visibleFlashCandidates.delete(element);
        flashCandidates.delete(element);
        return;
      }
      if (element.tagName === "VIDEO" && (element.paused || element.readyState < 2)) return;
      var blockedUntil = blockedFlashCandidates.get(element) || 0;
      if (blockedUntil > Date.now()) return;
      var rect = element.getBoundingClientRect();
      var area = Math.max(0, rect.width) * Math.max(0, rect.height);
      if (area > chosenArea) {
        chosen = element;
        chosenArea = area;
      }
    });

    return chosen;
  }

  function sampleMediaBrightness(media) {
    try {
      if (sampleTainted || !sampleContext) {
        sampleCanvas.width = 6;
        sampleCanvas.height = 6;
        sampleContext = sampleCanvas.getContext("2d", { willReadFrequently: true });
        sampleTainted = false;
      }
      sampleContext.clearRect(0, 0, 6, 6);
      sampleContext.drawImage(media, 0, 0, 6, 6);
      var data = sampleContext.getImageData(0, 0, 6, 6).data;
      var total = 0;
      for (var i = 0; i < data.length; i += 4) {
        total += luminance({ r: data[i], g: data[i + 1], b: data[i + 2] });
      }
      return total / (data.length / 4);
    } catch (_) {
      sampleTainted = true;
      blockedFlashCandidates.set(media, Date.now() + 10000);
      return null;
    }
  }

  function samplePageBrightness() {
    var candidate = selectFlashCandidate();
    if (candidate) {
      var mediaValue = sampleMediaBrightness(candidate);
      if (mediaValue !== null) return { value: mediaValue, media: true };
    }

    var element = document.elementFromPoint(Math.floor(window.innerWidth / 2), Math.floor(window.innerHeight / 2));
    var background = backgroundAt(element, 4);
    if (background === null) background = pageDark ? 0.12 : 0.88;
    return { value: background, media: false };
  }

  function recordFlash(brightness, now) {
    if (previousBrightness !== null) {
      var delta = Math.abs(brightness - previousBrightness);
      if (delta >= 0.34 && Math.max(brightness, previousBrightness) >= 0.62) {
        var direction = brightness > previousBrightness ? 1 : -1;
        if (pendingFlashDirection === 0) {
          pendingFlashDirection = direction;
          pendingFlashTime = now;
        } else if (direction !== pendingFlashDirection && now - pendingFlashTime <= 600) {
          flashEvents.push(now);
          pendingFlashDirection = 0;
          pendingFlashTime = 0;
        } else {
          pendingFlashDirection = direction;
          pendingFlashTime = now;
        }
      }
    }

    previousBrightness = brightness;
    flashEvents = flashEvents.filter(function (time) {
      return now - time <= 1000;
    });

    if (flashEvents.length >= settings.flashRateLimit) {
      flashActiveUntil = now + 2600;
      updateDimOverlay();
    } else if (flashActiveUntil && now >= flashActiveUntil) {
      flashActiveUntil = 0;
      updateDimOverlay();
    }
  }

  function flashTick() {
    flashTimer = null;
    if (!isEnabledForSite(settings, location.href) || !settings.flashDimmingEnabled) return;
    if (document.hidden) {
      flashTimer = setTimeout(flashTick, 600);
      return;
    }

    var started = performance.now();
    var sample = samplePageBrightness();
    recordFlash(sample.value, Date.now());
    var duration = performance.now() - started;
    var delay = sample.media ? 100 : 250;
    if (duration > 8) delay = 400;
    if (duration > 18) delay = 900;
    flashTimer = setTimeout(flashTick, delay);
  }

  function stopFlashDetection() {
    if (flashTimer !== null) clearTimeout(flashTimer);
    flashTimer = null;
    flashEvents = [];
    pendingFlashDirection = 0;
    pendingFlashTime = 0;
    previousBrightness = null;
    flashActiveUntil = 0;
    visibleFlashCandidates.clear();
    flashCandidates.clear();
    if (flashObserver) flashObserver.disconnect();
    flashObserver = null;
    sampleTainted = false;
  }

  function updateFlashDetection() {
    var needed = isEnabledForSite(settings, location.href) && settings.flashDimmingEnabled;
    if (!needed) {
      stopFlashDetection();
      updateDimOverlay();
      return;
    }
    ensureFlashObserver();
    if (flashTimer === null) flashTimer = setTimeout(flashTick, 120);
  }

  function refreshFeatures(forceScan) {
    var enabled = isEnabledForSite(settings, location.href);
    var nextState = {
      enabled: enabled,
      pauseAutoplay: enabled && settings.pauseAutoplay,
      audioLimiter: enabled && settings.audioLimiterEnabled,
      freezeGifs: enabled && settings.freezeGifs,
      flashDimming: enabled && settings.flashDimmingEnabled
    };

    updateMediaListeners();
    updateGifLoadListener();
    updateContentObserver();
    updateFlashDetection();
    sendAudioSettings();
    updateDimOverlay();

    if (forceScan || nextState.pauseAutoplay && !previousFeatureState.pauseAutoplay || nextState.audioLimiter && !previousFeatureState.audioLimiter) {
      requestIdleWork(function () {
        if (isEnabledForSite(settings, location.href)) scanMedia(document);
      });
    }

    if (forceScan || nextState.freezeGifs && !previousFeatureState.freezeGifs || nextState.flashDimming && !previousFeatureState.flashDimming) queueRoot(document);

    if (!nextState.freezeGifs && previousFeatureState.freezeGifs) {
      if (gifObserver) gifObserver.disconnect();
      gifObserver = null;
      gifSeen = new WeakSet();
    }

    if (!enabled) {
      frozenGifs = new WeakSet();
      if (previewBrightness === null && !calibrationActive) removeDimOverlay();
      else updateDimOverlay();
    }

    previousFeatureState = nextState;
  }

  function applySettings(raw, force) {
    var next = mergeSettings(raw);
    var nextKey = JSON.stringify(next);
    if (!force && nextKey === settingsKey) return;
    var oldThemeMode = settings.themeMode;
    var oldEnabled = isEnabledForSite(settings, location.href);
    settings = next;
    settingsKey = nextKey;
    var enabled = isEnabledForSite(settings, location.href);

    if (!enabled) setStyleText("");
    else if (force || !oldEnabled || oldThemeMode !== settings.themeMode) scheduleThemeRefresh(true);
    else setStyleText(buildOverrideCSS(settings, currentAppearance()));

    updateThemeObserver();
    refreshFeatures(force || enabled !== oldEnabled);
  }

  function ready() {
    updateThemeObserver();
    if (isEnabledForSite(settings, location.href)) {
      scheduleThemeRefresh(true);
      queueRoot(document);
    }
  }

  api.runtime.onMessage.addListener(function (message) {
    if (!message) return;
    if (message.type === "calmweb-brightness-calibration-start") {
      startBrightnessCalibration(message.duration);
      return;
    }
    if (message.type === "calmweb-brightness-calibration-stop") {
      stopBrightnessCalibration(message.brightness);
      return;
    }
    if (message.type === "calmweb-brightness-calibration-cancel") {
      clearDimmingPreview();
      return;
    }
    if (message.type !== "calmweb-settings") return;
    receivedLiveSettings = true;
    applySettings(message.settings, false);
  });

  api.storage.onChanged.addListener(function (changes, area) {
    if (area !== "local" || !changes.calmwebSettings) return;
    applySettings(changes.calmwebSettings.newValue, false);
  });

  Promise.resolve(api.storage.local.get("calmwebSettings")).then(function (result) {
    if (!receivedLiveSettings) applySettings(result && result.calmwebSettings, true);
  }, function () {
    if (!receivedLiveSettings) applySettings(settings, true);
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready, { once: true });
  else ready();

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && settings.flashDimmingEnabled && flashTimer === null) flashTimer = setTimeout(flashTick, 120);
  });

  window.addEventListener("pageshow", function () {
    if (isEnabledForSite(settings, location.href)) scheduleThemeRefresh(false);
  });
})();
