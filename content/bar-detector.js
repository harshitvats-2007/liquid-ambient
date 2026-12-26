(function (global) {
  "use strict";

  /**
   * Strict letterbox (top/bottom) and pillarbox (left/right) detector.
   * Designed to replace TRUE black bars with ambient lighting WITHOUT EVER
   * cropping real video frames (shadows, dark walls, vignettes, night scenes):
   * - Requires near-pure-black luminance (meanLum <= 16) unless manual crop is set
   * - Requires >= 96% uniform edge pixels (no slicing through real content)
   * - Requires symmetric bars (top ≈ bottom, left ≈ right)
   */
  class BarDetector {
    constructor() {
      this.crop = { top: 0, right: 0, bottom: 0, left: 0 };
      this.detected = { top: 0, right: 0, bottom: 0, left: 0 };
      this.lastScan = 0;
    }

    reset() {
      this.crop = { top: 0, right: 0, bottom: 0, left: 0 };
      this.detected = { top: 0, right: 0, bottom: 0, left: 0 };
      this.lastScan = 0;
    }

    forceNextScan() {
      this.lastScan = 0;
    }

    scan(samplerCanvas, settings, force = false) {
      const manualTop = (settings.barManualTop || 0) / 100;
      const manualSide = (settings.barManualSide || 0) / 100;

      if (!settings.removeBars && manualTop === 0 && manualSide === 0) {
        this.crop = { top: 0, right: 0, bottom: 0, left: 0 };
        this.detected = { top: 0, right: 0, bottom: 0, left: 0 };
        return this.crop;
      }

      if (!settings.removeBars) {
        this.crop = {
          top: manualTop,
          right: manualSide,
          bottom: manualTop,
          left: manualSide
        };
        return this.crop;
      }

      const now = performance.now();
      if (!force && now - this.lastScan < 300) {
        return this.crop;
      }
      this.lastScan = now;

      const w = samplerCanvas.width;
      const h = samplerCanvas.height;
      const ctx = samplerCanvas.getContext("2d", { willReadFrequently: true });
      let data;
      try {
        data = ctx.getImageData(0, 0, w, h).data;
      } catch (_) {
        return this.crop;
      }

      // Strict black-bar luminance ceiling controlled gently by threshold slider
      const maxBarLum = Math.max(10, Math.min(28, 10 + (settings.barDetectionOffset || 0.04) * 260));
      const maxChannelDev = Math.max(8, Math.min(20, 8 + (settings.barDetectionOffset || 0.04) * 140));
      const samples = 24;

      const lineIsPureBlackBar = (points) => {
        if (!points.length) return false;
        let bad = 0;
        const maxBad = Math.max(0, Math.floor(points.length * 0.04));
        for (let k = 0; k < points.length; k++) {
          const i = points[k];
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          const chromaSpread = Math.max(r, g, b) - Math.min(r, g, b);
          if (lum > maxBarLum || chromaSpread > maxChannelDev) {
            bad++;
            if (bad > maxBad) return false;
          }
        }
        return true;
      };

      const rowPts = (y) => {
        const pts = [];
        const x0 = Math.round(w * 0.04);
        const x1 = Math.round(w * 0.96);
        const step = Math.max(1, Math.floor((x1 - x0) / samples));
        for (let x = x0; x <= x1; x += step) pts.push((y * w + x) * 4);
        return pts;
      };

      const colPts = (x) => {
        const pts = [];
        const y0 = Math.round(h * 0.04);
        const y1 = Math.round(h * 0.96);
        const step = Math.max(1, Math.floor((y1 - y0) / samples));
        for (let y = y0; y <= y1; y += step) pts.push((y * w + x) * 4);
        return pts;
      };

      const maxRow = Math.floor(h * 0.28);
      const maxCol = Math.floor(w * 0.28);

      let top = 0, bottom = 0, left = 0, right = 0;
      for (let y = 0; y < maxRow; y++) {
        if (lineIsPureBlackBar(rowPts(y))) top++;
        else break;
      }
      for (let y = h - 1; y >= h - maxRow; y--) {
        if (lineIsPureBlackBar(rowPts(y))) bottom++;
        else break;
      }
      for (let x = 0; x < maxCol; x++) {
        if (lineIsPureBlackBar(colPts(x))) left++;
        else break;
      }
      for (let x = w - 1; x >= w - maxCol; x--) {
        if (lineIsPureBlackBar(colPts(x))) right++;
        else break;
      }

      let tF = top / h;
      let bF = bottom / h;
      let lF = left / w;
      let rF = right / w;

      // Require symmetry: real letterbox/pillarbox bars match opposite sides!
      if (Math.abs(tF - bF) > 0.035 || tF < 0.025 || bF < 0.025) {
        tF = 0;
        bF = 0;
      } else {
        // Use the smaller (safer) edge so real picture pixels are never clipped
        const symV = Math.min(tF, bF);
        tF = symV;
        bF = symV;
      }

      if (Math.abs(lF - rF) > 0.035 || lF < 0.025 || rF < 0.025) {
        lF = 0;
        rF = 0;
      } else {
        const symH = Math.min(lF, rF);
        lF = symH;
        rF = symH;
      }

      // Never treat a fade-to-black frame as bars (cannot have both V and H huge)
      if ((tF > 0.04 && lF > 0.04) || tF + bF > 0.5 || lF + rF > 0.5) {
        tF = 0; bF = 0; lF = 0; rF = 0;
      }

      this.detected = { top: tF, right: rF, bottom: bF, left: lF };

      const target = {
        top: Math.max(tF, manualTop),
        bottom: Math.max(bF, manualTop),
        left: Math.max(lF, manualSide),
        right: Math.max(rF, manualSide)
      };

      const k = force ? 1.0 : 0.35;
      this.crop.top += (target.top - this.crop.top) * k;
      this.crop.bottom += (target.bottom - this.crop.bottom) * k;
      this.crop.left += (target.left - this.crop.left) * k;
      this.crop.right += (target.right - this.crop.right) * k;
      return this.crop;
    }
  }

  global.BarDetector = BarDetector;
})(typeof globalThis !== "undefined" ? globalThis : window);
