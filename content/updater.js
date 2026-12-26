/* global chrome */
(function (global) {
  "use strict";

  const UPDATE_CACHE_KEY = "liquidAmbientUpdateInfo";
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  function compareSemver(a, b) {
    const pa = String(a || "0").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
    const pb = String(b || "0").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] || 0) > (pb[i] || 0)) return 1;
      if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    }
    return 0;
  }

  /**
   * Optional GitHub Releases update checker for free unpacked Brave installs.
   * Only runs when the user explicitly configures a GitHub "owner/repo" slug.
   */
  async function checkForUpdates(settings, force = false) {
    const repo = String(settings.updateRepo || "").trim();
    if (!settings.checkUpdates || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
      return { hasUpdate: false, configured: false };
    }

    const currentVersion = chrome.runtime.getManifest().version;

    try {
      const cached = await new Promise((resolve) =>
        chrome.storage.local.get([UPDATE_CACHE_KEY], (r) => resolve(r[UPDATE_CACHE_KEY]))
      );
      if (
        !force &&
        cached &&
        cached.repo === repo &&
        Date.now() - cached.checkedAt < ONE_DAY_MS
      ) {
        return {
          configured: true,
          currentVersion,
          latestVersion: cached.latestVersion,
          url: cached.url,
          hasUpdate: compareSemver(cached.latestVersion, currentVersion) > 0
        };
      }

      const resp = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: { Accept: "application/vnd.github+json" }
      });
      if (!resp.ok) return { configured: true, hasUpdate: false, error: `HTTP ${resp.status}` };
      const data = await resp.json();
      const latestVersion = String(data.tag_name || "").replace(/^v/i, "");
      const url = data.html_url || `https://github.com/${repo}/releases/latest`;

      chrome.storage.local.set({
        [UPDATE_CACHE_KEY]: { repo, latestVersion, url, checkedAt: Date.now() }
      });

      return {
        configured: true,
        currentVersion,
        latestVersion,
        url,
        hasUpdate: compareSemver(latestVersion, currentVersion) > 0
      };
    } catch (_) {
      return { configured: true, hasUpdate: false, error: "Network unavailable" };
    }
  }

  global.LiquidUpdater = { checkForUpdates, compareSemver };
})(typeof globalThis !== "undefined" ? globalThis : window);
