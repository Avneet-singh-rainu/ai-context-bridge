// Deterministic compaction stage for the "Compact AI" export mode. It parses the extracted
// Markdown into structural blocks, compacts each block by its own rules, and combines the blocks
// into square-bracketed sections. It never calls an AI service, summarizes, or paraphrases.
// Pure functions only, so Vitest can test this module in Node.

import { pageUrlForExport } from './address';
import { cardToCompactText, parseRawCardLines, type PageCard } from './cards';

export type CompactBlockType = 'card' | 'code' | 'heading' | 'list' | 'paragraph' | 'table';

export interface CompactAiProvenance {
  /** Stable id of the parsed source block, in extraction order ("b0", "b1", ...). */
  sourceBlock: string;
  blockType: CompactBlockType;
  /** The emitted section label, or null for content before the first heading. */
  section: string | null;
}

export interface CompactAiResult {
  text: string;
  /** Number of sections that had content. */
  sections: number;
  /** Maps emitted output back to parsed source blocks; dropped empty blocks have no entry. */
  provenance: CompactAiProvenance[];
}

interface HeadingBlock {
  id: string;
  type: 'heading';
  level: number;
  text: string;
}

interface ParagraphBlock {
  id: string;
  type: 'paragraph';
  lines: string[];
}

interface ListEntry {
  indent: number;
  ordered: boolean;
  number: number | null;
  text: string;
}

interface ListBlock {
  id: string;
  type: 'list';
  items: ListEntry[];
}

interface CodeBlock {
  id: string;
  type: 'code';
  language: string;
  text: string;
}

interface TableBlock {
  id: string;
  type: 'table';
  caption?: string;
  header: string[];
  rows: string[][];
  rawLines: string[];
  complex: boolean;
}

interface CardBlock {
  id: string;
  type: 'card';
  card: PageCard;
}

type ParsedBlock = CardBlock | CodeBlock | HeadingBlock | ListBlock | ParagraphBlock | TableBlock;

interface InlinePiece {
  sourceBlock: string;
  type: 'inline';
  inlineKind: 'kv' | 'list' | 'table' | 'text';
  text: string;
}

interface CodePiece {
  sourceBlock: string;
  type: 'code';
  text: string;
  language: string;
}

interface CardPiece {
  sourceBlock: string;
  type: 'card';
  text: string;
}

type CompactPiece = CardPiece | CodePiece | InlinePiece;

interface HeadingEntry {
  id: string;
  level: number;
  text: string;
}

interface DraftSection {
  /** Heading path joined with " > ", or null before the first heading. */
  label: string | null;
  headingIds: string[];
  pieces: CompactPiece[];
}

interface RenderedSection {
  text: string;
  label: string | null;
  headingIds: string[];
  pieces: CompactPiece[];
}

// ---------------------------------------------------------------------------------------------
// Parsing extracted Markdown into structural blocks

function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** Collapses runs of plain whitespace without touching non-ASCII spaces or symbols. */
function collapseWhitespace(text: string): string {
  return text.replace(/[ \t\r\n\f\v]+/g, ' ').trim();
}

function isBlank(line: string): boolean {
  return line.trim() === '';
}

function isHorizontalRule(line: string): boolean {
  return /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(line);
}

interface FenceOpen {
  char: '`' | '~';
  length: number;
  language: string;
}

function matchFenceOpen(line: string): FenceOpen | null {
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!match) return null;
  const fence = match[1];
  const token = match[2].trim().split(/\s+/)[0] ?? '';
  const language = /^[\w.+#-]{1,40}$/.test(token) ? token : '';
  return { char: fence[0] as '`' | '~', length: fence.length, language };
}

function isFenceClose(line: string, fence: FenceOpen): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  return match !== null && match[1][0] === fence.char && match[1].length >= fence.length;
}

