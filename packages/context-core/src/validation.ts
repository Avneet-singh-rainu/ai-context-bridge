// Checks the extraction script's result before anything else uses it. The script runs inside a
// web page, so its output is treated as untrusted input. Pure functions: no DOM and no Electron.

import { pageUrlForExport } from './address';
import { PAGE_LIMITS, type PageBlock, type PageScope } from './page-content';

export type SanitizedExtraction =
  | {
      ok: true;
      title: string;
      selection: string;
      scope: PageScope;
      blocks: PageBlock[];
      truncated: boolean;
    }
  | { ok: false; error: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function clamp(value: unknown, max: number): { text: string; cut: boolean } {
  const text = typeof value === 'string' ? value : '';
  return text.length > max ? { text: text.slice(0, max), cut: true } : { text, cut: false };
}

function dimension(value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return 0;
  return Math.min(100_000, Math.round(number));
}

function sanitizeImage(
  item: Record<string, unknown>,
  truncated: { value: boolean },
): PageBlock | null {
  const srcRaw = typeof item.src === 'string' ? item.src : '';
  const src = pageUrlForExport(srcRaw);
  if (src === '') return null;
  const alt = clamp(item.alt, PAGE_LIMITS.maxAlt);
  const nearby = clamp(item.nearbyText, PAGE_LIMITS.maxNearbyText);
  if (alt.cut || nearby.cut) truncated.value = true;
  const naturalWidth = dimension(item.naturalWidth);
  const naturalHeight = dimension(item.naturalHeight);
  const renderedWidth = dimension(item.renderedWidth);
  const renderedHeight = dimension(item.renderedHeight);
  return {
    type: 'image',
    src,
    alt: alt.text.trim(),
    naturalWidth,
    naturalHeight,
    renderedWidth,
    renderedHeight,
    nearbyText: nearby.text.trim(),
    visible: item.visible !== false,
  };
}

export function sanitizeExtraction(raw: unknown): SanitizedExtraction {
  if (!isObject(raw) || !Array.isArray(raw.blocks)) {
    return { ok: false, error: 'The page content could not be read.' };
  }
  let truncated = raw.truncated === true || raw.blocks.length > PAGE_LIMITS.maxBlocks;
  const cut = { value: truncated };
  const blocks: PageBlock[] = [];
  let tables = 0;
  let images = 0;

  for (const item of raw.blocks.slice(0, PAGE_LIMITS.maxBlocks)) {
    if (!isObject(item)) continue;
    if (item.type === 'table') {
      if (!Array.isArray(item.rows)) continue;
      if (tables >= PAGE_LIMITS.maxTables) {
        cut.value = true;
        continue;
      }
      tables += 1;
      if (item.rows.length > PAGE_LIMITS.maxRows) cut.value = true;
      const rows = item.rows.slice(0, PAGE_LIMITS.maxRows).map((row) => {
        const cells = Array.isArray(row) ? row : [];
        if (cells.length > PAGE_LIMITS.maxCols) cut.value = true;
        return cells.slice(0, PAGE_LIMITS.maxCols).map((cell) => {
          const clamped = clamp(cell, PAGE_LIMITS.maxCell);
          if (clamped.cut) cut.value = true;
          return clamped.text;
        });
      });
      const caption = clamp(item.caption, PAGE_LIMITS.maxCell).text;
      blocks.push(caption ? { type: 'table', rows, caption } : { type: 'table', rows });
      continue;
    }
    if (item.type === 'image') {
      if (images >= PAGE_LIMITS.maxImages) {
        cut.value = true;
        continue;
      }
      const image = sanitizeImage(item, cut);
      if (image) {
        images += 1;
        blocks.push(image);
      }
      continue;
    }
    const text = clamp(item.text, PAGE_LIMITS.maxBlockText);
    if (text.cut) cut.value = true;
    if (item.type === 'heading') {
      const level = Math.min(6, Math.max(1, Math.round(Number(item.level) || 1)));
      blocks.push({ type: 'heading', level, text: text.text });
    } else if (item.type === 'list-item') {
      const depth = Math.min(6, Math.max(0, Math.round(Number(item.depth) || 0)));
      if (item.ordered === true) {
        const rawNumber = Number(item.number);
        const number =
          Number.isFinite(rawNumber) && rawNumber >= 1
            ? Math.min(999_999, Math.round(rawNumber))
            : 1;
        blocks.push({ type: 'list-item', depth, text: text.text, ordered: true, number });
      } else {
        blocks.push({ type: 'list-item', depth, text: text.text });
      }
    } else if (item.type === 'pre') {
      const language =
        typeof item.language === 'string' && /^[\w.+#-]{1,40}$/.test(item.language.trim())
          ? item.language.trim()
          : undefined;
      blocks.push(
        language ? { type: 'pre', text: text.text, language } : { type: 'pre', text: text.text },
      );
    } else if (item.type === 'text') {
      blocks.push({ type: 'text', text: text.text });
    }
  }

  truncated = cut.value;
  const selection = clamp(raw.selection, PAGE_LIMITS.maxSelection);
  if (selection.cut) truncated = true;
  const scope: PageScope = raw.scope === 'main' || raw.scope === 'article' ? raw.scope : 'body';
  return {
    ok: true,
    title: clamp(raw.title, PAGE_LIMITS.maxTitle).text,
    selection: selection.text.trim(),
    scope,
    blocks,
    truncated,
  };
}
