// Builds the text-only capture package for one page and for saved items. Pure functions, so
// Vitest can test this in Node.

import type { NetworkEntry } from '../../../../shared/network';
import {
  type ContextItem,
  collectContextItems,
  type PackageNetwork,
  type PackagePage,
  type PackageScreenshot,
} from '../context/context-model';
import type { PageEntry } from '../context/page-store';
import { renderContextPackage } from '../export/context-markdown';
import type { OcrEntry } from '../screenshots/ocr-store';
import type { Screenshot } from '../screenshots/screenshot-types';

export type CaptureKey = 'screenshot' | 'text' | 'api';

export interface CaptureRows {
  screenshot: boolean;
  text: boolean;
  api: boolean;
}

export const DEFAULT_CAPTURE_ROWS: CaptureRows = {
  screenshot: true,
  text: true,
  api: false,
};

/** Rough token count for chat context limits: about four characters per token in English. */
export const approxTokens = (text: string) => Math.ceil(text.length / 4);

/** `1.6k` style estimate, matching the capture panel's `~1.6k` labels. */
export function formatTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  if (tokens < 1000) return String(Math.round(tokens));
  const thousands = Math.round(tokens / 100) / 10;
  return `${thousands}k`;
}

/** A recorded response plus the text the user sees and exports (their edit, or the kept text). */
export interface CaptureNetworkSource {
  entry: NetworkEntry;
  text: string;
}

export interface CaptureSources {
  screenshot?: { shot: Screenshot; ocr?: OcrEntry } | null;
  page?: PageEntry | null;
  network?: readonly CaptureNetworkSource[] | null;
}

function screenshotItem(
  id: string,
  shot: Screenshot,
  ocr: OcrEntry | undefined,
): PackageScreenshot & { id: string } {
  return {
    id,
    fileName: shot.fileName,
    format: shot.format,
    width: shot.width,
    height: shot.height,
    ...(ocr ? { ocr } : {}),
    ...(shot.source ? { source: shot.source } : {}),
  };
}

function pageItem(id: string, page: PageEntry): PackagePage & { id: string } {
  return {
    id,
    url: page.extract.url,
    title: page.extract.title,
    extractedAt: page.extract.extractedAt,
    selection: page.selection,
    originalSelection: page.extract.selection,
    markdown: page.markdown,
    originalMarkdown: page.extract.markdown,
    stats: page.extract.stats,
  };
}

function networkItem(id: string, source: CaptureNetworkSource): PackageNetwork & { id: string } {
  return {
    ...source.entry,
    id,
    text: source.text,
    originalText: source.entry.text,
  };
}

/** True when two URLs name the same page: same origin and path, ignoring query and fragment. */
export function samePageUrl(a: string, b: string): boolean {
  try {
    const left = new URL(a);
    const right = new URL(b);
    return left.origin === right.origin && left.pathname === right.pathname;
  } catch {
    return a === b;
  }
}

/** Recorded responses that came from the same page as `url`, in recording order. */
export function networkEntriesForPage(
  entries: readonly NetworkEntry[],
  url: string,
): NetworkEntry[] {
  return entries.filter((entry) => samePageUrl(entry.pageUrl, url));
}

/** Bytes the recorded responses originally sent, for the panel's size label. */
export function networkBytes(entries: readonly NetworkEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.originalBytes, 0);
}

/**
 * The items selected by the capture panel's checkboxes: the captured screenshot's OCR text, the
 * captured page text, and the recorded responses when the API row is on.
 */
export function captureItems(rows: CaptureRows, sources: CaptureSources): ContextItem[] {
  const screened: (PackageScreenshot & { id: string })[] = [];
  if (rows.screenshot && sources.screenshot) {
    const { shot, ocr } = sources.screenshot;
    screened.push(screenshotItem(`capture-shot-${shot.id}`, shot, ocr));
  }

  const pages: (PackagePage & { id: string })[] = [];
  if (rows.text && sources.page) {
    pages.push(pageItem(`capture-page-${sources.page.id}`, sources.page));
  }

  const network = rows.api ? (sources.network ?? []) : [];
  const optedIn: Record<string, true> = {};
  for (const source of network) optedIn[`network:${source.entry.id}`] = true;

  return collectContextItems({
    screenshots: screened,
    pages,
    network: network.map((source) => networkItem(source.entry.id, source)),
    excluded: {},
    optedIn,
  });
}

/** One Markdown text package, small and compact, with secrets and emails cleaned. */
export function renderCapturePackage(
  items: readonly ContextItem[],
  createdAt: Date = new Date(),
): string {
  return renderContextPackage(items, { createdAt, mode: 'compact', hideEmails: true }).markdown;
}

export function screenshotContextItem(shot: Screenshot, ocr?: OcrEntry): ContextItem {
  return collectContextItems({
    screenshots: [screenshotItem(shot.id, shot, ocr)],
    pages: [],
    excluded: {},
  })[0];
}

export function pageContextItem(page: PageEntry): ContextItem {
  return collectContextItems({
    screenshots: [],
    pages: [pageItem(page.id, page)],
    excluded: {},
  })[0];
}

export function networkContextItem(source: CaptureNetworkSource): ContextItem {
  const id = `network:${source.entry.id}`;
  return collectContextItems({
    screenshots: [],
    pages: [],
    network: [networkItem(source.entry.id, source)],
    excluded: {},
    optedIn: { [id]: true },
  })[0];
}

/** Markdown package for one saved screenshot, with its OCR text when available. */
export function savedScreenshotPackage(shot: Screenshot, ocr?: OcrEntry): string {
  return renderCapturePackage([screenshotContextItem(shot, ocr)]);
}

export function savedPagePackage(page: PageEntry): string {
  return renderCapturePackage([pageContextItem(page)]);
}

export function savedNetworkPackage(source: CaptureNetworkSource): string {
  return renderCapturePackage([networkContextItem(source)]);
}

/** Markdown package for a mixed list of already-built context items. */
export function savedItemsPackage(items: readonly ContextItem[]): string {
  return renderCapturePackage(items);
}

/** Token estimate for the text a screenshot currently contributes. */
export function screenshotTokens(ocr: OcrEntry | undefined): number {
  return ocr?.status === 'done' ? approxTokens(ocr.text) : 0;
}

/** Token estimate for a page's exported text (markdown and selection). */
export function pageTokens(page: PageEntry): number {
  return approxTokens(page.markdown) + approxTokens(page.selection);
}

/** Token estimate for the recorded responses' kept text. */
export function networkTokens(sources: readonly CaptureNetworkSource[]): number {
  return sources.reduce((sum, source) => sum + approxTokens(source.text), 0);
}

const CHIP_TITLES = 4;

/** Short labels for the AI composer chips; shows "+N more" past the first few titles. */
export function draftChips(titles: readonly string[], extra: readonly string[] = []): string[] {
  const shown = titles.slice(0, CHIP_TITLES);
  const remaining = titles.length - shown.length;
  return [...extra, ...shown, ...(remaining > 0 ? [`+${remaining} more`] : [])];
}
