(function (global) {
  "use strict";

  /**
   * 1. AudioReactiveEngine:
   *    Safely taps HTML5 <video> elements via Web Audio AnalyserNode to extract
   *    smoothed bass & overall energy levels that drive liquid caustics and
   *    chromatic rim breathing.
   *
   * 2. ContrastAnalyzer:
   *    Reads real-time luminance from the downsampled video canvas to adapt
   *    text readability and scrim contrast automatically on bright scenes.
   */
  const CONNECTED_VIDEOS = new WeakMap();

  class AudioReactiveEngine {
    constructor() {
      this.ctx = null;
      this.analyser = null;
      this.bins = null;
      this.bass = 0;
      this.energy = 0;
      this.available = false;
      this.currentVideo = null;
    }

    ensureConnected(video, enabled) {
      if (!enabled || !video) {
        this.bass *= 0.85;
        this.energy *= 0.85;
        return;
      }

      const existing = CONNECTED_VIDEOS.get(video);
      if (existing) {
        this.ctx = existing.ctx;
        this.analyser = existing.analyser;
        this.bins = existing.bins;
        this.currentVideo = video;
        this.available = true;
        if (this.ctx.state === "suspended") {
          this.ctx.resume().catch(() => {});
        }
        return;
      }

      // Only connect once per video element and only after a user gesture/play
      if (video.paused && !this.ctx) return;

      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const src = ctx.createMediaElementSource(video);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.72;
        src.connect(analyser);
        analyser.connect(ctx.destination);
        const bins = new Uint8Array(analyser.frequencyBinCount);
        CONNECTED_VIDEOS.set(video, { ctx, analyser, bins });
        this.ctx = ctx;
        this.analyser = analyser;
        this.bins = bins;
        this.currentVideo = video;
        this.available = true;
        if (ctx.state === "suspended") {
          ctx.resume().catch(() => {});
        }
      } catch (_) {
        // Silently degrade when DRM or CORS prevents tapping audio
        this.available = false;
      }
    }

    sample(enabled, strength = 0.7) {
      if (!enabled || !this.available || !this.analyser || !this.bins) {
        this.bass += (0 - this.bass) * 0.16;
        this.energy += (0 - this.energy) * 0.16;
        return { bass: this.bass, energy: this.energy };
      }
      try {
        this.analyser.getByteFrequencyData(this.bins);
      } catch (_) {
        return { bass: 0, energy: 0 };
      }

      let bassSum = 0;
      const bassCount = Math.min(6, this.bins.length);
      for (let i = 0; i < bassCount; i++) bassSum += this.bins[i];
      let totalSum = 0;
      for (let i = 0; i < this.bins.length; i++) totalSum += this.bins[i];

      const rawBass = Math.min(1, (bassSum / Math.max(1, bassCount * 255)) * 1.45 * strength);
      const rawEnergy = Math.min(1, (totalSum / Math.max(1, this.bins.length * 255)) * 1.6 * strength);

      // Punchy attack, silky liquid release
      this.bass += (rawBass - this.bass) * (rawBass > this.bass ? 0.45 : 0.14);
      this.energy += (rawEnergy - this.energy) * (rawEnergy > this.energy ? 0.35 : 0.12);
      return { bass: this.bass, energy: this.energy };
    }
  }

  class ContrastAnalyzer {
    constructor() {
      this.avgLum = 0.18;
      this.topLum = 0.18;
      this.prevLum = 0.18;
      this.flashDamp = 0; // 0..1 spike during sudden scene flashes
      this.lastScan = 0;
    }

    analyze(samplerCanvas) {
      const now = performance.now();
      if (now - this.lastScan < 140) {
        this.flashDamp = Math.max(0, this.flashDamp * 0.88);
        return {
          avgLum: this.avgLum,
          topLum: this.topLum,
          flashDamp: this.flashDamp,
          tone: this.getTone()
        };
      }
      this.lastScan = now;

      const w = samplerCanvas.width;
      const h = samplerCanvas.height;
      let data;
      try {
        data = samplerCanvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, w, h).data;
      } catch (_) {
        return { avgLum: this.avgLum, topLum: this.topLum, flashDamp: 0, tone: this.getTone() };
      }

      // Strided sampling across frame (ultra-fast ~200 reads)
      let total = 0, count = 0, topTotal = 0, topCount = 0;
      const topLimit = Math.floor(h * 0.25);
      for (let y = 0; y < h; y += 6) {
        for (let x = 0; x < w; x += 8) {
          const i = (y * w + x) * 4;
          const lum = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
          total += lum;
          count++;
          if (y < topLimit) {
            topTotal += lum;
            topCount++;
          }
        }
      }

      const currAvg = total / Math.max(1, count);
      const currTop = topTotal / Math.max(1, topCount);

      // Flash / sudden scene-cut detector
      const delta = Math.abs(currAvg - this.prevLum);
      this.prevLum = currAvg;
      if (delta > 0.20) {
        this.flashDamp = Math.min(1, delta * 2.4);
      } else {
        this.flashDamp = Math.max(0, this.flashDamp * 0.78);
      }

      this.avgLum += (currAvg - this.avgLum) * 0.22;
      this.topLum += (currTop - this.topLum) * 0.22;

      return {
        avgLum: this.avgLum,
        topLum: this.topLum,
        flashDamp: this.flashDamp,
        tone: this.getTone()
      };
    }

    getTone() {
      if (this.avgLum > 0.60) return "bright";
      if (this.avgLum > 0.34) return "balanced";
      return "dark";
    }
  }

  global.AudioReactiveEngine = AudioReactiveEngine;
  global.ContrastAnalyzer = ContrastAnalyzer;
})(typeof globalThis !== "undefined" ? globalThis : window);