function matchHeading(line: string): { level: number; text: string } | null {
  const match = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/.exec(line);
  if (!match) return null;
  const text = (match[2] ?? '').replace(/[ \t]+#+[ \t]*$/, '');
  return { level: match[1].length, text };
}

const LIST_LINE = /^([ \t]*)([-*+]|\d+[.)])(?:[ \t]+(.*))?$/;
const CARD_START = /^ {0,3}Card [0-9]+:\s*$/;

function matchListItem(line: string): ListEntry | null {
  if (isHorizontalRule(line)) return null;
  const match = LIST_LINE.exec(line);
  if (!match) return null;
  const rawIndent = match[1];
  let indent = 0;
  for (const char of rawIndent) indent += char === '\t' ? 4 : 1;
  const marker = match[2];
  const ordered = /^\d/.test(marker);
  const number = ordered ? Number.parseInt(marker, 10) : null;
  return { indent, ordered, number, text: match[3] ?? '' };
}

/**
 * Splits one pipe-table row. Escaped pipes (`\|`) stay in the cell; outer pipes are optional.
 * Returns null when the line has no unescaped pipe, so plain prose is never treated as a table.
 */
function splitTableRow(line: string): string[] | null {
  const row = line.trim();
  if (row === '') return null;
  let index = 0;
  if (row[0] === '|') index = 1;
  const cells: string[] = [];
  let current = '';
  let sawSeparator = row[0] === '|';
  let endedWithSeparator = false;
  for (; index < row.length; index += 1) {
    const char = row[index];
    if (char === '\\' && row[index + 1] === '|') {
      current += '|';
      index += 1;
      continue;
    }
    if (char === '|') {
      cells.push(current.trim());
      current = '';
      sawSeparator = true;
      endedWithSeparator = index === row.length - 1;
      continue;
    }
    current += char;
  }
  if (!endedWithSeparator) cells.push(current.trim());
  return sawSeparator ? cells : null;
}

function isTableSeparator(cells: readonly string[] | null): boolean {
  return (
    cells !== null && cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.trim()))
  );
}

function tableStartAt(
  lines: readonly string[],
  index: number,
): { header: string[]; separator: string[] } | null {
  if (index + 1 >= lines.length) return null;
  const header = splitTableRow(lines[index]);
  if (!header) return null;
  const separator = splitTableRow(lines[index + 1]);
  if (!isTableSeparator(separator)) return null;
  return { header, separator: separator ?? [] };
}

const TABLE_CAPTION = /^ {0,3}Table:[ \t]+(.+?)\s*$/;

function isComplexTable(
  header: readonly string[],
  separator: readonly string[],
  rows: readonly string[][],
): boolean {
  if (header.length === 0 || rows.length === 0) return true;
  if (separator.length !== header.length) return true;
  const labels = header.map((cell) => collapseWhitespace(cell));
  if (labels.some((label) => label === '')) return true;
  if (new Set(labels.map((label) => label.toLowerCase())).size !== labels.length) return true;
  return rows.some((row) => row.length !== header.length);
}

