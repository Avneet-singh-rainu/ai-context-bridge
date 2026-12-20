// Builds the page extract from an already checked extraction: renders Markdown, then redacts
// secrets before anything leaves the processing layer. Pure functions: no DOM and no Electron.

import { blocksToMarkdown, type PageExtract } from './page-content';
import { redactSecrets } from './redact';
import type { SanitizedExtraction } from './validation';

/** Renders the Markdown, then redacts secrets before anything leaves the main process. */
export function buildPageExtract(
  sanitized: Extract<SanitizedExtraction, { ok: true }>,
  url: string,
  now: Date,
): PageExtract {
  const rendered = blocksToMarkdown(sanitized.blocks);
  const markdown = redactSecrets(rendered.markdown);
  const selection = redactSecrets(sanitized.selection);
  const title = redactSecrets(sanitized.title);
  return {
    url,
    title: title.text,
    extractedAt: now.toISOString(),
    selection: selection.text,
    markdown: markdown.text,
    stats: {
      characters: markdown.text.length,
      headings: rendered.headings,
      tables: rendered.tables,
      images: rendered.images,
      cards: rendered.cards,
      redactions: markdown.count + selection.count + title.count,
      truncated: sanitized.truncated || rendered.truncated,
      scope: sanitized.scope,
    },
  };
}
