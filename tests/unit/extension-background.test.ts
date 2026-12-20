// Service-worker capture flow tested with fake Chrome calls: tab checks, injection, extraction
// messages, timeouts, URL-change protection, and the final local capture build.

import { describe, expect, it } from 'vitest';
import {
  type BackgroundDeps,
  type BackgroundTab,
  createBackgroundService,
} from '../../apps/extension/src/background-service';
import { MESSAGE } from '../../apps/extension/src/protocol';

const now = new Date('2026-05-01T10:20:30.000Z');
const pageUrl = 'https://example.com/guide?tab=api#section=private';
const sampleRaw = {
  title: 'Guide',
  scope: 'main',
  selection: '',
  truncated: false,
  blocks: [
    { type: 'heading', level: 1, text: 'Guide' },
    { type: 'text', text: 'Your key is AKIAIOSFODNN7EXAMPLE' },
  ],
};

function makeDeps(overrides: Partial<BackgroundDeps> = {}) {
  const calls = {
    executed: [] as number[],
    sent: [] as { tabId: number; message: unknown }[],
    queried: 0,
    readTabs: [] as number[],
  };
  const deps: BackgroundDeps = {
    async queryActiveTab() {
      calls.queried += 1;
      return { id: 7, url: pageUrl, title: 'Guide', status: 'complete' };
    },
    async getTab(tabId) {
      calls.readTabs.push(tabId);
      return { id: tabId, url: pageUrl };
    },
    async executeContentScript(tabId) {
      calls.executed.push(tabId);
    },
    async sendMessageToTab(tabId, message) {
      calls.sent.push({ tabId, message });
      return { ok: true, raw: sampleRaw };
    },
    now: () => now,
    ...overrides,
  };
  return { deps, calls };
}

const tabReturns =
  (tab: BackgroundTab | undefined) => async (): Promise<BackgroundTab | undefined> =>
    tab;

describe('getActiveTab', () => {
  it('returns the active tab URL and title', async () => {
    const { deps } = makeDeps();
    await expect(createBackgroundService(deps).getActiveTab()).resolves.toEqual({
      ok: true,
      tab: { url: pageUrl, title: 'Guide' },
    });
  });

  it('uses empty strings when the browser hides URL or title', async () => {
    const { deps } = makeDeps({ queryActiveTab: tabReturns({ id: 1 }) });
    await expect(createBackgroundService(deps).getActiveTab()).resolves.toEqual({
      ok: true,
      tab: { url: '', title: '' },
    });
  });

  it('reports a missing or unreadable active tab', async () => {
    const missing = makeDeps({ queryActiveTab: tabReturns(undefined) });
    await expect(createBackgroundService(missing.deps).getActiveTab()).resolves.toEqual({
      ok: false,
      error: 'No active tab was found.',
    });
    const broken = makeDeps({
      async queryActiveTab() {
        throw new Error('no window');
      },
    });
    await expect(createBackgroundService(broken.deps).getActiveTab()).resolves.toEqual({
      ok: false,
      error: 'The active tab could not be read.',
    });
  });
});

