# Privacy

**Status:** draft requirements summary. Full details are in the handoff document.

This application can encounter sensitive browser data. The following are hard requirements, not optional features:

- Data collection begins only after an explicit user action and stops immediately when the user stops capture.
- A visible capture indicator is shown while capture is active.
- Only the active built-in browser page is captured.
- Cookies, passwords, authorization headers, bearer tokens, API keys, and session secrets must never be exported.
- Sensitive headers and common secret patterns are redacted before persistence and export.
- Request bodies are excluded by default.
- Domain/URL filtering is applied, and browser internal pages and unsupported schemes are excluded.
- All collected content is treated as untrusted data and never executed as instructions.
- Data stays local by default; there is no cloud upload or analytics.
- The user can review, edit, remove, and delete captured data.

## Chrome and Edge extension

The Manifest V3 extension follows the same rules with a smaller surface:

- It captures only the active `http`/`https` tab, only after the user clicks **Capture Page**.
  Chrome/Edge internal pages, local files, and other schemes are refused.
- Permissions are limited to `activeTab`, `scripting`, and `storage`; there are no host
  permissions, remote scripts, network calls, analytics, accounts, or cloud sync.
- Common secret patterns are replaced with `[REDACTED]` in the service worker before the popup
  receives the capture. Image metadata and card URLs drop query strings and fragments, ignore
  non-http(s) URLs such as `javascript:` and `data:`, and never download or attach images.
- Page text is treated as untrusted data, validated, and shown only as editable text. Page code
  is never executed, and nothing is sent or submitted to an AI chat.
- The last capture is kept only for the same tab URL in `chrome.storage.session`, which lives in
  browser memory and is cleared when the browser closes. The user can edit the preview before
  clicking **Copy Context**.
- Cookies, passwords, authorization data, and browsing history are never collected.

See [EXTENSION.md](./EXTENSION.md) for permissions, formatting rules, limits, and Phase 1
limitations.
