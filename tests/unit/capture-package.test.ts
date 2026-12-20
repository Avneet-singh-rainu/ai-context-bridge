import { describe, expect, it } from 'vitest';
import {
  captureItems,
  DEFAULT_CAPTURE_ROWS,
  draftChips,
  formatTokens,
  networkBytes,
  networkEntriesForPage,
  pageTokens,
  renderCapturePackage,
  samePageUrl,
  screenshotContextItem,
  screenshotTokens,
} from '../../src/renderer/src/features/capture/capture-package';
import type { PageEntry } from '../../src/renderer/src/features/context/page-store';
import type { OcrEntry } from '../../src/renderer/src/features/screenshots/ocr-store';
import type { NetworkEntry } from '../../src/shared/network';

const shot = {
  id: 'shot-1',
  file: new File([], 'capture.png'),
  fileName: 'capture.png',
  format: 'png' as const,
  mimeType: 'image/png',
  sizeBytes: 100,
  lastModified: 0,
  width: 1280,
  height: 800,
  thumbnailUrl: 'data:image/webp;base64,AA==',
};

const ocr: OcrEntry = {
  status: 'done',
  engine: 'windows',
  extractedText: 'Revenue 1.28M',
  text: 'Revenue 1.28M',
};

const page: PageEntry = {
  id: 'page-1',
  extract: {
    url: 'https://shop.example/orders',
    title: 'Orders - Shop',
    extractedAt: '2026-11-23T06:40:00.000Z',
    selection: '',
    markdown: '# Orders\n\nRevenue $1.28M',
    stats: {
      characters: 25,
      headings: 1,
      tables: 0,
      redactions: 0,
      truncated: false,
      scope: 'main',
    },
  },
  markdown: '# Orders\n\nRevenue $1.28M',
  selection: '',
};

const entry = (id: string, pageUrl: string): NetworkEntry => ({
  id,
  method: 'GET',
  endpoint: 'https://shop.example/api/orders',
  queryKeys: [],
  status: 200,
  mimeType: 'application/json',
  kind: 'json',
  calls: 1,
  originalBytes: 1024,
  text: '{"count":3412}',
  truncated: false,
  redactions: 0,
  pageUrl,
  lastAt: '2026-11-23T06:40:00.000Z',
});

describe('formatTokens', () => {
  it('uses plain numbers under 1000 and one decimal place in thousands', () => {
    expect(formatTokens(0)).toBe('0');
    expect(formatTokens(420)).toBe('420');
    expect(formatTokens(1000)).toBe('1k');
    expect(formatTokens(1600)).toBe('1.6k');
    expect(formatTokens(2600)).toBe('2.6k');
    expect(formatTokens(12300)).toBe('12.3k');
  });
});

describe('samePageUrl and networkEntriesForPage', () => {
  it('matches origin and path but ignores query and fragment', () => {
    expect(
      samePageUrl('https://shop.example/orders?page=2#top', 'https://shop.example/orders'),
    ).toBe(true);
    expect(samePageUrl('https://shop.example/orders', 'https://shop.example/cart')).toBe(false);
    expect(samePageUrl('not a url', 'not a url')).toBe(true);
  });

  it('keeps responses that came from the same page', () => {
    const entries = [
      entry('net-1', 'https://shop.example/orders?page=1'),
      entry('net-2', 'https://shop.example/cart'),
      entry('net-3', 'https://shop.example/orders'),
    ];
    expect(networkEntriesForPage(entries, 'https://shop.example/orders').map((e) => e.id)).toEqual([
      'net-1',
      'net-3',
    ]);
    expect(networkBytes(entries)).toBe(3072);
  });
});

describe('captureItems and renderCapturePackage', () => {
  const sources = {
    screenshot: { shot, ocr },
    page,
    network: [
      { entry: entry('net-1', 'https://shop.example/orders'), text: '{\n  "count": 3412\n}' },
    ],
  };

  it('sends only the selected rows', () => {
    const items = captureItems(DEFAULT_CAPTURE_ROWS, sources);
    expect(items.map((item) => item.source)).toEqual(['screenshot', 'page']);

    const withApi = captureItems({ ...DEFAULT_CAPTURE_ROWS, api: true }, sources);
    expect(withApi.map((item) => item.source)).toEqual(['screenshot', 'page', 'network']);
    expect(withApi.every((item) => item.included)).toBe(true);
  });

  it('renders a text-only package with screenshot OCR and page text, never an image', () => {
    const markdown = renderCapturePackage(
      captureItems({ ...DEFAULT_CAPTURE_ROWS, api: true }, sources),
      new Date('2026-11-23T06:40:00.000Z'),
    );
    expect(markdown).toContain('# Context Package');
    expect(markdown).toContain('Revenue 1.28M');
    expect(markdown).toContain('Revenue $1.28M');
    expect(markdown).toContain('count');
    expect(markdown).not.toMatch(/attached/i);
    expect(markdown).not.toContain('data:image');
    expect(markdown).toContain('Screenshot 1: capture.png');
  });

  it('omits unchecked rows and handles a missing screenshot', () => {
    const items = captureItems(
      { screenshot: true, text: false, api: false },
      { screenshot: null, page },
    );
    expect(items).toEqual([]);
    const empty = renderCapturePackage(items, new Date('2026-11-23T06:40:00.000Z'));
    expect(empty).toContain('Nothing is included');
  });
});

describe('token estimates', () => {
  it('counts text characters at about four per token', () => {
    expect(screenshotTokens(ocr)).toBe(4);
    expect(screenshotTokens(undefined)).toBe(0);
    expect(screenshotTokens({ ...ocr, status: 'running', text: '' })).toBe(0);
    expect(pageTokens(page)).toBe(6);
    expect(screenshotContextItem(shot, ocr).source).toBe('screenshot');
  });
});

describe('draftChips', () => {
  it('keeps the first four titles and summarizes the rest', () => {
    expect(draftChips(['a', 'b'], ['Page text'])).toEqual(['Page text', 'a', 'b']);
    expect(draftChips(['a', 'b', 'c', 'd', 'e', 'f'])).toEqual(['a', 'b', 'c', 'd', '+2 more']);
  });
});
