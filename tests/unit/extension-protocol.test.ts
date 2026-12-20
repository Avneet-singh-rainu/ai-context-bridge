// Shared extension message guards, response parsers, manifest permissions, and content-script
// options, tested without a browser. Manifest checks read the real source file.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CONTENT_EXTRACT_OPTIONS } from '../../apps/extension/src/content-extract';
import {
  isCaptureActiveTabMessage,
  isExtractPageMessage,
  isGetActiveTabMessage,
  MESSAGE,
  parseActiveTabResponse,
  parseCaptureResponse,
  parseExtractResponse,
} from '../../apps/extension/src/protocol';

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const extensionRoot = join(projectRoot, 'apps', 'extension');

interface ManifestShape {
  manifest_version: number;
  permissions: string[];
  background: { service_worker: string };
  action: { default_popup: string; default_icon: Record<string, string> };
  icons: Record<string, string>;
  content_security_policy: { extension_pages: string };
}

describe('extension messages', () => {
  it('recognizes only the three internal message shapes', () => {
    expect(isGetActiveTabMessage({ type: MESSAGE.getActiveTab })).toBe(true);
    expect(isGetActiveTabMessage({ type: MESSAGE.captureActiveTab })).toBe(false);
    expect(isCaptureActiveTabMessage({ type: MESSAGE.captureActiveTab })).toBe(true);
    expect(isCaptureActiveTabMessage({ type: MESSAGE.extractPage })).toBe(false);
    expect(isExtractPageMessage({ type: MESSAGE.extractPage })).toBe(true);
    expect(isExtractPageMessage({ type: MESSAGE.getActiveTab })).toBe(false);
    for (const bad of [null, undefined, 'aicb:get-active-tab', 42, [], { type: 7 }, {}]) {
      expect(isGetActiveTabMessage(bad)).toBe(false);
      expect(isCaptureActiveTabMessage(bad)).toBe(false);
      expect(isExtractPageMessage(bad)).toBe(false);
    }
  });

  it('parses active-tab responses and rejects malformed ones', () => {
    expect(
      parseActiveTabResponse({ ok: true, tab: { url: 'https://a.test/', title: 'A' } }),
    ).toEqual({ ok: true, tab: { url: 'https://a.test/', title: 'A' } });
    expect(parseActiveTabResponse({ ok: false, error: 'No active tab was found.' })).toEqual({
      ok: false,
      error: 'No active tab was found.',
    });
    for (const bad of [
      null,
      {},
      { ok: 'yes' },
      { ok: false },
      { ok: false, error: 5 },
      { ok: true },
      { ok: true, tab: null },
      { ok: true, tab: { url: 1, title: 'A' } },
      { ok: true, tab: { url: 'https://a.test/' } },
      { ok: true, tab: { title: 'A' } },
    ]) {
      expect(parseActiveTabResponse(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('parses raw extraction responses and requires a raw field on success', () => {
    const raw = { title: 'Page', blocks: [{ type: 'text', text: 'Hi' }] };
    expect(parseExtractResponse({ ok: true, raw })).toEqual({ ok: true, raw });
    expect(parseExtractResponse({ ok: true, raw: null })).toEqual({ ok: true, raw: null });
    expect(parseExtractResponse({ ok: false, error: 'The page changed.' })).toEqual({
      ok: false,
      error: 'The page changed.',
    });
    for (const bad of [null, {}, { ok: true }, { ok: false }, { ok: false, error: 5 }, { ok: 1 }]) {
      expect(parseExtractResponse(bad)).toBeNull();
    }
    expect(parseExtractResponse({ ok: false, error: '' })).toEqual({ ok: false, error: '' });
  });

  it('validates a stored capture before the popup restores it', () => {
    const capture = {
      page: {
        url: 'https://example.com/a',
        title: 'A',
        extractedAt: '2026-05-01T10:00:00.000Z',
        selection: '',
        markdown: 'Hello.',
        stats: {
          characters: 6,
          headings: 0,
          tables: 0,
          images: 0,
          redactions: 0,
          truncated: false,
          scope: 'body',
        },
      },
      rawMarkdown: 'Hello.',
      compactText: 'Hello.',
      warnings: [],
    };
    expect(parseCaptureResponse({ ok: true, capture })).toEqual({ ok: true, capture });
    expect(
      parseCaptureResponse({ ok: false, error: 'Only http and https pages can be captured.' }),
    ).toEqual({ ok: false, error: 'Only http and https pages can be captured.' });

    const badCaptures = [
      null,
      {},
      { ...capture, rawMarkdown: 1 },
      { ...capture, compactText: undefined },
      { ...capture, warnings: 'none' },
      { ...capture, warnings: [1] },
      { ...capture, page: null },
      { ...capture, page: { ...capture.page, title: undefined } },
      { ...capture, page: { ...capture.page, stats: 'bad' } },
      { ...capture, page: { ...capture.page, stats: null } },
    ];
    for (const bad of badCaptures) {
      expect(parseCaptureResponse({ ok: true, capture: bad }), JSON.stringify(bad)).toBeNull();
    }
    expect(parseCaptureResponse(null)).toBeNull();
    expect(parseCaptureResponse({ ok: false, error: 9 })).toBeNull();
  });
});

describe('extension manifest', () => {
  const manifest = JSON.parse(
    readFileSync(join(extensionRoot, 'manifest.json'), 'utf8'),
  ) as ManifestShape;

  it('is Manifest V3 with only activeTab, scripting, and storage permissions', () => {
    expect(manifest.manifest_version).toBe(3);
    expect([...manifest.permissions].sort()).toEqual(['activeTab', 'scripting', 'storage']);
    const raw = manifest as unknown as Record<string, unknown>;
    for (const forbidden of [
      'host_permissions',
      'optional_permissions',
      'optional_host_permissions',
      'content_scripts',
      'web_accessible_resources',
      'externally_connectable',
      'commands',
    ]) {
      expect(raw, forbidden).not.toHaveProperty(forbidden);
    }
  });

  it('uses the bundled popup, service worker, icons, and strict extension CSP', () => {
    expect(manifest.action.default_popup).toBe('popup.html');
    expect(manifest.background.service_worker).toBe('background.js');
    expect(manifest.content_security_policy.extension_pages).toBe(
      "script-src 'self'; object-src 'self'",
    );
    expect(manifest.content_security_policy.extension_pages).not.toMatch(/unsafe|http/);
    for (const size of ['16', '32', '48', '128']) {
      expect(manifest.icons[size]).toBe(`icons/icon${size}.png`);
      expect(manifest.action.default_icon[size]).toBe(`icons/icon${size}.png`);
      expect(existsSync(join(extensionRoot, 'icons', `icon${size}.png`))).toBe(true);
    }
    expect(existsSync(join(extensionRoot, 'popup.html'))).toBe(true);
  });
});

describe('extension content options', () => {
  it('enables image metadata and page-chrome cleanup only for the extension', () => {
    expect(CONTENT_EXTRACT_OPTIONS).toEqual({ includeImages: true, cleanChrome: true });
  });
});
