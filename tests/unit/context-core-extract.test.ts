// DOM extraction behavior tested in JSDOM. JSDOM has no layout engine, so this file stubs
// client rects, bounding rects, image natural sizes/currentSrc, and innerText to match a
// rendered browser page. The production walker itself runs unchanged.

import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { extractDocument } from '../../apps/extension/src/content-extract';
import { extractPage } from '../../packages/context-core/src/extract.js';
import { buildPageCapture } from '../../packages/context-core/src/page-capture';
import type { PageBlock } from '../../packages/context-core/src/page-content';
import { sanitizeExtraction } from '../../packages/context-core/src/validation';

const filler =
  'Regional teams met their targets this quarter through steady demand, careful planning, and weekly reviews across every office and product line.';
const at = new Date('2026-05-01T10:20:30.000Z');

interface DomOptions {
  title?: string;
  url?: string;
}

function makeDom(bodyHtml: string, options: DomOptions = {}) {
  const dom = new JSDOM(
    `<!doctype html><html><head><title>${options.title ?? 'Test page'}</title></head><body>${bodyHtml}</body></html>`,
    { url: options.url ?? 'https://example.com/docs/guide', pretendToBeVisual: true },
  );
  const { window } = dom;
  const doc = window.document;

  // JSDOM reports empty rect lists, which the walker treats as hidden. Every element here is
  // considered laid out; visibility tests use display/visibility/attributes instead.
  Object.defineProperty(window.Element.prototype, 'getClientRects', {
    configurable: true,
    value: () => [{}],
  });
  Object.defineProperty(window.Element.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: function (this: Element) {
      const attrWidth = this.getAttribute('data-rendered-width') ?? this.getAttribute('width');
      const attrHeight = this.getAttribute('data-rendered-height') ?? this.getAttribute('height');
      const width = attrWidth !== null ? Number(attrWidth) : this.tagName === 'IMG' ? 320 : 0;
      const height = attrHeight !== null ? Number(attrHeight) : this.tagName === 'IMG' ? 200 : 0;
      return {
        x: 0,
        y: 0,
        width,
        height,
        top: 0,
        left: 0,
        right: width,
        bottom: height,
        toJSON: () => ({}),
      } as DOMRect;
    },
  });
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
    configurable: true,
    get: function (this: HTMLElement) {
      return this.textContent ?? '';
    },
    set: function (this: HTMLElement, value: string) {
      this.textContent = value;
    },
  });

  for (const img of Array.from(doc.querySelectorAll('img'))) {
    const naturalWidth = Number(img.getAttribute('data-natural-width') ?? '0');
    const naturalHeight = Number(img.getAttribute('data-natural-height') ?? '0');
    Object.defineProperty(img, 'naturalWidth', { configurable: true, value: naturalWidth });
    Object.defineProperty(img, 'naturalHeight', { configurable: true, value: naturalHeight });
    Object.defineProperty(img, 'currentSrc', {
      configurable: true,
      value: img.getAttribute('data-current-src') ?? '',
    });
  }

  return { doc, window };
}

interface ExtractOptions extends DomOptions {
  includeImages?: boolean;
  cleanChrome?: boolean;
}

function runExtract(bodyHtml: string, options: ExtractOptions = {}) {
  const { doc, window } = makeDom(bodyHtml, options);
  const raw = extractPage(doc, window, {
    includeImages: options.includeImages ?? true,
    cleanChrome: options.cleanChrome ?? true,
  });
  const result = sanitizeExtraction(raw);
  if (!result.ok) throw new Error(result.error);
  return { result, raw, doc, window };
}

function textBlocks(blocks: readonly PageBlock[]): string[] {
  return blocks.filter((block) => block.type === 'text').map((block) => block.text);
}

