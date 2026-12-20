export interface ExtractPageOptions {
  /** Include meaningful visible images as metadata blocks. Defaults to false for desktop parity. */
  includeImages?: boolean;
  /** Also drop page chrome and common advertisement containers. Defaults to false. */
  cleanChrome?: boolean;
  /** Group repeated card-like siblings into semantic card blocks. Defaults to true. */
  detectCards?: boolean;
}

/** Returns untrusted plain extraction data. The caller sanitizes it with sanitizeExtraction. */
export function extractPage(doc: unknown, win: unknown, options?: ExtractPageOptions): unknown;
