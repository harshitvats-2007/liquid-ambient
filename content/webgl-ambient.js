(function (global) {
  "use strict";

  const VERT_SRC = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = aPos * 0.5 + 0.5;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  // Liquid Ambient v2.0 Full-Viewport Optical Fragment Shader:
  // - 3 Optical Modes: Full-Page Liquid (0), Curved Lens Halo (1), Horizon Spill (2)
  // - Snell's law liquid IOR 1.33 - 1.50 refraction + per-channel RGB dispersion
  // - Audio-reactive flowing water caustics & specular chromatic rim pulse
  // - Scroll-aware reading calm & flash-protection luminance guard
  // - Smooth wide ambient video color matching + hash debanding
  const FRAG_SRC = `
    precision highp float;

    varying vec2 vUv;

    uniform sampler2D uCurrTex;
    uniform sampler2D uPrevTex;
    uniform float uBlend;
    uniform vec4 uVideoRect;        // (minX, minY, maxX, maxY) in viewport UV
    uniform vec2 uViewportRes;
    uniform float uTime;
    uniform float uIOR;
    uniform float uCurvature;
    uniform float uChroma;
    uniform float uCaustics;
    uniform float uSpreadScale;
    uniform float uFadeStart;
    uniform float uFadeCurve;
    uniform float uIntensity;
    uniform float uVibrance;
    uniform float uDeband;
    uniform float uEdgeSize;
    uniform vec4 uDirs;
    uniform vec4 uCrop;
    uniform int uMode;              // 0 = full, 1 = halo, 2 = horizon
    uniform float uAudioBass;       // 0..1 bass level
    uniform float uAudioEnergy;     // 0..1 overall audio energy
    uniform float uScrollDim;       // 0 (at top) .. 1 (reading comments)
    uniform float uFlashGuard;      // 0..1 damping factor on sudden flashes

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec3 sampleVideo(vec2 uv) {
      vec2 cUv = vec2(
        mix(uCrop.w, 1.0 - uCrop.y, clamp(uv.x, 0.0, 1.0)),
        mix(uCrop.x, 1.0 - uCrop.z, clamp(uv.y, 0.0, 1.0))
      );
      vec3 c = texture2D(uCurrTex, cUv).rgb;
      vec3 p = texture2D(uPrevTex, cUv).rgb;
      return mix(p, c, uBlend);
    }

    vec3 sampleAmbientWide(vec2 uv, float radius) {
      vec3 col = sampleVideo(uv) * 0.22;
      float r1 = radius * 0.55;
      float r2 = radius * 1.15;
      col += sampleVideo(uv + vec2( r1,  0.0)) * 0.085;
      col += sampleVideo(uv + vec2(-r1,  0.0)) * 0.085;
      col += sampleVideo(uv + vec2( 0.0,  r1)) * 0.085;
      col += sampleVideo(uv + vec2( 0.0, -r1)) * 0.085;
      col += sampleVideo(uv + vec2( r2,  r2) * 0.7) * 0.065;
      col += sampleVideo(uv + vec2(-r2,  r2) * 0.7) * 0.065;
      col += sampleVideo(uv + vec2( r2, -r2) * 0.7) * 0.065;
      col += sampleVideo(uv + vec2(-r2, -r2) * 0.7) * 0.065;
      col += sampleVideo(uv + vec2( r2,  0.0)) * 0.045;
      col += sampleVideo(uv + vec2(-r2,  0.0)) * 0.045;
      col += sampleVideo(uv + vec2( 0.0,  r2)) * 0.045;
      col += sampleVideo(uv + vec2( 0.0, -r2)) * 0.045;
      return col;
    }

    float causticPattern(vec2 p, float t) {
      vec2 a = p * 4.4 + vec2(t * 0.22, -t * 0.17);
      vec2 b = p * 6.9 + vec2(-t * 0.18, t * 0.21);
      float w1 = sin(a.x + sin(a.y * 1.35 + t * 0.3));
      float w2 = sin(b.y + cos(b.x * 1.25 - t * 0.25));
      float ridge = 1.0 - abs(w1 + w2) * 0.5;
      return pow(clamp(ridge, 0.0, 1.0), 3.6);
    }

    vec3 applyVibrance(vec3 col, float vib) {
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float mx = max(col.r, max(col.g, col.b));
      float sat = mx - min(col.r, min(col.g, col.b));
      float boost = (1.0 - sat) * vib * 1.4;
      return clamp(mix(vec3(lum), col, 1.0 + boost), 0.0, 1.0);
    }

    void main() {
      vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
      float aspect = uViewportRes.x / max(1.0, uViewportRes.y);

      vec2 iMin = uVideoRect.xy;
      vec2 iMax = uVideoRect.zw;
      vec2 iSize = max(vec2(0.001), iMax - iMin);
      vec2 center = (iMin + iMax) * 0.5;
      vec2 halfSize = iSize * 0.5;

      vec2 q = abs(uv - center) - halfSize;
      float outsideDist = length(max(q, 0.0));
      float normDist = outsideDist / max(0.16, uSpreadScale);

      vec2 clampedDom = clamp(uv, iMin, iMax);
      vec2 edgeVidUv = (clampedDom - iMin) / iSize;
      vec2 globalVidUv = (uv - center) / max(vec2(0.25), iSize * 2.15) + 0.5;
      vec2 baseVidUv = mix(edgeVidUv, clamp(globalVidUv, 0.02, 0.98), smoothstep(0.05, 1.05, normDist) * 0.52);

      vec2 toCenter = normalize(vec2(0.5) - baseVidUv + vec2(0.0001));
      baseVidUv = clamp(baseVidUv + toCenter * (uEdgeSize * 0.25), 0.01, 0.99);

      // Liquid refractive surface normal (pulses subtly with audio bass)
      float dynCurve = uCurvature * (1.0 + uAudioBass * 0.35);
      vec2 dirOut = uv - clampedDom;
      float dLen = length(dirOut);
      vec2 outN = dLen > 0.0001 ? dirOut / dLen : vec2(0.0);
      vec2 ripple = vec2(
        sin(uv.y * 9.0 + uTime * 0.55) * cos(uv.x * 6.5 - uTime * 0.35),
        cos(uv.x * 8.0 - uTime * 0.48) * sin(uv.y * 7.2 + uTime * 0.38)
      ) * (0.14 * dynCurve);

      float slope = dynCurve * (0.35 + 0.65 * sin(clamp(normDist, 0.0, 1.0) * 1.5707));
      vec3 normal = normalize(vec3(-(outN * slope + ripple), 1.0));
      vec3 viewDir = vec3(0.0, 0.0, -1.0);

      // Snell's law RGB dispersion using IOR 1.33 - 1.50
      float dynChroma = uChroma * (1.0 + uAudioBass * 0.55);
      float disp = dynChroma * 0.055 * (0.35 + 0.65 * dynCurve);
      vec2 refrR = refract(viewDir, normal, 1.0 / max(1.05, uIOR - disp)).xy;
      vec2 refrG = refract(viewDir, normal, 1.0 / max(1.05, uIOR)).xy;
      vec2 refrB = refract(viewDir, normal, 1.0 / max(1.05, uIOR + disp)).xy;

      float rad = 0.075 + min(0.26, normDist * 0.16);
      float push = 0.18 + dynCurve * 0.26;

      vec3 col;
      col.r = sampleAmbientWide(baseVidUv + refrR * push, rad).r;
      col.g = sampleAmbientWide(baseVidUv + refrG * push, rad).g;
      col.b = sampleAmbientWide(baseVidUv + refrB * push, rad).b;

      col = applyVibrance(col, uVibrance + uAudioEnergy * 0.18);

      float topMask    = uv.y < iMin.y ? uDirs.x : 1.0;
      float rightMask  = uv.x > iMax.x ? uDirs.y : 1.0;
      float bottomMask = uv.y > iMax.y ? uDirs.z : 1.0;
      float leftMask   = uv.x < iMin.x ? uDirs.w : 1.0;
      float dirMask = topMask * rightMask * bottomMask * leftMask;

      // Flowing audio-reactive liquid caustics (calmed during scroll reading)
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      vec2 cUv = vec2((uv.x - center.x) * aspect, uv.y - center.y) + refrG * 0.65;
      float caust = causticPattern(cUv, uTime * (1.0 + uAudioEnergy * 0.8));
      float caustEnv = exp(-pow(normDist * 0.85, 1.7));
      vec3 causticColor = mix(col * 1.45 + vec3(0.08, 0.22, 0.28), vec3(0.42, 0.92, 1.0), 0.22);
      float caustMult = uCaustics * (0.35 + uAudioBass * 0.42) * (1.0 - uScrollDim * 0.65);
      col += causticColor * caust * caustEnv * caustMult * (0.25 + lum * 0.75);

      // Crisp optical rim + cyan/magenta chromatic edge hug around video box
      float pxDist = outsideDist * min(uViewportRes.x, uViewportRes.y);
      float rimCore = exp(-pow((pxDist - 2.0) / 4.5, 2.0));
      float rimCyan = exp(-pow((pxDist - 1.0) / (3.0 + uAudioBass * 2.5), 2.0));
      float rimMag  = exp(-pow((pxDist - 4.5) / (4.0 + uAudioBass * 3.0), 2.0));
      col += (
        vec3(0.92, 0.98, 1.0) * rimCore * (0.32 + uAudioBass * 0.28) +
        vec3(0.0, 0.94, 1.0) * rimCyan * (0.22 * dynChroma) +
        vec3(1.0, 0.18, 0.92) * rimMag * (0.20 * dynChroma)
      ) * (0.35 + lum * 0.65);

      // Optical Mode Shaping
      vec3 fullBg;
      if (uMode == 1) {
        // Curved Lens Halo: luminous optical border hugging the video only
        float haloEnv = pow(max(0.0, 1.0 - smoothstep(0.02, 0.82, normDist)), uFadeCurve + 0.65);
        fullBg = col * haloEnv;
      } else if (uMode == 2) {
        // Horizon Spill: rich ambient behind header & sides, calm reading zone below
        float f = smoothstep(uFadeStart, 1.45, normDist);
        float env = mix(0.28, 1.0, pow(max(0.0, 1.0 - f), uFadeCurve));
        float lowerCalm = 1.0 - smoothstep(iMax.y - 0.04, 1.0, uv.y) * 0.72;
        vec3 videoAvg = sampleAmbientWide(vec2(0.5, 0.5), 0.36);
        fullBg = mix(videoAvg * 0.35, col, clamp(env * 1.1, 0.0, 1.0)) * lowerCalm;
      } else {
        // Full-Page Liquid: seamless color match across ENTIRE YouTube page (incl. Shorts)
        float f = smoothstep(uFadeStart, 1.85, normDist);
        float env = mix(0.38, 1.0, pow(max(0.0, 1.0 - f), uFadeCurve));
        vec3 videoAvg = sampleAmbientWide(vec2(0.5, 0.5), 0.38);
        fullBg = mix(videoAvg * 0.56, col, clamp(env * 1.15, 0.0, 1.0));
      }

      // Apply directional mask, scroll-aware reading calm, audio boost & flash guard
      float readCalm = mix(1.0, 0.42, uScrollDim);
      float flashClamp = mix(1.0, 0.62, uFlashGuard);
      float dynIntensity = uIntensity * readCalm * flashClamp * (1.0 + uAudioBass * 0.14);
      fullBg *= dirMask * dynIntensity;

      // Dithering to prevent 8-bit color banding
      float dither = (hash12(gl_FragCoord.xy + fract(uTime) * 60.0) - 0.5) * (uDeband * 0.028);
      vec3 outCol = clamp(fullBg * 0.88 + vec3(0.012, 0.016, 0.024) + dither, 0.0, 1.0);

      gl_FragColor = vec4(outCol, 1.0);
    }
  `;

  class WebGLAmbientRenderer {
    constructor() {
      this.canvas = document.createElement("canvas");
      this.canvas.className = "la-ambient-canvas";
      this.canvas.setAttribute("aria-hidden", "true");

      this.fallbackCanvas = document.createElement("canvas");
      this.fallbackCanvas.className = "la-ambient-canvas";
      this.fallbackCanvas.setAttribute("aria-hidden", "true");
      this.fallbackCanvas.style.display = "none";

      this.sampler = document.createElement("canvas");
      this.sampler.width = 128;
      this.sampler.height = 72;
      this.sCtx = this.sampler.getContext("2d", { willReadFrequently: false });

      this.gl = null;
      this.program = null;
      this.uniforms = {};
      this.currTex = null;
      this.prevTex = null;
      this.fallback2d = null;
      this.mode = "none";
      this.time = 0;
      this.lastDrawTime = 0;
      this.hasFrame = false;

      this.init(true);
    }

    init(preferWebGL = true) {
      if (preferWebGL) {
        if (!this.gl) {
          const gl = this.canvas.getContext("webgl", {
            alpha: false,
            antialias: false,
            depth: false,
            stencil: false,
            powerPreference: "low-power"
          });
          if (gl && this._setupWebGL(gl)) {
            this.gl = gl;
          }
        }
        if (this.gl) {
          this.mode = "webgl";
          this.canvas.style.display = "block";
          this.fallbackCanvas.style.display = "none";
          return;
        }
      }
      if (!this.fallback2d) {
        this.fallback2d = this.fallbackCanvas.getContext("2d");
      }
      this.mode = "2d";
      this.canvas.style.display = "none";
      this.fallbackCanvas.style.display = "block";
    }

    _compile(gl, type, src) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    }

    _makeTexture(gl) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([8, 12, 18, 255])
      );
      return tex;
    }

    _setupWebGL(gl) {
      const vs = this._compile(gl, gl.VERTEX_SHADER, VERT_SRC);
      const fs = this._compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
      if (!vs || !fs) return false;

      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog);
        return false;
      }

      gl.useProgram(prog);
      this.program = prog;

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
        gl.STATIC_DRAW
      );
      const loc = gl.getAttribLocation(prog, "aPos");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

      const names = [
        "uCurrTex", "uPrevTex", "uBlend", "uVideoRect", "uViewportRes", "uTime",
        "uIOR", "uCurvature", "uChroma", "uCaustics", "uSpreadScale",
        "uFadeStart", "uFadeCurve", "uIntensity", "uVibrance", "uDeband",
        "uEdgeSize", "uDirs", "uCrop", "uMode",
        "uAudioBass", "uAudioEnergy", "uScrollDim", "uFlashGuard"
      ];
      for (const n of names) {
        this.uniforms[n] = gl.getUniformLocation(prog, n);
      }

      this.currTex = this._makeTexture(gl);
      this.prevTex = this._makeTexture(gl);
      gl.uniform1i(this.uniforms.uCurrTex, 0);
      gl.uniform1i(this.uniforms.uPrevTex, 1);
      return true;
    }

    resizeViewport(vw, vh) {
      const scale = 0.45;
      const bw = Math.max(160, Math.min(960, Math.round(vw * scale)));
      const bh = Math.max(90, Math.min(540, Math.round(vh * scale)));
      const target = this.mode === "webgl" ? this.canvas : this.fallbackCanvas;
      if (target.width !== bw || target.height !== bh) {
        target.width = bw;
        target.height = bh;
      }
      target.style.left = "0px";
      target.style.top = "0px";
      target.style.width = `${vw}px`;
      target.style.height = `${vh}px`;
    }

    render(video, settings, videoRectUV, crop, dtSec, extras = {}) {
      if (!video || video.readyState < 2) return 0;
      const t0 = performance.now();
      this.time += Math.min(0.1, Math.max(0.001, dtSec));

      try {
        this.sCtx.drawImage(video, 0, 0, this.sampler.width, this.sampler.height);
      } catch (_) {
        return 0;
      }

      const vw = Math.max(1, extras.hostW || window.innerWidth);
      const vh = Math.max(1, extras.hostH || window.innerHeight);
      this.resizeViewport(vw, vh);

      const bass = extras.bass || 0;
      const energy = extras.energy || 0;
      const scrollDim = extras.scrollDim || 0;
      const flashDamp = settings.flashProtection ? (extras.flashDamp || 0) : 0;

      if (this.mode === "webgl" && this.gl) {
        const gl = this.gl;
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);

        const tmp = this.prevTex;
        this.prevTex = this.currTex;
        this.currTex = tmp;

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.currTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.sampler);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.prevTex);

        const smooth = this.hasFrame ? settings.smoothMotion : 0;
        const flickerDamp = settings.flickerReduction * 0.25 + flashDamp * 0.35;
        const blend = Math.max(0.05, Math.min(1.0, 1.0 - Math.min(0.95, smooth * 0.72 + flickerDamp)));
        this.hasFrame = true;

        const isNarrowVideo = (videoRectUV[2] - videoRectUV[0]) < 0.45;
        const baseSpread = Math.max(0.28, Math.min(1.4, settings.spread / Math.max(280, Math.min(vw, vh) * 0.65)));
        // Vertical Shorts are narrow in 16:9 viewports — widen reach so colors fill edge-to-edge
        const spreadNorm = isNarrowVideo ? Math.max(baseSpread, 1.05) : baseSpread;
        const modeInt = settings.opticalMode === "halo" ? 1 : settings.opticalMode === "horizon" ? 2 : 0;

        const u = this.uniforms;
        gl.uniform1f(u.uBlend, blend);
        gl.uniform4f(u.uVideoRect, videoRectUV[0], videoRectUV[1], videoRectUV[2], videoRectUV[3]);
        gl.uniform2f(u.uViewportRes, vw, vh);
        gl.uniform1f(u.uTime, this.time);
        gl.uniform1f(u.uIOR, settings.ior);
        gl.uniform1f(u.uCurvature, settings.lensCurvature);
        gl.uniform1f(u.uChroma, settings.chromaticSplit);
        gl.uniform1f(u.uCaustics, settings.caustics);
        gl.uniform1f(u.uSpreadScale, spreadNorm);
        gl.uniform1f(u.uFadeStart, settings.fadeOutStart);
        gl.uniform1f(u.uFadeCurve, settings.fadeOutCurve);
        gl.uniform1f(u.uIntensity, settings.intensity);
        gl.uniform1f(u.uVibrance, settings.vibrance / 100);
        gl.uniform1f(u.uDeband, settings.debanding);
        gl.uniform1f(u.uEdgeSize, settings.edgeSize);
        gl.uniform4f(
          u.uDirs,
          settings.dirTop ? 1.0 : 0.0,
          settings.dirRight ? 1.0 : 0.0,
          settings.dirBottom ? 1.0 : 0.0,
          settings.dirLeft ? 1.0 : 0.0
        );
        gl.uniform4f(u.uCrop, crop.top, crop.right, crop.bottom, crop.left);
        gl.uniform1i(u.uMode, modeInt);
        gl.uniform1f(u.uAudioBass, bass);
        gl.uniform1f(u.uAudioEnergy, energy);
        gl.uniform1f(u.uScrollDim, scrollDim);
        gl.uniform1f(u.uFlashGuard, flashDamp);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      } else if (this.fallback2d) {
        const ctx = this.fallback2d;
        const w = this.fallbackCanvas.width;
        const h = this.fallbackCanvas.height;
        ctx.fillStyle = "#06090f";
        ctx.fillRect(0, 0, w, h);
        ctx.globalAlpha = Math.max(0.25, Math.min(1, settings.intensity * 0.78 * (1 - scrollDim * 0.55)));
        ctx.drawImage(this.sampler, 0, 0, w, h);
        ctx.globalAlpha = 1;
      }

      this.lastDrawTime = performance.now() - t0;
      return this.lastDrawTime;
    }

    getSamplerCanvas() {
      return this.sampler;
    }

    destroy() {
      if (this.gl) {
        if (this.currTex) this.gl.deleteTexture(this.currTex);
        if (this.prevTex) this.gl.deleteTexture(this.prevTex);
        if (this.program) this.gl.deleteProgram(this.program);
      }
      if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
      if (this.fallbackCanvas.parentNode) this.fallbackCanvas.parentNode.removeChild(this.fallbackCanvas);
    }
  }

  global.WebGLAmbientRenderer = WebGLAmbientRenderer;
})(typeof globalThis !== "undefined" ? globalThis : window);
