// Checks the extraction script's result before anything else uses it. The script runs inside a
// web page, so its output is treated as untrusted input. Pure functions: no DOM and no Electron.

import { pageUrlForExport } from './address';
import type {
  PageCard,
  PageCardDetail,
  PageCardImage,
  PageCardLink,
} from './cards';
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

function normalizedText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function sanitizeCardImage(value: unknown, title: string, cut: { value: boolean }): PageCardImage | null {
  if (!isObject(value)) return null;
  const src = pageUrlForExport(typeof value.src === 'string' ? value.src : '');
  if (src === '') return null;
  const alt = clamp(value.alt, PAGE_LIMITS.maxAlt);
  if (alt.cut) cut.value = true;
  const altText = alt.text.trim();
  return {
    src,
    alt: normalizedText(altText) === normalizedText(title) ? '' : altText,
    naturalWidth: dimension(value.naturalWidth),
    naturalHeight: dimension(value.naturalHeight),
    renderedWidth: dimension(value.renderedWidth),
    renderedHeight: dimension(value.renderedHeight),
  };
}

function sanitizeCard(item: Record<string, unknown>, index: number, cut: { value: boolean }): PageCard | null {
  const titleValue = clamp(item.title, PAGE_LIMITS.maxCardTitle);
  if (titleValue.cut) cut.value = true;
  const title = titleValue.text.trim();

  const descriptionValue = clamp(item.description, PAGE_LIMITS.maxCardDescription);
  if (descriptionValue.cut) cut.value = true;
  const description = descriptionValue.text.trim();
  const descriptionNorm = normalizedText(description);
  const titleNorm = normalizedText(title);

  const image = item.image == null ? null : sanitizeCardImage(item.image, title, cut);

  const labels: string[] = [];
  if (Array.isArray(item.labels)) {
    if (item.labels.length > PAGE_LIMITS.maxCardLabels) cut.value = true;
    for (const raw of item.labels.slice(0, PAGE_LIMITS.maxCardLabels)) {
      const value = clamp(raw, PAGE_LIMITS.maxCardLabel);
      if (value.cut) cut.value = true;
      const label = value.text.trim();
      const norm = normalizedText(label);
      if (!norm || norm === titleNorm || norm === descriptionNorm) continue;
      if (labels.some((entry) => normalizedText(entry) === norm)) continue;
      labels.push(label);
    }
  }

  const details: PageCardDetail[] = [];
  if (Array.isArray(item.details)) {
    if (item.details.length > PAGE_LIMITS.maxCardDetails) cut.value = true;
    for (const raw of item.details.slice(0, PAGE_LIMITS.maxCardDetails)) {
      if (!isObject(raw)) continue;
      const labelValue = clamp(raw.label, PAGE_LIMITS.maxCardDetailLabel);
      const valueValue = clamp(raw.value, PAGE_LIMITS.maxCardDetailValue);
      if (labelValue.cut || valueValue.cut) cut.value = true;
      const label = labelValue.text.trim();
      const value = valueValue.text.trim();
      if (!label || !value) continue;
      const valueNorm = normalizedText(value);
      if (valueNorm === titleNorm || valueNorm === descriptionNorm) continue;
      const key = `${normalizedText(label)}\u0000${valueNorm}`;
      if (details.some((entry) => `${normalizedText(entry.label)}\u0000${normalizedText(entry.value)}` === key)) {
        continue;
      }
      details.push({ label, value });
    }
  }

  const links: PageCardLink[] = [];
  if (Array.isArray(item.links)) {
    if (item.links.length > PAGE_LIMITS.maxCardLinks) cut.value = true;
    for (const raw of item.links.slice(0, PAGE_LIMITS.maxCardLinks)) {
      if (!isObject(raw)) continue;
      const url = pageUrlForExport(typeof raw.url === 'string' ? raw.url : '');
      if (!url) continue;
      const textValue = clamp(raw.text, PAGE_LIMITS.maxCardLabel);
      if (textValue.cut) cut.value = true;
      let text = textValue.text.trim();
      const textNorm = normalizedText(text);
      if (!text || textNorm === titleNorm || textNorm === descriptionNorm || textNorm === normalizedText(url)) {
        text = '';
      }
      const existing = links.find((entry) => entry.url === url);
      if (existing) {
        if (!existing.text && text) existing.text = text;
        continue;
      }
      links.push({ url, text });
    }
  }
  if (links.length > 0) links[0].text = '';

  const supplementary: string[] = [];
  if (Array.isArray(item.supplementary)) {
    if (item.supplementary.length > PAGE_LIMITS.maxCardSupplementary) cut.value = true;
    for (const raw of item.supplementary.slice(0, PAGE_LIMITS.maxCardSupplementary)) {
      const value = clamp(raw, PAGE_LIMITS.maxCardSupplementaryItem);
      if (value.cut) cut.value = true;
      const text = value.text.trim();
      const norm = normalizedText(text);
      if (
        !norm ||
        norm === titleNorm ||
        norm === descriptionNorm ||
        labels.some((entry) => normalizedText(entry) === norm) ||
        supplementary.some((entry) => normalizedText(entry) === norm)
      ) {
        continue;
      }
      supplementary.push(text);
    }
  }

  if (
    !title &&
    !image &&
    !description &&
    labels.length === 0 &&
    details.length === 0 &&
    links.length === 0 &&
    supplementary.length === 0
  ) {
    return null;
  }

  const card: PageCard = {
    id: `card-${index}`,
    title,
    labels,
    details,
    links,
    supplementary,
  };
  if (image) card.image = image;
  if (description) card.description = description;
  return card;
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
  let cards = 0;

  for (const item of raw.blocks.slice(0, PAGE_LIMITS.maxBlocks)) {
    if (!isObject(item)) continue;
    if (item.type === 'card') {
      if (cards >= PAGE_LIMITS.maxCards) {
        cut.value = true;
        continue;
      }
      const card = isObject(item.card) ? sanitizeCard(item.card, cards + 1, cut) : null;
      if (card) {
        cards += 1;
        blocks.push({ type: 'card', card });
      }
      continue;
    }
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
