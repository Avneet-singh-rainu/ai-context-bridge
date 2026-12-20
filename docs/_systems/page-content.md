# Page content

Facts about **Extract page text** that stay true after issue-7 closes. Main-process code lives in
`src/main/browser/` (`page-script.ts`, `page-extract.ts`, `page-result.ts`); shared pure rules
live in `packages/context-core/src/` (`extract.js` DOM walker, `page-content.ts`, `validation.ts`,
`redact.ts`, `page-result.ts`, `page-capture.ts`, `compact-ai.ts`, `token-estimator.ts`).
`src/shared/page-content.ts`, `src/shared/redact.ts`, `src/main/browser/page-result.ts`, and
`src/renderer/src/features/export/compact-ai.ts` are thin compatibility re-exports. The review
lives in `src/renderer/src/features/context/`.

`extractPage` is self-contained so `Function#toString()` can inject it into the desktop isolated
world. Desktop passes `{ includeImages: false, cleanChrome: false }`, which keeps the existing
desktop image behavior unchanged. The Chrome/Edge extension content script passes
`{ includeImages: true, cleanChrome: true }`; see [EXTENSION.md](../EXTENSION.md) for image
metadata, ordered lists, semantic cards, and section-based compact preview output. Card detection
is on by default (`detectCards: true`) in both callers.

## Flow

1. **Extract page text** in the Browser view calls `browser:extract`.
2. Main runs `EXTRACT_SCRIPT` with `executeJavaScriptInIsolatedWorld` (world 1001). The isolated
   world shares the page's DOM but not its JavaScript, so page scripts cannot replace
   `getComputedStyle` or other functions to hide or fake content. Timeout: 15 seconds.
3. If the page navigated while the script ran, the result is dropped.
4. `sanitizeExtraction` checks the result as untrusted input: block types, lengths, table sizes.
5. `buildPageExtract` renders Markdown (`blocksToMarkdown`) and runs `redactSecrets` on the
   Markdown, the selection, and the title, all before the text leaves main.
6. The renderer adds the page to `PageContentProvider` (at most 10 pages) and shows it in Context.

## What the script reads

- **Scope:** `<main>` or `role="main"` when it has at least 200 characters of rendered text;
  otherwise a single `<article>` with at least 200 characters; otherwise `<body>`.
- **Skipped everywhere:** `nav` and `role="navigation"`, hidden elements (`display: none`,
  `visibility: hidden`, no layout box), `aria-hidden="true"`, 1-pixel screen-reader-only text,
  and script, style, form controls, images, media, canvas, SVG, and iframes.
- **Skipped when the scope is the body:** `aside`, landmark roles (banner, contentinfo,
  complementary, search), and `header` or `footer` outside an article, section, or main.
- **Kept, in page order:** headings (`#` to `######`), text blocks, list items (nested lists
  indented), `pre` blocks (fenced), data tables, and repeated visual cards. A table is a data
  table unless it has `role="presentation"` or `role="none"`, or has no `th` and fewer than two
  columns.
- **Semantic cards:** repeated adjacent same-tag siblings (`div`, `article`, `li`, or `a`) can
  become one card block per item instead of separate text and image blocks. A candidate needs
  visible text between 4 and 1,600 characters, a title (heading, title/name class or id, or
  non-button link text), a safe http(s) destination link, and supporting evidence: an image, a
  description paragraph, labels/details, supplementary text, or multiple links. Neighbouring
  cards must be structurally similar on at least 3 of 5 traits: title source, image, description,
  metadata, and multiple links. Outer containers that hold nested card grids are skipped as
  layout, and only adjacent runs of at least two cards are grouped. Low-confidence candidates
  fall back to the ordinary DOM walk.
- **Card fields:** stable ids (`card-1`, `card-2`, ... in page order), title, image metadata when
  `includeImages` is true (same URL, alt, and dimension rules as image blocks), description,
  labels, key-value details, links, and supplementary text. The first link is the primary
  destination. Text repeated inside one card is removed: image alt equal to the title, labels or
  details equal to the title or description, and first-link anchor text. Repeated titles in
  different cards or sections stay separate because cards are never merged across sections or
  destinations. Missing titles and descriptions are never inferred.
- **Selected text:** `window.getSelection()`, kept separate from the page content.
- The whole rendered page counts, not only the part on screen.

## Limits (`PAGE_LIMITS`)

| Limit | Value |
|---|---|
| Page content | 50,000 characters, cut before the first block that would go over |
| Tables | 20 per page, 100 rows, 15 columns, 300 characters per cell |
| Cards | 200 per page; title 300, description 600, labels 12 x 80, details 16 (label 40, value 300), links 8, supplementary 8 x 300 |
| Text block | 20,000 characters |
| Selected text | 10,000 characters |
| Title | 500 characters |
| Pages in the package | 10 |

The script also stops after visiting 40,000 elements. Any cut sets `stats.truncated`, which the
review and the package both show.

## Redaction (`redactSecrets`)

docs/PRIVACY.md requires common secret patterns to be redacted before persistence and export.
Patterns: private key blocks, AWS access key ids, GitHub, Slack, Google, and Stripe keys,
OpenAI-style `sk-` keys, JSON Web Tokens, `Bearer` tokens, and labelled values such as
`password: ...`, `api_key=...`, `client_secret=...`, and `token: ...` (8 or more characters; the
label stays). Each match becomes `[REDACTED]` and is counted in `stats.redactions`. The list is
fixed, so unusual secret formats can slip through.

## Review

Each page shows its title, export URL, read time, size, heading and table counts, redactions,
and cuts, with two editable boxes (selected text, page content), **Restore**, and **Remove**.
Everything extracted goes into the package unless the user removes or empties it. See
[Context package](./context-package.md) for how pages appear in the export.
