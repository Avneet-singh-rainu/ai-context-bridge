// Typed semantic card model and its deterministic text formats. Cards group repeated visual
// items (movie tiles, product listings, news cards, job rows, course cards) into one unit.
// Pure functions only: no DOM, Electron, browser, or extension APIs.

import { pageUrlForExport } from './address';

export interface PageCardImage {
  /** http or https source URL, without query string, fragment, or credentials. */
  src: string;
  alt: string;
  naturalWidth: number;
  naturalHeight: number;
  renderedWidth: number;
  renderedHeight: number;
}

export interface PageCardLink {
  /** Anchor text only when it adds something beyond the title or URL. */
  text: string;
  url: string;
}

export interface PageCardDetail {
  label: string;
  value: string;
}

/** One repeated visual card. The first link is the primary destination. */
export interface PageCard {
  /** Stable id inside one capture: "card-1", "card-2", ... in page order. */
  id: string;
  title: string;
  image?: PageCardImage;
  description?: string;
  labels: string[];
  details: PageCardDetail[];
  links: PageCardLink[];
  supplementary: string[];
}

export const CARD_LIMITS = {
  maxCards: 200,
  maxCardTitle: 300,
  maxCardDescription: 600,
  maxCardLabel: 80,
  maxCardLabels: 12,
  maxCardDetails: 16,
  maxCardDetailLabel: 40,
  maxCardDetailValue: 300,
  maxCardLinks: 8,
  maxCardSupplementary: 8,
  maxCardSupplementaryItem: 300,
} as const;

/** One-line text: collapse plain whitespace, preserve Unicode and punctuation. */
export function oneLine(text: string): string {
  return String(text ?? '')
    .replace(/[ \t\r\n\f\v]+/g, ' ')
    .trim();
}

function normalized(text: string): string {
  return oneLine(text).toLowerCase();
}

function clamp(text: string, max: number): string {
  const value = oneLine(text);
  return value.length > max ? value.slice(0, max) : value;
}

