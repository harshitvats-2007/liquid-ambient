(function (global) {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const XLINK_NS = "http://www.w3.org/1999/xlink";

  /**
   * Generates a radial convex-lens normal map PNG data URL.
   * R encodes horizontal displacement (0.5 = neutral),
   * G encodes vertical displacement (0.5 = neutral).
   * Using an edge-concentrated Snell-inspired profile creates
   * genuine curved-water-droplet refraction with zero blur.
   */
  function generateLensMapDataURL(size, ior, curvature) {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    const img = ctx.createImageData(size, size);
    const d = img.data;

    // Normalize refractive push from IOR 1.33..1.50
    const eta = (ior - 1.0) / ior; // ~0.248 .. 0.333
    const curvePower = 1.6 + curvature * 2.2;

    for (let y = 0; y < size; y++) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x++) {
        const nx = (x / (size - 1)) * 2 - 1;
        const r = Math.hypot(nx, ny);

        let rx = 0;
        let ry = 0;
        if (r > 0.0001 && r < 1.0) {
          // Smooth edge-weighted Snell deflection: crisp center, bent rim
          const dome = Math.pow(r, curvePower);
          const edgeFade = Math.sin(Math.min(1, r) * Math.PI);
          const mag = dome * (0.55 + 0.45 * edgeFade) * eta * 1.9;
          rx = (nx / r) * mag;
          ry = (ny / r) * mag;
        }

        const idx = (y * size + x) * 4;
        d[idx] = Math.round(Math.max(0, Math.min(255, 128 + rx * 127)));
        d[idx + 1] = Math.round(Math.max(0, Math.min(255, 128 + ry * 127)));
        d[idx + 2] = 128;
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL("image/png");
  }

  function el(tag, attrs, parent) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "xlink:href") {
          node.setAttributeNS(XLINK_NS, k, v);
        } else {
          node.setAttribute(k, String(v));
        }
      }
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  class LiquidOpticalFilters {
    constructor(prefix = "la") {
      this.prefix = prefix;
      this.svg = null;
      this.refs = {};
      this.lastLensKey = "";
      this.baseFreqX = 0.014;
      this.baseFreqY = 0.018;
      this.turbulenceSpeed = 0.45;
      this.timeAccum = 0;
    }

    mount(parent = document.documentElement) {
      if (this.svg && this.svg.parentNode) return;

      const svg = el("svg", {
        id: `${this.prefix}-optical-svg-defs`,
        "aria-hidden": "true",
        width: "0",
        height: "0",
        style:
          "position:fixed;left:-9999px;top:-9999px;width:0;height:0;pointer-events:none;overflow:hidden;"
      });
      const defs = el("defs", null, svg);

      // 1. Panel / card pure liquid refraction (zero blur, feTurbulence + feDisplacementMap)
      const fPanel = el(
        "filter",
        {
          id: `${this.prefix}-refract-panel`,
          x: "-8%",
          y: "-8%",
          width: "116%",
          height: "116%",
          "color-interpolation-filters": "sRGB"
        },
        defs
      );
      this.refs.panelTurb = el(
        "feTurbulence",
        {
          type: "fractalNoise",
          baseFrequency: "0.014 0.019",
          numOctaves: "2",
          seed: "7",
          result: "noise"
        },
        fPanel
      );
      this.refs.panelDisp = el(
        "feDisplacementMap",
        {
          in: "SourceGraphic",
          in2: "noise",
          scale: "16",
          xChannelSelector: "R",
          yChannelSelector: "G",
          result: "displaced"
        },
        fPanel
      );
      // Thin chromatic aberration edge split (cyan / magenta) with ZERO blur
      el(
        "feColorMatrix",
        {
          in: "displaced",
          type: "matrix",
          values: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0",
          result: "rChan"
        },
        fPanel
      );
      this.refs.panelOffR = el(
        "feOffset",
        { in: "rChan", dx: "0.9", dy: "0", result: "rShift" },
        fPanel
      );
      el(
        "feColorMatrix",
        {
          in: "displaced",
          type: "matrix",
          values: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0",
          result: "gChan"
        },
        fPanel
      );
      el(
        "feColorMatrix",
        {
          in: "displaced",
          type: "matrix",
          values: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0",
          result: "bChan"
        },
        fPanel
      );
      this.refs.panelOffB = el(
        "feOffset",
        { in: "bChan", dx: "-0.9", dy: "0", result: "bShift" },
        fPanel
      );
      el("feBlend", { in: "rShift", in2: "gChan", mode: "screen", result: "rg" }, fPanel);
      el("feBlend", { in: "rg", in2: "bShift", mode: "screen", result: "final" }, fPanel);

      // 2. Curved liquid lens droplet (radial feImage lens map + turbulence + chromatic split)
      const fDrop = el(
        "filter",
        {
          id: `${this.prefix}-refract-droplet`,
          x: "-15%",
          y: "-15%",
          width: "130%",
          height: "130%",
          "color-interpolation-filters": "sRGB",
          primitiveUnits: "userSpaceOnUse"
        },
        defs
      );
      this.refs.dropLensImg = el(
        "feImage",
        {
          x: "0%",
          y: "0%",
          width: "100%",
          height: "100%",
          preserveAspectRatio: "none",
          result: "lensMap"
        },
        fDrop
      );
      this.refs.dropDispLens = el(
        "feDisplacementMap",
        {
          in: "SourceGraphic",
          in2: "lensMap",
          scale: "30",
          xChannelSelector: "R",
          yChannelSelector: "G",
          result: "lensed"
        },
        fDrop
      );
      this.refs.dropTurb = el(
        "feTurbulence",
        {
          type: "fractalNoise",
          baseFrequency: "0.022 0.022",
          numOctaves: "1",
          seed: "19",
          result: "microNoise"
        },
        fDrop
      );
      this.refs.dropDispMicro = el(
        "feDisplacementMap",
        {
          in: "lensed",
          in2: "microNoise",
          scale: "5",
          xChannelSelector: "R",
          yChannelSelector: "G",
          result: "warped"
        },
        fDrop
      );
      el(
        "feColorMatrix",
        {
          in: "warped",
          type: "matrix",
          values: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0",
          result: "dr"
        },
        fDrop
      );
      this.refs.dropOffR = el(
        "feOffset",
        { in: "dr", dx: "1.6", dy: "0.4", result: "drS" },
        fDrop
      );
      el(
        "feColorMatrix",
        {
          in: "warped",
          type: "matrix",
          values: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0",
          result: "dg"
        },
        fDrop
      );
      el(
        "feColorMatrix",
        {
          in: "warped",
          type: "matrix",
          values: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0",
          result: "db"
        },
        fDrop
      );
      this.refs.dropOffB = el(
        "feOffset",
        { in: "db", dx: "-1.6", dy: "-0.4", result: "dbS" },
        fDrop
      );
      el("feBlend", { in: "drS", in2: "dg", mode: "screen", result: "drg" }, fDrop);
      el("feBlend", { in: "drg", in2: "dbS", mode: "screen" }, fDrop);

      // 3. Header thin refractive strip (subtle horizontal liquid wave, zero blur)
      const fHeader = el(
        "filter",
        {
          id: `${this.prefix}-refract-header`,
          x: "-2%",
          y: "-10%",
          width: "104%",
          height: "120%",
          "color-interpolation-filters": "sRGB"
        },
        defs
      );
      this.refs.headerTurb = el(
        "feTurbulence",
        {
          type: "fractalNoise",
          baseFrequency: "0.008 0.032",
          numOctaves: "1",
          seed: "3",
          result: "hNoise"
        },
        fHeader
      );
      this.refs.headerDisp = el(
        "feDisplacementMap",
        {
          in: "SourceGraphic",
          in2: "hNoise",
          scale: "10",
          xChannelSelector: "R",
          yChannelSelector: "G"
        },
        fHeader
      );

      // 4. Compact button/pill refraction (fast, crisp distortion, zero blur)
      const fBtn = el(
        "filter",
        {
          id: `${this.prefix}-refract-pill`,
          x: "-12%",
          y: "-12%",
          width: "124%",
          height: "124%",
          "color-interpolation-filters": "sRGB"
        },
        defs
      );
      this.refs.pillTurb = el(
        "feTurbulence",
        {
          type: "fractalNoise",
          baseFrequency: "0.02 0.028",
          numOctaves: "1",
          seed: "11",
          result: "pNoise"
        },
        fBtn
      );
      this.refs.pillDisp = el(
        "feDisplacementMap",
        {
          in: "SourceGraphic",
          in2: "pNoise",
          scale: "12",
          xChannelSelector: "R",
          yChannelSelector: "G"
        },
        fBtn
      );

      parent.appendChild(svg);
      this.svg = svg;
    }

    update(settings) {
      if (!this.svg) return;
      const scale = settings.refractionScale;
      const freq = settings.turbulenceFreq;
      const chroma = settings.chromaticSplit;
      const ior = settings.ior;
      const curve = settings.lensCurvature;

      this.baseFreqX = freq;
      this.baseFreqY = freq * 1.32;
      this.turbulenceSpeed = settings.turbulenceSpeed;

      this.refs.panelDisp.setAttribute("scale", String(scale));
      this.refs.panelTurb.setAttribute("baseFrequency", `${freq.toFixed(4)} ${(freq * 1.32).toFixed(4)}`);
      const pShift = (chroma * 1.35).toFixed(2);
      this.refs.panelOffR.setAttribute("dx", pShift);
      this.refs.panelOffB.setAttribute("dx", `-${pShift}`);

      this.refs.headerDisp.setAttribute("scale", String(Math.round(scale * 0.55)));
      this.refs.pillDisp.setAttribute("scale", String(Math.round(scale * 0.72)));

      const dLensScale = Math.round(14 + scale * 1.35 + (ior - 1.33) * 140);
      this.refs.dropDispLens.setAttribute("scale", String(dLensScale));
      this.refs.dropDispMicro.setAttribute("scale", String(Math.max(0, Math.round(scale * 0.25))));
      const dShift = (chroma * 2.2).toFixed(2);
      this.refs.dropOffR.setAttribute("dx", dShift);
      this.refs.dropOffR.setAttribute("dy", (chroma * 0.45).toFixed(2));
      this.refs.dropOffB.setAttribute("dx", `-${dShift}`);
      this.refs.dropOffB.setAttribute("dy", `-${(chroma * 0.45).toFixed(2)}`);

      const lensKey = `${ior.toFixed(2)}_${curve.toFixed(2)}`;
      if (lensKey !== this.lastLensKey) {
        this.lastLensKey = lensKey;
        const dataUrl = generateLensMapDataURL(128, ior, curve);
        this.refs.dropLensImg.setAttribute("href", dataUrl);
        this.refs.dropLensImg.setAttributeNS(XLINK_NS, "xlink:href", dataUrl);
      }
    }

    tick(dtSec) {
      if (!this.svg || this.turbulenceSpeed <= 0.01) return;
      this.timeAccum += dtSec * this.turbulenceSpeed;
      const fx = this.baseFreqX + Math.sin(this.timeAccum * 0.85) * 0.0022;
      const fy = this.baseFreqY + Math.cos(this.timeAccum * 0.71) * 0.0026;
      const fxStr = `${Math.max(0.002, fx).toFixed(4)} ${Math.max(0.002, fy).toFixed(4)}`;
      this.refs.panelTurb.setAttribute("baseFrequency", fxStr);
      const hfx = Math.max(0.002, this.baseFreqX * 0.58 + Math.sin(this.timeAccum * 0.55) * 0.0012);
      this.refs.headerTurb.setAttribute("baseFrequency", `${hfx.toFixed(4)} 0.0320`);
    }

    destroy() {
      if (this.svg && this.svg.parentNode) {
        this.svg.parentNode.removeChild(this.svg);
      }
      this.svg = null;
      this.refs = {};
    }
  }

  global.LiquidOpticalFilters = LiquidOpticalFilters;
})(typeof globalThis !== "undefined" ? globalThis : window);
