// Service-worker logic for the extension, with Chrome calls injected so the flow can be tested
// in Node. The popup asks for the active tab or for one capture; nothing leaves this browser.

import {
  isAllowedPageUrl,
  pageUrlForExport,
} from '../../../packages/context-core/src/address';
import { buildPageCapture } from '../../../packages/context-core/src/page-capture';
import {
  type ActiveTabResponse,
  type CaptureResponseMessage,
  MESSAGE,
  parseExtractResponse,
} from './protocol';

export interface BackgroundTab {
  id?: number;
  url?: string;
  title?: string;
  status?: string;
}

export interface BackgroundDeps {
  queryActiveTab(): Promise<BackgroundTab | undefined>;
  getTab(tabId: number): Promise<BackgroundTab | undefined>;
  executeContentScript(tabId: number): Promise<void>;
  sendMessageToTab(tabId: number, message: unknown): Promise<unknown>;
  now(): Date;
  timeoutMs?: number;
}

export interface BackgroundService {
  getActiveTab(): Promise<ActiveTabResponse>;
  captureActiveTab(): Promise<CaptureResponseMessage>;
}

const DEFAULT_TIMEOUT_MS = 15_000;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function failed(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

export function createBackgroundService(deps: BackgroundDeps): BackgroundService {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function getActiveTab(): Promise<ActiveTabResponse> {
    let tab: BackgroundTab | undefined;
    try {
      tab = await deps.queryActiveTab();
    } catch {
      return failed('The active tab could not be read.');
    }
    if (!tab) return failed('No active tab was found.');
    return {
      ok: true,
      tab: {
        url: typeof tab.url === 'string' ? tab.url : '',
        title: typeof tab.title === 'string' ? tab.title : '',
      },
    };
  }

  async function captureActiveTab(): Promise<CaptureResponseMessage> {
    let tab: BackgroundTab | undefined;
    try {
      tab = await deps.queryActiveTab();
    } catch {
      return failed('The active tab could not be read.');
    }
    if (!tab) return failed('No active tab was found.');
    if (typeof tab.id !== 'number') return failed('The active tab is not available.');

    const tabId = tab.id;
    const url = typeof tab.url === 'string' ? tab.url : '';
    if (!isAllowedPageUrl(url)) return failed('Only http and https pages can be captured.');
    if (tab.status === 'loading') return failed('Wait for the page to finish loading.');

    try {
      await withTimeout(
        Promise.resolve().then(() => deps.executeContentScript(tabId)),
        timeoutMs,
        'The page did not accept the content script.',
      );
    } catch {
      return failed('The page could not be read. Reload the page and try again.');
    }

    let rawResponse: unknown;
    try {
      rawResponse = await withTimeout(
        Promise.resolve().then(() => deps.sendMessageToTab(tabId, { type: MESSAGE.extractPage })),
        timeoutMs,
        'The page did not answer.',
      );
    } catch {
      return failed('The page did not respond. Reload the page and try again.');
    }

    const extracted = parseExtractResponse(rawResponse);
    if (!extracted) return failed('The page returned an unexpected response.');
    if (!extracted.ok) {
      const message = extracted.error.trim().slice(0, 200);
      return failed(message || 'The page content could not be read.');
    }

    let currentTab: BackgroundTab | undefined;
    try {
      currentTab = await deps.getTab(tabId);
    } catch {
      currentTab = undefined;
    }
    if (currentTab && typeof currentTab.url === 'string' && currentTab.url !== url) {
      return failed('The page changed while it was being captured. Try again.');
    }

    return buildPageCapture(extracted.raw, pageUrlForExport(url), deps.now());
  }

  return { getActiveTab, captureActiveTab };
}
