// Shared page-capture pipeline tests: raw vs compact separation, redaction, malformed data,
// limits and truncation, determinism, selection-only captures, and ordered-list formatting.

import { describe, expect, it } from 'vitest';
import { buildPageCapture } from '../../packages/context-core/src/page-capture';
import { PAGE_LIMITS, type PageBlock } from '../../packages/context-core/src/page-content';
import { sanitizeExtraction } from '../../packages/context-core/src/validation';

const at = new Date('2026-05-01T10:20:30.000Z');
const url = 'https://example.com/guide?session=abc';

function sampleRaw() {
  return {
    title: 'Setup guide',
    scope: 'main',
    selection: '',
    truncated: false,
    blocks: [
      { type: 'heading', level: 1, text: 'Setup' },
      { type: 'heading', level: 2, text: 'Install' },
      { type: 'text', text: 'Run the installer and wait for it to finish.' },
      { type: 'list-item', depth: 0, text: 'First step' },
      { type: 'list-item', depth: 0, text: 'Second step', ordered: true, number: 2 },
      {
        type: 'table',
        caption: 'Pricing',
        rows: [
          ['Plan', 'Price'],
          ['Starter', '$5'],
        ],
      },
      {
        type: 'image',
        src: 'https://cdn.example.com/chart.png?token=topsecret',
        alt: 'Growth chart',
        naturalWidth: 1200,
        naturalHeight: 800,
        renderedWidth: 600,
        renderedHeight: 400,
        nearbyText: 'Growth by month',
        visible: true,
      },
    ],
  };
}

function expectOk(response: ReturnType<typeof buildPageCapture>) {
  if (!response.ok) throw new Error(response.error);
  return response.capture;
}

describe('buildPageCapture raw and compact separation', () => {
  it('keeps detailed Markdown apart from the section-based compact text', () => {
    const capture = expectOk(buildPageCapture(sampleRaw(), url, at));
    expect(capture.page.url).toBe(url);
    expect(capture.page.title).toBe('Setup guide');
    expect(capture.page.extractedAt).toBe(at.toISOString());
    expect(capture.page.stats).toMatchObject({
      headings: 2,
      tables: 1,
      images: 1,
      redactions: 0,
      truncated: false,
      scope: 'main',
    });
    expect(capture.page.stats.characters).toBe(capture.page.markdown.length);

    expect(capture.rawMarkdown).toBe(capture.page.markdown);
    expect(capture.rawMarkdown).toContain('# Setup\n\n## Install');
    expect(capture.rawMarkdown).toContain('- First step\n2. Second step');
    expect(capture.rawMarkdown).toContain('Table: Pricing\n| Plan | Price |');
    expect(capture.rawMarkdown).toContain('| Starter | $5 |');
    expect(capture.rawMarkdown).toContain(
      'Image metadata (not attached): Growth chart (https://cdn.example.com/chart.png) [600 x 400, 1200 x 800 natural] - Growth by month',
    );
    expect(capture.rawMarkdown).not.toContain('topsecret');

    expect(capture.compactText).not.toBe(capture.rawMarkdown);
    expect(capture.compactText).not.toContain('# Setup');
    expect(capture.compactText).not.toContain('## Install');
    expect(capture.compactText).not.toContain('| Plan | Price |');
    for (const expected of [
      '[Setup > Install]',
      'Run the installer and wait for it to finish.',
      'First step; 2) Second step',
      'Table: Pricing',
      'Plan: Starter | Price: $5',
      'Image metadata (not attached): Growth chart (https://cdn.example.com/chart.png) [600 x 400, 1200 x 800 natural] - Growth by month',
    ]) {
      expect(capture.compactText, expected).toContain(expected);
    }
    expect(capture.warnings).toEqual([]);
  });

  it('compacts ordered-list numbering from validated extraction blocks', () => {
    const capture = expectOk(
      buildPageCapture(
        {
          title: 'Steps',
          blocks: [
            { type: 'list-item', depth: 0, text: 'Register', ordered: true, number: 1 },
            { type: 'list-item', depth: 0, text: 'Verify email', ordered: true, number: 2 },
          ],
        },
        url,
        at,
      ),
    );
    expect(capture.rawMarkdown).toBe('1. Register\n2. Verify email');
    expect(capture.compactText).toBe('1) Register; 2) Verify email');
  });

  it('produces identical output for the same input and time', () => {
    const first = expectOk(buildPageCapture(sampleRaw(), url, at));
    const second = expectOk(buildPageCapture(sampleRaw(), url, at));
    expect(second).toEqual(first);
  });

  it('handles a selection-only capture and keeps selected text first', () => {
    const capture = expectOk(
      buildPageCapture(
        {
          title: 'Reading list',
          selection: 'Selected sentence with café prices.',
          blocks: [],
        },
        url,
        at,
      ),
    );
    expect(capture.rawMarkdown).toBe('');
    expect(capture.page.selection).toBe('Selected sentence with café prices.');
    expect(capture.compactText).toBe('[Selected text] Selected sentence with café prices.');
    expect(capture.warnings).toEqual([]);

    const both = expectOk(
      buildPageCapture(
        {
          title: 'Reading list',
          selection: 'Selected sentence.',
          blocks: [{ type: 'text', text: 'Page body sentence.' }],
        },
        url,
        at,
      ),
    );
    expect(both.compactText).toBe('[Selected text] Selected sentence.\n\nPage body sentence.');
  });

  it('warns when the page has no readable content', () => {
    const capture = expectOk(buildPageCapture({ title: '', blocks: [] }, url, at));
    expect(capture.rawMarkdown).toBe('');
    expect(capture.compactText).toBe('');
    expect(capture.warnings).toEqual(['No readable page content was found.']);
  });
});