function parseBlocks(markdown: string): ParsedBlock[] {
  const lines = normalizeLineEndings(markdown).split('\n');
  const blocks: ParsedBlock[] = [];
  let nextId = 0;
  let nextCard = 1;
  const makeId = () => `b${nextId++}`;
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (isBlank(line) || isHorizontalRule(line)) {
      index += 1;
      continue;
    }

    const fence = matchFenceOpen(line);
    if (fence) {
      const body: string[] = [];
      index += 1;
      while (index < lines.length && !isFenceClose(lines[index], fence)) {
        body.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push({
        id: makeId(),
        type: 'code',
        language: fence.language,
        text: body.join('\n'),
      });
      continue;
    }

    const heading = matchHeading(line);
    if (heading) {
      blocks.push({
        id: makeId(),
        type: 'heading',
        level: heading.level,
        text: heading.text,
      });
      index += 1;
      continue;
    }

    const captionMatch = TABLE_CAPTION.exec(line);
    const captionedStart = captionMatch ? tableStartAt(lines, index + 1) : null;
    const hasCaption = captionMatch !== null && captionedStart !== null;
    const tableStart = captionedStart ?? tableStartAt(lines, index);
    if (tableStart) {
      const caption = hasCaption ? captionMatch[1].trim() : undefined;
      const header = tableStart.header;
      const rawLines: string[] = [];
      const headerIndex = hasCaption ? index + 1 : index;
      rawLines.push(lines[headerIndex]);
      rawLines.push(lines[headerIndex + 1]);
      let rowIndex = headerIndex + 2;
      const rows: string[][] = [];
      while (rowIndex < lines.length) {
        const next = lines[rowIndex];
        if (isBlank(next) || isHorizontalRule(next)) break;
        const cells = splitTableRow(next);
        if (!cells) break;
        rows.push(cells);
        rawLines.push(next);
        rowIndex += 1;
      }
      blocks.push({
        id: makeId(),
        type: 'table',
        ...(caption ? { caption } : {}),
        header,
        rows,
        rawLines,
        complex: isComplexTable(header, tableStart.separator, rows),
      });
      index = rowIndex;
      continue;
    }

    const firstItem = matchListItem(line);
    if (firstItem) {
      const items: ListEntry[] = [];
      while (index < lines.length) {
        const item = matchListItem(lines[index]);
        if (item) {
          items.push(item);
          index += 1;
          continue;
        }
        if (isBlank(lines[index])) {
          let look = index + 1;
          while (look < lines.length && isBlank(lines[look])) look += 1;
          if (look < lines.length && matchListItem(lines[look])) {
            index = look;
            continue;
          }
          break;
        }
        if (items.length === 0) break;
        if (!/^[ \t]+/.test(lines[index])) break;
        const continuation = lines[index].trim();
        if (matchFenceOpen(lines[index]) || matchHeading(lines[index])) break;
        items[items.length - 1].text = `${items[items.length - 1].text} ${continuation}`.trim();
        index += 1;
      }
      blocks.push({ id: makeId(), type: 'list', items });
      continue;
    }

    const cardStart = CARD_START.exec(line);
    if (cardStart) {
      const cardLines: string[] = [];
      index += 1;
      while (index < lines.length && !isBlank(lines[index]) && !CARD_START.test(lines[index])) {
        cardLines.push(lines[index]);
        index += 1;
      }
      const card = parseRawCardLines(cardLines, `card-${nextCard}`);
      if (card) {
        nextCard += 1;
        blocks.push({ id: makeId(), type: 'card', card });
      } else {
        blocks.push({ id: makeId(), type: 'paragraph', lines: [line, ...cardLines] });
      }
      continue;
    }

    const paragraphLines: string[] = [];
    while (index < lines.length) {
      const current = lines[index];
      if (isBlank(current) || isHorizontalRule(current)) break;
      if (matchFenceOpen(current) || matchHeading(current) || matchListItem(current)) break;
      if (paragraphLines.length > 0) {
        if (tableStartAt(lines, index)) break;
        const caption = TABLE_CAPTION.exec(current);
        if (caption && tableStartAt(lines, index + 1)) break;
      }
      paragraphLines.push(current);
      index += 1;
    }
    if (paragraphLines.length > 0) {
      blocks.push({ id: makeId(), type: 'paragraph', lines: paragraphLines });
    } else {
      // Defensive progress for an input no branch accepted.
      index += 1;
    }
  }

  return blocks;
}

// ---------------------------------------------------------------------------------------------
// Inline text: whitespace, links, and duplicate identical links

