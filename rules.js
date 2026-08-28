const DEFAULT_SETTINGS = Object.freeze({
  globalEnabled: true,
  defaultSiteEnabled: true,
  stopAnimations: true,
  pauseAutoplay: true,
  freezeGifs: true,
  desaturate: 0,
  themeMode: "system",
  audioLimiterEnabled: false,
  maxVolume: 70,
  flashDimmingEnabled: false,
  flashRateLimit: 3,
  flashBrightness: 45,
  pageDimmingEnabled: false,
  pageBrightness: 80,
  siteOverrides: {}
});

function clampInt(n, lo, hi) {
  const value = Number.isFinite(n) ? Math.round(n) : lo;
  return Math.max(lo, Math.min(hi, value));
}

function validThemeMode(value) {
  return value === "dark" || value === "light" || value === "system" ? value : "system";
}

function mergeSettings(stored) {
  const source = stored && typeof stored === "object" ? stored : {};
  const overrides = source.siteOverrides && typeof source.siteOverrides === "object" && !Array.isArray(source.siteOverrides)
    ? source.siteOverrides
    : {};
  const cleanOverrides = {};

  for (const [host, value] of Object.entries(overrides)) {
    if (typeof host === "string" && host.length > 0 && typeof value === "boolean") cleanOverrides[host] = value;
  }

  const oldDefault = typeof source.enabled === "boolean" ? source.enabled : DEFAULT_SETTINGS.defaultSiteEnabled;
  const oldTheme = source.darkMode === true ? "dark" : DEFAULT_SETTINGS.themeMode;

  return {
    globalEnabled: typeof source.globalEnabled === "boolean" ? source.globalEnabled : DEFAULT_SETTINGS.globalEnabled,
    defaultSiteEnabled: typeof source.defaultSiteEnabled === "boolean" ? source.defaultSiteEnabled : oldDefault,
    stopAnimations: typeof source.stopAnimations === "boolean" ? source.stopAnimations : DEFAULT_SETTINGS.stopAnimations,
    pauseAutoplay: typeof source.pauseAutoplay === "boolean" ? source.pauseAutoplay : DEFAULT_SETTINGS.pauseAutoplay,
    freezeGifs: typeof source.freezeGifs === "boolean" ? source.freezeGifs : DEFAULT_SETTINGS.freezeGifs,
    desaturate: clampInt(typeof source.desaturate === "number" ? source.desaturate : DEFAULT_SETTINGS.desaturate, 0, 100),
    themeMode: validThemeMode(typeof source.themeMode === "string" ? source.themeMode : oldTheme),
    audioLimiterEnabled: typeof source.audioLimiterEnabled === "boolean" ? source.audioLimiterEnabled : DEFAULT_SETTINGS.audioLimiterEnabled,
    maxVolume: clampInt(typeof source.maxVolume === "number" ? source.maxVolume : DEFAULT_SETTINGS.maxVolume, 5, 100),
    flashDimmingEnabled: typeof source.flashDimmingEnabled === "boolean" ? source.flashDimmingEnabled : DEFAULT_SETTINGS.flashDimmingEnabled,
    flashRateLimit: clampInt(typeof source.flashRateLimit === "number" ? source.flashRateLimit : DEFAULT_SETTINGS.flashRateLimit, 1, 5),
    flashBrightness: clampInt(typeof source.flashBrightness === "number" ? source.flashBrightness : DEFAULT_SETTINGS.flashBrightness, 0, 100),
    pageDimmingEnabled: typeof source.pageDimmingEnabled === "boolean" ? source.pageDimmingEnabled : DEFAULT_SETTINGS.pageDimmingEnabled,
    pageBrightness: clampInt(typeof source.pageBrightness === "number" ? source.pageBrightness : DEFAULT_SETTINGS.pageBrightness, 10, 100),
    siteOverrides: cleanOverrides
  };
}

function parseHostname(url) {
  try {
    let host = new URL(url).hostname.toLowerCase();
    if (host.startsWith("www.")) host = host.slice(4);
    if (host.endsWith(".")) host = host.slice(0, -1);
    return host || null;
  } catch (_) {
    return null;
  }
}

function isSitePreferenceEnabled(settings, url) {
  const host = parseHostname(url);
  if (host && Object.prototype.hasOwnProperty.call(settings.siteOverrides, host)) return settings.siteOverrides[host];
  return settings.defaultSiteEnabled;
}

function isEnabledForSite(settings, url) {
  return settings.globalEnabled && isSitePreferenceEnabled(settings, url);
}

function setSiteOverride(settings, url, enabled) {
  const host = parseHostname(url);
  if (!host) return settings;
  return { ...settings, siteOverrides: { ...settings.siteOverrides, [host]: enabled } };
}

function clearSiteOverride(settings, url) {
  const host = parseHostname(url);
  if (!host) return settings;
  const next = { ...settings.siteOverrides };
  delete next[host];
  return { ...settings, siteOverrides: next };
}

function toggleSiteEnabled(settings, url) {
  const nextEnabled = !isSitePreferenceEnabled(settings, url);
  return nextEnabled === settings.defaultSiteEnabled
    ? clearSiteOverride(settings, url)
    : setSiteOverride(settings, url, nextEnabled);
}

function resolveThemeMode(settings) {
  return settings.themeMode === "system" ? null : settings.themeMode;
}

function buildOverrideCSS(settings, appearance) {
  const parts = [];

  if (settings.stopAnimations) {
    parts.push("*, *::before, *::after { animation-duration: 0.01ms !important; animation-delay: -0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; transition-delay: 0ms !important; scroll-behavior: auto !important; }");
  }

  const filters = [];
  if (appearance && appearance.invert) filters.push("invert(1)", "hue-rotate(180deg)");
  if (settings.desaturate > 0) filters.push(`grayscale(${settings.desaturate}%)`);

  if (appearance && appearance.target) {
    const base = appearance.target === "dark" ? "#111613" : "#f6f8f6";
    parts.push(`:root { color-scheme: ${appearance.target} !important; background: ${base} !important; }`);
  }

  if (filters.length) parts.push(`body { filter: ${filters.join(" ")} !important; }`);

  if (appearance && appearance.invert) {
    parts.push("img, picture, video, canvas, svg, iframe, object, embed, [style*='background-image'] { filter: invert(1) hue-rotate(180deg) !important; }");
  }

  return parts.join("\n");
}

function shouldPauseMedia(descriptor) {
  if (!descriptor || typeof descriptor !== "object") return false;
  const tag = String(descriptor.tagName || "").toLowerCase();
  return (tag === "video" || tag === "audio") && descriptor.hasAutoplay === true && descriptor.paused !== true;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    DEFAULT_SETTINGS,
    clampInt,
    validThemeMode,
    mergeSettings,
    parseHostname,
    isSitePreferenceEnabled,
    isEnabledForSite,
    setSiteOverride,
    clearSiteOverride,
    toggleSiteEnabled,
    resolveThemeMode,
    buildOverrideCSS,
    shouldPauseMedia
  };
}