describe('buildPageCapture redaction and warnings', () => {
  it('redacts secrets in title, selection, raw Markdown, and compact text', () => {
    const awsKey = 'AKIAIOSFODNN7EXAMPLE';
    const githubToken = `ghp_${'a'.repeat(36)}`;
    const bearer = `Bearer ${'h'.repeat(30)}`;
    const capture = expectOk(
      buildPageCapture(
        {
          title: `Deploy ${githubToken}`,
          selection: `Authorization: ${bearer}`,
          blocks: [{ type: 'text', text: `Your key is ${awsKey} and password: supersecret123` }],
        },
        url,
        at,
      ),
    );
    const output = JSON.stringify(capture);
    for (const secret of [awsKey, githubToken, 'h'.repeat(30), 'supersecret123']) {
      expect(output, secret).not.toContain(secret);
    }
    expect(capture.page.title).toContain('[REDACTED]');
    expect(capture.page.selection).toBe('Authorization: Bearer [REDACTED]');
    expect(capture.rawMarkdown).toContain('Your key is [REDACTED]');
    expect(capture.compactText).toContain('[REDACTED]');
    expect(capture.page.stats.redactions).toBeGreaterThanOrEqual(4);
    expect(capture.warnings.some((warning) => /secret patterns? redacted\./.test(warning))).toBe(
      true,
    );
  });
});

