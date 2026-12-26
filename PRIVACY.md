# Privacy Policy — Liquid Ambient

*Last updated: December 27, 2026*

**Liquid Ambient** does not collect, track, sell, or transmit your browsing history, watch history, personal information, or video content.

## Data Stored Locally
- **Extension settings** (visual preferences, presets, per-channel presets, and sites you manually enable) are stored locally in your browser via `chrome.storage.sync` so they stay saved across sessions.
- **Update check cache** (latest release version and timestamp) is stored locally in `chrome.storage.local`.

## Permissions Used
- **`storage`** — Saves your settings and optional update-check timestamp.
- **`*://*.youtube.com/*`** — Runs the ambient lighting and liquid interface on YouTube pages.
- **`activeTab` & `scripting` + optional `<all_urls>`** — Only used when you explicitly click **Enable on `<site>`** in the popup to turn on ambient lighting for another non-DRM HTML5 video site. The extension never accesses other websites without your permission.

## Local Video Frame Processing
- Video frames are sampled purely in memory on your device to render ambient colors, detect black bars, and adjust text contrast. No frames, audio, or screenshots ever leave your browser.

## Optional Network Requests
- **Update check:** When enabled (default: on), the extension requests `https://api.github.com/repos/harshitvats-2007/liquid-ambient/releases/latest` at most once per day (or when you click **Check for Updates**) to notify you about newer releases. You can disable this anytime under **About → Updates**.
- **External links:** The **Buy Me a Coffee** and **Feedback** buttons only open external pages when you click them.

## Contact
If you have any questions or privacy concerns, please open an issue at:
https://github.com/harshitvats-2007/liquid-ambient/issues