describe('page content selection', () => {
  it('prefers main content and keeps headings, paragraphs, Unicode, and real link destinations', () => {
    const html = `
      <header><nav><a href="/home">Home navigation</a></nav></header>
      <main>
        <h1>Quarterly Report</h1>
        <p>${filler} ${filler}</p>
        <p>Read the <a href="https://example.org/summary?utm_source=mail#top">full summary</a> and note the café total of 10 € per unit.</p>
        <aside><a href="/related">Related links</a></aside>
      </main>
      <footer>Copyright notice</footer>
    `;
    const { result } = runExtract(html, { title: 'Quarterly Report' });

    expect(result.scope).toBe('main');
    expect(result.title).toBe('Quarterly Report');
    expect(result.blocks).toContainEqual({
      type: 'heading',
      level: 1,
      text: 'Quarterly Report',
    });
    const paragraphs = textBlocks(result.blocks).join('\n');
    expect(paragraphs).toContain('Regional teams met their targets');
    expect(paragraphs).toContain(
      '[full summary](https://example.org/summary) and note the café total of 10 € per unit.',
    );
    expect(paragraphs).not.toContain('utm_source');
    const all = JSON.stringify(result.blocks);
    expect(all).not.toContain('Home navigation');
    expect(all).not.toContain('Related links');
    expect(all).not.toContain('Copyright notice');
  });

  it('prefers a single substantial article over page chrome', () => {
    const html = `
      <nav><a href="/">Site navigation</a></nav>
      <article><h1>Deep Dive</h1><p>${filler} ${filler}</p></article>
      <footer>Footer links</footer>
    `;
    const { result } = runExtract(html);
    expect(result.scope).toBe('article');
    expect(result.blocks[0]).toEqual({ type: 'heading', level: 1, text: 'Deep Dive' });
    expect(textBlocks(result.blocks).join(' ')).toContain('Regional teams met their targets');
    expect(JSON.stringify(result.blocks)).not.toContain('Site navigation');
    expect(JSON.stringify(result.blocks)).not.toContain('Footer links');
  });

  it('falls back to the whole body for a short page without main or article', () => {
    const { result } = runExtract('<div><h1>Small page</h1><p>Short text.</p></div>');
    expect(result.scope).toBe('body');
    expect(result.blocks).toEqual([
      { type: 'heading', level: 1, text: 'Small page' },
      { type: 'text', text: 'Short text.' },
    ]);
  });
});

describe('hidden and unrelated content', () => {
  it('excludes hidden elements, page chrome, scripts, styles, and ad containers', () => {
    const html = `
      <main>
        <h1>Visibility check</h1>
        <p>${filler} ${filler}</p>
        <p>Visible paragraph stays.</p>
        <p hidden>Hidden attribute text</p>
        <p aria-hidden="true">Aria hidden text</p>
        <p style="display: none">Display none text</p>
        <p style="visibility: hidden">Visibility hidden text</p>
        <div data-ad="true"><p>Data ad text</p></div>
        <div class="ad-slot"><p>Ad slot text</p></div>
        <nav><a href="/more">Navigation text</a></nav>
        <footer>Footer text</footer>
        <script>window.secret = 'Script text';</script>
        <style>.hidden { color: red; }</style>
      </main>
    `;
    const { result } = runExtract(html);
    expect(result.scope).toBe('main');
    expect(textBlocks(result.blocks).join('\n')).toContain('Visible paragraph stays.');
    const all = JSON.stringify(result.blocks);
    for (const excluded of [
      'Hidden attribute text',
      'Aria hidden text',
      'Display none text',
      'Visibility hidden text',
      'Data ad text',
      'Ad slot text',
      'Navigation text',
      'Footer text',
      'Script text',
      'color: red',
    ]) {
      expect(all, excluded).not.toContain(excluded);
    }
  });
});