describe('captureActiveTab', () => {
  it('injects the content script, asks it for data, and builds a redacted local capture', async () => {
    const { deps, calls } = makeDeps();
    const response = await createBackgroundService(deps).captureActiveTab();

    expect(response.ok).toBe(true);
    if (!response.ok) return;
    expect(calls.executed).toEqual([7]);
    expect(calls.sent).toEqual([{ tabId: 7, message: { type: MESSAGE.extractPage } }]);
    expect(calls.readTabs).toEqual([7]);
    expect(calls.queried).toBe(1);

    const { capture } = response;
    expect(capture.page.url).toBe('https://example.com/guide');
    expect(capture.page.url).not.toContain('?');
    expect(capture.page.url).not.toContain('#');
    expect(capture.page.title).toBe('Guide');
    expect(capture.page.extractedAt).toBe(now.toISOString());
    expect(capture.page.selection).toEqual('');
    expect(capture.page.markdown).toContain('# Guide');
    expect(capture.page.markdown).toContain('[REDACTED]');
    expect(capture.page.markdown).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(capture.rawMarkdown).toBe(capture.page.markdown);
    expect(capture.compactText).toContain('[Guide]');
    expect(capture.compactText).toContain('[REDACTED]');
    expect(capture.compactText).not.toContain('# Guide');
    expect(capture.compactText).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(capture.warnings).toContain('1 secret pattern redacted.');
  });

  it('supports a tab that is still completing without blocking plain http pages', async () => {
    const { deps } = makeDeps({
      queryActiveTab: tabReturns({
        id: 9,
        url: 'http://localhost:3000/dashboard',
        title: 'Local',
      }),
      getTab: async (tabId) => ({ id: tabId, url: 'http://localhost:3000/dashboard' }),
    });
    const response = await createBackgroundService(deps).captureActiveTab();
    expect(response.ok).toBe(true);
  });

  it('rejects a missing active tab or a tab without an id', async () => {
    const missing = makeDeps({ queryActiveTab: tabReturns(undefined) });
    await expect(createBackgroundService(missing.deps).captureActiveTab()).resolves.toEqual({
      ok: false,
      error: 'No active tab was found.',
    });
    expect(missing.calls.executed).toEqual([]);

    const noId = makeDeps({ queryActiveTab: tabReturns({ url: pageUrl, title: 'Guide' }) });
    await expect(createBackgroundService(noId.deps).captureActiveTab()).resolves.toEqual({
      ok: false,
      error: 'The active tab is not available.',
    });
    expect(noId.calls.executed).toEqual([]);
  });

  it('rejects pages that are not http or https without injecting anything', async () => {
    const blocked = [
      'chrome://extensions',
      'edge://settings/privacy',
      'file:///C:/Users/me/report.html',
      'about:blank',
      'javascript:alert(1)',
      'data:text/html,<p>hi</p>',
      '',
    ];
    for (const url of blocked) {
      const { deps, calls } = makeDeps({
        queryActiveTab: tabReturns({ id: 3, url, title: 'Blocked', status: 'complete' }),
      });
      await expect(
        createBackgroundService(deps).captureActiveTab(),
        url || 'empty url',
      ).resolves.toEqual({
        ok: false,
        error: 'Only http and https pages can be captured.',
      });
      expect(calls.executed, url).toEqual([]);
      expect(calls.sent, url).toEqual([]);
    }
  });

  it('asks the user to wait while the page is loading', async () => {
    const { deps, calls } = makeDeps({
      queryActiveTab: tabReturns({ id: 4, url: pageUrl, title: 'Guide', status: 'loading' }),
    });
    await expect(createBackgroundService(deps).captureActiveTab()).resolves.toEqual({
      ok: false,
      error: 'Wait for the page to finish loading.',
    });
    expect(calls.executed).toEqual([]);
  });

  it('reports injection failures without sending the extraction message', async () => {
    const { deps, calls } = makeDeps({
      async executeContentScript() {
        throw new Error('Cannot access contents of the page');
      },
    });
    await expect(createBackgroundService(deps).captureActiveTab()).resolves.toEqual({
      ok: false,
      error: 'The page could not be read. Reload the page and try again.',
    });
    expect(calls.sent).toEqual([]);
  });

  it('reports a message failure or timeout and clears the timeout', async () => {
    const failed = makeDeps({
      async sendMessageToTab() {
        throw new Error('Receiving end does not exist');
      },
    });
    await expect(createBackgroundService(failed.deps).captureActiveTab()).resolves.toEqual({
      ok: false,
      error: 'The page did not respond. Reload the page and try again.',
    });

    const silent = makeDeps({
      sendMessageToTab: () => new Promise(() => {}),
      timeoutMs: 25,
    });
    await expect(createBackgroundService(silent.deps).captureActiveTab()).resolves.toEqual({
      ok: false,
      error: 'The page did not respond. Reload the page and try again.',
    });
  });

  it('rejects malformed, failed, or empty extraction responses', async () => {
    const malformed = [
      null,
      undefined,
      'raw',
      {},
      { ok: true },
      { ok: false, error: 'The page content could not be read.' },
      { ok: false, error: '' },
    ];
    const errors = [
      'The page returned an unexpected response.',
      'The page returned an unexpected response.',
      'The page returned an unexpected response.',
      'The page returned an unexpected response.',
      'The page returned an unexpected response.',
      'The page content could not be read.',
      'The page content could not be read.',
    ];
    for (let index = 0; index < malformed.length; index += 1) {
      const { deps } = makeDeps({ sendMessageToTab: async () => malformed[index] });
      await expect(
        createBackgroundService(deps).captureActiveTab(),
        JSON.stringify(malformed[index]),
      ).resolves.toEqual({ ok: false, error: errors[index] });
    }
  });

  it('shortens an untrusted extraction error message', async () => {
    const { deps } = makeDeps({
      sendMessageToTab: async () => ({ ok: false, error: 'x'.repeat(500) }),
    });
    const response = await createBackgroundService(deps).captureActiveTab();
    expect(response.ok).toBe(false);
    if (!response.ok) expect(response.error).toHaveLength(200);
  });

  it('stops when the tab moves to another URL during extraction', async () => {
    const { deps } = makeDeps({
      getTab: async (tabId) => ({ id: tabId, url: 'https://example.com/other' }),
    });
    await expect(createBackgroundService(deps).captureActiveTab()).resolves.toEqual({
      ok: false,
      error: 'The page changed while it was being captured. Try again.',
    });
  });

  it('still returns the capture when the final tab URL check is unavailable', async () => {
    const { deps } = makeDeps({
      async getTab() {
        throw new Error('Tab closed');
      },
    });
    const response = await createBackgroundService(deps).captureActiveTab();
    expect(response.ok).toBe(true);
  });
});
