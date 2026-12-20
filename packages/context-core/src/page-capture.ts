// One capture result for the browser extension: raw extracted Markdown stays apart from the
// compact, section-based context text the user reviews. Pure functions: no DOM or extension APIs.

import { compactAiFromMarkdown } from './compact-ai';
import type { PageExtract } from './page-content';
import { buildPageExtract } from './page-result';
import { sanitizeExtraction } from './validation';

export interface PageCapture {
  /** Structured extract with detailed Markdown, selection, stats, and redaction count. */
  page: PageExtract;
  /** Detailed extracted Markdown, redacted, kept separate from the compacted context. */
  rawMarkdown: string;
  /** Editable compact context for the popup preview. */
  compactText: string;
  /** Plain-language notes about limits or empty content. */
  warnings: string[];
}

export type PageCaptureResponse = { ok: true; capture: PageCapture } | { ok: false; error: string };

const plural = (count: number, word: string, many = `${word}s`) =>
  `${count} ${count === 1 ? word : many}`;

/**
 * Validates untrusted extraction data, redacts secrets, renders detailed Markdown, and compacts
 * a separate copy into the section-based linear format.
 */
export function buildPageCapture(raw: unknown, url: string, now: Date): PageCaptureResponse {
  const sanitized = sanitizeExtraction(raw);
  if (!sanitized.ok) return sanitized;

  const page = buildPageExtract(sanitized, url, now);
  const parts: string[] = [];
  if (page.selection.trim() !== '') {
    const selected = compactAiFromMarkdown(page.selection).text.trim();
    if (selected !== '') parts.push(`[Selected text] ${selected}`);
  }
  if (page.markdown.trim() !== '') {
    const content = compactAiFromMarkdown(page.markdown).text.trim();
    if (content !== '') parts.push(content);
  }

  const warnings: string[] = [];
  if (page.markdown.trim() === '' && page.selection.trim() === '') {
    warnings.push('No readable page content was found.');
  }
  if (page.stats.truncated) warnings.push('Some page content was cut at the size limit.');
  if (page.stats.redactions > 0) {
    warnings.push(`${plural(page.stats.redactions, 'secret pattern')} redacted.`);
  }

  return {
    ok: true,
    capture: {
      page,
      rawMarkdown: page.markdown,
      compactText: parts.join('\n\n'),
      warnings,
    },
  };
}