function compactCardUrl(raw: string): string {
  const value = raw.trim();
  if (value === '') return '';
  const safe = pageUrlForExport(value);
  if (safe !== '') {
    try {
      const parsed = new URL(safe);
      return parsed.pathname === '/' ? parsed.origin : safe;
    } catch {
      return safe;
    }
  }
  if (/^\/(?!\/)/.test(value)) return value.split(/[?#]/, 1)[0] || '';
  return '';
}

function cardHasContent(card: PageCard): boolean {
  return (
    card.title !== '' ||
    card.description !== undefined ||
    card.image !== undefined ||
    card.labels.length > 0 ||
    card.details.length > 0 ||
    card.links.length > 0 ||
    card.supplementary.length > 0
  );
}

/** Deterministic raw Markdown for one card. Detailed metadata stays visible and editable. */
export function cardToRawMarkdown(card: PageCard, index: number): string {
  const lines = [`Card ${index}:`];
  if (card.title) lines.push(`Title: ${oneLine(card.title)}`);
  if (card.image) {
    const parts: string[] = [];
    if (card.image.alt) parts.push(oneLine(card.image.alt));
    parts.push(
      `${card.image.renderedWidth} x ${card.image.renderedHeight} rendered, ` +
        `${card.image.naturalWidth} x ${card.image.naturalHeight} natural`,
    );
    lines.push(`Image: ${card.image.src} (${parts.join(', ')})`);
  }
  if (card.description) lines.push(`Description: ${oneLine(card.description)}`);
  for (const detail of card.details) {
    if (detail.label && detail.value) {
      lines.push(`Field: ${oneLine(detail.label)}: ${oneLine(detail.value)}`);
    }
  }
  if (card.labels.length > 0) {
    lines.push(`Labels: ${card.labels.map(oneLine).join('; ')}`);
  }
  for (let index = 0; index < card.links.length; index++) {
    const link = card.links[index];
    if (!link.url) continue;
    const text = index === 0 ? '' : oneLine(link.text);
    lines.push(`Link: ${link.url}${text ? ` (${text})` : ''}`);
  }
  for (const text of card.supplementary) {
    lines.push(`Details: ${oneLine(text)}`);
  }
  return lines.join('\n');
}

/** Deterministic Compact AI format for one card under its section heading. */
export function cardToCompactText(card: PageCard): string {
  const lines: string[] = [];
  const add = (label: string, value: string) => {
    const prefix = lines.length === 0 ? '- ' : '  ';
    lines.push(`${prefix}${label}: ${oneLine(value)}`);
  };
  if (card.title) add('Title', card.title);
  if (card.image) add('Image', card.image.src);
  if (card.description) add('Description', card.description);
  for (const detail of card.details) {
    if (detail.label && detail.value) add(detail.label, detail.value);
  }
  if (card.labels.length > 0) add('Labels', card.labels.join('; '));
  for (let index = 0; index < card.links.length; index++) {
    const link = card.links[index];
    if (!link.url) continue;
    const text = index === 0 ? '' : oneLine(link.text);
    add('Link', text ? `${text} (${link.url})` : link.url);
  }
  for (const text of card.supplementary) add('Details', text);
  return lines.join('\n');
}

const RAW_FIELD = /^([A-Za-z][A-Za-z0-9 _/().%#+-]{0,39}):[ \t]*(.*)$/;

function parseRawLink(value: string): PageCardLink | null {
  const match = /^(\S+)(?:\s+\((.*)\))?$/.exec(value.trim());
  if (!match) return null;
  const url = compactCardUrl(match[1]);
  if (!url) return null;
  const text = clamp(match[2] ?? '', CARD_LIMITS.maxCardLabel);
  return { url, text: normalized(text) === normalized(url) ? '' : text };
}

function parseRawImage(value: string): PageCardImage | null {
  const match = /^(\S+)/.exec(value.trim());
  if (!match) return null;
  const src = compactCardUrl(match[1]);
  if (!src) return null;
  return {
    src,
    alt: '',
    naturalWidth: 0,
    naturalHeight: 0,
    renderedWidth: 0,
    renderedHeight: 0,
  };
}

/**
 * Parses the raw field lines of one card back into the typed model. Used by the Compact AI
 * stage so raw Markdown and compact output share one card model. Unknown "Key: value" lines
 * become details, so edited raw cards still compact in a readable way.
 */
export function parseRawCardLines(lines: readonly string[], id: string): PageCard | null {
  let title = '';
  let description = '';
  let image: PageCardImage | undefined;
  const labels: string[] = [];
  const details: PageCardDetail[] = [];
  const links: PageCardLink[] = [];
  const supplementary: string[] = [];

  const addDetail = (label: string, value: string) => {
    const key = clamp(label, CARD_LIMITS.maxCardDetailLabel);
    const text = clamp(value, CARD_LIMITS.maxCardDetailValue);
    if (!key || !text || details.length >= CARD_LIMITS.maxCardDetails) return;
    const norm = `${normalized(key)}\u0000${normalized(text)}`;
    if (details.some((entry) => `${normalized(entry.label)}\u0000${normalized(entry.value)}` === norm)) {
      return;
    }
    details.push({ label: key, value: text });
  };
  const addLabel = (value: string) => {
    const text = clamp(value, CARD_LIMITS.maxCardLabel);
    if (!text || labels.length >= CARD_LIMITS.maxCardLabels) return;
    if (labels.some((entry) => normalized(entry) === normalized(text))) return;
    labels.push(text);
  };
  const addLink = (link: PageCardLink) => {
    const existing = links.find((entry) => entry.url === link.url);
    if (existing) {
      if (!existing.text && link.text) existing.text = link.text;
      return;
    }
    if (links.length < CARD_LIMITS.maxCardLinks) links.push(link);
  };
  const addSupplementary = (value: string) => {
    const text = clamp(value, CARD_LIMITS.maxCardSupplementaryItem);
    if (!text || supplementary.length >= CARD_LIMITS.maxCardSupplementary) return;
    if (supplementary.some((entry) => normalized(entry) === normalized(text))) return;
    supplementary.push(text);
  };

  for (const line of lines) {
    const field = RAW_FIELD.exec(line);
    if (!field) continue;
    const key = field[1].trim();
    const value = field[2].trim();
    const kind = key.toLowerCase();
    if (kind === 'title') {
      if (!title) title = clamp(value, CARD_LIMITS.maxCardTitle);
    } else if (kind === 'image') {
      if (!image) image = parseRawImage(value) ?? undefined;
    } else if (kind === 'description') {
      if (!description) description = clamp(value, CARD_LIMITS.maxCardDescription);
    } else if (kind === 'field') {
      const pair = RAW_FIELD.exec(value);
      if (pair) addDetail(pair[1], pair[2]);
    } else if (kind === 'labels') {
      for (const label of value.split(';')) addLabel(label);
    } else if (kind === 'link') {
      const link = parseRawLink(value);
      if (link) addLink(link);
    } else if (kind === 'details') {
      addSupplementary(value);
    } else if (!/^(?:https?|mailto|ftp)$/i.test(key)) {
      addDetail(key, value);
    }
  }

  const titleNorm = normalized(title);
  const descriptionNorm = normalized(description);
  const cleanLabels = labels.filter((label) => {
    const norm = normalized(label);
    return norm !== titleNorm && norm !== descriptionNorm;
  });
  const cleanDetails = details.filter((detail) => {
    const valueNorm = normalized(detail.value);
    return valueNorm !== titleNorm && valueNorm !== descriptionNorm;
  });
  const cleanSupplementary = supplementary.filter((text) => {
    const norm = normalized(text);
    return (
      norm !== titleNorm &&
      norm !== descriptionNorm &&
      !cleanLabels.some((label) => normalized(label) === norm)
    );
  });
  const cleanLinks = links.map((link, index) => {
    const textNorm = normalized(link.text);
    const text =
      index === 0 || !link.text || textNorm === titleNorm || textNorm === descriptionNorm
        ? ''
        : link.text;
    return { url: link.url, text };
  });

  const card: PageCard = {
    id,
    title,
    labels: cleanLabels,
    details: cleanDetails,
    links: cleanLinks,
    supplementary: cleanSupplementary,
  };
  if (image) card.image = image;
  if (description) card.description = description;
  return cardHasContent(card) ? card : null;
}


