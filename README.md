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

Network capture is designed but not built yet.

## Requirements

- Windows 10 or 11
- Node.js 22.12 or newer (with npm)
- Git

## Install (from source)

```powershell
git clone https://github.com/Avneet-singh-rainu/ai-context-bridge.git
cd ai-context-bridge\ai-context-bridge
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

## Other commands

| Command | What it does |
|---|---|
| `npm run build` | Type-checks and builds the app into `out/` |
| `npm run preview` | Runs the built app |
| `npm run check` | Runs lint and format checks |
| `npm test` | Runs unit tests |
| `npm run dist` | Builds a Windows NSIS installer into `dist/` |

## Repository layout

```text
docs/                  Product, architecture, privacy, and development documentation
  decisions/           Architecture decision records
scripts/               Repository maintenance scripts, such as the docs task-index builder
spikes/                Throwaway feasibility prototypes, not application code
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
- [Task index](./docs/README.md)
- [Context package](./docs/_systems/context-package.md)
- [OCR](./docs/_systems/ocr.md)
Each task's status is in the [task index](./docs/README.md). System design is in [ARCHITECTURE.md](./docs/ARCHITECTURE.md), and setup is in [DEVELOPMENT.md](./docs/DEVELOPMENT.md).