function findClosingBracket(text: string, open: number): number {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    const char = text[index];
    if (char === '\\') {
      index += 1;
      continue;
    }
    if (char === '[') depth += 1;
    else if (char === ']') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function safeLinkDestination(raw: string): string | null {
  let value = raw.trim();
  if (value.startsWith('<') && value.endsWith('>')) value = value.slice(1, -1).trim();
  value = value.replace(/\\([()\\])/g, '$1');
  if (/^https?:\/\//i.test(value)) return compactHttpUrl(value) || null;
  if (/^(\/(?!\/)|\.{1,2}\/)/.test(value)) {
    const path = value.split(/[?#]/, 1)[0];
    return path || null;
  }
  return null;
}

/** Safe URL for source metadata; also drops the bare root path slash. */
export function compactHttpUrl(raw: string): string {
  const safe = pageUrlForExport(raw);
  if (safe === '') return '';
  try {
    const parsed = new URL(safe);
    return parsed.pathname === '/' ? parsed.origin : safe;
  } catch {
    return safe;
  }
}

interface ParsedLink {
  anchor: string;
  destination: string;
  end: number;
}

function parseMarkdownLink(text: string, open: number): ParsedLink | null {
  if (text[open] !== '[') return null;
  const close = findClosingBracket(text, open);
  if (close < 0 || text[close + 1] !== '(') return null;
  let index = close + 2;
  while (text[index] === ' ') index += 1;
  let rawDestination = '';
  if (text[index] === '<') {
    const end = text.indexOf('>', index + 1);
    if (end < 0) return null;
    rawDestination = text.slice(index + 1, end);
    index = end + 1;
  } else {
    const start = index;
    let depth = 0;
    while (index < text.length) {
      const char = text[index];
      if (char === '\\') {
        index += 2;
        continue;
      }
      if (char === '(') depth += 1;
      else if (char === ')') {
        if (depth === 0) break;
        depth -= 1;
      } else if (char === ' ' && depth === 0) break;
      index += 1;
    }
    rawDestination = text.slice(start, index);
  }
  while (text[index] === ' ') index += 1;
  if (text[index] === '"' || text[index] === "'") {
    const quote = text[index];
    index += 1;
    while (index < text.length && text[index] !== quote) {
      index += text[index] === '\\' ? 2 : 1;
    }
    if (text[index] === quote) index += 1;
    while (text[index] === ' ') index += 1;
  }
  if (text[index] !== ')') return null;
  const anchor = text
    .slice(open + 1, close)
    .replace(/\\([\\[\]])/g, '$1')
    .trim();
  return { anchor, destination: rawDestination, end: index + 1 };
}

/**
 * Compacts inline Markdown: collapses whitespace, turns links into "anchor (URL)", and drops a
 * repeated identical link's URL while keeping its anchor text. Dedupe is scoped to one text block.
 */
function compactInline(raw: string): string {
  const text = collapseWhitespace(raw);
  const seen = new Set<string>();
  let output = '';
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === '!' && text[index + 1] === '[') {
      const link = parseMarkdownLink(text, index + 1);
      if (link) {
        const destination = safeLinkDestination(link.destination);
        if (destination) {
          const anchor = link.anchor || 'image';
          output += `${anchor} (${destination})`;
          index = link.end;
          continue;
        }
      }
    }
    if (char === '[') {
      const link = parseMarkdownLink(text, index);
      if (link) {
        const destination = safeLinkDestination(link.destination);
        if (destination) {
          const anchor = link.anchor;
          const rendered =
            !anchor || anchor === destination ? destination : `${anchor} (${destination})`;
          const key = `${anchor}\u0000${destination}`;
          if (seen.has(key)) output += anchor || destination;
          else {
            seen.add(key);
            output += rendered;
          }
        } else {
          output += link.anchor || text.slice(index, link.end);
        }
        index = link.end;
        continue;
      }
    }
    if (char === '<') {
      const match = /^<(https?:\/\/[^<>\s]+)>/i.exec(text.slice(index));
      if (match) {
        const destination = safeLinkDestination(match[1]);
        if (destination) {
          output += destination;
          index += match[0].length;
          continue;
        }
      }
    }
    if (
      char === '\\' &&
      index + 1 < text.length &&
      /[\\`*_{}[\]()#+\-.!|>]/.test(text[index + 1])
    ) {
      output += text[index + 1];
      index += 2;
      continue;
    }
    output += char;
    index += 1;
  }
  return collapseWhitespace(output);
}

// ---------------------------------------------------------------------------------------------
// Block compaction

const KEY_VALUE_LINE = /^([A-Za-z][A-Za-z0-9 _/().%#+-]{0,39}):[ \t]*(.*)$/;

function kvLine(line: string): { key: string; value: string } | null {
  const normalized = collapseWhitespace(line);
  const match = KEY_VALUE_LINE.exec(normalized);
  if (!match) return null;
  const key = match[1].trim();
  const value = (match[2] ?? '').trim();
  // A bare URL ("https://...") is prose, not a key named "https".
  if (/^(?:https?|ftp|mailto)$/i.test(key) && (value === '' || /^[/:]/.test(value))) return null;
  return { key, value };
}

function compactParagraph(block: ParagraphBlock): InlinePiece | null {
  const lines = block.lines.map((line) => collapseWhitespace(line)).filter((line) => line !== '');
  if (lines.length === 0) return null;
  const pairs = lines.map(kvLine);
  if (pairs.every((pair) => pair !== null)) {
    const text = pairs
      .map((pair) => {
        if (!pair) return '';
        const value = compactInline(pair.value);
        return value === '' ? `${pair.key}:` : `${pair.key}: ${value}`;
      })
      .join(' | ');
    return { sourceBlock: block.id, type: 'inline', inlineKind: 'kv', text };
  }
  const text = compactInline(block.lines.join(' '));
  if (text === '') return null;
  return { sourceBlock: block.id, type: 'inline', inlineKind: 'text', text };
}

interface ListNode {
  text: string;
  ordered: boolean;
  number: number | null;
  children: ListNode[];
}

function buildListTree(items: readonly ListEntry[]): ListNode[] {
  const roots: ListNode[] = [];
  const stack: { indent: number; node: ListNode }[] = [];
  for (const item of items) {
    const node: ListNode = {
      text: item.text,
      ordered: item.ordered,
      number: item.number,
      children: [],
    };
    while (stack.length > 0 && stack[stack.length - 1].indent >= item.indent) stack.pop();
    if (stack.length > 0) stack[stack.length - 1].node.children.push(node);
    else roots.push(node);
    stack.push({ indent: item.indent, node });
  }
  return roots;
}

function flattenList(nodes: readonly ListNode[], path: readonly string[], out: string[]): void {
  for (const node of nodes) {
    const compacted = compactInline(node.text);
    const marker = node.ordered ? `${node.number ?? 1}) ` : '';
    const label = compacted === '' ? '' : `${marker}${compacted}`;
    const nextPath = label === '' ? path : [...path, label];
    if (node.children.length > 0) {
      flattenList(node.children, nextPath, out);
    } else if (nextPath.length > 0) {
      out.push(nextPath.join(' > '));
    }
  }
}

function compactList(block: ListBlock): InlinePiece | null {
  const out: string[] = [];
  flattenList(buildListTree(block.items), [], out);
  if (out.length === 0) return null;
  return { sourceBlock: block.id, type: 'inline', inlineKind: 'list', text: out.join('; ') };
}

function compactTable(block: TableBlock): CompactPiece[] {
  if (block.complex) {
    const pieces: CompactPiece[] = [];
    if (block.caption) {
      pieces.push({
        sourceBlock: block.id,
        type: 'inline',
        inlineKind: 'text',
        text: `Table: ${compactInline(block.caption)}`,
      });
    }
    pieces.push({
      sourceBlock: block.id,
      type: 'code',
      language: 'markdown',
      text: block.rawLines.join('\n'),
    });
    return pieces;
  }
  const pieces: CompactPiece[] = [];
  if (block.caption) {
    pieces.push({
      sourceBlock: block.id,
      type: 'inline',
      inlineKind: 'text',
      text: `Table: ${compactInline(block.caption)}`,
    });
  }
  const headers = block.header.map((cell) => compactInline(cell));
  const records = block.rows.map((row) => {
    const parts = headers.map((header, column) => {
      const value = compactInline(row[column] ?? '');
      return value === '' ? `${header}:` : `${header}: ${value}`;
    });
    return parts.join(' | ');
  });
  pieces.push({
    sourceBlock: block.id,
    type: 'inline',
    inlineKind: 'table',
    text: records.join('; '),
  });
  return pieces;
}

function blockHasContent(block: ParsedBlock): boolean {
  switch (block.type) {
    case 'card':
      return cardToCompactText(block.card) !== '';
    case 'code':
      return block.text.trim() !== '';
    case 'heading':
      return collapseWhitespace(block.text) !== '';
    case 'list':
      return block.items.some((item) => collapseWhitespace(item.text) !== '');
    case 'paragraph':
      return block.lines.some((line) => !isBlank(line));
    case 'table':
      return block.header.length > 0;
  }
}

function fallbackPieces(block: ParsedBlock): CompactPiece[] {
  switch (block.type) {
    case 'card': {
      const text = cardToCompactText(block.card);
      return text === '' ? [] : [{ sourceBlock: block.id, type: 'card', text }];
    }
    case 'code':
      return [{ sourceBlock: block.id, type: 'code', language: block.language, text: block.text }];
    case 'heading':
      return [];
    case 'list': {
      const lines = block.items.map((item) => collapseWhitespace(item.text)).filter(Boolean);
      return lines.length === 0
        ? []
        : [
            {
              sourceBlock: block.id,
              type: 'inline',
              inlineKind: 'text',
              text: lines.join('\n'),
            },
          ];
    }
    case 'paragraph': {
      const text = compactInline(block.lines.join(' '));
      return text === ''
        ? []
        : [{ sourceBlock: block.id, type: 'inline', inlineKind: 'text', text }];
    }
    case 'table':
      return [
        {
          sourceBlock: block.id,
          type: 'code',
          language: 'markdown',
          text: block.rawLines.join('\n'),
        },
      ];
  }
}

// ---------------------------------------------------------------------------------------------
// Section building, rendering, and provenance validation

function headingLabel(stack: readonly HeadingEntry[]): string | null {
  if (stack.length === 0) return null;
  return stack.map((entry) => entry.text).join(' > ');
}

function fenceCode(text: string, language: string): string {
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, longestRun + 1));
  return `${fence}${language}\n${text}\n${fence}`;
}

interface RenderChunk {
  type: 'card' | 'code' | 'inline';
  text: string;
  inlineKind?: InlinePiece['inlineKind'];
}

function joinSeparator(
  previous: InlinePiece['inlineKind'],
  next: InlinePiece['inlineKind'],
): string {
  if (previous === 'kv' && next === 'kv') return '; ';
  if (previous === 'table' && next === 'table') return '; ';
  return ' ';
}

function renderDraft(section: DraftSection): RenderedSection | null {
  if (section.pieces.length === 0) return null;
  const chunks: RenderChunk[] = [];
  for (const piece of section.pieces) {
    if (piece.type === 'code') {
      chunks.push({ type: 'code', text: fenceCode(piece.text, piece.language) });
      continue;
    }
    if (piece.type === 'card') {
      chunks.push({ type: 'card', text: piece.text });
      continue;
    }
    const previous = chunks[chunks.length - 1];
    if (previous?.type === 'inline') {
      const separator = joinSeparator(previous.inlineKind ?? 'text', piece.inlineKind);
      previous.text += separator + piece.text;
      previous.inlineKind = piece.inlineKind;
    } else {
      chunks.push({ type: 'inline', text: piece.text, inlineKind: piece.inlineKind });
    }
  }
  const parts = chunks.map((chunk) => chunk.text);
  if (section.label !== null) {
    const first = chunks[0];
    if (first?.type === 'inline') parts[0] = `[${section.label}] ${parts[0]}`;
    else parts.unshift(`[${section.label}]`);
  }
  return {
    text: parts.join('\n\n'),
    label: section.label,
    headingIds: section.headingIds,
    pieces: section.pieces,
  };
}

function buildSections(blocks: readonly ParsedBlock[]): RenderedSection[] {
  const rendered: RenderedSection[] = [];
  let current: DraftSection = { label: null, headingIds: [], pieces: [] };
  const stack: HeadingEntry[] = [];

  const finishCurrent = () => {
    const section = renderDraft(current);
    if (section) rendered.push(section);
  };

  for (const block of blocks) {
    if (block.type === 'heading') {
      const text = compactInline(block.text);
      if (text === '') continue;
      finishCurrent();
      while (stack.length > 0 && stack[stack.length - 1].level >= block.level) stack.pop();
      stack.push({ id: block.id, level: block.level, text });
      current = {
        label: headingLabel(stack),
        headingIds: stack.map((entry) => entry.id),
        pieces: [],
      };
      continue;
    }
    if (block.type === 'paragraph') {
      const piece = compactParagraph(block);
      if (piece) current.pieces.push(piece);
      continue;
    }
    if (block.type === 'list') {
      const piece = compactList(block);
      if (piece) current.pieces.push(piece);
      continue;
    }
    if (block.type === 'table') {
      current.pieces.push(...compactTable(block));
      continue;
    }
    if (block.type === 'card') {
      const text = cardToCompactText(block.card);
      if (text !== '') current.pieces.push({ sourceBlock: block.id, type: 'card', text });
      continue;
    }
    if (block.type === 'code') {
      if (block.text.trim() === '') continue;
      current.pieces.push({
        sourceBlock: block.id,
        type: 'code',
        language: block.language,
        text: block.text,
      });
    }
  }
  finishCurrent();

  // Validation step: every non-empty content block must have contributed to an emitted section.
  // A heading may be dropped only when its section is empty (it then has no content to lose).
  const emitted = new Set<string>();
  for (const section of rendered) {
    for (const piece of section.pieces) emitted.add(piece.sourceBlock);
  }
  const missing = blocks.filter(
    (block) => block.type !== 'heading' && blockHasContent(block) && !emitted.has(block.id),
  );
  if (missing.length > 0) {
    const recovery: DraftSection = {
      label: 'Recovered content',
      headingIds: [],
      pieces: missing.flatMap(fallbackPieces),
    };
    const recovered = renderDraft(recovery);
    if (recovered) rendered.push(recovered);
  }

  return rendered;
}

// ---------------------------------------------------------------------------------------------
// Public entry point

/**
 * Compacts extracted Markdown into the section-based linear Compact AI format.
 * Empty lines/paragraphs/headings are dropped; code blocks keep their exact text.
 */
export function compactAiFromMarkdown(markdown: string): CompactAiResult {
  const blocks = parseBlocks(markdown);
  const sections = buildSections(blocks);
  const provenance: CompactAiProvenance[] = [];
  for (const section of sections) {
    const headingIds = new Set(section.headingIds);
    for (const block of blocks) {
      if (block.type === 'heading' && headingIds.has(block.id)) {
        provenance.push({
          sourceBlock: block.id,
          blockType: 'heading',
          section: section.label,
        });
      }
    }
    for (const piece of section.pieces) {
      const block = blocks.find((candidate) => candidate.id === piece.sourceBlock);
      if (!block) continue;
      provenance.push({
        sourceBlock: piece.sourceBlock,
        blockType: block.type,
        section: section.label,
      });
    }
  }
  const text = sections.map((section) => section.text).join('\n\n');
  return {
    text: text === '' ? '' : `${text}\n`,
    sections: sections.length,
    provenance,
  };
}

/** Kept for callers that only need the compacted text. */
export function compactAiText(markdown: string): string {
  return compactAiFromMarkdown(markdown).text;
}
