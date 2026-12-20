// Small popup helpers kept apart from React so counts, domain labels, and clipboard behavior can
// be tested without a browser. All processing stays in the popup.

import { approxTokens, formatTokens } from '../../../packages/context-core/src/token-estimator';

export { approxTokens, formatTokens };

export interface ClipboardLike {
  writeText(text: string): Promise<void>;
}

export interface ClipboardDeps {
  clipboard?: ClipboardLike | null;
  /** Legacy copy path, used only when the Clipboard API is missing or declines the write. */
  fallback?: () => boolean;
}

export interface SessionStorageLike {
  remove(key: string): Promise<void>;
}

/** Removes the last capture from browser-session storage. */
export async function clearSavedCapture(
  storage: SessionStorageLike,
  key: string,
): Promise<void> {
  await storage.remove(key);
}

export interface PageCounts {
  characters: number;
  tokens: number;
}

export function pageCounts(text: string): PageCounts {
  return { characters: text.length, tokens: approxTokens(text) };
}

/** Short host label for a page: hostname for web pages, scheme name for browser pages. */
export function displayDomain(url: string): string {
  try {
    const parsed = new URL(url);
    const scheme = parsed.protocol.replace(/:$/, '');
    if (scheme === 'http' || scheme === 'https') return parsed.hostname || url;
    return scheme || url;
  } catch {
    return url;
  }
}

/** Writes text to the clipboard, trying the Clipboard API first and the legacy path second. */
export async function writeClipboard(text: string, deps: ClipboardDeps): Promise<boolean> {
  const clipboard = deps.clipboard;
  if (clipboard && typeof clipboard.writeText === 'function') {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // Permission or focus failure: try the in-document copy fallback below.
    }
  }
  if (deps.fallback) {
    try {
      return deps.fallback();
    } catch {
      return false;
    }
  }
  return false;
}

/** Local time label for the extraction timestamp; empty string for an invalid date. */
export function formatCapturedTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
