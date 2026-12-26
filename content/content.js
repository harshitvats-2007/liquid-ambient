/* global chrome, LiquidAmbientShared, LiquidOpticalFilters, BarDetector, AudioReactiveEngine, ContrastAnalyzer, LiquidUpdater, WebGLAmbientRenderer, LiquidPhysics, LiquidSettingsPanel */
(function () {
  "use strict";

  if (window.__liquidAmbientLoaded) return;
  window.__liquidAmbientLoaded = true;

  const { DEFAULT_SETTINGS, PRESETS, OPTICAL_MODES, STORAGE_KEY, mergeSettings } = LiquidAmbientShared;
  const IS_YOUTUBE = /(^|\.)youtube\.com$/i.test(location.hostname);

  let settings = Object.assign({}, DEFAULT_SETTINGS);
  let filters = null;
  let renderer = null;
  let barDetector = null;
  let audioEngine = null;
  let contrastAnalyzer = null;
  let physics = null;
  let panel = null;
  let hostEl = null;
  let homeBgEl = null;
  let contrastVeil = null;
  let splitDivider = null;

  let lastFrameTs = performance.now();
  let lastRenderTs = 0;
  let fpsSmooth = 0;
  let lastVideoSrc = "";
  let lastChannelApplied = "";
  let saveTimer = 0;
  let windowFocused = true;
  let lowBattery = false;
  let splitDragging = false;
  let scrollDimSmooth = 0;

  function isShortsPage() {
    return IS_YOUTUBE && location.pathname.startsWith("/shorts/");
  }

  function isVideoAmbientPage() {
    if (!IS_YOUTUBE) return settings.enabledSites.includes(location.hostname);
    if (location.pathname === "/watch") return true;
    if (location.pathname.startsWith("/shorts/") && settings.enableShorts) return true;
    return false;
  }

  function isHomeBrowsePage() {
    return IS_YOUTUBE && !isVideoAmbientPage();
  }

  function isSupportedPage() {
    return isVideoAmbientPage();
  }

  function getCurrentChannelId() {
    if (!IS_YOUTUBE) return "";
    const link =
      document.querySelector("ytd-watch-flexy #owner #channel-name a[href]") ||
      document.querySelector("ytd-video-owner-renderer a[href*='/@']") ||
      document.querySelector("ytd-reel-player-header-renderer a[href]");
    if (!link) return "";
    const href = link.getAttribute("href") || "";
    const m = href.match(/\/(@[^/?#]+|channel\/[^/?#]+|c\/[^/?#]+)/);
    return m ? m[1] : "";
  }

  function applyPreset(presetId, silent = false) {
    const preset = PRESETS[presetId];
    if (!preset) return;
    const patch = Object.assign({}, preset);
    delete patch.label;
    updateSettings(patch);
    if (panel) {
      panel.lastPresetId = presetId;
      if (!silent) panel.toast(`Preset: ${preset.label}`);
      if (panel.isOpen) panel.renderTab();
    }
  }

  function applySplitClip() {
    if (!renderer || !splitDivider) return;
    const show = settings.enabled && isSupportedPage() && settings.splitCompare;
    splitDivider.classList.toggle("la-hidden", !show);
    if (show) {
      const pct = Math.max(5, Math.min(95, settings.splitPosition * 100));
      splitDivider.style.left = `${pct}%`;
      const clip = `inset(0 ${(100 - pct).toFixed(2)}% 0 0)`;
      renderer.canvas.style.clipPath = clip;
      renderer.fallbackCanvas.style.clipPath = clip;
    } else {
      renderer.canvas.style.clipPath = "none";
      renderer.fallbackCanvas.style.clipPath = "none";
    }
  }

  function applyRootClassesAndVars() {
    const html = document.documentElement;
    const active = settings.enabled && isVideoAmbientPage();
    const homeActive = settings.enabled && isHomeBrowsePage() && settings.enableHomeTheme;

    html.classList.toggle("la-active", active && IS_YOUTUBE);
    html.classList.toggle("la-home-active", homeActive);
    html.classList.toggle("la-generic-active", active && !IS_YOUTUBE);
    html.classList.toggle("la-liquid-ui", (active || homeActive) && IS_YOUTUBE && settings.liquidUiTheme);
    html.classList.toggle("la-liquid-header", (active || homeActive) && IS_YOUTUBE && settings.liquidUiTheme && settings.liquidHeader);
    html.classList.toggle("la-video-shadow", active && settings.videoShadow);
    html.classList.toggle("la-hide-theater-side", active && IS_YOUTUBE && settings.hideTheaterSide);
    html.classList.toggle("la-hide-scrollbars", settings.enabled && settings.hideScrollbars);

    const s = html.style;
    s.setProperty("--la-rim-opacity", String(settings.specularRim));
    s.setProperty("--la-chroma", String(settings.chromaticSplit));
    s.setProperty("--la-content-opacity", String(settings.contentOpacity / 100));
    s.setProperty("--la-video-brightness", String(settings.brightness / 100));
    s.setProperty("--la-video-contrast", String(settings.contrast / 100));
    s.setProperty("--la-video-saturation", String(settings.saturation / 100));

    if (filters) filters.update(settings);
    if (physics) physics.setSquish(settings.physicsSquish);
    if (panel) panel.syncHeader();
    if (hostEl) hostEl.style.opacity = active ? "1" : "0";
    if (renderer) {
      if (settings.useWebGL && renderer.mode !== "webgl") renderer.init(true);
      else if (!settings.useWebGL && renderer.mode === "webgl") renderer.init(false);
      renderer.canvas.style.opacity = active && renderer.mode === "webgl" ? "1" : "0";
      renderer.fallbackCanvas.style.opacity = active && renderer.mode === "2d" ? "1" : "0";
    }
    applySplitClip();
  }

  function updateSettings(patch) {
    // Turning Replace Black Bars ON ensures Fill Screen (Zoom/Crop) is OFF
    if (patch.removeBars === true && !("fillScreen" in patch)) {
      patch = Object.assign({}, patch, { fillScreen: false });
    }
    settings = mergeSettings(Object.assign({}, settings, patch));
    if (
      barDetector &&
      ("removeBars" in patch || "fillScreen" in patch || "barDetectionOffset" in patch ||
       "barManualTop" in patch || "barManualSide" in patch || "videoScale" in patch)
    ) {
      barDetector.forceNextScan();
      const v = getActiveVideo();
      if (v && renderer) {
        barDetector.scan(renderer.getSamplerCanvas(), settings, true);
        applyVideoCropAndScale(v, barDetector.crop);
      }
    }
    applyRootClassesAndVars();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        chrome.storage.sync.set({ [STORAGE_KEY]: settings });
      } catch (_) {
        // Ignore transient context errors
      }
    }, 90);
  }

  function isViewModeAllowed() {
    if (!IS_YOUTUBE) return true;
    if (isShortsPage()) return settings.enableShorts;
    if (document.fullscreenElement) return settings.enableFullscreen;
    const flexy = document.querySelector("ytd-watch-flexy");
    if (flexy && flexy.hasAttribute("theater")) return settings.enableTheater;
    return settings.enableSmall;
  }

  function getActiveVideo() {
    if (IS_YOUTUBE) {
      if (isShortsPage()) {
        // Try shared Shorts player first, then active reel, then closest visible video to center
        const shared = document.querySelector("#shorts-player video");
        if (shared && shared.readyState >= 2) return shared;
        const activeShort = document.querySelector("ytd-reel-video-renderer[is-active] video");
        if (activeShort && activeShort.readyState >= 2) return activeShort;
        const cx = window.innerWidth / 2;
        const cy = window.innerHeight / 2;
        let closest = null;
        let bestScore = Infinity;
        document.querySelectorAll("ytd-shorts video, video.html5-main-video").forEach((v) => {
          if (v.readyState < 2) return;
          const r = v.getBoundingClientRect();
          if (r.width < 120 || r.height < 180) return;
          const d = Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy);
          if (d < bestScore) { bestScore = d; closest = v; }
        });
        if (closest) return closest;
      }
      const ytVid =
        document.querySelector("#movie_player video.html5-main-video") ||
        document.querySelector("ytd-watch-flexy video");
      if (ytVid) return ytVid;
    }
    // Universal HTML5 video selector: pick the largest visible playing/ready <video>
    let best = null;
    let bestArea = 0;
    document.querySelectorAll("video").forEach((v) => {
      if (v.readyState < 2) return;
      const r = v.getBoundingClientRect();
      if (r.width < 120 || r.height < 80) return;
      const area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        best = v;
      }
    });
    return best;
  }

  /**
   * Never auto-crop or zoom the actual video picture when Replace Black Bars is ON!
   * Instead:
   * - Use clip-path: inset(...) ONLY on baked-in black/colored bar pixels so those
   *   bars turn transparent and reveal our living liquid ambient light behind them.
   * - Only zoom/scale if the user explicitly moves Video Scale or enables Fill Screen.
   */
  function applyVideoCropAndScale(video, crop) {
    let base = settings.videoScale / 100;

    // ONLY zoom/crop if the user explicitly turned on Fill Screen (Zoom)
    if (settings.fillScreen && video) {
      const container = document.fullscreenElement || document.querySelector("#movie_player") || video.parentElement;
      if (container) {
        const cRect = container.getBoundingClientRect();
        const vw = video.videoWidth || 0;
        const vh = video.videoHeight || 0;
        if (cRect.width > 100 && cRect.height > 80 && vw > 0 && vh > 0) {
          const cAspect = cRect.width / cRect.height;
          const vAspect = vw / vh;
          const ratioGap = cAspect > vAspect ? cAspect / vAspect : vAspect / cAspect;
          base *= ratioGap;
        }
      }
    }

    const scaleNum = Math.min(2.1, Math.max(0.75, base));
    const scaleStr = scaleNum.toFixed(4);
    // Only apply CSS scale transform when actually != 1.000 (keeps video pixel-sharp & uncropped)
    const transformStr = Math.abs(scaleNum - 1) > 0.002 ? `scale(${scaleStr})` : "none";
    const hasCrop =
      (settings.removeBars || settings.barManualTop > 0 || settings.barManualSide > 0) &&
      !settings.fillScreen &&
      (crop.top > 0.025 || crop.right > 0.025 || crop.bottom > 0.025 || crop.left > 0.025);

    const clipStr = hasCrop
      ? `inset(${(crop.top * 100).toFixed(2)}% ${(crop.right * 100).toFixed(2)}% ${(crop.bottom * 100).toFixed(2)}% ${(crop.left * 100).toFixed(2)}%)`
      : "none";

    document.documentElement.style.setProperty("--la-video-scale", scaleStr);
    document.documentElement.style.setProperty("--la-video-transform", transformStr);
    document.documentElement.style.setProperty("--la-video-clip", clipStr);
    const playerEl = document.querySelector("#movie_player");
    if (playerEl) {
      playerEl.style.setProperty("--la-video-scale", scaleStr);
      playerEl.style.setProperty("--la-video-transform", transformStr);
      playerEl.style.setProperty("--la-video-clip", clipStr);
    }
    if (document.fullscreenElement && document.fullscreenElement.style) {
      document.fullscreenElement.style.setProperty("--la-video-scale", scaleStr);
      document.fullscreenElement.style.setProperty("--la-video-transform", transformStr);
      document.fullscreenElement.style.setProperty("--la-video-clip", clipStr);
    }
  }

  /**
   * Always mounts hostEl directly inside #movie_player during fullscreen (including
   * ytp-fullscreen, F11, or Top Layer ytd-app/ytd-watch-flexy fullscreen) so the live
   * WebGL liquid ambient glow directly replaces black top/bottom/side bars right behind
   * <video> with ZERO cropping. Returns hostEl to document.body outside fullscreen.
   */
  function syncAmbientHostMount() {
    if (!hostEl) return;
    const playerEl = IS_YOUTUBE ? document.querySelector("#movie_player") : null;
    const inPlayerFS =
      playerEl &&
      (Boolean(document.fullscreenElement) ||
        playerEl.classList.contains("ytp-fullscreen") ||
        (window.innerHeight >= screen.height - 2 && window.innerWidth >= screen.width - 2 && playerEl.getBoundingClientRect().height >= window.innerHeight * 0.9));

    if (inPlayerFS) {
      if (hostEl.parentNode !== playerEl) {
        playerEl.prepend(hostEl);
      }
      hostEl.classList.add("la-in-fullscreen");
    } else {
      if (hostEl.parentNode !== document.body) {
        document.body.prepend(hostEl);
      }
      hostEl.classList.remove("la-in-fullscreen");
    }
  }

  function getVideoViewportUV(video, crop) {
    const hostRect = hostEl ? hostEl.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    const vw = Math.max(1, hostRect.width || window.innerWidth);
    const vh = Math.max(1, hostRect.height || window.innerHeight);
    const rect = video.getBoundingClientRect();
    if (rect.width < 80 || rect.height < 50) return null;

    // Inset UV box to match the TRUE picture boundary (excluding baked-in black bars)
    const c = settings.removeBars && crop ? crop : { top: 0, right: 0, bottom: 0, left: 0 };
    const left = rect.left - hostRect.left + rect.width * c.left;
    const top = rect.top - hostRect.top + rect.height * c.top;
    const right = rect.right - hostRect.left - rect.width * c.right;
    const bottom = rect.bottom - hostRect.top - rect.height * c.bottom;
    return [left / vw, top / vh, right / vw, bottom / vh];
  }

  let lastKillTs = 0;
  let shortsObserver = null;

  /**
   * Aggressively removes YouTube Shorts' fading black backdrop rectangle
   * (handles opaque background colors, CSS gradients, huge box-shadows,
   * built-in Shorts ambient/cinematic <canvas> elements, and open Shadow DOM).
   */
  function clearOpaqueShortsAncestors(video) {
    if (!video || !isShortsPage()) return;
    const vRect = video.getBoundingClientRect();
    const minW = Math.max(180, vRect.width * 0.72);
    const minH = Math.max(240, vRect.height * 0.45);

    const markTransparent = (el) => {
      if (el.classList.contains("la-killed-bg")) return;
      el.classList.add("la-killed-bg");
      el.style.setProperty("background", "transparent", "important");
      el.style.setProperty("background-color", "transparent", "important");
      el.style.setProperty("background-image", "none", "important");
      el.style.setProperty("box-shadow", "none", "important");
    };

    const isDarkColor = (str) => {
      if (!str || str === "transparent" || str === "rgba(0, 0, 0, 0)") return false;
      const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/);
      if (!m) return false;
      const alpha = m[4] === undefined ? 1 : Number(m[4]);
      if (alpha < 0.08) return false;
      const lum = 0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3]);
      return lum < 56;
    };

    const inspectNode = (el) => {
      if (!el || el.nodeType !== 1) return;
      if (el.id === "la-optical-svg-defs" || el.classList.contains("la-ambient-host")) return;
      const tag = el.tagName;
      if (tag === "VIDEO" || tag === "IMG" || tag === "SVG" || tag === "PATH" || tag === "BUTTON" || tag === "A") return;
      if (el.closest("#actions, #subscribe-button, .navigation-button, yt-subscribe-button-view-model, .la-panel")) return;

      // Kill YouTube's built-in Shorts ambient / fade-to-black <canvas>
      if (tag === "CANVAS") {
        el.style.setProperty("display", "none", "important");
        el.style.setProperty("opacity", "0", "important");
        return;
      }

      const cs = getComputedStyle(el);
      const hasDarkBg = isDarkColor(cs.backgroundColor);
      const hasGrad = cs.backgroundImage && cs.backgroundImage !== "none" && !/url\(/i.test(cs.backgroundImage);
      const hasHugeShadow = cs.boxShadow && cs.boxShadow !== "none" && /rgba?\(\s*(?:0|1[0-9]|2[0-9]|3[0-9])\s*,/.test(cs.boxShadow) && !el.matches("#shorts-player, #short-video-container, .player-container");

      if (hasDarkBg || hasGrad || hasHugeShadow) {
        const r = el.getBoundingClientRect();
        if (r.width >= minW && r.height >= minH) {
          markTransparent(el);
        }
      }
      if (el.shadowRoot) {
        el.shadowRoot.querySelectorAll("*").forEach(inspectNode);
      }
    };

    // 1. Walk ALL ancestors of <video> up to <body>
    let anc = video.parentElement;
    while (anc && anc !== document.body && anc !== document.documentElement) {
      inspectNode(anc);
      // Force-clear ancestor backgrounds directly too
      const cs = getComputedStyle(anc);
      if (isDarkColor(cs.backgroundColor) || (cs.backgroundImage && cs.backgroundImage !== "none")) {
        markTransparent(anc);
      }
      if (anc.shadowRoot) anc.shadowRoot.querySelectorAll("*").forEach(inspectNode);
      anc = anc.parentElement;
    }

    // 2. Scan ALL big elements inside ytd-shorts (catches sibling backdrop layers that fade in later)
    const shortsRoot = document.querySelector("ytd-shorts") || document.querySelector("#shorts-container");
    if (shortsRoot) {
      shortsRoot.querySelectorAll("*").forEach(inspectNode);
      // Attach throttled MutationObserver once (prevents re-entrancy loops)
      if (!shortsObserver) {
        let pending = false;
        shortsObserver = new MutationObserver(() => {
          if (pending) return;
          pending = true;
          requestAnimationFrame(() => {
            pending = false;
            const v = getActiveVideo();
            if (v && isShortsPage()) clearOpaqueShortsAncestors(v);
          });
        });
        shortsObserver.observe(shortsRoot, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["class", "style", "is-active", "hidden"]
        });
      }
    }
  }

  function loop(ts) {
    requestAnimationFrame(loop);

    // Smart battery / hidden tab saver
    if (settings.smartBatterySaver && document.hidden) return;

    const dtSec = Math.min(0.1, Math.max(0.001, (ts - lastFrameTs) / 1000));
    lastFrameTs = ts;

    if (settings.enabled && settings.liquidUiTheme && (isVideoAmbientPage() || (isHomeBrowsePage() && settings.enableHomeTheme))) {
      filters.tick(dtSec);
    }

    if (panel && IS_YOUTUBE && !isShortsPage()) panel.ensurePlayerButton();

    const allowed = settings.enabled && isSupportedPage() && isViewModeAllowed();
    if (!allowed) {
      if (hostEl) hostEl.style.opacity = "0";
      return;
    }

    const video = getActiveVideo();
    if (!video || video.readyState < 2) {
      if (hostEl) hostEl.style.opacity = "0";
      return;
    }

    if (video.currentSrc !== lastVideoSrc) {
      lastVideoSrc = video.currentSrc;
      barDetector.reset();
      if (isShortsPage()) {
        clearOpaqueShortsAncestors(video);
        lastKillTs = ts;
      }
    }
    if (isShortsPage() && ts - lastKillTs > 220) {
      clearOpaqueShortsAncestors(video);
      lastKillTs = ts;
    }

    // Per-channel auto-preset check
    const ch = getCurrentChannelId();
    if (ch && ch !== lastChannelApplied) {
      lastChannelApplied = ch;
      const pinned = settings.channelPresets && settings.channelPresets[ch];
      if (pinned && PRESETS[pinned]) {
        applyPreset(pinned, true);
        if (panel) panel.toast(`Auto preset for ${ch}: ${PRESETS[pinned].label}`);
      }
    }

    // Effective FPS (respects smart battery / unfocused throttling)
    let effFps = settings.fpsLimit;
    if (settings.smartBatterySaver) {
      if (lowBattery) effFps = Math.min(effFps, 12);
      else if (!windowFocused) effFps = Math.min(effFps, 10);
    }
    const minIntervalMs = 1000 / Math.max(5, effFps);
    if (ts - lastRenderTs < minIntervalMs) return;

    const isStatic = video.paused || video.ended;
    if (settings.saveEnergyStatic && isStatic && ts - lastRenderTs < 420) return;

    syncAmbientHostMount();
    const videoUV = getVideoViewportUV(video, barDetector.crop);
    if (!videoUV) {
      if (hostEl) hostEl.style.opacity = "0";
      return;
    }

    if (hostEl) hostEl.style.opacity = "1";
    const activeCanvas = renderer.mode === "webgl" ? renderer.canvas : renderer.fallbackCanvas;
    const otherCanvas = renderer.mode === "webgl" ? renderer.fallbackCanvas : renderer.canvas;
    activeCanvas.style.opacity = "1";
    otherCanvas.style.opacity = "0";

    // Scroll-aware reading mode (smoothly calms intensity when reading comments)
    const targetScrollDim =
      settings.scrollReadingMode && IS_YOUTUBE && !isShortsPage()
        ? Math.min(1, Math.max(0, (window.scrollY - 120) / 480))
        : 0;
    scrollDimSmooth += (targetScrollDim - scrollDimSmooth) * 0.16;

    // Audio-reactive caustics & rim pulse
    audioEngine.ensureConnected(video, settings.audioReactive);
    const audio = audioEngine.sample(settings.audioReactive, settings.audioStrength);

    // Analyze luminance for auto-contrast & scene-cut flash protection
    const contrast = contrastAnalyzer.analyze(renderer.getSamplerCanvas());
    const html = document.documentElement;
    if (settings.autoContrast) {
      const scrim = Math.max(0, Math.min(0.42, (contrast.avgLum - 0.34) * 0.72));
      const shadowA = Math.max(0.5, Math.min(0.95, 0.55 + contrast.avgLum * 0.4));
      html.style.setProperty("--la-auto-scrim", scrim.toFixed(3));
      html.style.setProperty("--la-text-shadow-a", shadowA.toFixed(2));
      html.setAttribute("data-la-tone", contrast.tone);
    } else {
      html.style.setProperty("--la-auto-scrim", "0");
      html.removeAttribute("data-la-tone");
    }

    const dtDraw = (ts - lastRenderTs) / 1000 || dtSec;
    lastRenderTs = ts;

    const hostRect = hostEl ? hostEl.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight };
    const drawMs = renderer.render(video, settings, videoUV, barDetector.crop, dtDraw, {
      bass: audio.bass,
      energy: audio.energy,
      scrollDim: scrollDimSmooth,
      flashDamp: contrast.flashDamp,
      hostW: hostRect.width,
      hostH: hostRect.height
    });

    barDetector.scan(renderer.getSamplerCanvas(), settings);
    if (IS_YOUTUBE) {
      applyVideoCropAndScale(video, barDetector.crop);
    }

    const instFps = 1 / Math.max(0.008, dtDraw);
    fpsSmooth = fpsSmooth ? fpsSmooth * 0.85 + instFps * 0.15 : instFps;
    panel.updateStats({
      fps: fpsSmooth,
      drawMs,
      mode: renderer.mode,
      ior: settings.ior,
      opticalMode: settings.opticalMode,
      tone: contrast.tone,
      bass: audio.bass,
      crop: barDetector.crop
    });
  }

  function mountSplitDivider() {
    const div = document.createElement("div");
    div.className = "la-split-divider la-hidden";
    div.innerHTML =
      `<span class="la-split-tag la-split-tag-l">LIQUID</span>` +
      `<span class="la-split-tag la-split-tag-r">ORIGINAL</span>` +
      `<div class="la-split-handle">⇄</div>`;
    div.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      splitDragging = true;
    });
    window.addEventListener("pointermove", (e) => {
      if (!splitDragging) return;
      const pos = Math.max(0.05, Math.min(0.95, e.clientX / Math.max(1, window.innerWidth)));
      settings.splitPosition = pos;
      applySplitClip();
    }, { passive: true });
    window.addEventListener("pointerup", () => {
      if (!splitDragging) return;
      splitDragging = false;
      updateSettings({ splitPosition: settings.splitPosition });
    }, { passive: true });
    document.body.appendChild(div);
    splitDivider = div;
  }

  function bindHotkeys() {
    window.addEventListener("keydown", (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || (e.target && e.target.isContentEditable)) return;

      const k = e.key.toLowerCase();
      if (k === "l") {
        e.preventDefault();
        panel.toggle();
      } else if (k === "a") {
        e.preventDefault();
        updateSettings({ enabled: !settings.enabled });
        panel.toast(settings.enabled ? "Liquid Ambient ON" : "Liquid Ambient OFF");
      } else if (k === "b") {
        e.preventDefault();
        updateSettings({ removeBars: !settings.removeBars });
        panel.toast(settings.removeBars ? "Bar Removal ON" : "Bar Removal OFF");
      } else if (k === "s") {
        e.preventDefault();
        updateSettings({ splitCompare: !settings.splitCompare });
        panel.toast(settings.splitCompare ? "Split Compare ON" : "Split Compare OFF");
      } else if (k === "m") {
        e.preventDefault();
        const idx = OPTICAL_MODES.indexOf(settings.opticalMode);
        const next = OPTICAL_MODES[(idx + 1) % OPTICAL_MODES.length];
        updateSettings({ opticalMode: next });
        panel.toast(`Mode: ${next.toUpperCase()}`);
      } else if (k === "p") {
        e.preventDefault();
        const keys = Object.keys(PRESETS);
        const idx = keys.indexOf(panel.lastPresetId);
        const next = keys[(idx + 1) % keys.length];
        applyPreset(next);
      }
    });
  }

  function initBatteryAndFocus() {
    window.addEventListener("focus", () => { windowFocused = true; });
    window.addEventListener("blur", () => { windowFocused = false; });
    if (navigator.getBattery) {
      navigator.getBattery().then((bat) => {
        const sync = () => { lowBattery = !bat.charging && bat.level <= 0.22; };
        sync();
        bat.addEventListener("levelchange", sync);
        bat.addEventListener("chargingchange", sync);
      }).catch(() => {});
    }
  }

  /**
   * Home / Browse Thumbnail Hover Ambient Wash:
   * Hovering any video or Short card softly tints the liquid Home background
   * to match that thumbnail's dominant colors (or a smooth deterministic accent
   * palette if the CDN image blocks canvas reads).
   */
  function bindHomeThumbnailHover() {
    if (!IS_YOUTUBE) return;
    const probeCanvas = document.createElement("canvas");
    probeCanvas.width = 12;
    probeCanvas.height = 8;
    const pCtx = probeCanvas.getContext("2d", { willReadFrequently: true });
    let lastCard = null;

    const setBgColors = (c1, c2) => {
      const s = document.documentElement.style;
      s.setProperty("--la-hover-r1", String(c1[0]));
      s.setProperty("--la-hover-g1", String(c1[1]));
      s.setProperty("--la-hover-b1", String(c1[2]));
      s.setProperty("--la-hover-r2", String(c2[0]));
      s.setProperty("--la-hover-g2", String(c2[1]));
      s.setProperty("--la-hover-b2", String(c2[2]));
    };

    const fallbackPalette = (str) => {
      let h = 0;
      for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
      const hue1 = h % 360;
      const hue2 = (hue1 + 78) % 360;
      const hslToRgb = (hue) => {
        const x = (1 - Math.abs(((hue / 60) % 2) - 1));
        const sector = Math.floor(hue / 60);
        const rgb = [
          [1, x, 0], [x, 1, 0], [0, 1, x],
          [0, x, 1], [x, 0, 1], [1, 0, x]
        ][sector % 6];
        return rgb.map((v) => Math.round(v * 230 + 20));
      };
      return [hslToRgb(hue1), hslToRgb(hue2)];
    };

    document.addEventListener("pointerover", (e) => {
      if (!settings.enabled || !settings.enableHomeTheme || !isHomeBrowsePage()) return;
      const card = e.target && e.target.closest
        ? e.target.closest("ytd-rich-item-renderer, ytd-video-renderer, ytm-shorts-lockup-view-model, ytd-reel-item-renderer")
        : null;
      if (!card || card === lastCard) return;
      lastCard = card;

      const img = card.querySelector("img[src]");
      if (!img || !img.complete || !img.naturalWidth) {
        const [a, b] = fallbackPalette(card.textContent.slice(0, 32));
        setBgColors(a, b);
        return;
      }

      try {
        pCtx.drawImage(img, 0, 0, 12, 8);
        const d = pCtx.getImageData(0, 0, 12, 8).data;
        let r1 = 0, g1 = 0, b1 = 0, n1 = 0;
        let r2 = 0, g2 = 0, b2 = 0, n2 = 0;
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 12; x++) {
            const i = (y * 12 + x) * 4;
            if (x < 6) { r1 += d[i]; g1 += d[i + 1]; b1 += d[i + 2]; n1++; }
            else { r2 += d[i]; g2 += d[i + 1]; b2 += d[i + 2]; n2++; }
          }
        }
        setBgColors(
          [Math.round(r1 / n1), Math.round(g1 / n1), Math.round(b1 / n1)],
          [Math.round(r2 / n2), Math.round(g2 / n2), Math.round(b2 / n2)]
        );
      } catch (_) {
        const [a, b] = fallbackPalette(img.src);
        setBgColors(a, b);
      }
    }, { passive: true });
  }

  function bootstrap() {
    filters = new LiquidOpticalFilters("la");
    filters.mount(document.documentElement);

    // Living optical liquid background for YouTube Home / Subscriptions / Search
    if (IS_YOUTUBE) {
      homeBgEl = document.createElement("div");
      homeBgEl.className = "la-home-bg";
      homeBgEl.setAttribute("aria-hidden", "true");
      homeBgEl.innerHTML = `<div class="la-home-caustics"></div>`;
      document.body.prepend(homeBgEl);
      bindHomeThumbnailHover();
    }

    hostEl = document.createElement("div");
    hostEl.className = "la-ambient-host";
    renderer = new WebGLAmbientRenderer();
    hostEl.appendChild(renderer.canvas);
    hostEl.appendChild(renderer.fallbackCanvas);

    contrastVeil = document.createElement("div");
    contrastVeil.className = "la-contrast-veil";
    hostEl.appendChild(contrastVeil);

    document.body.prepend(hostEl);

    barDetector = new BarDetector();
    audioEngine = new AudioReactiveEngine();
    contrastAnalyzer = new ContrastAnalyzer();
    physics = new LiquidPhysics({ squishFactor: settings.physicsSquish });

    mountSplitDivider();

    panel = new LiquidSettingsPanel({
      getSettings: () => settings,
      updateSettings,
      physics,
      getChannelId: getCurrentChannelId,
      onApplyPreset: (id) => applyPreset(id),
      onCheckUpdate: (force) => LiquidUpdater.checkForUpdates(settings, force)
    });
    panel.mount();

    chrome.storage.sync.get([STORAGE_KEY], (res) => {
      settings = mergeSettings(res[STORAGE_KEY]);
      applyRootClassesAndVars();
      if (settings.checkUpdates && settings.updateRepo) {
        LiquidUpdater.checkForUpdates(settings, false).then((info) => {
          if (info && info.hasUpdate) panel.showUpdateNotice(info);
        });
      }
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === "sync" && changes[STORAGE_KEY]) {
        settings = mergeSettings(changes[STORAGE_KEY].newValue);
        applyRootClassesAndVars();
        if (panel && panel.isOpen) panel.renderTab();
      }
    });

    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || !msg.type) return;
      if (msg.type === "LA_OPEN_PANEL") {
        panel.toggle(true);
        sendResponse({ ok: true });
      } else if (msg.type === "LA_TOGGLE_PANEL") {
        panel.toggle();
        sendResponse({ ok: true });
      }
    });

    window.addEventListener("yt-navigate-finish", () => {
      barDetector.reset();
      lastChannelApplied = "";
      if (shortsObserver) { shortsObserver.disconnect(); shortsObserver = null; }
      applyRootClassesAndVars();
      setTimeout(() => {
        if (!isShortsPage()) panel.ensurePlayerButton();
        else {
          const v = getActiveVideo();
          if (v) clearOpaqueShortsAncestors(v);
        }
      }, 350);
    });

    // Move ambient host into/out of fullscreen Top Layer & re-scan bars immediately
    document.addEventListener("fullscreenchange", () => {
      syncAmbientHostMount();
      if (barDetector) barDetector.forceNextScan();
      const v = getActiveVideo();
      if (v && renderer && settings.enabled) {
        barDetector.scan(renderer.getSamplerCanvas(), settings, true);
        applyVideoCropAndScale(v, barDetector.crop);
      }
      applyRootClassesAndVars();
    });

    bindHotkeys();
    initBatteryAndFocus();
    applyRootClassesAndVars();
    requestAnimationFrame(loop);
  }

  if (document.body) bootstrap();
  else document.addEventListener("DOMContentLoaded", bootstrap, { once: true });
})();