describe('lists', () => {
  it('keeps nesting, ordered numbering, start values, and compaction order', () => {
    const html = `
      <main>
        <p>${filler} ${filler}</p>
        <ul><li>Alpha<ul><li>Beta</li></ul></li><li>Gamma</li></ul>
        <ol start="3"><li>Third</li><li>Fourth<ol><li>Sub one</li><li>Sub two</li></ol></li></ol>
      </main>
    `;
    const { result, raw } = runExtract(html);
    const items = result.blocks
      .filter((block): block is Extract<PageBlock, { type: 'list-item' }> => {
        return block.type === 'list-item';
      })
      .map((block) => ({
        depth: block.depth,
        text: block.text,
        ordered: block.ordered === true,
        number: block.number ?? null,
      }));

    expect(items).toEqual([
      { depth: 0, text: 'Alpha', ordered: false, number: null },
      { depth: 1, text: 'Beta', ordered: false, number: null },
      { depth: 0, text: 'Gamma', ordered: false, number: null },
      { depth: 0, text: 'Third', ordered: true, number: 3 },
      { depth: 0, text: 'Fourth', ordered: true, number: 4 },
      { depth: 1, text: 'Sub one', ordered: true, number: 1 },
      { depth: 1, text: 'Sub two', ordered: true, number: 2 },
    ]);

    const capture = buildPageCapture(raw, 'https://example.com/docs/guide', at);
    expect(capture.ok).toBe(true);
    if (!capture.ok) return;
    expect(capture.capture.rawMarkdown).toContain(
      '- Alpha\n  - Beta\n- Gamma\n3. Third\n4. Fourth\n  1. Sub one\n  2. Sub two',
    );
    expect(capture.capture.compactText).toContain(
      'Alpha > Beta; Gamma; 3) Third; 4) Fourth > 1) Sub one; 4) Fourth > 2) Sub two',
    );
    expect(capture.capture.compactText).toMatch(
      /^Regional teams met their targets.*office and product line\. Alpha > Beta/,
    );
  });
});

describe('tables and code blocks', () => {
  it('keeps table rows, caption, and column-value associations; ignores layout tables', () => {
    const html = `
      <main>
        <p>${filler} ${filler}</p>
        <table>
          <caption>Orders</caption>
          <thead><tr><th>Order</th><th>Total</th></tr></thead>
          <tbody><tr><td>A-1</td><td>$12.50</td></tr><tr><td>B-2</td><td>$7.00</td></tr></tbody>
        </table>
        <table role="presentation"><tr><td>Layout</td><td>Not data</td></tr></table>
      </main>
    `;
    const { result, raw } = runExtract(html);
    const tables = result.blocks.filter(
      (block): block is Extract<PageBlock, { type: 'table' }> => block.type === 'table',
    );
    expect(tables).toHaveLength(1);
    expect(tables[0].caption).toBe('Orders');
    expect(tables[0].rows).toEqual([
      ['Order', 'Total'],
      ['A-1', '$12.50'],
      ['B-2', '$7.00'],
    ]);

    const capture = buildPageCapture(raw, 'https://example.com/docs/guide', at);
    expect(capture.ok).toBe(true);
    if (!capture.ok) return;
    expect(capture.capture.rawMarkdown).toContain('| A-1 | $12.50 |');
    expect(capture.capture.rawMarkdown).not.toContain('| Layout | Not data |');
    expect(capture.capture.compactText).toContain('Table: Orders');
    expect(capture.capture.compactText).toContain('Order: A-1 | Total: $12.50');
    expect(capture.capture.compactText).toContain('Order: B-2 | Total: $7.00');
  });

  it('retains code formatting and language fences in raw and compact text', () => {
    const html = `
      <main>
        <p>${filler} ${filler}</p>
        <pre><code class="language-ts">const total = 42;
console.log(total);</code></pre>
        <pre>plain  spacing
  indented</pre>
      </main>
    `;
    const { result, raw } = runExtract(html);
    const pre = result.blocks.filter(
      (block): block is Extract<PageBlock, { type: 'pre' }> => block.type === 'pre',
    );
    expect(pre).toEqual([
      { type: 'pre', language: 'ts', text: 'const total = 42;\nconsole.log(total);' },
      { type: 'pre', text: 'plain  spacing\n  indented' },
    ]);

    const capture = buildPageCapture(raw, 'https://example.com/docs/guide', at);
    expect(capture.ok).toBe(true);
    if (!capture.ok) return;
    expect(capture.capture.rawMarkdown).toContain(
      '```ts\nconst total = 42;\nconsole.log(total);\n```',
    );
    expect(capture.capture.compactText).toContain(
      '```ts\nconst total = 42;\nconsole.log(total);\n```',
    );
    expect(capture.capture.compactText).toContain('plain  spacing\n  indented');
  });
});

