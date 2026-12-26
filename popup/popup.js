/* global chrome, LiquidAmbientShared, LiquidOpticalFilters, LiquidPhysics */
(function () {
  "use strict";

  const { DEFAULT_SETTINGS, PRESETS, STORAGE_KEY, mergeSettings } = LiquidAmbientShared;

  let settings = Object.assign({}, DEFAULT_SETTINGS);
  let activeTab = null;
  let activeHost = "";

  const filters = new LiquidOpticalFilters("lp");
  filters.mount(document.documentElement);

  const physics = new LiquidPhysics({ squishFactor: settings.physicsSquish });

  let lastTs = performance.now();
  function animate(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    filters.tick(dt);
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);

  const SLIDERS = [
    ["ior", (v) => v.toFixed(2)],
    ["intensity", (v) => `${Math.round(v * 100)}%`],
    ["spread", (v) => `${v}px`],
    ["refractionScale", (v) => `${v}px`],
    ["chromaticSplit", (v) => v.toFixed(2)],
    ["caustics", (v) => `${Math.round(v * 100)}%`]
  ];

  const TOGGLES = [
    "autoContrast",
    "audioReactive",
    "flashProtection",
    "scrollReadingMode",
    "splitCompare",
    "removeBars",
    "enableShorts",
    "showStats"
  ];

  function save(patch) {
    settings = mergeSettings(Object.assign({}, settings, patch));
    syncUI();
    chrome.storage.sync.set({ [STORAGE_KEY]: settings });
  }

  function syncSiteButton() {
    const siteBtn = document.getElementById("siteBtn");
    if (!siteBtn || !activeHost || /(^|\.)youtube\.com$/i.test(activeHost)) {
      if (siteBtn) siteBtn.classList.add("lp-hidden");
      return;
    }
    const enabled = settings.enabledSites.includes(activeHost);
    siteBtn.classList.remove("lp-hidden");
    siteBtn.classList.toggle("is-on", enabled);
    siteBtn.textContent = enabled
      ? `Active on ${activeHost} (Disable)`
      : `Enable on ${activeHost}`;
  }

  function syncUI() {
    document.documentElement.style.setProperty("--la-rim-opacity", String(settings.specularRim));
    document.documentElement.style.setProperty("--la-chroma", String(settings.chromaticSplit));
    filters.update(settings);
    physics.setSquish(settings.physicsSquish);

    const powerBtn = document.getElementById("powerBtn");
    powerBtn.textContent = settings.enabled ? "ON" : "OFF";
    powerBtn.classList.toggle("is-on", settings.enabled);

    document.querySelectorAll(".lp-optmode").forEach((btn) => {
      btn.classList.toggle("is-on", btn.dataset.mode === settings.opticalMode);
    });

    for (const [key, fmt] of SLIDERS) {
      const el = document.getElementById(`sl-${key}`);
      const valEl = document.getElementById(`val-${key}`);
      if (el) el.value = String(settings[key]);
      if (valEl) valEl.textContent = fmt(settings[key]);
    }

    for (const key of TOGGLES) {
      const el = document.getElementById(`tg-${key}`);
      if (el) el.checked = Boolean(settings[key]);
    }

    const bmcBtn = document.getElementById("bmcBtn");
    const feedbackBtn = document.getElementById("feedbackBtn");
    if (bmcBtn) bmcBtn.href = settings.supportUrl || DEFAULT_SETTINGS.supportUrl;
    if (feedbackBtn) feedbackBtn.href = settings.feedbackUrl || DEFAULT_SETTINGS.feedbackUrl;

    syncSiteButton();
  }

  const bmcBtnEl = document.getElementById("bmcBtn");
  const feedbackBtnEl = document.getElementById("feedbackBtn");
  if (bmcBtnEl) physics.bindInteractive(bmcBtnEl);
  if (feedbackBtnEl) physics.bindInteractive(feedbackBtnEl);

  document.querySelectorAll(".lp-optmode").forEach((btn) => {
    physics.bindInteractive(btn);
    btn.addEventListener("click", () => save({ opticalMode: btn.dataset.mode }));
  });

  const presetBar = document.getElementById("presetBar");
  for (const [id, preset] of Object.entries(PRESETS)) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lp-pill";
    btn.dataset.preset = id;
    btn.textContent = preset.label;
    btn.addEventListener("click", () => {
      const patch = Object.assign({}, preset);
      delete patch.label;
      save(patch);
    });
    physics.bindInteractive(btn);
    presetBar.appendChild(btn);
  }

  const powerBtn = document.getElementById("powerBtn");
  physics.bindInteractive(powerBtn);
  powerBtn.addEventListener("click", () => save({ enabled: !settings.enabled }));

  for (const [key, fmt] of SLIDERS) {
    const el = document.getElementById(`sl-${key}`);
    const valEl = document.getElementById(`val-${key}`);
    if (!el) continue;
    el.addEventListener("input", () => {
      const v = Number(el.value);
      if (valEl) valEl.textContent = fmt(v);
      save({ [key]: v });
    });
  }

  for (const key of TOGGLES) {
    const el = document.getElementById(`tg-${key}`);
    if (!el) continue;
    el.addEventListener("change", () => save({ [key]: el.checked }));
  }

  // Per-site universal HTML5 video toggle (Twitch, Netflix, Vimeo, etc.)
  const siteBtn = document.getElementById("siteBtn");
  physics.bindInteractive(siteBtn);
  siteBtn.addEventListener("click", async () => {
    if (!activeHost || !activeTab) return;
    const exists = settings.enabledSites.includes(activeHost);
    if (exists) {
      save({ enabledSites: settings.enabledSites.filter((h) => h !== activeHost) });
      return;
    }
    const originPattern = `*://${activeHost}/*`;
    let granted = false;
    try {
      granted = await chrome.permissions.request({ origins: [originPattern] });
    } catch (_) {
      granted = false;
    }
    if (!granted) return;
    save({ enabledSites: [...settings.enabledSites, activeHost] });
    chrome.runtime.sendMessage({ type: "LA_INJECT_TAB", tabId: activeTab.id }, () => {
      window.close();
    });
  });

  const openBtn = document.getElementById("openPanelBtn");
  physics.bindInteractive(openBtn);
  openBtn.addEventListener("click", () => {
    if (!activeTab) {
      chrome.tabs.create({ url: "https://www.youtube.com" });
      return;
    }
    const supported =
      (activeHost && /(^|\.)youtube\.com$/i.test(activeHost)) ||
      settings.enabledSites.includes(activeHost);
    if (!supported) {
      chrome.tabs.create({ url: "https://www.youtube.com" });
      return;
    }
    chrome.tabs.sendMessage(activeTab.id, { type: "LA_OPEN_PANEL" }, () => {
      window.close();
    });
  });

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    activeTab = tabs && tabs[0] ? tabs[0] : null;
    if (activeTab && activeTab.url) {
      try {
        const u = new URL(activeTab.url);
        if (/^https?:$/.test(u.protocol)) activeHost = u.hostname;
      } catch (_) {
        activeHost = "";
      }
    }
    chrome.storage.sync.get([STORAGE_KEY], (res) => {
      settings = mergeSettings(res[STORAGE_KEY]);
      syncUI();
    });
  });
})();