describe('buildPageCapture malformed data and limits', () => {
  it('rejects values that are not extraction results', () => {
    for (const bad of [null, undefined, 'page', 42, [], {}, { title: 'x' }, { blocks: 'nope' }]) {
      expect(buildPageCapture(bad, url, at)).toEqual({
        ok: false,
        error: 'The page content could not be read.',
      });
    }
  });

  it('drops unknown or malformed blocks while keeping valid ones', () => {
    const capture = expectOk(
      buildPageCapture(
        {
          title: 42,
          scope: 'sidebar',
          truncated: false,
          blocks: [
            null,
            'text',
            { type: 'unknown', text: 'Ignore me' },
            { type: 'text', text: 7 },
            { type: 'heading', level: 99, text: 'Big' },
            { type: 'image', src: 'javascript:alert(1)' },
            { type: 'image', src: 'data:image/png;base64,AAAA' },
            { type: 'table', rows: 'not rows' },
            { type: 'pre', text: 'let x = 1;', language: 'not valid lang!' },
            { type: 'text', text: 'Safe text.' },
          ],
        },
        url,
        at,
      ),
    );
    expect(capture.page.title).toBe('');
    expect(capture.page.stats.scope).toBe('body');
    expect(capture.rawMarkdown).toBe('###### Big\n\n```\nlet x = 1;\n```\n\nSafe text.');
    expect(capture.rawMarkdown).not.toContain('javascript');
    expect(capture.rawMarkdown).not.toContain('data:image');
    expect(capture.rawMarkdown).not.toContain('Ignore me');
  });

  it('sanitizes ordered-list fields and clamps every block value', () => {
    const checked = sanitizeExtraction({
      title: 'x'.repeat(PAGE_LIMITS.maxTitle + 5),
      blocks: [
        { type: 'list-item', depth: 99, text: 'Clipped', ordered: true, number: -4 },
        { type: 'list-item', depth: -3, text: 'Bullet', ordered: false, number: 9 },
        {
          type: 'image',
          src: 'https://cdn.example.com/a.png?q=1',
          alt: 'a'.repeat(PAGE_LIMITS.maxAlt + 1),
          naturalWidth: -5,
          naturalHeight: Number.POSITIVE_INFINITY,
          renderedWidth: '200',
          renderedHeight: 100,
          nearbyText: 'n'.repeat(PAGE_LIMITS.maxNearbyText + 1),
          visible: false,
        },
      ],
    });
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.truncated).toBe(true);
    expect(checked.title).toHaveLength(PAGE_LIMITS.maxTitle);
    expect(checked.blocks[0]).toEqual({
      type: 'list-item',
      depth: 6,
      text: 'Clipped',
      ordered: true,
      number: 1,
    });
    expect(checked.blocks[1]).toEqual({ type: 'list-item', depth: 0, text: 'Bullet' });
    expect(checked.blocks[2]).toMatchObject({
      type: 'image',
      src: 'https://cdn.example.com/a.png',
      alt: 'a'.repeat(PAGE_LIMITS.maxAlt),
      naturalWidth: 0,
      naturalHeight: 0,
      renderedWidth: 200,
      renderedHeight: 100,
      nearbyText: 'n'.repeat(PAGE_LIMITS.maxNearbyText),
      visible: false,
    });
  });

  it('cuts a large page at a block boundary and reports the warning', () => {
    const blocks = Array.from({ length: 10 }, () => ({
      type: 'text',
      text: 'x'.repeat(20_000),
    }));
    const capture = expectOk(buildPageCapture({ title: 'Big page', blocks }, url, at));
    expect(capture.page.stats.truncated).toBe(true);
    expect(capture.page.markdown.length).toBeLessThanOrEqual(PAGE_LIMITS.maxChars);
    expect(capture.page.stats.characters).toBe(capture.page.markdown.length);
    expect(capture.warnings).toContain('Some page content was cut at the size limit.');
    expect(capture.rawMarkdown.length).toBeGreaterThan(0);
  });

  it('keeps only the maximum number of image metadata blocks and marks the page cut', () => {
    const blocks = Array.from({ length: PAGE_LIMITS.maxImages + 5 }, (_, index) => ({
      type: 'image',
      src: `https://cdn.example.com/images/${index}.png`,
      alt: `Image ${index}`,
      naturalWidth: 100,
      naturalHeight: 100,
      renderedWidth: 100,
      renderedHeight: 100,
      nearbyText: '',
      visible: true,
    }));
    const capture = expectOk(buildPageCapture({ title: 'Gallery', blocks }, url, at));
    expect(capture.page.stats.images).toBe(PAGE_LIMITS.maxImages);
    expect(capture.page.stats.truncated).toBe(true);
    expect(capture.rawMarkdown.match(/Image metadata/g) ?? []).toHaveLength(PAGE_LIMITS.maxImages);
    expect(capture.warnings).toContain('Some page content was cut at the size limit.');
  });

  it('respects the max block text limit with a warning and no crash', () => {
    const capture = expectOk(
      buildPageCapture(
        {
          title: 'Long',
          blocks: [{ type: 'text', text: 'y'.repeat(PAGE_LIMITS.maxBlockText + 50) }],
        },
        url,
        at,
      ),
    );
    expect(capture.page.markdown).toHaveLength(PAGE_LIMITS.maxBlockText);
    expect(capture.page.stats.truncated).toBe(true);
    expect(capture.warnings).toContain('Some page content was cut at the size limit.');
  });
});

describe('shared page block formatting', () => {
  it('renders ordered and unordered list-item shapes consistently', () => {
    const capture = expectOk(
      buildPageCapture(
        {
          title: 'Lists',
          blocks: [
            { type: 'list-item', depth: 0, text: 'Bullet', ordered: false, number: 9 },
            { type: 'list-item', depth: 1, text: 'Nested ordered', ordered: true, number: 4 },
          ] as PageBlock[],
        },
        url,
        at,
      ),
    );
    expect(capture.rawMarkdown).toBe('- Bullet\n  4. Nested ordered');
    expect(capture.compactText).toBe('Bullet > 4) Nested ordered');
  });
});
