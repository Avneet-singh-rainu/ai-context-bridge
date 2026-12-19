# AI Context Bridge

A local-first Windows desktop app. It collects context from screenshots, browser pages, and supported network responses, then makes one editable context package you can paste into an AI chat.

**Status:** early development. The MVP stack is Electron + React + TypeScript, recorded in [ADR 0001](./docs/decisions/0001-stack-selection.md). The product brief, scope, constraints, and implementation plan live in [AI_Context_Bridge_Codex_Handoff.md](./AI_Context_Bridge_Codex_Handoff.md).

Task tracking uses the free [GitHub Projects kanban board](https://github.com/users/Avneet-singh-rainu/projects/4).

## What the app does now

- Import screenshots, or paste images with `Ctrl+V` in the Screenshots view.
- Read screenshot text on this PC with Windows OCR. You can edit that text per screenshot.
- Browse pages in a built-in Electron browser and extract page content.
- Review included context, hide emails, and copy or save one Markdown package.

Network capture is designed but not built yet.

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

## Current stage

Each task's status is in the [task index](./docs/README.md). System design is in [ARCHITECTURE.md](./docs/ARCHITECTURE.md), and setup is in [DEVELOPMENT.md](./docs/DEVELOPMENT.md).
