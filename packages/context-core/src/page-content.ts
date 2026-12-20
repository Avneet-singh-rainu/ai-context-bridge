// Page content types, limits, and Markdown rendering. Pure functions shared by main (which builds
// the Markdown) and the renderer (which shows the limits). No DOM and no Node APIs.

import { CARD_LIMITS, cardToRawMarkdown, type PageCard } from './cards';

/** One piece of page content, in page order, as the extraction script reports it. */
export type PageBlock =
  | { type: 'heading'; level: number; text: string }
  | { type: 'text'; text: string }
  | {
      type: 'list-item';
      depth: number;
      text: string;
      /** True for items in an ordered list; false or absent for bullets. */
      ordered?: boolean;
      /** Start/counter value from the ordered list; kept so numbering survives compaction. */
      number?: number;
    }
  | { type: 'pre'; text: string; language?: string }
  | { type: 'table'; rows: string[][]; caption?: string }
  | {
      type: 'image';
      /** http or https source URL, without query string, fragment, or credentials. */
      src: string;
      alt: string;
      naturalWidth: number;
      naturalHeight: number;
      renderedWidth: number;
      renderedHeight: number;
      nearbyText: string;
      visible: boolean;
    }
  | {
      type: 'card';
      /** Structured repeated visual card; replaces its child images/text blocks in page order. */
      card: PageCard;
    };

export type PageScope = 'main' | 'article' | 'body';

export const PAGE_LIMITS = {
  /** Characters of Markdown per page; content is cut at a block boundary. */
  maxChars: 50_000,
  maxTables: 20,
  maxRows: 100,
  maxCols: 15,
  maxCell: 300,
  maxSelection: 10_000,
  maxTitle: 500,
  maxBlocks: 5_000,
  /** Characters per text block before it is cut. */
  maxBlockText: 20_000,
  /** Pages kept in the context package at once. */
  maxPages: 10,
  /** Meaningful image metadata records per page. */
  maxImages: 50,
  maxAlt: 500,
  maxNearbyText: 300,
  ...CARD_LIMITS,
} as const;

export interface PageStats {
  characters: number;
  headings: number;
  tables: number;
  /** Image metadata records kept in the page. */
  images?: number;
  /** Repeated visual cards grouped into semantic card blocks. */
  cards?: number;
  redactions: number;
  /** True when anything was cut: content, tables, rows, cells, or the selection. */
  truncated: boolean;
  scope: PageScope;
}

/** What main returns for one Extract page text: already limited and redacted. */
export interface PageExtract {
  url: string;
  title: string;
  /** ISO 8601 time of the extraction. */
  extractedAt: string;
  selection: string;
  markdown: string;
  stats: PageStats;
}

function tableToMarkdown(rows: readonly string[][], caption?: string): string {
  const width = Math.max(1, ...rows.map((row) => row.length));
  const cell = (text: string) => text.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|') || ' ';
  const padded = rows.map((row) => Array.from({ length: width }, (_, i) => cell(row[i] ?? '')));
  const line = (row: string[]) => `| ${row.join(' | ')} |`;
  const lines = [line(padded[0]), line(padded[0].map(() => '---')), ...padded.slice(1).map(line)];
  return caption ? `Table: ${caption}\n${lines.join('\n')}` : lines.join('\n');
}

function imageToMarkdown(block: Extract<PageBlock, { type: 'image' }>): string {
  const label = block.alt.trim() || 'No alt text';
  const nearby = block.nearbyText.trim() ? ` - ${block.nearbyText.trim()}` : '';
  return (
    `Image metadata (not attached): ${label} (${block.src}) ` +
    `[${block.renderedWidth} x ${block.renderedHeight}, ${block.naturalWidth} x ${block.naturalHeight} natural]` +
    nearby
  );
}

function blockToMarkdown(block: PageBlock): string {
  switch (block.type) {
    case 'heading':
      return `${'#'.repeat(block.level)} ${block.text}`;
    case 'text':
      return block.text;
    case 'list-item': {
      const marker = block.ordered ? `${block.number ?? 1}. ` : '- ';
      return `${'  '.repeat(block.depth)}${marker}${block.text}`;
    }
    case 'pre':
      return `\`\`\`${block.language ?? ''}\n${block.text}\n\`\`\``;
    case 'table':
      return block.rows.length > 0 ? tableToMarkdown(block.rows, block.caption) : '';
    case 'image':
      return imageToMarkdown(block);
    case 'card':
      return cardToRawMarkdown(block.card, 1);
  }
}

/**
 * Renders blocks as Markdown, at most PAGE_LIMITS.maxChars characters. Consecutive list items
 * stay in one list; other blocks are separated by a blank line. Stops before the first block
 * that would go over the limit.
 */
export function blocksToMarkdown(blocks: readonly PageBlock[]): {
  markdown: string;
  truncated: boolean;
  headings: number;
  tables: number;
  images: number;
  cards: number;
} {
  let markdown = '';
  let headings = 0;
  let tables = 0;
  let images = 0;
  let cards = 0;
  let previous: PageBlock['type'] | null = null;

  for (const block of blocks) {
    const cardIndex = cards + 1;
    const piece =
      block.type === 'card' ? cardToRawMarkdown(block.card, cardIndex) : blockToMarkdown(block);
    if (piece.trim() === '') continue;
    const separator =
      markdown === '' ? '' : previous === 'list-item' && block.type === 'list-item' ? '\n' : '\n\n';
    if (markdown.length + separator.length + piece.length > PAGE_LIMITS.maxChars) {
      return { markdown, truncated: true, headings, tables, images, cards };
    }
    markdown += separator + piece;
    previous = block.type;
    if (block.type === 'heading') headings += 1;
    if (block.type === 'table') tables += 1;
    if (block.type === 'image') images += 1;
    if (block.type === 'card') cards += 1;
  }
  return { markdown, truncated: false, headings, tables, images, cards };
}
