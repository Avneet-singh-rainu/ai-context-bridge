// Shared DOM walker for the desktop isolated-world script and the extension content script.
// It takes `doc` and `win` as arguments and uses no outer helpers, so `Function#toString()`
// produces a self-contained script for Electron's executeJavaScriptInIsolatedWorld.
//
// Returned data is plain text and numbers. Callers sanitize it again before use.
export function extractPage(doc, win, options) {
  options = options || {};
  const includeImages = options.includeImages === true;
  const cleanChrome = options.cleanChrome === true;

  const MAX_CHARS = 60000;
  const MAX_BLOCKS = 5000;
  const MAX_VISITED = 40000;
  const MAX_TABLES = 21;
  const MAX_ROWS = 101;
  const MAX_COLS = 16;
  const MAX_CELL = 301;
  const MAX_IMAGES = 51;
  const MAX_ALT = 501;
  const MAX_NEARBY = 301;

  const SKIP = {
    SCRIPT: 1,
    STYLE: 1,
    NOSCRIPT: 1,
    TEMPLATE: 1,
    SVG: 1,
    CANVAS: 1,
    IFRAME: 1,
    OBJECT: 1,
    EMBED: 1,
    VIDEO: 1,
    AUDIO: 1,
    SOURCE: 1,
    PICTURE: 1,
    IMG: 1,
    BUTTON: 1,
    SELECT: 1,
    OPTION: 1,
    TEXTAREA: 1,
    INPUT: 1,
    MAP: 1,
  };
  const LANDMARK_TAGS = { HEADER: 1, FOOTER: 1, ASIDE: 1 };
  const LANDMARK_ROLES = { banner: 1, contentinfo: 1, complementary: 1, search: 1 };

  const blocks = [];
  const seenImages = {};
  let chars = 0;
  let visited = 0;
  let tables = 0;
  let images = 0;
  let truncated = false;
  let buffer = '';
  let itemDepth = -1;
  let itemOrdered = false;
  let itemNumber = 0;
  let scope = 'body';

  function clean(text) {
    return String(text || '')
      .replace(/[\s\u00a0]+/g, ' ')
      .trim();
  }

  // Reads rendered page text, keeping textContent as a fallback. innerText keeps line breaks
  // and spacing as rendered; textContent works where layout is unavailable.
  function nodeText(el) {
    // biome-ignore lint/performance/useDomNodeTextContent: rendered text is intended, with fallback
    return String(el.innerText || el.textContent || '');
  }

  function safeHttpUrl(raw, base) {
    try {
      const value = String(raw || '');
      if (!value) return '';
      if (/^https?:\/\//i.test(value)) {
        const url = new URL(value);
        url.search = '';
        url.hash = '';
        url.username = '';
        url.password = '';
        return url.href.replace(/\)/g, '%29');
      }
      if (base) {
        const url = new URL(value, base);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
        url.search = '';
        url.hash = '';
        url.username = '';
        url.password = '';
        return url.href.replace(/\)/g, '%29');
      }
      return '';
    } catch {
      return '';
    }
  }

  function safeLink(node) {
    return safeHttpUrl(node.href || '', '');
  }

  function anchorMarkdown(node, text) {
    const href = safeLink(node);
    if (!href || !text) return '';
    return `[${text.replace(/\\/g, '\\\\').replace(/\]/g, '\\]')}](${href})`;
  }

  // Inline text for headings and table cells, where links are kept as Markdown links.
  function inlineText(node) {
    let out = '';
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3) {
        out += child.data;
        continue;
      }
      if (child.nodeType !== 1) continue;
      const tag = child.tagName.toUpperCase();
      if (SKIP[tag]) continue;
      if (isHidden(child, win.getComputedStyle(child))) continue;
      if (tag === 'BR') {
        out += ' ';
        continue;
      }
      if (tag === 'A') {
        const linkMd = anchorMarkdown(child, clean(nodeText(child)));
        if (linkMd) {
          out += linkMd;
          continue;
        }
      }
      out += inlineText(child);
    }
    return clean(out);
  }

  function push(block, size) {
    if (blocks.length >= MAX_BLOCKS || chars + size > MAX_CHARS) {
      truncated = true;
      return;
    }
    blocks.push(block);
    chars += size;
  }

  function flush() {
    const text = clean(buffer);
    buffer = '';
    if (!text) return;
    if (itemDepth >= 0) {
      const item = { type: 'list-item', depth: itemDepth, text: text };
      if (itemOrdered) {
        item.ordered = true;
        item.number = itemNumber;
      }
      push(item, text.length + 6);
    } else push({ type: 'text', text: text }, text.length + 2);
  }

  function isHidden(el, style) {
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return true;
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse'
    )
      return true;
    if (style.display === 'contents') return false;
    if (el.getClientRects().length === 0) return true;
    // "Visually hidden" helper text for screen readers: a 1-pixel absolutely placed box.
    if (style.position === 'absolute') {
      const box = el.getBoundingClientRect();
      if (box.width <= 1 && box.height <= 1) return true;
    }
    return false;
  }

  function isPageChrome(el, tag) {
    const role = el.getAttribute('role');
    if (tag === 'NAV' || role === 'navigation') return true;
    if (cleanChrome) {
      if (tag === 'FOOTER' || role === 'contentinfo') return true;
      if (tag === 'ASIDE' || role === 'complementary' || role === 'search') return true;
      if ((tag === 'HEADER' || role === 'banner') && !el.closest) return true;
      if (
        (tag === 'HEADER' || role === 'banner') &&
        el.closest('article, main, [role="main"]') === null
      )
        return true;
    }
    if (scope !== 'body') return false;
    if (tag === 'ASIDE' || LANDMARK_ROLES[role]) return true;
    // A header or footer is page chrome only outside articles and sections.
    if (LANDMARK_TAGS[tag])
      return !el.parentElement?.closest('article, section, main, [role="main"]');
    return false;
  }

  function isAdElement(el) {
    if (!el.getAttribute) return false;
    if (el.getAttribute('data-ad') !== null || el.getAttribute('data-ad-slot') !== null)
      return true;
    const label = String(el.getAttribute('aria-label') || '').toLowerCase();
    if (/\b(advertisement|advertising|sponsored)\b/.test(label)) return true;
    const className = typeof el.className === 'string' ? el.className : '';
    const text = `${el.id || ''} ${className}`;
    return /(?:^|[\s_-])(advert|advertisement|advertising|sponsored|sponsor|ads?)(?:$|[\s_-])/i.test(
      text.toLowerCase(),
    );
  }

  function isLayoutTable(table) {
    const role = table.getAttribute('role');
    if (role === 'presentation' || role === 'none') return true;
    if (table.querySelector('th')) return false;
    let widest = 0;
    for (let r = 0; r < table.rows.length; r++)
      widest = Math.max(widest, table.rows[r].cells.length);
    return widest < 2;
  }

  function readTable(table) {
    const rows = [];
    let size = 0;
    for (let r = 0; r < table.rows.length && rows.length < MAX_ROWS; r++) {
      const row = table.rows[r];
      const rowStyle = win.getComputedStyle(row);
      if (rowStyle.display === 'none' || rowStyle.visibility === 'hidden') continue;
      const cells = [];
      let hasText = false;
      for (let c = 0; c < row.cells.length && c < MAX_COLS; c++) {
        const cell = inlineText(row.cells[c]).slice(0, MAX_CELL);
        if (cell) hasText = true;
        cells.push(cell);
        size += cell.length + 3;
      }
      if (hasText) rows.push(cells);
    }
    if (table.rows.length > MAX_ROWS) truncated = true;
    const caption = table.caption ? inlineText(table.caption).slice(0, MAX_CELL) : '';
    return { block: { type: 'table', rows: rows, caption: caption }, size: size + 8 };
  }

  function elementText(el) {
    if (!el) return '';
    return clean(nodeText(el));
  }

  function nearbyText(img) {
    let text = '';
    if (img.closest) {
      const figure = img.closest('figure');
      if (figure?.querySelector) {
        text = elementText(figure.querySelector('figcaption'));
      }
    }
    const describedBy = img.getAttribute ? img.getAttribute('aria-describedby') : '';
    if (!text && describedBy && doc.getElementById) {
      const parts = String(describedBy).split(/\s+/);
      for (let i = 0; i < parts.length && !text; i++) {
        const described = doc.getElementById(parts[i]);
        if (described) text = elementText(described);
      }
    }
    if (!text && img.getAttribute) {
      text = clean(img.getAttribute('title') || '');
    }
    if (!text) {
      const previous = img.previousElementSibling;
      const next = img.nextElementSibling;
      text = elementText(previous) || elementText(next);
    }
    return clean(text).slice(0, MAX_NEARBY);
  }

  function readImage(node) {
    const rect = node.getBoundingClientRect();
    const width = Number(rect?.width) || 0;
    const height = Number(rect?.height) || 0;
    if (width < 24 || height < 24) return null;
    const naturalWidth = Number(node.naturalWidth) || 0;
    const naturalHeight = Number(node.naturalHeight) || 0;
    if (naturalWidth > 0 && naturalHeight > 0 && naturalWidth <= 2 && naturalHeight <= 2)
      return null;
    const base = win.location?.href || '';
    const rawSrc = String(node.currentSrc || node.src || node.getAttribute?.('src') || '');
    const src = safeHttpUrl(rawSrc, base);
    if (!src || seenImages[src]) return null;
    seenImages[src] = true;
    const alt = clean(node.alt || node.getAttribute?.('alt') || '').slice(0, MAX_ALT);
    return {
      type: 'image',
      src: src,
      alt: alt,
      naturalWidth: Math.round(naturalWidth),
      naturalHeight: Math.round(naturalHeight),
      renderedWidth: Math.round(width),
      renderedHeight: Math.round(height),
      nearbyText: nearbyText(node),
      visible: true,
    };
  }

  function walk(el, listDepth, ordered, counter) {
    for (let node = el.firstChild; node; node = node.nextSibling) {
      if (truncated) return;
      if (node.nodeType === 3) {
        buffer += node.data;
        continue;
      }
      if (node.nodeType !== 1) continue;
      if (++visited > MAX_VISITED) {
        truncated = true;
        return;
      }
      const tag = node.tagName.toUpperCase();
      let skip = SKIP[tag] === 1;
      if (includeImages && (tag === 'IMG' || tag === 'PICTURE')) skip = false;
      if (skip || isPageChrome(node, tag)) continue;
      if (cleanChrome && isAdElement(node)) continue;
      const style = win.getComputedStyle(node);
      if (isHidden(node, style)) continue;

      if (tag === 'IMG' && includeImages) {
        flush();
        if (images >= MAX_IMAGES) {
          truncated = true;
          continue;
        }
        const image = readImage(node);
        if (image) {
          images += 1;
          push(image, 160);
        }
        continue;
      }

      const heading = /^H([1-6])$/.exec(tag);
      if (heading) {
        flush();
        const title = inlineText(node);
        if (title)
          push({ type: 'heading', level: Number(heading[1]), text: title }, title.length + 8);
        continue;
      }
      if (tag === 'TABLE' && !isLayoutTable(node)) {
        flush();
        if (tables >= MAX_TABLES) {
          truncated = true;
          continue;
        }
        const table = readTable(node);
        if (table.block.rows.length) {
          tables++;
          push(table.block, table.size);
        }
        continue;
      }
      if (tag === 'PRE') {
        flush();
        const code = nodeText(node).replace(/\s+$/, '');
        if (code.trim()) {
          const codeEl = node.querySelector ? node.querySelector('code') : null;
          const classes = `${codeEl?.className || ''} ${node.className || ''}`;
          const langMatch = /(?:^|\s)(?:language|lang)-([A-Za-z0-9_+#.-]+)/.exec(classes);
          const preBlock = { type: 'pre', text: code };
          if (langMatch) preBlock.language = langMatch[1];
          push(preBlock, code.length + 8);
        }
        continue;
      }
      if (tag === 'A' && !(includeImages && node.querySelector?.('img'))) {
        const linkMd = anchorMarkdown(node, clean(nodeText(node)));
        if (linkMd) {
          buffer += linkMd;
          continue;
        }
      }
      if (tag === 'BR') {
        flush();
        continue;
      }
      if (tag === 'UL' || tag === 'OL') {
        flush();
        const startAttr = node.getAttribute ? Number(node.getAttribute('start')) : NaN;
        const start = Number.isFinite(startAttr) && startAttr > 0 ? Math.floor(startAttr) : 1;
        walk(node, listDepth + 1, tag === 'OL', tag === 'OL' ? { next: start } : null);
        continue;
      }
      if (tag === 'LI') {
        flush();
        const savedDepth = itemDepth;
        const savedOrdered = itemOrdered;
        const savedNumber = itemNumber;
        itemDepth = Math.max(0, listDepth);
        if (ordered && counter) {
          itemOrdered = true;
          itemNumber = counter.next;
          counter.next += 1;
        } else {
          itemOrdered = false;
          itemNumber = 0;
        }
        walk(node, listDepth, ordered, counter);
        flush();
        itemDepth = savedDepth;
        itemOrdered = savedOrdered;
        itemNumber = savedNumber;
        continue;
      }
      const display = style.display;
      if (
        display === 'inline' ||
        display === 'inline-block' ||
        display === 'inline-flex' ||
        display === 'inline-grid' ||
        display === 'contents'
      ) {
        walk(node, listDepth, ordered, counter);
      } else {
        flush();
        walk(node, listDepth, ordered, counter);
        flush();
      }
    }
  }

  function textLength(el) {
    return el && !isHidden(el, win.getComputedStyle(el)) ? clean(nodeText(el)).length : 0;
  }

  let root = doc.body;
  const main = doc.querySelector('main, [role="main"]');
  const articles = doc.querySelectorAll('article');
  if (main && textLength(main) >= 200) {
    root = main;
    scope = 'main';
  } else if (articles.length === 1 && textLength(articles[0]) >= 200) {
    root = articles[0];
    scope = 'article';
  }

  if (root) {
    walk(root, -1, false, null);
    flush();
  }
  const selection = win.getSelection ? String(win.getSelection()) : '';
  return {
    title: String(doc.title || ''),
    scope: scope,
    selection: selection.slice(0, 10001),
    blocks: blocks,
    truncated: truncated,
  };
}
