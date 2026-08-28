(function () {
  "use strict";

  if (typeof AudioNode === "undefined") return;

  var enabled = false;
  var maximum = 0.7;
  var patched = false;
  var originalConnect = AudioNode.prototype.connect;
  var originalDisconnect = AudioNode.prototype.disconnect;
  var patchedConnect = null;
  var patchedDisconnect = null;
  var limiters = new WeakMap();
  var limiterEntries = [];
  var routedNodes = new WeakSet();

  function configureLimiter(entry) {
    var level = enabled ? maximum : 1;
    var now = entry.context.currentTime;
    entry.gain.gain.setTargetAtTime(level, now, 0.012);
    entry.compressor.threshold.setTargetAtTime(enabled ? -8 - (1 - maximum) * 22 : 0, now, 0.012);
    entry.compressor.knee.setTargetAtTime(enabled ? 5 : 0, now, 0.012);
    entry.compressor.ratio.setTargetAtTime(enabled ? 14 : 1, now, 0.012);
    entry.compressor.attack.setTargetAtTime(0.003, now, 0.012);
    entry.compressor.release.setTargetAtTime(0.22, now, 0.012);
  }

  function limiterFor(context) {
    var existing = limiters.get(context);
    if (existing) return existing;
    var compressor = context.createDynamicsCompressor();
    var gain = context.createGain();
    var entry = { context: context, compressor: compressor, gain: gain };
    originalConnect.call(compressor, gain);
    originalConnect.call(gain, context.destination);
    limiters.set(context, entry);
    limiterEntries.push(entry);
    configureLimiter(entry);
    return entry;
  }

  function installPatch() {
    if (patched) return;

    patchedConnect = function (destination) {
      if (destination && this.context && destination === this.context.destination && (enabled || routedNodes.has(this))) {
        var entry = limiterFor(this.context);
        routedNodes.add(this);
        if (arguments.length > 1) originalConnect.call(this, entry.compressor, arguments[1], 0);
        else originalConnect.call(this, entry.compressor);
        return destination;
      }
      return originalConnect.apply(this, arguments);
    };

    patchedDisconnect = function (destination) {
      if (destination && this.context && destination === this.context.destination && routedNodes.has(this)) {
        var entry = limiters.get(this.context);
        if (!entry) return;
        if (arguments.length > 1) return originalDisconnect.call(this, entry.compressor, arguments[1], 0);
        return originalDisconnect.call(this, entry.compressor);
      }
      return originalDisconnect.apply(this, arguments);
    };

    AudioNode.prototype.connect = patchedConnect;
    AudioNode.prototype.disconnect = patchedDisconnect;
    patched = true;
  }

  function readSettings() {
    var root = document.documentElement;
    if (!root) return;
    enabled = root.getAttribute("data-calmweb-audio-enabled") === "1";
    maximum = Math.max(0.05, Math.min(1, Number(root.getAttribute("data-calmweb-audio-maximum")) || 0.7));
    if (enabled) installPatch();
    for (var i = 0; i < limiterEntries.length; i++) configureLimiter(limiterEntries[i]);
  }

  document.addEventListener("calmweb-audio-update", readSettings);
  readSettings();
})();
