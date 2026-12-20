// Runs the shared DOM walker with the extension's options. Visible image metadata and page-chrome
// cleanup are enabled here: the desktop app keeps both off to preserve its existing output.

import { extractPage } from '../../../packages/context-core/src/extract.js';

export const CONTENT_EXTRACT_OPTIONS = { includeImages: true, cleanChrome: true } as const;

export function extractDocument(doc: unknown, win: unknown): unknown {
  return extractPage(doc, win, CONTENT_EXTRACT_OPTIONS);
}
