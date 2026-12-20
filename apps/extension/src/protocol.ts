// Messages passed between the popup, background service worker, and content script. Every
// receiver validates the shape as untrusted input before acting on it.

import type { PageCapture } from '../../../packages/context-core/src/page-capture';

export const MESSAGE = {
  getActiveTab: 'aicb:get-active-tab',
  captureActiveTab: 'aicb:capture-active-tab',
  extractPage: 'aicb:extract-page',
} as const;

export interface ActiveTabInfo {
  url: string;
  title: string;
}

export type ActiveTabResponse = { ok: true; tab: ActiveTabInfo } | { ok: false; error: string };

export type RawExtractResponse = { ok: true; raw: unknown } | { ok: false; error: string };

export type CaptureResponseMessage =
  | { ok: true; capture: PageCapture }
  | { ok: false; error: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function stringField(value: Record<string, unknown>, key: string): string | null {
  const field = value[key];
  return typeof field === 'string' ? field : null;
}

export function isGetActiveTabMessage(value: unknown): boolean {
  return isObject(value) && value.type === MESSAGE.getActiveTab;
}

export function isCaptureActiveTabMessage(value: unknown): boolean {
  return isObject(value) && value.type === MESSAGE.captureActiveTab;
}

export function isExtractPageMessage(value: unknown): value is { type: string } {
  return isObject(value) && value.type === MESSAGE.extractPage;
}

export function parseActiveTabResponse(value: unknown): ActiveTabResponse | null {
  if (!isObject(value) || typeof value.ok !== 'boolean') return null;
  if (!value.ok) {
    const error = stringField(value, 'error');
    return error === null ? null : { ok: false, error };
  }
  if (!isObject(value.tab)) return null;
  const url = stringField(value.tab, 'url');
  const title = stringField(value.tab, 'title');
  if (url === null || title === null) return null;
  return { ok: true, tab: { url, title } };
}

export function parseExtractResponse(value: unknown): RawExtractResponse | null {
  if (!isObject(value) || typeof value.ok !== 'boolean') return null;
  if (!value.ok) {
    const error = stringField(value, 'error');
    return error === null ? null : { ok: false, error };
  }
  if (!Object.hasOwn(value, 'raw')) return null;
  return { ok: true, raw: value.raw };
}

export function parseCaptureResponse(value: unknown): CaptureResponseMessage | null {
  if (!isObject(value) || typeof value.ok !== 'boolean') return null;
  if (!value.ok) {
    const error = stringField(value, 'error');
    return error === null ? null : { ok: false, error };
  }
  if (!isObject(value.capture)) return null;
  const capture = value.capture;
  const rawMarkdown = stringField(capture, 'rawMarkdown');
  const compactText = stringField(capture, 'compactText');
  if (rawMarkdown === null || compactText === null || !Array.isArray(capture.warnings)) return null;
  if (!capture.warnings.every((warning) => typeof warning === 'string')) return null;
  if (!isObject(capture.page)) return null;
  const page = capture.page;
  if (
    stringField(page, 'url') === null ||
    stringField(page, 'title') === null ||
    stringField(page, 'extractedAt') === null ||
    stringField(page, 'selection') === null ||
    stringField(page, 'markdown') === null ||
    !isObject(page.stats)
  ) {
    return null;
  }
  return { ok: true, capture: capture as unknown as PageCapture };
}
