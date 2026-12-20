# AI Context Bridge

A local-first Windows desktop app. It collects context from screenshots, browser pages, and supported network responses, then makes one editable context package you can paste into an AI chat.

**Status:** early development. The MVP stack is Electron + React + TypeScript, recorded in [ADR 0001](./docs/decisions/0001-stack-selection.md). The product brief, scope, constraints, and implementation plan live in [AI_Context_Bridge_Codex_Handoff.md](./AI_Context_Bridge_Codex_Handoff.md).

Task tracking uses the free [GitHub Projects kanban board](https://github.com/users/Avneet-singh-rainu/projects/4).

## Download and Install (Windows)

AI Context Bridge is available as a Windows desktop application. You don't need Node.js, npm, Git, or any development tools to use the packaged installer.

### Install the application

1. Open the [AI Context Bridge GitHub Releases](https://github.com/Avneet-singh-rainu/ai-context-bridge/releases) page.
2. Download the latest Windows installer (`.exe`) from the Assets section.
3. Double-click the downloaded installer.
4. Follow the installation instructions.
5. Launch AI Context Bridge from the Start Menu or desktop shortcut, if created.

### System requirements

- Windows 10 or Windows 11 (64-bit).
- No separate Node.js or Git installation required.

### Note

AI Context Bridge is currently in early development. Features and workflows may change between releases.

If Windows SmartScreen displays a warning because the application is not yet widely recognized, verify that you downloaded the installer from the official GitHub repository before proceeding.

## What the app does now

- Import screenshots, or paste images with `Ctrl+V` in the Screenshots view.
- Read screenshot text on this PC with Windows OCR. You can edit that text for each screenshot.
- Browse pages in a built-in Electron browser and extract page content.
- Review included context, hide emails, and copy or save one Markdown package.
- Use the Chrome/Edge extension to capture the visible content of the active tab and copy a local
  compact context preview.

Network capture is designed but not built yet.

## Requirements

- Windows 10 or 11
- Node.js 22.12 or newer (with npm)
- Git

## Install (from source)

```powershell
git clone https://github.com/Avneet-singh-rainu/ai-context-bridge.git
cd ai-context-bridge
npm install
```

## Run

```powershell
npm run dev
```

`npm run dev` starts the desktop app in development mode.

If `npm run dev` fails with an "Electron uninstall" message, run this once, then start again:

```powershell
node node_modules/electron/install.js
npm run dev
```

## Build a Windows installer (optional)

```powershell
npm run dist
```

This creates an NSIS installer in `dist/`.

## Chrome and Edge extension (optional)

The Manifest V3 extension lives in `apps/extension/` and uses the shared core in
`packages/context-core/`.

```powershell
npm run build:extension
```

Then open `chrome://extensions` or `edge://extensions`, turn on **Developer mode**, click **Load
unpacked**, and select `apps/extension/dist/`. Open a web page, click the extension icon, and use
**Capture Page** then **Copy Context**. Step-by-step Chrome and Edge instructions, permissions,
and privacy notes are in [docs/EXTENSION.md](./docs/EXTENSION.md).

## Other commands

| Command | What it does |
|---|---|
| `npm run build` | Type-checks and builds the desktop app into `out/` |
| `npm run build:extension` | Builds the unpacked extension into `apps/extension/dist/` |
| `npm run build:all` | Builds the desktop app and the extension |
| `npm run verify` | Builds both, runs lint, then runs all tests |
| `npm run preview` | Runs the built desktop app |
| `npm run check` | Runs lint and format checks |
| `npm test` | Runs unit tests |
| `npm run dist` | Builds a Windows NSIS installer into `dist/` |

## Repository layout

```text
docs/                  Product, architecture, privacy, extension, and development documentation
  decisions/           Architecture decision records
scripts/               Repository maintenance and build scripts, such as the docs task-index builder
spikes/                Throwaway feasibility prototypes, not application code
packages/context-core/ Shared pure extraction, validation, redaction, compaction, and token helpers
apps/extension/        Manifest V3 Chrome/Edge extension (popup, service worker, content script)
src/main/              Electron main process: window and IPC handlers
src/preload/           Preload bridge, exposed to the UI as window.bridge
src/renderer/          React + TypeScript UI: index.html and src/
  src/components/      Shared UI components
  src/features/        Browser, capture, screenshots, context, and export features
  src/services/        Application services
  src/types/           Shared TypeScript types
src/shared/            IPC contract used by main, preload, and renderer
tests/                 Unit and integration tests
.github/workflows/     CI workflows
```

## Quick use

1. Start the app with `npm run dev`.
2. In **Screenshots**, add images with **Add screenshots** or paste an image with `Ctrl+V`.
3. Click **Extract text** to read text from screenshots (Windows OCR on your PC).
4. In **Browser**, open a page and extract page content.
5. In **Context**, review what will be included, then use **Copy to clipboard** or **Save as Markdown**.

## Docs

- [Development setup](./docs/DEVELOPMENT.md)
- [Architecture](./docs/ARCHITECTURE.md)
- [Chrome and Edge extension](./docs/EXTENSION.md)
- [Extension real-browser QA checklist](./docs/EXTENSION-QA.md)
- [Browser extension privacy policy](./docs/PRIVACY.md)
- [Task index](./docs/README.md)
- [Context package](./docs/_systems/context-package.md)
- [OCR](./docs/_systems/ocr.md)
