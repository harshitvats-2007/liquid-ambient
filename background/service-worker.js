/* global chrome, importScripts, LiquidAmbientShared */
"use strict";

if (typeof importScripts === "function") {
  importScripts("../shared/defaults.js");
}

const { DEFAULT_SETTINGS, STORAGE_KEY, mergeSettings } = LiquidAmbientShared;

const CONTENT_FILES = [
  "shared/defaults.js",
  "content/liquid-filters.js",
  "content/bar-detector.js",
  "content/audio-optics.js",
  "content/updater.js",
  "content/webgl-ambient.js",
  "content/physics.js",
  "content/settings-panel.js",
  "content/content.js"
];

function updateBadge(enabled) {
  chrome.action.setBadgeText({ text: enabled ? "ON" : "" });
  if (enabled) {
    chrome.action.setBadgeBackgroundColor({ color: "#00c8ff" });
    chrome.action.setBadgeTextColor?.({ color: "#050b14" });
  }
}

async function injectIntoTab(tabId) {
  try {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ["content/liquid-ui.css"] });
    await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_FILES });
    return true;
  } catch (_) {
    return false;
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.get([STORAGE_KEY], (result) => {
    const merged = mergeSettings(result[STORAGE_KEY]);
    chrome.storage.sync.set({ [STORAGE_KEY]: merged });
    updateBadge(merged.enabled);
  });
});

chrome.runtime.onStartup.addListener(() => {
  chrome.storage.sync.get([STORAGE_KEY], (result) => {
    const merged = mergeSettings(result[STORAGE_KEY]);
    updateBadge(merged.enabled);
  });
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "sync" && changes[STORAGE_KEY]) {
    const next = mergeSettings(changes[STORAGE_KEY].newValue || DEFAULT_SETTINGS);
    updateBadge(next.enabled);
  }
});

// Auto-inject into user-enabled non-YouTube HTML5 video sites (Twitch, Netflix, Vimeo, etc.)
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete" || !tab || !tab.url) return;
  let host;
  try {
    const u = new URL(tab.url);
    if (!/^https?:$/.test(u.protocol) || u.hostname.endsWith("youtube.com")) return;
    host = u.hostname;
  } catch (_) {
    return;
  }
  chrome.storage.sync.get([STORAGE_KEY], (res) => {
    const s = mergeSettings(res[STORAGE_KEY]);
    if (s.enabled && s.enabledSites.includes(host)) {
      injectIntoTab(tabId);
    }
  });
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "LA_INJECT_TAB" && msg.tabId) {
    injectIntoTab(msg.tabId).then((ok) => sendResponse({ ok }));
    return true;
  }
});
