# Browser extension (Chrome and Edge)

The extension is a Manifest V3 companion to the desktop app. It captures the visible content of
the active tab, compacts the page text into a section-based context preview, and copies that
preview to the clipboard. Everything runs inside the browser. Nothing is sent to a server.

Requires Chrome 102 or newer, or Edge 102 or newer (for Manifest V3 and `chrome.storage.session`).

The extension and the desktop app share `packages/context-core/`: the DOM walker, extraction
validation, secret redaction, Markdown rendering, compact AI formatting, and token estimates.

## Build

```powershell
npm install
npm run build:extension
```

The unpacked extension is written to `apps/extension/dist/`. It contains `manifest.json`,
`popup.html`, hashed popup assets, `background.js`, `content.js`, and the PNG icons.

Useful commands:

| Command | What it does |
|---|---|
| `npm run build:extension` | Builds the unpacked extension into `apps/extension/dist/` |
| `npm run build:all` | Builds the desktop app, then the extension |
| `npm run verify` | Builds both, runs Biome lint, and runs all unit tests |
| `npm run typecheck:extension` | Type-checks the extension TypeScript files |
| `npm run test:extension` | Runs the shared-core and extension unit tests |

## Install in Chrome

1. Run `npm run build:extension`.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked**.
5. Select the `apps/extension/dist` folder.
6. Optional: click the puzzle icon in the toolbar and pin **AI Context Bridge**.

## Install in Edge

1. Run `npm run build:extension`.
2. Open `edge://extensions`.
3. Turn on **Developer mode** (left sidebar).
4. Click **Load unpacked**.
5. Select the `apps/extension/dist` folder.
6. Optional: pin **AI Context Bridge** from the extensions menu in the toolbar.

After rebuilding, click the **Reload** icon for the extension on the extensions page. Reload open
web pages before capturing again so the new content script is used.

## Use

1. Open a regular `http` or `https` page in Chrome or Edge.
2. Click the **AI Context Bridge** toolbar icon.
3. Click **Capture Page**. The popup reads the page once, locally.
4. Review the editable **Context preview**. It shows the page title, URL/domain, capture status,
   character count, approximate token count, and any extraction warnings.
5. Click **Copy Context** to copy the preview. Nothing is pasted or sent for you.

**Capture Page** can be clicked again to replace the preview with a fresh read. **Reset to
compacted** restores the original compacted text after edits.

The popup remembers the last capture for the same tab URL in `chrome.storage.session`. Session
storage is held in browser memory and is cleared when the browser closes.

## Permissions

The manifest asks for three permissions and no host permissions.

| Permission | Why it is needed |
|---|---|
| `activeTab` | Gives temporary access to the active tab only after the user opens the popup or clicks the action. Used to read the active tab URL/title and to inject the content script. |
| `scripting` | Injects the bundled `content.js` into the active tab when **Capture Page** is clicked. |
| `storage` | Uses `chrome.storage.session` to restore the last capture for the same URL while the browser is open. |

The extension declares no `host_permissions`, no `web_accessible_resources`, no remote code, and
no network calls. Its extension pages use CSP `script-src 'self'; object-src 'self'`.

## What is captured

- Page title, URL, and capture timestamp.
- Visible rendered DOM content across the whole page, preferring `<main>` / `role="main"` or a
  single substantial `<article>`, then falling back to `<body>`.
- Headings, paragraphs, unordered lists, ordered lists (including `start` and nesting), tables,
  links, code blocks, and meaningful image metadata.
- Link URLs keep the real http/https destination with query strings and fragments removed.
- Image metadata includes preferred `currentSrc` (or `src`), alt text, natural and rendered
  dimensions, nearby descriptive text, and visibility. Tiny icons and tracking pixels are ignored.
  Image URLs are metadata only. The extension never downloads or attaches images.
- Excluded: hidden elements (`hidden`, `aria-hidden`, `display: none`, `visibility: hidden`,
  zero layout boxes), page chrome (`nav`, `header`, `footer`, `aside` outside main content where
  applicable), ads and sponsored containers, scripts, styles, form controls, media, and duplicate
  images.

## Formatting and safety

Raw extracted Markdown stays separate from the compacted context. **Detailed extraction** is
collapsed below the preview and is never copied by **Copy Context**.

Compaction is deterministic and section based:

- Headings become bracketed labels such as `[Guide > Install]`.
- Paragraphs become continuous sentences.
- Unordered and ordered list items are joined with semicolons; ordered items keep numbering such
  as `2) Verify email`.
- Table rows keep column-value pairs such as `Plan: Starter | Price: $5`.
- Key-value pairs keep colons, links keep their URLs, and code fences keep their formatting.
- Unrelated sections are never merged. Nothing is summarized or paraphrased.

Common secret patterns (AWS keys, GitHub and Slack tokens, private key blocks, JWTs, bearer
tokens, labelled passwords and API keys, and similar) are replaced with `[REDACTED]` before the
popup receives the capture, and warnings say how many patterns were redacted. Extraction output
is treated as untrusted data: it is validated, length-limited, and rendered as text only. Page
code is never executed.

Limits match the shared page extractor: 50,000 characters per page, 20 tables, 100 rows and 15
columns per table, 20,000 characters per text block, 10,000 characters of selected text, 500
characters of alt text, 300 characters of nearby image text, and at most 50 image metadata
records.

## Local-only behavior and privacy

- No network requests are made by the extension or the shared core.
- No analytics, telemetry, accounts, cloud sync, or remote code.
- Cookies, passwords, tokens, browsing history, and page scripts are not collected.
- Captured text is not sent anywhere and never auto-submitted to an AI chat.
- Clipboard writing happens only on **Copy Context**.
- The preview can be edited before copying.

## Phase 1 limitations

Not included in this version: network/API response capture, automatic clicking or form
interaction, hidden or collapsed content, hover tooltips, AI summarization, LLM or AI API
integration, MCP, automatic chat submission, image download or attachment, cloud sync, and
accounts or authentication. Browser internal pages (`chrome://`, `edge://`, `about:`), local
files, and other non-http(s) schemes cannot be captured. Only Chromium-based Chrome and Edge are
supported.
