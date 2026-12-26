(function (global) {
  "use strict";

  const { DEFAULT_SETTINGS, PRESETS, mergeSettings } = global.LiquidAmbientShared;

  class LiquidSettingsPanel {
    constructor({ getSettings, updateSettings, physics, getChannelId, onApplyPreset, onCheckUpdate }) {
      this.getSettings = getSettings;
      this.updateSettings = updateSettings;
      this.physics = physics;
      this.getChannelId = getChannelId || (() => "");
      this.onApplyPreset = onApplyPreset || (() => {});
      this.onCheckUpdate = onCheckUpdate || (async () => ({ hasUpdate: false }));
      this.activeTab = "optics";
      this.root = null;
      this.bodyEl = null;
      this.statsEl = null;
      this.updateBanner = null;
      this.bmcLink = null;
      this.feedbackLink = null;
      this.ytpBtn = null;
      this.isOpen = false;
      this.dragging = false;
      this.dragOffsetX = 0;
      this.dragOffsetY = 0;
      this.lastPresetId = "crown";
      this.feedbackType = "bug";
    }

    mount() {
      if (this.root) return;

      const panel = document.createElement("aside");
      panel.className = "la-panel la-hidden";
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", "Liquid Ambient Settings");
      panel.innerHTML = `
        <div class="la-panel-header">
          <div class="la-brand">
            <span class="la-brand-dot"></span>
            <div>
              <div class="la-brand-title">Liquid Ambient</div>
              <div class="la-brand-sub">YouTube Ambient Light</div>
            </div>
          </div>
          <div class="la-header-actions">
            <button type="button" class="la-btn" data-action="toggle-power">ON</button>
            <button type="button" class="la-btn la-close-btn" data-action="close" title="Close (Alt+L)">✕</button>
          </div>
        </div>
        <div class="la-update-banner la-hidden"></div>
        <div class="la-presets"></div>
        <div class="la-tabs">
          <button type="button" class="la-tab is-active" data-tab="optics">Optics</button>
          <button type="button" class="la-tab" data-tab="video">Video</button>
          <button type="button" class="la-tab" data-tab="smart">Features</button>
          <button type="button" class="la-tab" data-tab="system">About</button>
        </div>
        <div class="la-panel-body"></div>
        <div class="la-panel-footer">
          <a class="la-btn la-bmc-btn" target="_blank" rel="noopener noreferrer" data-role="bmc">☕ Buy Me a Coffee</a>
          <a class="la-btn la-feedback-btn" target="_blank" rel="noopener noreferrer" data-role="feedback">Feedback</a>
        </div>
      `;

      document.body.appendChild(panel);
      this.root = panel;
      this.bodyEl = panel.querySelector(".la-panel-body");
      this.updateBanner = panel.querySelector(".la-update-banner");
      this.bmcLink = panel.querySelector('[data-role="bmc"]');
      this.feedbackLink = panel.querySelector('[data-role="feedback"]');

      this.physics.bindInteractive(this.bmcLink);
      this.physics.bindInteractive(this.feedbackLink);

      const presetsWrap = panel.querySelector(".la-presets");
      for (const [id, preset] of Object.entries(PRESETS)) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "la-preset";
        b.dataset.preset = id;
        b.textContent = preset.label;
        b.addEventListener("click", () => {
          this.lastPresetId = id;
          this.onApplyPreset(id);
          this.toast(`Preset: ${preset.label}`);
          this.renderTab();
        });
        this.physics.bindInteractive(b);
        presetsWrap.appendChild(b);
      }

      const powerBtn = panel.querySelector('[data-action="toggle-power"]');
      this.physics.bindInteractive(powerBtn);
      powerBtn.addEventListener("click", () => {
        const s = this.getSettings();
        this.updateSettings({ enabled: !s.enabled });
        this.syncHeader();
      });

      const closeBtn = panel.querySelector('[data-action="close"]');
      this.physics.bindInteractive(closeBtn);
      closeBtn.addEventListener("click", () => this.toggle(false));

      panel.querySelectorAll(".la-tab").forEach((tabBtn) => {
        this.physics.bindInteractive(tabBtn);
        tabBtn.addEventListener("click", () => {
          this.activeTab = tabBtn.dataset.tab;
          panel.querySelectorAll(".la-tab").forEach((t) =>
            t.classList.toggle("is-active", t === tabBtn)
          );
          this.renderTab();
        });
      });

      const header = panel.querySelector(".la-panel-header");
      header.addEventListener("pointerdown", (e) => {
        if (e.target.closest("button")) return;
        this.dragging = true;
        const rect = panel.getBoundingClientRect();
        this.dragOffsetX = e.clientX - rect.left;
        this.dragOffsetY = e.clientY - rect.top;
        panel.style.right = "auto";
        panel.style.left = `${rect.left}px`;
        panel.style.top = `${rect.top}px`;
      });
      window.addEventListener("pointermove", (e) => {
        if (!this.dragging) return;
        const x = Math.max(8, Math.min(window.innerWidth - panel.offsetWidth - 8, e.clientX - this.dragOffsetX));
        const y = Math.max(8, Math.min(window.innerHeight - 80, e.clientY - this.dragOffsetY));
        panel.style.left = `${x}px`;
        panel.style.top = `${y}px`;
      }, { passive: true });
      window.addEventListener("pointerup", () => { this.dragging = false; }, { passive: true });

      const stats = document.createElement("div");
      stats.className = "la-stats-hud la-hidden";
      document.body.appendChild(stats);
      this.statsEl = stats;

      this.syncHeader();
      this.renderTab();
    }

    showUpdateNotice(info) {
      if (!this.updateBanner || !info || !info.hasUpdate) return;
      this.updateBanner.textContent = "";
      const span = document.createElement("span");
      span.appendChild(document.createTextNode("Update "));
      const b = document.createElement("b");
      b.textContent = `v${String(info.latestVersion || "")}`;
      span.appendChild(b);
      span.appendChild(document.createTextNode(" available"));
      const a = document.createElement("a");
      a.href = /^https?:\/\//i.test(String(info.url || "")) ? info.url : "https://github.com/harshitvats-2007/liquid-ambient/releases/latest";
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = "Download";
      this.updateBanner.appendChild(span);
      this.updateBanner.appendChild(a);
      this.updateBanner.classList.remove("la-hidden");
    }

    ensurePlayerButton() {
      if (this.ytpBtn && this.ytpBtn.isConnected) return;
      const controls = document.querySelector("#movie_player .ytp-right-controls");
      if (!controls) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ytp-button la-ytp-btn";
      btn.title = "Liquid Ambient (Alt+L)";
      btn.setAttribute("aria-label", "Liquid Ambient Settings");
      btn.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M12 2.8C12 2.8 5.2 10.6 5.2 15.1C5.2 18.86 8.24 21.8 12 21.8C15.76 21.8 18.8 18.86 18.8 15.1C18.8 10.6 12 2.8 12 2.8Z"
                stroke="#ffffff" stroke-width="1.6" fill="rgba(110,245,255,0.12)"/>
          <path d="M8.8 14.8C8.8 13.0 9.8 11.4 10.8 10.1" stroke="#ffffff" stroke-width="1.4" stroke-linecap="round"/>
        </svg>
      `;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.toggle();
      });
      controls.insertBefore(btn, controls.firstChild);
      this.ytpBtn = btn;
    }

    toggle(force) {
      if (!this.root) this.mount();
      this.isOpen = typeof force === "boolean" ? force : !this.isOpen;
      this.root.classList.toggle("la-hidden", !this.isOpen);
      if (this.isOpen) {
        this.syncHeader();
        this.renderTab();
      }
    }

    syncHeader() {
      if (!this.root) return;
      const s = this.getSettings();
      const powerBtn = this.root.querySelector('[data-action="toggle-power"]');
      if (powerBtn) {
        powerBtn.textContent = s.enabled ? "ON" : "OFF";
        powerBtn.classList.toggle("is-on", s.enabled);
      }
      if (this.bmcLink) this.bmcLink.href = s.supportUrl || DEFAULT_SETTINGS.supportUrl;
      if (this.feedbackLink) this.feedbackLink.href = s.feedbackUrl || DEFAULT_SETTINGS.feedbackUrl;
      if (this.statsEl) {
        this.statsEl.classList.toggle("la-hidden", !(s.enabled && s.showStats));
      }
    }

    updateStats(info) {
      if (!this.statsEl || this.statsEl.classList.contains("la-hidden")) return;
      const scaleVal = getComputedStyle(document.documentElement).getPropertyValue("--la-video-scale").trim() || "1";
      const makeLine = (parts) => {
        const line = document.createElement("div");
        parts.forEach(([label, val], idx) => {
          if (idx > 0) line.appendChild(document.createTextNode(" · "));
          if (label) line.appendChild(document.createTextNode(`${label}: `));
          const b = document.createElement("b");
          b.textContent = val;
          line.appendChild(b);
        });
        return line;
      };
      this.statsEl.textContent = "";
      this.statsEl.appendChild(makeLine([
        ["FPS", info.fps.toFixed(1)],
        ["Draw", `${info.drawMs.toFixed(2)}ms`],
        ["", info.mode.toUpperCase()]
      ]));
      this.statsEl.appendChild(makeLine([
        ["IOR", info.ior.toFixed(2)],
        ["Layout", String(info.opticalMode)],
        ["Scale", `${Number(scaleVal).toFixed(2)}x`]
      ]));
      this.statsEl.appendChild(makeLine([
        ["Bars T/B", `${Math.round(info.crop.top * 100)}/${Math.round(info.crop.bottom * 100)}%`],
        ["L/R", `${Math.round(info.crop.left * 100)}/${Math.round(info.crop.right * 100)}%`]
      ]));
    }

    toast(msg) {
      const existing = document.querySelector(".la-toast");
      if (existing) existing.remove();
      const t = document.createElement("div");
      t.className = "la-toast";
      t.textContent = msg;
      document.body.appendChild(t);
      setTimeout(() => t.remove(), 1700);
    }

    _addGroup(container, title) {
      const el = document.createElement("div");
      el.className = "la-group-label";
      el.textContent = title;
      container.appendChild(el);
    }

    _addToggle(container, key, label) {
      const s = this.getSettings();
      const row = document.createElement("div");
      row.className = "la-row la-row-inline";
      const labelSpan = document.createElement("span");
      labelSpan.textContent = label;
      const switchLabel = document.createElement("label");
      switchLabel.className = "la-switch";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = Boolean(s[key]);
      const track = document.createElement("span");
      track.className = "la-switch-track";
      switchLabel.appendChild(input);
      switchLabel.appendChild(track);
      row.appendChild(labelSpan);
      row.appendChild(switchLabel);
      input.addEventListener("change", () => {
        this.updateSettings({ [key]: input.checked });
        this.syncHeader();
      });
      container.appendChild(row);
    }

    _addSlider(container, key, label, min, max, step, fmt) {
      const s = this.getSettings();
      const row = document.createElement("div");
      row.className = "la-row";
      const head = document.createElement("div");
      head.className = "la-row-head";
      const labelSpan = document.createElement("span");
      labelSpan.textContent = label;
      const valEl = document.createElement("span");
      valEl.className = "la-val";
      valEl.textContent = fmt ? fmt(s[key]) : String(s[key]);
      head.appendChild(labelSpan);
      head.appendChild(valEl);
      const input = document.createElement("input");
      input.className = "la-slider";
      input.type = "range";
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(s[key]);
      row.appendChild(head);
      row.appendChild(input);
      input.addEventListener("input", () => {
        const v = Number(input.value);
        valEl.textContent = fmt ? fmt(v) : String(v);
        this.updateSettings({ [key]: v });
      });
      container.appendChild(row);
    }

    renderTab() {
      if (!this.bodyEl) return;
      const s = this.getSettings();
      const body = this.bodyEl;
      body.innerHTML = "";
      const sec = document.createElement("div");
      sec.className = "la-section";
      body.appendChild(sec);

      if (this.activeTab === "optics") {
        this._addGroup(sec, "Layout");
        const mg = document.createElement("div");
        mg.className = "la-mode-grid";
        [
          ["full", "Full Page"],
          ["halo", "Halo"],
          ["horizon", "Horizon"]
        ].forEach(([mode, label]) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = `la-btn ${s.opticalMode === mode ? "is-on" : ""}`;
          b.textContent = label;
          b.addEventListener("click", () => {
            this.updateSettings({ opticalMode: mode });
            this.renderTab();
          });
          this.physics.bindInteractive(b);
          mg.appendChild(b);
        });
        sec.appendChild(mg);

        this._addGroup(sec, "Ambient Light");
        this._addToggle(sec, "useWebGL", "WebGL Renderer");
        this._addSlider(sec, "ior", "Glass IOR", 1.33, 1.50, 0.01, (v) => v.toFixed(2));
        this._addSlider(sec, "lensCurvature", "Lens Curve", 0, 1, 0.02, (v) => `${Math.round(v * 100)}%`);
        this._addSlider(sec, "spread", "Spread", 60, 360, 5, (v) => `${v}px`);
        this._addSlider(sec, "intensity", "Brightness", 0.2, 1.5, 0.02, (v) => `${Math.round(v * 100)}%`);
        this._addSlider(sec, "caustics", "Caustics", 0, 1.2, 0.02, (v) => `${Math.round(v * 100)}%`);
        this._addSlider(sec, "chromaticSplit", "Color Fringe", 0, 1.5, 0.02, (v) => v.toFixed(2));

        this._addGroup(sec, "Liquid Surface");
        this._addSlider(sec, "refractionScale", "Refraction", 0, 44, 1, (v) => `${v}px`);
        this._addSlider(sec, "turbulenceFreq", "Ripple Scale", 0.004, 0.04, 0.001, (v) => v.toFixed(3));
        this._addSlider(sec, "turbulenceSpeed", "Ripple Speed", 0, 1.4, 0.05, (v) => `${v.toFixed(2)}x`);
        this._addSlider(sec, "specularRim", "Edge Highlight", 0.1, 1.0, 0.05, (v) => `${Math.round(v * 100)}%`);

        this._addGroup(sec, "Blending");
        this._addSlider(sec, "edgeSize", "Sample Depth", 0.06, 0.45, 0.01, (v) => `${Math.round(v * 100)}%`);
        this._addSlider(sec, "fadeOutStart", "Fade Start", 0, 0.8, 0.02, (v) => `${Math.round(v * 100)}%`);
        this._addSlider(sec, "fadeOutCurve", "Fade Curve", 0.7, 3.5, 0.05, (v) => v.toFixed(2));
        this._addSlider(sec, "smoothMotion", "Smoothing", 0, 0.9, 0.02, (v) => `${Math.round(v * 100)}%`);
        this._addSlider(sec, "flickerReduction", "Flicker Control", 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`);
        this._addSlider(sec, "debanding", "Debanding", 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`);

        this._addGroup(sec, "Sides");
        const dg = document.createElement("div");
        dg.className = "la-dir-grid";
        [["dirTop", "Top"], ["dirRight", "Right"], ["dirBottom", "Bottom"], ["dirLeft", "Left"]].forEach(([key, label]) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = `la-btn ${s[key] ? "is-on" : ""}`;
          b.textContent = label;
          b.addEventListener("click", () => {
            const next = !this.getSettings()[key];
            this.updateSettings({ [key]: next });
            b.classList.toggle("is-on", next);
          });
          this.physics.bindInteractive(b);
          dg.appendChild(b);
        });
        sec.appendChild(dg);
      } else if (this.activeTab === "video") {
        this._addGroup(sec, "Black Bars");
        this._addToggle(sec, "removeBars", "Glow in Black Bars (Alt+B)");
        this._addToggle(sec, "fillScreen", "Fill Screen (Zoom)");
        this._addSlider(sec, "barDetectionOffset", "Detection Sensitivity", 0.01, 0.14, 0.005, (v) => `${(v * 100).toFixed(1)}%`);
        this._addSlider(sec, "barManualTop", "Top / Bottom Trim", 0, 22, 1, (v) => `${v}%`);
        this._addSlider(sec, "barManualSide", "Left / Right Trim", 0, 22, 1, (v) => `${v}%`);

        this._addGroup(sec, "Player");
        this._addSlider(sec, "videoScale", "Scale", 75, 135, 1, (v) => `${v}%`);
        this._addToggle(sec, "videoShadow", "Frame Glow Border");

        this._addGroup(sec, "Color Adjustments");
        this._addSlider(sec, "brightness", "Brightness", 50, 160, 1, (v) => `${v}%`);
        this._addSlider(sec, "contrast", "Contrast", 50, 160, 1, (v) => `${v}%`);
        this._addSlider(sec, "saturation", "Saturation", 0, 220, 2, (v) => `${v}%`);
        this._addSlider(sec, "vibrance", "Vibrance", 0, 100, 2, (v) => `${v}%`);
      } else if (this.activeTab === "smart") {
        this._addGroup(sec, "Display");
        this._addToggle(sec, "autoContrast", "Auto Text Contrast");
        this._addToggle(sec, "flashProtection", "Flash Protection");
        this._addToggle(sec, "scrollReadingMode", "Dim While Reading Comments");
        this._addToggle(sec, "splitCompare", "Before / After Split (Alt+S)");

        this._addGroup(sec, "Audio Sync");
        this._addToggle(sec, "audioReactive", "React to Audio");
        this._addSlider(sec, "audioStrength", "Sensitivity", 0.1, 1.5, 0.05, (v) => `${Math.round(v * 100)}%`);

        this._addGroup(sec, "Channel Preset");
        const ch = this.getChannelId();
        const pinned = ch && s.channelPresets ? s.channelPresets[ch] : "";
        const chRow = document.createElement("div");
        chRow.className = "la-row";
        const chHead = document.createElement("div");
        chHead.className = "la-row-head";
        const chLabel = document.createElement("span");
        chLabel.textContent = "Channel";
        const chVal = document.createElement("span");
        chVal.className = "la-val";
        chVal.textContent = ch || "Open a video";
        chHead.appendChild(chLabel);
        chHead.appendChild(chVal);
        chRow.appendChild(chHead);
        if (ch) {
          const btnWrap = document.createElement("div");
          btnWrap.style.display = "flex";
          btnWrap.style.gap = "6px";
          btnWrap.style.marginTop = "4px";
          const pinBtn = document.createElement("button");
          pinBtn.type = "button";
          pinBtn.className = "la-btn is-on";
          pinBtn.style.flex = "1";
          pinBtn.textContent = pinned ? `Saved: ${PRESETS[pinned]?.label || pinned}` : `Save "${PRESETS[this.lastPresetId]?.label || this.lastPresetId}"`;
          pinBtn.addEventListener("click", () => {
            const nextMap = Object.assign({}, this.getSettings().channelPresets, { [ch]: this.lastPresetId });
            this.updateSettings({ channelPresets: nextMap });
            this.toast(`Saved preset for ${ch}`);
            this.renderTab();
          });
          this.physics.bindInteractive(pinBtn);
          btnWrap.appendChild(pinBtn);
          if (pinned) {
            const clrBtn = document.createElement("button");
            clrBtn.type = "button";
            clrBtn.className = "la-btn";
            clrBtn.textContent = "Clear";
            clrBtn.addEventListener("click", () => {
              const nextMap = Object.assign({}, this.getSettings().channelPresets);
              delete nextMap[ch];
              this.updateSettings({ channelPresets: nextMap });
              this.toast(`Cleared preset for ${ch}`);
              this.renderTab();
            });
            this.physics.bindInteractive(clrBtn);
            btnWrap.appendChild(clrBtn);
          }
          chRow.appendChild(btnWrap);
        }
        sec.appendChild(chRow);

        this._addGroup(sec, "Pages & Interface");
        this._addToggle(sec, "liquidUiTheme", "Liquid Interface");
        this._addToggle(sec, "liquidHeader", "Liquid Header");
        this._addSlider(sec, "physicsSquish", "Hover Bounce", 0, 1.4, 0.05, (v) => `${Math.round(v * 100)}%`);
        this._addToggle(sec, "enableSmall", "Default Player");
        this._addToggle(sec, "enableTheater", "Theater Mode");
        this._addToggle(sec, "enableFullscreen", "Fullscreen");
        this._addToggle(sec, "enableShorts", "YouTube Shorts");
        this._addToggle(sec, "enableHomeTheme", "Home & Browse Theme");
        this._addSlider(sec, "contentOpacity", "Page Opacity", 40, 100, 2, (v) => `${v}%`);
        this._addToggle(sec, "hideTheaterSide", "Fade Content in Theater");
        this._addToggle(sec, "hideScrollbars", "Hide Scrollbars");
      } else if (this.activeTab === "system") {
        this._addGroup(sec, "Send Feedback");
        const fbRow = document.createElement("div");
        fbRow.className = "la-row";
        const typeGrid = document.createElement("div");
        typeGrid.className = "la-fb-types";
        [["bug", "Bug"], ["idea", "Idea"], ["praise", "Note"]].forEach(([id, label]) => {
          const tb = document.createElement("button");
          tb.type = "button";
          tb.className = `la-btn ${this.feedbackType === id ? "is-on" : ""}`;
          tb.textContent = label;
          tb.addEventListener("click", () => {
            this.feedbackType = id;
            typeGrid.querySelectorAll(".la-btn").forEach((el) => el.classList.toggle("is-on", el === tb));
          });
          this.physics.bindInteractive(tb);
          typeGrid.appendChild(tb);
        });
        fbRow.appendChild(typeGrid);

        const msgBox = document.createElement("textarea");
        msgBox.className = "la-textarea";
        msgBox.style.marginTop = "4px";
        msgBox.placeholder = "Share a bug report, feature idea, or quick note...";
        fbRow.appendChild(msgBox);

        const sendBtn = document.createElement("button");
        sendBtn.type = "button";
        sendBtn.className = "la-btn is-on";
        sendBtn.style.marginTop = "4px";
        sendBtn.textContent = "Send Feedback";
        sendBtn.addEventListener("click", () => {
          const text = msgBox.value.trim();
          const title = `[${this.feedbackType.toUpperCase()}] ${text ? text.slice(0, 60) : "Feedback"}`;
          const bodyText = `${text || "(Add your details here)"}\n\n---\nPage: ${location.hostname}${location.pathname}\nVersion: 2.0.0`;
          const base = s.feedbackUrl || DEFAULT_SETTINGS.feedbackUrl;
          const sep = base.includes("?") ? "&" : "?";
          const targetUrl = base.includes("github.com")
            ? `${base}${sep}title=${encodeURIComponent(title)}&body=${encodeURIComponent(bodyText)}`
            : base;
          window.open(targetUrl, "_blank", "noopener,noreferrer");
          msgBox.value = "";
          this.toast("Thanks for the feedback!");
        });
        this.physics.bindInteractive(sendBtn);
        fbRow.appendChild(sendBtn);
        sec.appendChild(fbRow);

        this._addGroup(sec, "Performance");
        this._addSlider(sec, "fpsLimit", "Max Framerate", 5, 60, 1, (v) => `${v} FPS`);
        this._addToggle(sec, "saveEnergyStatic", "Pause Updates When Paused");
        this._addToggle(sec, "smartBatterySaver", "Low Battery & Hidden Tab Saver");
        this._addToggle(sec, "showStats", "Show Stats Overlay");

        this._addGroup(sec, "Updates");
        this._addToggle(sec, "checkUpdates", "Notify on New Releases");
        const repoRow = document.createElement("div");
        repoRow.className = "la-row";
        repoRow.innerHTML = `<div class="la-row-head"><span>GitHub Repo (owner/repo)</span></div>`;
        const repoInput = document.createElement("input");
        repoInput.className = "la-text-input";
        repoInput.placeholder = "username/liquid-ambient";
        repoInput.value = s.updateRepo || "";
        repoInput.addEventListener("change", () => {
          this.updateSettings({ updateRepo: repoInput.value.trim() });
        });
        repoRow.appendChild(repoInput);
        const chkBtn = document.createElement("button");
        chkBtn.type = "button";
        chkBtn.className = "la-btn";
        chkBtn.style.marginTop = "4px";
        chkBtn.textContent = "Check for Updates";
        chkBtn.addEventListener("click", async () => {
          this.updateSettings({ updateRepo: repoInput.value.trim() });
          const info = await this.onCheckUpdate(true);
          if (!info.configured) this.toast("Add a GitHub repo first");
          else if (info.hasUpdate) {
            this.showUpdateNotice(info);
            this.toast(`Update v${info.latestVersion} available`);
          } else this.toast(info.error ? info.error : "You're up to date");
        });
        this.physics.bindInteractive(chkBtn);
        repoRow.appendChild(chkBtn);
        sec.appendChild(repoRow);

        this._addGroup(sec, "Shortcuts");
        const hk = document.createElement("div");
        hk.className = "la-row la-hotkeys-list";
        hk.innerHTML =
          `<kbd>Alt+L</kbd> Panel · <kbd>Alt+A</kbd> On/Off · <kbd>Alt+P</kbd> Presets<br>` +
          `<kbd>Alt+M</kbd> Layout · <kbd>Alt+B</kbd> Black Bars · <kbd>Alt+S</kbd> Split`;
        sec.appendChild(hk);

        this._addGroup(sec, "Settings Data");
        const ar = document.createElement("div");
        ar.className = "la-actions-row";
        const expBtn = document.createElement("button");
        expBtn.type = "button"; expBtn.className = "la-btn"; expBtn.textContent = "Export";
        expBtn.addEventListener("click", () => {
          const blob = new Blob([JSON.stringify(this.getSettings(), null, 2)], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url; a.download = "liquid-ambient-settings.json"; a.click();
          URL.revokeObjectURL(url);
          this.toast("Exported settings");
        });
        const impBtn = document.createElement("button");
        impBtn.type = "button"; impBtn.className = "la-btn"; impBtn.textContent = "Import";
        impBtn.addEventListener("click", () => {
          const fi = document.createElement("input");
          fi.type = "file"; fi.accept = "application/json";
          fi.addEventListener("change", async () => {
            const file = fi.files && fi.files[0];
            if (!file) return;
            try {
              this.updateSettings(mergeSettings(JSON.parse(await file.text())));
              this.renderTab(); this.syncHeader();
              this.toast("Imported settings");
            } catch (_) {
              this.toast("Invalid JSON file");
            }
          });
          fi.click();
        });
        const rstBtn = document.createElement("button");
        rstBtn.type = "button"; rstBtn.className = "la-btn"; rstBtn.textContent = "Reset";
        rstBtn.addEventListener("click", () => {
          this.updateSettings(Object.assign({}, DEFAULT_SETTINGS));
          this.renderTab(); this.syncHeader();
          this.toast("Reset to defaults");
        });
        [expBtn, impBtn, rstBtn].forEach((b) => {
          this.physics.bindInteractive(b);
          ar.appendChild(b);
        });
        sec.appendChild(ar);
      }
    }

    destroy() {
      if (this.root) this.root.remove();
      if (this.statsEl) this.statsEl.remove();
      if (this.ytpBtn) this.ytpBtn.remove();
    }
  }

  global.LiquidSettingsPanel = LiquidSettingsPanel;
})(typeof globalThis !== "undefined" ? globalThis : window);