describe('image metadata', () => {
  const imageHtml = `
    <main>
      <p>${filler} ${filler}</p>
      <figure>
        <img
          src="/images/chart.png?token=secret-token"
          data-current-src="https://cdn.example.com/chart.webp?token=secret-token#frag"
          alt="Sales chart"
          data-natural-width="1200"
          data-natural-height="800"
          data-rendered-width="600"
          data-rendered-height="400"
        >
        <figcaption>Revenue by quarter</figcaption>
      </figure>
      <img
        src="/images/dupe.png"
        data-current-src="https://cdn.example.com/chart.webp?token=another-secret"
        alt="Duplicate chart"
        data-natural-width="1200"
        data-natural-height="800"
        data-rendered-width="600"
        data-rendered-height="400"
      >
      <img src="/images/tiny.png" alt="Tiny icon" data-natural-width="16" data-natural-height="16" data-rendered-width="16" data-rendered-height="16">
      <img src="/images/pixel.gif" alt="Tracking pixel" data-natural-width="1" data-natural-height="1" data-rendered-width="100" data-rendered-height="100">
      <img src="data:image/png;base64,AAAA" alt="Inline data" data-natural-width="100" data-natural-height="100" data-rendered-width="100" data-rendered-height="100">
    </main>
  `;

  it('records preferred visible images once, with dimensions, nearby text, and no secrets', () => {
    const { result, raw } = runExtract(imageHtml);
    const images = result.blocks.filter(
      (block): block is Extract<PageBlock, { type: 'image' }> => block.type === 'image',
    );
    expect(images).toHaveLength(1);
    expect(images[0]).toEqual({
      type: 'image',
      src: 'https://cdn.example.com/chart.webp',
      alt: 'Sales chart',
      naturalWidth: 1200,
      naturalHeight: 800,
      renderedWidth: 600,
      renderedHeight: 400,
      nearbyText: 'Revenue by quarter',
      visible: true,
    });

    const capture = buildPageCapture(raw, 'https://example.com/docs/guide', at);
    expect(capture.ok).toBe(true);
    if (!capture.ok) return;
    const output = JSON.stringify(capture.capture);
    for (const forbidden of [
      'secret-token',
      'another-secret',
      'Tiny icon',
      'Tracking pixel',
      'Inline data',
      'data:image',
      'dupe.png',
    ]) {
      expect(output, forbidden).not.toContain(forbidden);
    }
    expect(capture.capture.rawMarkdown).toContain(
      'Image metadata (not attached): Sales chart (https://cdn.example.com/chart.webp) [600 x 400, 1200 x 800 natural] - Revenue by quarter',
    );
    expect(capture.capture.rawMarkdown).not.toContain('](');
    expect(capture.capture.compactText).toContain(
      'Image metadata (not attached): Sales chart (https://cdn.example.com/chart.webp) [600 x 400, 1200 x 800 natural] - Revenue by quarter',
    );
  });

  it('leaves image metadata out when the desktop options are used', () => {
    const { result, raw } = runExtract(imageHtml, { includeImages: false, cleanChrome: false });
    expect(result.blocks.some((block) => block.type === 'image')).toBe(false);
    const capture = buildPageCapture(raw, 'https://example.com/docs/guide', at);
    expect(capture.ok).toBe(true);
    if (!capture.ok) return;
    expect(capture.capture.rawMarkdown).not.toContain('Image metadata');
    expect(capture.capture.compactText).not.toContain('Image metadata');
  });

  it('uses the extension content adapter with image metadata and chrome cleanup enabled', () => {
    const { doc, window } = makeDom(`
      <nav><a href="/">Navigation text</a></nav>
      <main>
        <p>${filler} ${filler}</p>
        <figure>
          <img src="https://cdn.example.com/photo.jpg?utm=1" alt="Team photo" data-natural-width="800" data-natural-height="600" data-rendered-width="400" data-rendered-height="300">
          <figcaption>Launch day</figcaption>
        </figure>
      </main>
    `);
    const raw = extractDocument(doc, window);
    const checked = sanitizeExtraction(raw);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.scope).toBe('main');
    expect(checked.blocks).toContainEqual({
      type: 'image',
      src: 'https://cdn.example.com/photo.jpg',
      alt: 'Team photo',
      naturalWidth: 800,
      naturalHeight: 600,
      renderedWidth: 400,
      renderedHeight: 300,
      nearbyText: 'Launch day',
      visible: true,
    });
    expect(JSON.stringify(checked.blocks)).not.toContain('Navigation text');
  });
});
