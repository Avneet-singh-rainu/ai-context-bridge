// Popup helpers tested without React or a browser: counts, short domain labels, timestamp
// labels, and clipboard copy order and fallback behavior.

import { describe, expect, it } from 'vitest';
import {
  approxTokens,
  clearSavedCapture,
  displayDomain,
  formatCapturedTime,
  formatTokens,
  pageCounts,
  writeClipboard,
} from '../../apps/extension/src/popup-actions';

describe('pageCounts', () => {
  it('reports exact character count and the approximate token count', () => {
    expect(pageCounts('')).toEqual({ characters: 0, tokens: 0 });
    expect(pageCounts('hello')).toEqual({ characters: 5, tokens: 2 });
    expect(pageCounts('a'.repeat(4000))).toEqual({ characters: 4000, tokens: 1000 });
    const text = 'Café total: 10 €.\nSecond line.';
    expect(pageCounts(text)).toEqual({ characters: text.length, tokens: approxTokens(text) });
    expect(approxTokens('a'.repeat(4))).toBe(1);
    expect(formatTokens(999)).toBe('999');
    expect(formatTokens(1600)).toBe('1.6k');
  });
});

describe('displayDomain', () => {
  it('shows the hostname for http and https pages', () => {
    expect(displayDomain('https://www.example.com/guide?x=1#top')).toBe('www.example.com');
    expect(displayDomain('http://localhost:3000/dashboard')).toBe('localhost');
    expect(displayDomain('https://192.168.1.20/report')).toBe('192.168.1.20');
  });

  it('shows the scheme name for browser pages and leaves malformed values alone', () => {
    expect(displayDomain('chrome://extensions')).toBe('chrome');
    expect(displayDomain('edge://settings')).toBe('edge');
    expect(displayDomain('file:///C:/report.html')).toBe('file');
    expect(displayDomain('about:blank')).toBe('about');
    expect(displayDomain('not a url')).toBe('not a url');
    expect(displayDomain('')).toBe('');
  });
});

describe('formatCapturedTime', () => {
  it('returns a non-empty local label for a valid ISO timestamp and nothing for bad input', () => {
    const label = formatCapturedTime('2026-05-01T10:20:30.000Z');
    expect(label.length).toBeGreaterThan(0);
    expect(label).toMatch(/\d/);
    expect(formatCapturedTime('not a date')).toBe('');
    expect(formatCapturedTime('')).toBe('');
  });
});

describe('writeClipboard', () => {
  it('writes the exact text through the Clipboard API first', async () => {
    const writes: string[] = [];
    let fallbackCalls = 0;
    const ok = await writeClipboard('Line 1\nCafé', {
      clipboard: {
        async writeText(text) {
          writes.push(text);
        },
      },
      fallback: () => {
        fallbackCalls += 1;
        return true;
      },
    });
    expect(ok).toBe(true);
    expect(writes).toEqual(['Line 1\nCafé']);
    expect(fallbackCalls).toBe(0);
  });

  it('uses the fallback when the Clipboard API is missing', async () => {
    const copied: string[] = [];
    const ok = await writeClipboard('Copy me', {
      clipboard: null,
      fallback: () => {
        copied.push('Copy me');
        return true;
      },
    });
    expect(ok).toBe(true);
    expect(copied).toEqual(['Copy me']);
  });

  it('uses the fallback when the Clipboard API rejects and returns its result', async () => {
    let fallbackCalls = 0;
    const accepted = await writeClipboard('Copy me', {
      clipboard: {
        async writeText() {
          throw new Error('Document is not focused');
        },
      },
      fallback: () => {
        fallbackCalls += 1;
        return true;
      },
    });
    expect(accepted).toBe(true);
    expect(fallbackCalls).toBe(1);

    const rejected = await writeClipboard('Copy me', {
      clipboard: {
        async writeText() {
          throw new Error('Permission denied');
        },
      },
      fallback: () => false,
    });
    expect(rejected).toBe(false);
  });

  it('reports failure when the fallback throws or is absent', async () => {
    const thrown = await writeClipboard('Copy me', {
      clipboard: null,
      fallback: () => {
        throw new Error('execCommand refused');
      },
    });
    expect(thrown).toBe(false);
    expect(await writeClipboard('Copy me', { clipboard: null })).toBe(false);
    expect(await writeClipboard('', { clipboard: undefined })).toBe(false);
  });
});

describe('clearSavedCapture', () => {
  it('removes only the requested saved capture key from session storage', async () => {
    const removed: string[] = [];
    await clearSavedCapture(
      {
        async remove(key) {
          removed.push(key);
        },
      },
      'aicb:lastCapture',
    );
    expect(removed).toEqual(['aicb:lastCapture']);
  });

  it('propagates storage failures so the UI can report that clearing did not complete', async () => {
    await expect(
      clearSavedCapture(
        {
          async remove() {
            throw new Error('Storage unavailable');
          },
        },
        'aicb:lastCapture',
      ),
    ).rejects.toThrow('Storage unavailable');
  });
});
