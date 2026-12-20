# Architecture

The system-level, high-level design (HLD) of AI Context Bridge: what the parts are, where they
run, how data moves, and where the trust boundaries sit. It names components, not code; each
component's details live in its [system doc](./_systems/README.md). Task status lives in the
[task index](./README.md), not here.

## Context / Problem

A user wants an AI chat to understand what is on their screen: dashboards, reports, web pages,
and the data behind them. Free chats limit image uploads and context size, and pasting raw pages
leaks tokens and personal data. AI Context Bridge collects screenshots and web page content
locally, turns them into text, lets the user review and trim everything, and produces one
Markdown package to paste. See the [product brief](./PRODUCT_BRIEF.md).

## Goals / Non-goals

### Goals

- Collect context from screenshots, the active built-in browser page, and (planned) its API
  responses, with every fact traceable to its source.
- Do all processing on the user's PC: no cloud backend, no AI API, no telemetry.
- Keep secrets and personal data out of the package by default, and let the user review, edit,
  leave out, and remove everything before it leaves the app.
- Produce one package that fits the chat it is pasted into.
- Feel like a finished, polished desktop app on Windows.

### Non-goals

- Calling an AI model or analysing content automatically; the user pastes the package themselves.
- Capturing other apps, other browser tabs, or the whole screen.
- Saving collected data between app runs (only the browser's cookies persist; see Data at rest).
- macOS or Linux builds for the desktop app, browser extensions outside Chrome and Edge, and
  multi-tab browsing in the MVP.

## Technology

Electron 45 hosts the app and the built-in browser; React 19 and TypeScript 7 render the UI;
electron-vite builds it and electron-builder packages an NSIS installer for Windows x64. The
handoff's Tauri and WebView2 plan was replaced after the feasibility check; see
[ADR 0001](./decisions/0001-stack-selection.md). The feasibility spike proved the network capture
path, response bodies, DOM extraction, and isolation; network recording now uses that path
([browser capture](./_systems/browser-capture.md)). A Manifest V3 extension in
`apps/extension/` for Chrome and Edge reuses the same pure context logic from
`packages/context-core/`; see [Extension](#extension-chrome-and-edge).

## System context

```mermaid
flowchart LR
  user([User])
  app[AI Context Bridge]
  web[(Web sites the user opens)]
  ddg[(DuckDuckGo search)]
  ocr[(Windows OCR in Windows)]
  files[(Files the user picks or saves)]
  clip[(Clipboard)]
  chat([AI chat, outside the app])

  user -->|screenshots, browsing, review| app
  app -->|pages load in the built-in browser| web
  app -->|only when words are typed in the address bar| ddg
  app -->|text recognition on this PC| ocr
  files -->|PNG, JPG, WEBP| app
  app -->|Save as Markdown| files
  app -->|Copy to clipboard| clip
  clip -->|the user pastes| chat
```

The app opens no network connections of its own: the only traffic is the pages the user browses
and DuckDuckGo searches typed in the address bar. Nothing is sent to an AI service.

## Processes and trust boundaries

```mermaid
flowchart TB
  subgraph main["Main process (trusted, Node and Electron)"]
    shell[Window and app shell]
    browserctl[Browser controller]
    extract[Page extractor checks and redaction]
    netrec[Network recorder: filter, merge, prune, redact]
    ocrsvc[OCR service]
    save[Save dialog and file writer]
  end
  subgraph renderer["App UI renderer (sandboxed, no Node)"]
    ui[Views: Browser, Screenshots, Context]
    stores[Screenshot, page, network, and review stores]
    builder[Package builder and privacy clean-up]
  end
  subgraph view["Browser view (untrusted web pages, own session, no preload)"]
    pages[Web page]
    iso[Isolated-world extraction script]
  end
  ps[[Windows PowerShell running Windows OCR]]
  tess[[Tesseract worker thread]]

  ui <-->|typed IPC through the preload bridge| main
  browserctl --> view
  iso -->|plain data| extract
  netrec -->|CDP debugger, only while recording| view
  ocrsvc --> ps
  ocrsvc -.->|fallback| tess
```

| Boundary | Rule |
|---|---|
| Renderer to main | Every IPC payload is untrusted and checked in main; main never opens a file path the renderer sends. |
| App UI | Context isolation, sandbox, no Node, no webview tag; a Content Security Policy allows only the app's own scripts. |
| Browser view | Web pages get no preload and no bridge, run in their own persistent session, load only http and https, open popups as child tabs, and cannot open separate windows, download files, or get permissions. |
| Extraction script | Runs in an isolated world, so page scripts cannot change what it reads; its output is checked again in main. |
| Network recorder | The debugger is attached only during a session the user starts; headers, cookies, request bodies, and query values are never stored; bodies are pruned and redacted in main before the renderer gets them. |
| OCR helpers | Windows OCR runs in a short-lived PowerShell process on a temporary copy that is deleted afterwards; Tesseract runs in a worker thread with a bundled model and no network. |

Details: [app shell](./_systems/app-shell.md), [browser](./_systems/browser.md).

## Extension (Chrome and Edge)

The optional Manifest V3 extension in `apps/extension/` captures the active tab in Chrome or
Edge. It shares `packages/context-core/` with the desktop app and has no Node, Electron, or
server component.

```mermaid
flowchart LR
  user([User]) -->|clicks Capture Page| popup[Popup]
  popup -->|typed messages| worker[Background service worker]
  worker -->|activeTab and scripting| content[Content script in active tab]
  content -->|extractPage with image metadata| walker[Shared DOM walker]
  walker -->|plain data| content
  content -->|raw extraction| worker
  worker -->|sanitize, redact, compact| core[context-core]
  core -->|capture: raw Markdown, compact text, warnings| popup
  popup -->|last capture for the same URL| session[(chrome.storage.session)]
  popup -->|Copy Context on click| clip[(Clipboard)]
```

| Part | Rule |
|---|---|
| Permissions | Only `activeTab`, `scripting`, and `storage`; no host permissions, no remote code, and no network calls. |
| Capture trigger | Only when the user clicks **Capture Page** in the popup; the content script reads the visible DOM once and returns plain data. |
| Content script | Reads rendered page text, lists, tables, links, code, and visible image metadata; skips hidden elements, page chrome, ads, scripts, styles, and form controls; never changes the page or executes page code. |
| Background service worker | Reads the active tab, injects `content.js`, sends the extraction message, rejects changed URLs, then sanitizes, redacts, and compacts using the shared core. |
| Popup | Shows title, URL/domain, status, editable compact preview, character and token counts, warnings, and **Copy Context**. Raw detailed extraction stays separate. |
| Session storage | Holds only the last capture for the same URL in `chrome.storage.session`, which is cleared when the browser closes. |

The desktop isolated-world script and the extension content script run the same DOM walker.
Desktop keeps `includeImages: false, cleanChrome: false` so its existing page output stays the
same; the extension enables image metadata and page-chrome cleanup. Install steps, formatting
rules, limits, and limitations live in [EXTENSION.md](./EXTENSION.md).

## Components

| Component | Runs in | Responsibility | System doc |
|---|---|---|---|
| Window and app shell | Main | Window with hidden title bar and caption button overlay, Mica, app icon, IPC registration | [app-shell](./_systems/app-shell.md), [ui-design](./_systems/ui-design.md) |
| Browser controller | Main | One browser view per window, address rules, navigation, page state events, page capture | [browser](./_systems/browser.md) |
| Page extractor | Browser view, then main | Reads headings, text, lists, tables, and selection; main limits, renders Markdown, and redacts | [page-content](./_systems/page-content.md) |
| Network recorder | Main | CDP session on the browser view; keeps API responses, merges by endpoint, prunes, redacts | [browser-capture](./_systems/browser-capture.md) |
| OCR service | Main | One job at a time; Windows OCR first, Tesseract fallback | [ocr](./_systems/ocr.md) |
| Save service | Main | Save dialog in Documents and file write | [context-package](./_systems/context-package.md) |
| Screenshot store | Renderer | Import checks, thumbnails, order, OCR text by screenshot | [screenshots](./_systems/screenshots.md) |
| Page store | Renderer | Extracted pages with editable text | [page-content](./_systems/page-content.md) |
| Network store | Renderer | Mirror of the recorder state, with the user's edits to kept text | [browser-capture](./_systems/browser-capture.md) |
| Context review | Renderer | Unified item list, include and exclude, notes, export mode, edited package | [context-package](./_systems/context-package.md) |
| Package builder | Renderer | Detailed and compact Markdown, provenance, redaction, email hiding, privacy report | [context-package](./_systems/context-package.md) |
| Shared context core | Desktop and extension processes | DOM walker, extraction validation, redaction, Markdown rendering, section-based compaction, token estimate | [page-content](./_systems/page-content.md), [EXTENSION](./EXTENSION.md) |
| Extension | Chrome/Edge service worker, content script, popup | Active-tab capture on click, local compact preview, warnings, clipboard copy, session-only restore | [EXTENSION](./EXTENSION.md) |
| UI shell and design system | Renderer | Sidebar, toolbars, controls, light and dark themes | [ui-design](./_systems/ui-design.md) |

## Data flow

```mermaid
flowchart LR
  files[Picked or dropped images] --> checks[Import checks]
  capture[Capture screenshot] --> checks
  checks --> shots[Screenshot store]
  shots -->|image bytes| ocr[OCR service]
  ocr -->|text| shots
  page[Active page] --> script[Isolated extraction] --> clean[Limits and redaction in main] --> pagestore[Page store]
  page -->|API calls while recording| rec[Filter, merge, prune, redact in main] --> netstore[Network store]
  netstore -->|left out until switched on| items
  notes[User notes] --> items
  shots --> items[Unified context items]
  pagestore --> items
  items --> review[Include, exclude, edit]
  review --> build[Package builder: redaction, emails, layout]
  build --> preview[Preview, optionally edited]
  preview -->|redacted again if edited| out[Clipboard or Markdown file]
```

1. **Screenshots:** files are checked by signature, header size, and decoding before they join
   the list; browser captures go through the same checks with their source page attached.
2. **Text from screenshots:** the renderer sends image bytes; main checks them, runs Windows OCR
   on a temporary copy, falls back to Tesseract when Windows OCR fails, and returns the text.
3. **Page content:** an isolated-world script reads the rendered main content; main checks the
   result, applies the limits, renders Markdown, and redacts secrets before the renderer sees it.
4. **Network:** while the user records, main keeps API responses with JSON or text bodies,
   merges repeated calls, prunes each body to its shape (at most 8,000 characters), and redacts
   secrets before the renderer sees them.
5. **Review:** every source becomes a context item with an include switch; the user edits text,
   adds notes, and leaves items out. Network responses start left out.
6. **Export:** the package builder redacts secrets in every source, hides email addresses by
   default, strips query strings from links, fences page text as data, and lays out the detailed
   or compact package; edited package text is redacted again on copy and save.

## Data at rest

| Data | Where | Lifetime |
|---|---|---|
| Screenshots, OCR text, pages, notes, review choices | Renderer memory | Until the app closes |
| Recorded network responses (pruned and redacted) | Main memory, mirrored in the renderer | Until removed, cleared, or the app closes |
| Images being read by Windows OCR | A private temporary folder | Deleted after each job |
| Browser cookies and site storage | The browser tab views' persistent session in the app's user data | Until the user clears them (a clear action is planned) |
| Saved packages | Where the user saves them | The user's files |
| Extension last capture (raw Markdown and compact text) | `chrome.storage.session` in browser memory | Until the tab URL changes, a new capture replaces the capture, or the browser closes |

## Security and privacy

The rules in [PRIVACY.md](./PRIVACY.md) map onto the design like this:

- **Explicit action:** nothing is collected until the user imports, captures, extracts, or
  records; network recording has an explicit start and stop and a visible indicator in the toolbar
  button and sidebar footer.
- **Active tab only:** one native browser view is visible, popups open in new in-app tabs, and only
  the active tab is read. The extension reads only the active Chrome/Edge tab after the user
  clicks **Capture Page**, and refuses browser internal pages and non-http(s) schemes.
- **Secrets never exported:** page text is redacted in main at extraction; the package builder
  redacts every source at export, and edited text again on copy and save; links lose their
  query strings.
- **Personal data:** email addresses are hidden by default, with an option to keep them.
- **Untrusted content:** page text is fenced and labelled as data, never treated as instructions.
- **User control:** everything can be reviewed, edited, left out, or removed before export.

## Quality attributes and limits

| Area | Design |
|---|---|
| Size | 20 screenshots of up to 20 MB and 50 megapixels; 10 pages of up to 50,000 characters each; selection up to 10,000 characters; 200 network endpoints, bodies read up to 1 MB and kept up to 8,000 characters |
| Responsiveness | OCR runs one image at a time (about 1 second of start-up per Windows OCR call); page extraction stops after 40,000 elements |
| Reliability | Tesseract fallback for OCR; page capture retries when Chromium has no frame yet; one failed item never blocks the others |
| Accessibility | Keyboard reachable actions, labelled switches and buttons, focus rings, reduced motion |
| Look and feel | Apple's interface principles on Windows: clarity, deference, depth ([ui-design](./_systems/ui-design.md)) |

## Packaging and deployment

`npm run dist` writes an unsigned NSIS installer for Windows x64 (about 138 MB, mostly Electron and
the Tesseract engine). The app, installer, and uninstaller carry the app icon. Mica appears on
Windows 11 22H2 and later; older Windows gets an opaque sidebar.

## Planned, not built

| Part | Design | Notes |
|---|---|---|
| Package size budget | [issue-9 Known Issue 4](./issue-9-context-review/Known_Issues.md) | Target picker, meter, per-item sizes, Fit to budget |
| Clear browsing data | Architecture pick for the browser session | One action to sign out of every site and wipe the browser's cookies and storage |
| Tooltip capture | Handoff, later | Reserved source type in the context model |
| Public packaging | Issue #10 | Code signing, publisher details, clean-machine install |
