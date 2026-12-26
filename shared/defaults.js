(function (global) {
  "use strict";

  const DEFAULT_SETTINGS = {
    // Master toggle & view modes
    enabled: true,
    enableSmall: true,
    enableTheater: true,
    enableFullscreen: true,
    enableShorts: true,
    enableHomeTheme: true,    // liquid optical theme + hover ambient glow on Home/Browse/Search

    // Optical layout mode: "full" | "halo" | "horizon"
    opticalMode: "full",

    // Ambient optical glow & WebGL IOR lens (full-viewport video ambient)
    useWebGL: true,
    spread: 260,              // ambient expansion strength / reach across page
    edgeSize: 0.28,           // fraction of frame edge sampled for ambient light
    fadeOutStart: 0.28,       // where falloff begins (0..0.9)
    fadeOutCurve: 1.35,       // smooth wide falloff across full page
    fadeInDuration: 0.35,     // seconds for frame smoothing / fade-in
    intensity: 0.96,          // overall ambient opacity / luminance boost
    ior: 1.38,                // Index of Refraction (1.33 water -> 1.50 glass/crown)
    lensCurvature: 0.52,      // curved-lens refraction strength on ambient light
    caustics: 0.34,           // inner caustic shimmer intensity
    chromaticSplit: 0.48,     // cyan/magenta chromatic aberration edge split (0..1.5)
    debanding: 0.38,          // blue-noise style dithering to prevent color banding
    flickerReduction: 0.48,   // temporal luminance damping
    smoothMotion: 0.62,       // frame blending strength (0..0.92)
    fpsLimit: 30,             // max ambient update rate (5..60)
    saveEnergyStatic: true,   // pause extra updates on paused/static videos
    smartBatterySaver: true,  // auto-throttle on hidden tab, blur, or low battery

    // Smart visual upgrades (v2.0)
    autoContrast: true,       // adapt text scrim & readability to video brightness
    audioReactive: false,     // audio-reactive caustics & chromatic rim pulse
    audioStrength: 0.7,       // bass/energy reactivity multiplier (0..1.5)
    flashProtection: true,    // damp sudden scene cuts & bright strobe flashes
    scrollReadingMode: true,  // calm ambient intensity while scrolling into comments
    splitCompare: false,      // draggable before/after split divider
    splitPosition: 0.5,       // 0..1 horizontal divider fraction

    // Pure transparent liquid UI (ZERO FROST / ZERO BLUR)
    liquidUiTheme: true,      // apply pure transparent liquid refraction to YT surfaces
    refractionScale: 16,      // SVG feDisplacementMap scale for liquid UI
    turbulenceFreq: 0.014,    // SVG feTurbulence base frequency
    turbulenceSpeed: 0.40,    // subtle liquid shimmer animation speed
    specularRim: 0.85,        // bright water-droplet rim highlight strength
    physicsSquish: 0.55,      // hover/press velocity squish-and-stretch on buttons

    // Directions (light emission sides)
    dirTop: true,
    dirRight: true,
    dirBottom: true,
    dirLeft: true,

    // Black & colored bar detection + layout
    removeBars: false,
    fillScreen: false,
    barDetectionOffset: 0.04, // threshold sensitivity
    barDetectionAverage: 12,  // samples across edge
    barManualTop: 0,          // manual % crop (0..25)
    barManualSide: 0,         // manual % crop (0..25)
    videoScale: 100,          // % scale (75..135)
    videoShadow: false,       // subtle optical outer rim shadow on player

    // Video color filters
    brightness: 100,          // %
    contrast: 100,            // %
    saturation: 108,          // %
    vibrance: 18,             // ambient vibrance boost (0..100)

    // Page integration (zero-frost)
    liquidHeader: true,       // transform YouTube masthead into clear refractive strip
    contentOpacity: 96,       // % opacity of page cards/panels
    hideTheaterSide: false,   // declutter related elements in theater mode
    hideScrollbars: false,    // clean minimal scrollbars
    showStats: false,         // live FPS / frametime / IOR / bar / audio stats HUD

    // Per-channel presets & universal HTML5 video sites
    channelPresets: {},       // { "@handle": "water" | "crown" | "prism" | "calm" }
    enabledSites: [],         // additional hostnames enabled via popup

    // Optional GitHub Releases update checker (runs only if repo is set)
    checkUpdates: true,
    updateRepo: "harshitvats-2007/liquid-ambient",

    // Developer support & feedback links
    supportUrl: "https://buymeacoffee.com/harshitvats",
    feedbackUrl: "https://github.com/harshitvats-2007/liquid-ambient/issues/new"
  };

  const PRESETS = {
    water: {
      label: "Clear Water",
      ior: 1.33,
      lensCurvature: 0.48,
      chromaticSplit: 0.38,
      caustics: 0.55,
      refractionScale: 16,
      turbulenceFreq: 0.015,
      spread: 250,
      intensity: 0.92,
      fadeOutCurve: 1.45
    },
    crown: {
      label: "Crisp Lens",
      ior: 1.42,
      lensCurvature: 0.68,
      chromaticSplit: 0.65,
      caustics: 0.45,
      refractionScale: 22,
      turbulenceFreq: 0.012,
      spread: 280,
      intensity: 0.98,
      fadeOutCurve: 1.3
    },
    prism: {
      label: "Prism",
      ior: 1.50,
      lensCurvature: 0.85,
      chromaticSplit: 1.20,
      caustics: 0.72,
      refractionScale: 28,
      turbulenceFreq: 0.018,
      spread: 320,
      intensity: 1.08,
      fadeOutCurve: 1.15
    },
    calm: {
      label: "Subtle",
      ior: 1.35,
      lensCurvature: 0.25,
      chromaticSplit: 0.20,
      caustics: 0.18,
      refractionScale: 10,
      turbulenceFreq: 0.008,
      spread: 190,
      intensity: 0.72,
      fadeOutCurve: 1.9
    }
  };

  const OPTICAL_MODES = ["full", "halo", "horizon"];

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function mergeSettings(raw) {
    const out = Object.assign({}, DEFAULT_SETTINGS);
    if (!raw || typeof raw !== "object") return out;
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
      if (key === "channelPresets" && raw[key] && typeof raw[key] === "object" && !Array.isArray(raw[key])) {
        const clean = {};
        for (const [ch, p] of Object.entries(raw[key])) {
          if (typeof ch === "string" && typeof p === "string" && PRESETS[p]) {
            clean[ch.slice(0, 80)] = p;
          }
        }
        out.channelPresets = clean;
      } else if (key === "enabledSites" && Array.isArray(raw[key])) {
        out.enabledSites = [...new Set(raw[key].filter((s) => typeof s === "string" && s.length < 120))];
      } else if (typeof raw[key] === typeof DEFAULT_SETTINGS[key]) {
        out[key] = raw[key];
      }
    }
    if (!OPTICAL_MODES.includes(out.opticalMode)) out.opticalMode = "full";
    out.ior = clamp(out.ior, 1.33, 1.5);
    out.fpsLimit = clamp(Math.round(out.fpsLimit), 5, 60);
    out.spread = clamp(out.spread, 40, 360);
    out.refractionScale = clamp(out.refractionScale, 0, 48);
    out.turbulenceFreq = clamp(out.turbulenceFreq, 0.002, 0.045);
    out.chromaticSplit = clamp(out.chromaticSplit, 0, 1.5);
    out.caustics = clamp(out.caustics, 0, 1.2);
    out.audioStrength = clamp(out.audioStrength, 0, 1.5);
    out.splitPosition = clamp(out.splitPosition, 0.05, 0.95);
    out.videoScale = clamp(out.videoScale, 75, 135);
    out.brightness = clamp(out.brightness, 50, 160);
    out.contrast = clamp(out.contrast, 50, 160);
    out.saturation = clamp(out.saturation, 0, 220);
    out.contentOpacity = clamp(out.contentOpacity, 40, 100);
    out.updateRepo = String(out.updateRepo || "").trim().slice(0, 120);
    // Migrate stale placeholder links saved by earlier installs
    if (!out.supportUrl || /buymeacoffee\.com\/yourname/i.test(out.supportUrl)) {
      out.supportUrl = DEFAULT_SETTINGS.supportUrl;
    }
    if (!out.feedbackUrl || /github\.com\/yourname\//i.test(out.feedbackUrl)) {
      out.feedbackUrl = DEFAULT_SETTINGS.feedbackUrl;
    }
    if (!out.updateRepo || /your-username|yourname/i.test(out.updateRepo)) {
      out.updateRepo = DEFAULT_SETTINGS.updateRepo;
    }
    return out;
  }

  const STORAGE_KEY = "liquidAmbientSettings";

  global.LiquidAmbientShared = {
    DEFAULT_SETTINGS,
    PRESETS,
    OPTICAL_MODES,
    STORAGE_KEY,
    clamp,
    mergeSettings
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
