// Semantic card extraction tests in JSDOM. The DOM helper mirrors context-core-extract.test.ts:
// layout and image properties are stubbed, while the production walker runs unchanged.

import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { compactAiFromMarkdown } from '../../packages/context-core/src/compact-ai';
import { extractPage } from '../../packages/context-core/src/extract.js';
import { buildPageCapture } from '../../packages/context-core/src/page-capture';
import type { PageCard } from '../../packages/context-core/src/cards';
import type { PageBlock } from '../../packages/context-core/src/page-content';
import { PAGE_LIMITS } from '../../packages/context-core/src/page-content';
import { sanitizeExtraction } from '../../packages/context-core/src/validation';

const filler =
  'Regional teams met their targets this quarter through steady demand, careful planning, and weekly reviews across every office and product line.';
const at = new Date('2026-05-01T10:20:30.000Z');

interface DomOptions {
  title?: string;
  url?: string;
  includeImages?: boolean;
}

function makeDom(bodyHtml: string, options: DomOptions = {}) {
  const dom = new JSDOM(
    `<!doctype html><html><head><title>${options.title ?? 'Test page'}</title></head><body>${bodyHtml}</body></html>`,
    { url: options.url ?? 'https://example.com/docs/guide', pretendToBeVisual: true },
  );
  const { window } = dom;
  const doc = window.document;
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

function runExtract(bodyHtml: string, options: DomOptions = {}) {
  const { doc, window } = makeDom(bodyHtml, options);
  const raw = extractPage(doc, window, {
    includeImages: options.includeImages ?? true,
    cleanChrome: true,
    detectCards: true,
  });
  const result = sanitizeExtraction(raw);
  if (!result.ok) throw new Error(result.error);
  return { result, raw };
}

function runPage(bodyHtml: string, options: DomOptions = {}) {
  const { raw, result } = runExtract(bodyHtml, options);
  const capture = buildPageCapture(raw, 'https://example.com/movies?utm_source=test', at);
  if (!capture.ok) throw new Error(capture.error);
  return { capture: capture.capture, blocks: result.blocks };
}

function cards(blocks: readonly PageBlock[]): PageCard[] {
  return blocks.flatMap((block) => (block.type === 'card' ? [block.card] : []));
}

function imageAttrs(src: string, alt = '', width = 300, height = 450) {
  return `src="${src}" data-current-src="${src}" alt="${alt}" data-natural-width="600" data-natural-height="900" data-rendered-width="${width}" data-rendered-height="${height}"`;
}

function movieCard(title: string, slug: string, extra = '') {
  return `
    <div class="card">
      <a href="/movies/${slug}"><img ${imageAttrs(`https://cdn.example.com/${slug}.jpg?token=secret`, title)}></a>
      <h3><a href="/movies/${slug}">${title}</a></h3>
      <p>Description for ${title}.</p>
      <span class="badge">Quality: HD</span>
      <a href="/movies/${slug}">Read more</a>
      ${extra}
    </div>
  `;
}

describe('semantic card extraction', () => {
  it('recognizes repeated cards when each card root is the anchor element', () => {
    const anchorCard = (title: string, slug: string) => `
      <a class="movie-card" href="/movies/${slug}?session=private#details">
        <img ${imageAttrs(`https://cdn.example.com/${slug}.jpg`, title)}>
        <h3>${title}</h3>
        <p>Now available to stream.</p>
      </a>
    `;
    const html = `
      <main>
        <h2>Featured Movies</h2>
        <div class="movie-grid">
          ${anchorCard('Movie One', 'one')}
          ${anchorCard('Movie Two', 'two')}
        </div>
      </main>
    `;

    const { capture, blocks } = runPage(html);
    const found = cards(blocks);

    expect(found).toHaveLength(2);
    expect(found.map((card) => card.title)).toEqual(['Movie One', 'Movie Two']);
    expect(found.map((card) => card.links)).toEqual([
      [{ url: 'https://example.com/movies/one', text: '' }],
      [{ url: 'https://example.com/movies/two', text: '' }],
    ]);
    expect(found[0].image?.src).toBe('https://cdn.example.com/one.jpg');
    expect(capture.compactText).toContain('- Title: Movie One');
    expect(capture.compactText).toContain('  Link: https://example.com/movies/one');
    expect(capture.compactText).not.toContain('session=private');
  });

  it('groups repeated movie cards under their section heading and compacts them as card records', () => {
    const html = `
      <main>
        <h2>Latest Movies</h2>
        <div class="movie-grid">
          ${movieCard('Avengers: Doomsday', 'avengers')}
          ${movieCard('Dune: Part Three', 'dune')}
        </div>
      </main>
    `;
    const { result, raw } = runExtract(html);
    expect(result.blocks.map((block) => block.type)).toEqual(['heading', 'card', 'card']);
    const movies = cards(result.blocks);
    expect(movies).toHaveLength(2);
    expect(movies[0]).toMatchObject({
      id: 'card-1',
      title: 'Avengers: Doomsday',
      description: 'Description for Avengers: Doomsday.',
      labels: [],
      details: [{ label: 'Quality', value: 'HD' }],
      links: [{ url: 'https://example.com/movies/avengers', text: '' }],
    });
    expect(movies[0].image).toEqual({
      src: 'https://cdn.example.com/avengers.jpg',
      alt: '',
      naturalWidth: 600,
      naturalHeight: 900,
      renderedWidth: 300,
      renderedHeight: 450,
    });
    expect(movies[1].id).toBe('card-2');
    expect(movies[1].title).toBe('Dune: Part Three');

    const capture = buildPageCapture(raw, 'https://example.com/movies?utm_source=test', at);
    expect(capture.ok).toBe(true);
    if (!capture.ok) return;
    expect(capture.capture.page.stats.cards).toBe(2);
    expect(capture.capture.rawMarkdown).toContain('Card 1:\nTitle: Avengers: Doomsday');
    expect(capture.capture.rawMarkdown).toContain(
      'Image: https://cdn.example.com/avengers.jpg (300 x 450 rendered, 600 x 900 natural)',
    );
    expect(capture.capture.rawMarkdown).toContain('Field: Quality: HD');
    expect(capture.capture.rawMarkdown).not.toContain('token=secret');
    expect(capture.capture.rawMarkdown).not.toContain('Image metadata (not attached)');
    expect(capture.capture.compactText).toBe(
      [
        '[Latest Movies]',
        '',
        '- Title: Avengers: Doomsday',
        '  Image: https://cdn.example.com/avengers.jpg',
        '  Description: Description for Avengers: Doomsday.',
        '  Quality: HD',
        '  Link: https://example.com/movies/avengers',
        '',
        '- Title: Dune: Part Three',
        '  Image: https://cdn.example.com/dune.jpg',
        '  Description: Description for Dune: Part Three.',
        '  Quality: HD',
        '  Link: https://example.com/movies/dune',
      ].join('\n'),
    );
    expect(compactAiFromMarkdown(capture.capture.rawMarkdown).text.trim()).toBe(
      capture.capture.compactText,
    );
  });

  it('does not associate hidden images with otherwise visible cards', () => {
    const html = `
      <main>
        <h2>Featured Movies</h2>
        <div class="movie-grid">
          <div class="movie-card">
            <img style="display: none" ${imageAttrs('https://cdn.example.com/hidden.jpg', 'Hidden poster')}>
            <h3>Visible Movie One</h3>
            <p>Available to stream now.</p>
            <a href="/movies/one">Details</a>
          </div>
          <div class="movie-card">
            <img ${imageAttrs('https://cdn.example.com/visible.jpg', 'Visible poster')}>
            <h3>Visible Movie Two</h3>
            <p>Available to stream now.</p>
            <a href="/movies/two">Details</a>
          </div>
        </div>
      </main>
    `;
    const { capture, blocks } = runPage(html);
    const found = cards(blocks);

    expect(found).toHaveLength(2);
    expect(found[0].title).toBe('Visible Movie One');
    expect(found[0].image).toBeUndefined();
    expect(found[1].title).toBe('Visible Movie Two');
    expect(found[1].image?.src).toBe('https://cdn.example.com/visible.jpg');
    expect(capture.rawMarkdown).not.toContain('https://cdn.example.com/hidden.jpg');
    expect(capture.compactText).not.toContain('https://cdn.example.com/hidden.jpg');
  });

  it('omits card image metadata when includeImages is false, matching desktop capture', () => {
    const html = `
      <main>
        <h2>Latest Movies</h2>
        <div class="movie-grid">
          ${movieCard('Avengers: Doomsday', 'avengers')}
          ${movieCard('Dune: Part Three', 'dune')}
        </div>
      </main>
    `;
    const { capture, blocks } = runPage(html, { includeImages: false });
    const found = cards(blocks);
    expect(found).toHaveLength(2);
    expect(found[0].image).toBeUndefined();
    expect(found[0].title).toBe('Avengers: Doomsday');
    expect(found[0].links[0].url).toBe('https://example.com/movies/avengers');
    expect(blocks.filter((block) => block.type === 'image')).toHaveLength(0);
    expect(capture.rawMarkdown).not.toContain('Image:');
    expect(capture.compactText).not.toContain('  Image:');
    expect(capture.compactText).toContain('- Title: Avengers: Doomsday');
  });

  it('associates product titles, images, prices, badges, and links', () => {
    const html = `
      <main>
        <h2>Featured Products</h2>
        <div class="product-grid">
          <div class="product-card">
            <img ${imageAttrs('https://cdn.example.com/runner.jpg', '')}>
            <h3>Trail Runner</h3>
            <p>Lightweight running shoe.</p>
            <span class="price">Price: $89</span>
            <span class="badge">New</span>
            <a href="/products/runner?utm_source=grid">View details</a>
          </div>
          <div class="product-card">
            <img ${imageAttrs('https://cdn.example.com/mug.jpg', '')}>
            <h3>Camp Mug</h3>
            <p>Double-wall steel mug.</p>
            <span class="price">Price: $18</span>
            <span class="badge">Sale</span>
            <a href="/products/mug?utm_source=grid">View details</a>
          </div>
        </div>
      </main>
    `;
    const { capture, blocks } = runPage(html);
    const products = cards(blocks);
    expect(products).toHaveLength(2);
    expect(products[0]).toMatchObject({
      title: 'Trail Runner',
      description: 'Lightweight running shoe.',
      details: [{ label: 'Price', value: '$89' }],
      labels: ['New'],
      links: [{ url: 'https://example.com/products/runner', text: '' }],
    });
    expect(products[0].image?.alt).toBe('');
    expect(products[1]).toMatchObject({
      title: 'Camp Mug',
      details: [{ label: 'Price', value: '$18' }],
      labels: ['Sale'],
    });
    expect(capture.compactText).toContain(
      [
        '[Featured Products]',
        '',
        '- Title: Trail Runner',
        '  Image: https://cdn.example.com/runner.jpg',
        '  Description: Lightweight running shoe.',
        '  Price: $89',
        '  Labels: New',
        '  Link: https://example.com/products/runner',
      ].join('\n'),
    );
    expect(capture.compactText).not.toContain('View details');
  });

  it('keeps cards without image alt text and removes an alt that repeats the visible title', () => {
    const html = `
      <main>
        <h2>Gear</h2>
        <div class="product-grid">
          <div class="product-card">
            <img ${imageAttrs('https://cdn.example.com/solar.jpg', 'Solar Backpack')}>
            <h3>Solar Backpack</h3>
            <p>Charges devices on the move.</p>
            <a href="/products/solar">Details</a>
          </div>
          <div class="product-card">
            <img ${imageAttrs('https://cdn.example.com/lamp.jpg', '')}>
            <h3>Camp Lamp</h3>
            <p>Warm light for small tents.</p>
            <a href="/products/lamp">Details</a>
          </div>
        </div>
      </main>
    `;
    const { capture, blocks } = runPage(html);
    const gear = cards(blocks);
    expect(gear).toHaveLength(2);
    expect(gear[0].image?.alt).toBe('');
    expect(gear[1].image?.alt).toBe('');
    expect(gear[1].title).toBe('Camp Lamp');
    expect(capture.compactText.match(/Solar Backpack/g)).toHaveLength(1);
    expect(capture.rawMarkdown.match(/Solar Backpack/g)).toHaveLength(1);
    expect(capture.rawMarkdown).not.toContain('Image: https://cdn.example.com/solar.jpg (Solar Backpack');
    expect(capture.compactText).toContain('  Image: https://cdn.example.com/lamp.jpg');
  });

  it('keeps a primary destination and additional distinct links with useful text', () => {
    const card = (title: string, slug: string) => `
      <div class="card">
        <a href="/movies/${slug}"><img ${imageAttrs(`https://cdn.example.com/${slug}.jpg`, title)}></a>
        <h3>${title}</h3>
        <p>Now playing in selected theatres.</p>
        <a href="/trailers/${slug}">Watch trailer</a>
        <a href="/showtimes/${slug}">Showtimes</a>
      </div>
    `;
    const html = `
      <main>
        <h2>In Theatres</h2>
        <div class="movie-grid">
          ${card('Movie One', 'one')}
          ${card('Movie Two', 'two')}
        </div>
      </main>
    `;
    const { capture, blocks } = runPage(html);
    const movies = cards(blocks);
    expect(movies).toHaveLength(2);
    expect(movies[0].links).toEqual([
      { url: 'https://example.com/movies/one', text: '' },
      { url: 'https://example.com/trailers/one', text: 'Watch trailer' },
      { url: 'https://example.com/showtimes/one', text: 'Showtimes' },
    ]);
    expect(capture.compactText).toContain(
      [
        '  Link: https://example.com/movies/one',
        '  Link: Watch trailer (https://example.com/trailers/one)',
        '  Link: Showtimes (https://example.com/showtimes/one)',
      ].join('\n'),
    );
    expect(capture.compactText).toContain('  Link: https://example.com/movies/two');
  });

  it('keeps repeated titles across sections as separate cards with distinct destinations', () => {
    const html = `
      <main>
        <h2>Latest Movies</h2>
        <div class="movie-grid">
          ${movieCard('Shared Title', 'movies-copy')}
          ${movieCard('Movie Exclusive', 'movie-only')}
        </div>
        <h2>Latest TV Shows</h2>
        <div class="movie-grid">
          ${movieCard('Shared Title', 'shows-copy')}
          ${movieCard('Show Exclusive', 'show-only')}
        </div>
      </main>
    `;
    const { capture, blocks } = runPage(html);
    const found = cards(blocks);
    expect(found).toHaveLength(4);
    expect(found.map((card) => card.id)).toEqual(['card-1', 'card-2', 'card-3', 'card-4']);
    expect(found.map((card) => card.title)).toEqual([
      'Shared Title',
      'Movie Exclusive',
      'Shared Title',
      'Show Exclusive',
    ]);
    expect(found.map((card) => card.links[0].url)).toEqual([
      'https://example.com/movies/movies-copy',
      'https://example.com/movies/movie-only',
      'https://example.com/movies/shows-copy',
      'https://example.com/movies/show-only',
    ]);
    expect(capture.compactText.match(/Title: Shared Title/g)).toHaveLength(2);
    expect(capture.compactText).toContain('[Latest Movies]');
    expect(capture.compactText).toContain('[Latest TV Shows]');
  });

  it('groups cards without images, such as job listings', () => {
    const job = (title: string, company: string, slug: string) => `
      <article class="job-card">
        <h3>${title}</h3>
        <p>Build reliable tools for scheduling teams.</p>
        <span class="company">${company}</span>
        <span class="salary">Salary: $120k</span>
        <a href="/jobs/${slug}">Apply now</a>
      </article>
    `;
    const html = `
      <main>
        <h2>Open Roles</h2>
        <div class="job-list">
          ${job('Backend Engineer', 'Northwind', 'backend')}
          ${job('Product Designer', 'Contoso', 'designer')}
        </div>
      </main>
    `;
    const { capture, blocks } = runPage(html);
    const jobs = cards(blocks);
    expect(jobs).toHaveLength(2);
    expect(jobs[0].image).toBeUndefined();
    expect(jobs[0]).toMatchObject({
      title: 'Backend Engineer',
      description: 'Build reliable tools for scheduling teams.',
      labels: ['Northwind'],
      details: [{ label: 'Salary', value: '$120k' }],
      links: [{ url: 'https://example.com/jobs/backend', text: '' }],
    });
    expect(jobs[1].title).toBe('Product Designer');
    expect(capture.compactText).toContain(
      ['- Title: Backend Engineer', '  Description: Build reliable tools for scheduling teams.'].join(
        '\n',
      ),
    );
    expect(capture.compactText).not.toContain('  Image:');
  });

  it('handles nested card grids without merging containers or cards', () => {
    const card = (title: string, slug: string) => `
      <div class="card">
        <div class="card-body">
          <a href="/movies/${slug}"><img ${imageAttrs(`https://cdn.example.com/${slug}.jpg`, title)}></a>
          <h3>${title}</h3>
          <p>Now showing on the main screen.</p>
          <div class="meta">
            <span class="badge">4K</span>
          </div>
          <a href="/movies/${slug}">Read more</a>
        </div>
      </div>
    `;
    const html = `
      <main>
        <h2>Catalog</h2>
        <div class="shelves">
          <div class="shelf">
            ${card('Shelf One A', 'one-a')}
            ${card('Shelf One B', 'one-b')}
          </div>
          <div class="shelf">
            ${card('Shelf Two A', 'two-a')}
            ${card('Shelf Two B', 'two-b')}
          </div>
        </div>
      </main>
    `;
    const { blocks } = runPage(html);
    const found = cards(blocks);
    expect(found).toHaveLength(4);
    expect(found.map((card) => card.title)).toEqual([
      'Shelf One A',
      'Shelf One B',
      'Shelf Two A',
      'Shelf Two B',
    ]);
    expect(found[0].labels).toEqual(['4K']);
    expect(found[0].links).toEqual([{ url: 'https://example.com/movies/one-a', text: '' }]);
    expect(found[0].description).toBe('Now showing on the main screen.');
  });

  it('does not classify an ordinary article as cards', () => {
    const html = `
      <main>
        <article>
          <h1>Quarterly Field Report</h1>
          <p>${filler}</p>
          <h2>Regional Notes</h2>
          <p>${filler}</p>
          <ul>
            <li>North region met its targets.</li>
            <li>South region reduced delays.</li>
          </ul>
          <p><a href="/appendix">Read the appendix</a> for the detailed tables.</p>
        </article>
      </main>
    `;
    const { capture, blocks } = runPage(html);
    expect(cards(blocks)).toHaveLength(0);
    expect(blocks.map((block) => block.type)).toContain('heading');
    expect(capture.compactText).toContain('[Quarterly Field Report]');
    expect(capture.compactText).toContain('Regional Notes');
    expect(capture.rawMarkdown).toContain('# Quarterly Field Report');
    expect(capture.compactText).toContain('Read the appendix');
  });

  it('falls back to ordinary extraction when repeated tiles have too little card evidence', () => {
    const imageOnly = `
      <main>
        <h2>Posters</h2>
        <div class="poster-grid">
          <div class="poster">
            <a href="/movies/a"><img ${imageAttrs('https://cdn.example.com/a.jpg', '')}></a>
          </div>
          <div class="poster">
            <a href="/movies/b"><img ${imageAttrs('https://cdn.example.com/b.jpg', '')}></a>
          </div>
        </div>
      </main>
    `;
    const imagePage = runPage(imageOnly);
    expect(cards(imagePage.blocks)).toHaveLength(0);
    expect(imagePage.blocks.filter((block) => block.type === 'image')).toHaveLength(2);
    expect(imagePage.capture.rawMarkdown).toContain('Image metadata (not attached): No alt text');
    expect(imagePage.capture.rawMarkdown).not.toContain('Card 1:');
    expect(imagePage.capture.compactText).not.toContain('Title:');

    const linkOnly = `
      <main>
        <h2>Shortcuts</h2>
        <div class="shortcut-list">
          <div class="shortcut"><a href="/alpha">Alpha</a></div>
          <div class="shortcut"><a href="/beta">Beta</a></div>
        </div>
      </main>
    `;
    const linkPage = runPage(linkOnly);
    expect(cards(linkPage.blocks)).toHaveLength(0);
    expect(linkPage.capture.rawMarkdown).toContain('[Alpha](https://example.com/alpha)');
    expect(linkPage.capture.rawMarkdown).toContain('[Beta](https://example.com/beta)');
    expect(linkPage.capture.compactText).not.toContain('Card 1:');
  });

  it('handles a large card grid deterministically and enforces the card limit', () => {
    const total = PAGE_LIMITS.maxCards + 5;
    const cardsHtml = Array.from(
      { length: total },
      (_, index) => `
        <div class="card">
          <a href="/movies/${index}"><img ${imageAttrs(`https://cdn.example.com/movie-${index}.jpg`, '')}></a>
          <h3>Movie ${index}</h3>
        </div>
      `,
    ).join('');
    const html = `<main><h2>All Movies</h2><div class="movie-grid">${cardsHtml}</div></main>`;
    const first = runPage(html);
    const second = runPage(html);
    const found = cards(first.blocks);
    expect(found).toHaveLength(PAGE_LIMITS.maxCards);
    expect(found[0].id).toBe('card-1');
    expect(found[found.length - 1].id).toBe(`card-${PAGE_LIMITS.maxCards}`);
    expect(found[0].title).toBe('Movie 0');
    expect(found[found.length - 1].title).toBe(`Movie ${PAGE_LIMITS.maxCards - 1}`);
    expect(first.capture.page.stats.truncated).toBe(true);
    expect(first.capture.page.stats.cards).toBe(PAGE_LIMITS.maxCards);
    expect(second.capture.rawMarkdown).toBe(first.capture.rawMarkdown);
    expect(second.capture.compactText).toBe(first.capture.compactText);
    expect(second.blocks).toEqual(first.blocks);
  });

  it('sanitizes untrusted card payloads and keeps only valid cards', () => {
    const raw = {
      title: 'Untrusted',
      scope: 'main',
      selection: '',
      truncated: false,
      blocks: [
        {
          type: 'card',
          card: {
            id: 'forged',
            title: '  Safe Title  ',
            description: ' Summary text ',
            image: {
              src: 'javascript:alert(1)',
              alt: 'Safe Title',
              naturalWidth: -5,
              renderedWidth: 999_999_999,
            },
            labels: ['HD', 'hd', 'Safe Title', 'Summary text', 'x'.repeat(200)],
            details: [
              { label: 'Quality', value: 'HD' },
              { label: 'quality', value: 'hd' },
              { label: 'Title', value: 'Safe Title' },
              { label: 'Empty', value: '' },
            ],
            links: [
              { url: 'javascript:alert(1)', text: 'Run' },
              {
                url: 'https://example.com/movie?token=secret#part',
                text: 'Safe Title',
              },
              {
                url: 'https://example.com/movie?token=secret#part',
                text: 'Read more',
              },
              { url: '/relative', text: 'Relative' },
            ],
            supplementary: ['Summary text', 'Safety notes', 'safety notes', 'HD'],
          },
        },
        {
          type: 'card',
          card: {
            title: '',
            image: { src: 'data:image/png;base64,AAAA' },
            links: [{ url: 'javascript:void(0)' }],
          },
        },
        {
          type: 'card',
          card: {
            title: 'Second Card',
            links: [{ url: 'https://example.com/second?utm=1', text: 'Second Card' }],
          },
        },
      ],
    };
    const result = sanitizeExtraction(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const found = cards(result.blocks);
    expect(found).toHaveLength(2);
    expect(found[0]).toMatchObject({
      id: 'card-1',
      title: 'Safe Title',
      description: 'Summary text',
      labels: ['HD', 'x'.repeat(80)],
      details: [{ label: 'Quality', value: 'HD' }],
      links: [{ url: 'https://example.com/movie', text: '' }],
      supplementary: ['Safety notes'],
    });
    expect(found[0].image).toBeUndefined();
    expect(found[1]).toMatchObject({
      id: 'card-2',
      title: 'Second Card',
      links: [{ url: 'https://example.com/second', text: '' }],
    });
    expect(JSON.stringify(result)).not.toContain('javascript:');
    expect(JSON.stringify(result)).not.toContain('token=secret');
    expect(result.truncated).toBe(true);
  });

  it('does not execute or extract script content inside repeated cards', () => {
    const html = `
      <main>
        <h2>Safety</h2>
        <div class="movie-grid">
          ${movieCard('First Movie', 'first', '<script>window.__executed = true;</script>')}
          ${movieCard('Second Movie', 'second', '<script>window.__executed = true;</script>')}
        </div>
      </main>
    `;
    const { capture, blocks } = runPage(html);
    const found = cards(blocks);
    expect(found).toHaveLength(2);
    expect(capture.rawMarkdown).not.toContain('__executed');
    expect(capture.compactText).not.toContain('__executed');
  });
});

