// Shared DOM walker for the desktop isolated-world script and the extension content script.
// It takes `doc` and `win` as arguments and uses no outer helpers, so `Function#toString()`
// produces a self-contained script for Electron's executeJavaScriptInIsolatedWorld.
//
// Returned data is plain text and numbers. Callers sanitize it again before use.
export function extractPage(doc, win, options) {
  options = options || {};
  const includeImages = options.includeImages === true;
  const cleanChrome = options.cleanChrome === true;
  const detectCards = options.detectCards !== false;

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
  const MAX_CARDS = 201;
  const MAX_CARD_TITLE = 301;
  const MAX_CARD_DESC = 601;
  const MAX_CARD_LABEL = 81;
  const MAX_CARD_LABELS = 13;
  const MAX_CARD_DETAILS = 17;
  const MAX_CARD_DETAIL_LABEL = 41;
  const MAX_CARD_DETAIL_VALUE = 301;
  const MAX_CARD_LINKS = 9;
  const MAX_CARD_SUPP = 9;
  const MAX_CARD_SUPP_ITEM = 301;
  const MAX_CARD_TEXT = 1600;
  const MAX_CARD_NODES = 140;
  const MAX_CARD_LINK_TEXT = 200;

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
  const CARD_TAGS = { ARTICLE: 1, LI: 1, DIV: 1, A: 1 };
  const CARD_INLINE_TAGS = {
    A: 1,
    SPAN: 1,
    STRONG: 1,
    EM: 1,
    B: 1,
    I: 1,
    SMALL: 1,
    MARK: 1,
    CODE: 1,
    TIME: 1,
    LABEL: 1,
    ABBR: 1,
    CITE: 1,
    Q: 1,
    SUB: 1,
    SUP: 1,
    U: 1,
    S: 1,
  };
  const CARD_TITLE_TOKEN = /(^|[\s_-])(title|headline|name)([\s_-]|$)/i;
  const CARD_DESC_TOKEN = /(^|[\s_-])(description|desc|summary|subtitle|excerpt|snippet|blurb)([\s_-]|$)/i;
  const CARD_META_TOKEN =
    /(^|[\s_-])(badge|tag|chip|pill|label|genre|rating|quality|status|meta|category|price|year|duration|location|company|salary|author|date|info)([\s_-]|$)/i;
  const CARD_CTA =
    /^(read more|learn more|view details|view|details|see more|shop now|buy now|add to cart|more|open|visit|show more|watch now)$/i;

  const blocks = [];
  const seenImages = {};
  let chars = 0;
  let visited = 0;
  let tables = 0;
  let images = 0;
  let cards = 0;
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
      return false;
    }
    blocks.push(block);
    chars += size;
    return true;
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

  function readImageData(node) {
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
    if (!src) return null;
    const alt = clean(node.alt || node.getAttribute?.('alt') || '').slice(0, MAX_ALT);
    return {
      src: src,
      alt: alt,
      naturalWidth: Math.round(naturalWidth),
      naturalHeight: Math.round(naturalHeight),
      renderedWidth: Math.round(width),
      renderedHeight: Math.round(height),
    };
  }

  function readImage(node) {
    const data = readImageData(node);
    if (!data || seenImages[data.src]) return null;
    seenImages[data.src] = true;
    return {
      type: 'image',
      src: data.src,
      alt: data.alt,
      naturalWidth: data.naturalWidth,
      naturalHeight: data.naturalHeight,
      renderedWidth: data.renderedWidth,
      renderedHeight: data.renderedHeight,
      nearbyText: nearbyText(node),
      visible: true,
    };
  }

  // Plain rendered text with hidden and skipped elements left out. Used to read one card field.
  function plainVisibleText(root, limit) {
    let out = '';
    function add(text) {
      if (out.length < limit) out += text;
    }
    function visit(node) {
      for (let child = node.firstChild; child && out.length < limit; child = child.nextSibling) {
        if (child.nodeType === 3) {
          add(child.data);
          continue;
        }
        if (child.nodeType !== 1) continue;
        const tag = child.tagName.toUpperCase();
        if (SKIP[tag]) continue;
        if (isPageChrome(child, tag)) continue;
        if (cleanChrome && isAdElement(child)) continue;
        if (isHidden(child, win.getComputedStyle(child))) continue;
        if (tag === 'BR') {
          add(' ');
          continue;
        }
        const inline = CARD_INLINE_TAGS[tag] === 1;
        const previous = child.previousSibling;
        if (previous && previous.nodeType === 1 && inline) {
          const prevTag = previous.tagName.toUpperCase();
          if (CARD_INLINE_TAGS[prevTag] === 1) add(' ');
        }
        if (!inline) add(' ');
        visit(child);
        if (!inline) add(' ');
      }
    }
    visit(root);
    return clean(out).slice(0, limit);
  }

  function hasCardToken(el, pattern) {
    const className = typeof el.className === 'string' ? el.className : '';
    const text =
      `${className} ${el.id || ''} ${el.getAttribute ? el.getAttribute('role') || '' : ''} ` +
      `${el.getAttribute ? el.getAttribute('itemprop') || '' : ''}`;
    return pattern.test(text);
  }

  const CARD_KV = /^([A-Za-z][A-Za-z0-9 _/().%#+-]{0,39}):[ \t]*(.+)$/;

  function cardKv(text) {
    const value = clean(text);
    const match = CARD_KV.exec(value);
    if (!match) return null;
    const label = clean(match[1]);
    const rest = clean(match[2]);
    if (!label || !rest) return null;
    if (/^(?:https?|ftp|mailto)$/i.test(label) && /^(?:\/\/|\/|:)/.test(rest)) return null;
    return { label: label, value: rest };
  }

  // Remaining visible text of a card that was not claimed as title, link, description, or label.
  function collectGenericCardText(root, skipSet, out) {
    let current = '';
    function flush() {
      const text = clean(current);
      current = '';
      if (text) out.push(text);
    }
    function visit(node) {
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === 3) {
          current += child.data;
          continue;
        }
        if (child.nodeType !== 1) continue;
        const tag = child.tagName.toUpperCase();
        if (
          skipSet.has(child) ||
          SKIP[tag] ||
          isPageChrome(child, tag) ||
          (cleanChrome && isAdElement(child))
        ) {
          flush();
          continue;
        }
        if (isHidden(child, win.getComputedStyle(child))) {
          flush();
          continue;
        }
        if (tag === 'BR') {
          flush();
          continue;
        }
        const inline = CARD_INLINE_TAGS[tag] === 1;
        if (!inline) flush();
        else {
          const previous = child.previousSibling;
          if (previous && previous.nodeType === 1) {
            const prevTag = previous.tagName.toUpperCase();
            if (CARD_INLINE_TAGS[prevTag] === 1) current += ' ';
          }
        }
        visit(child);
        if (!inline) flush();
      }
    }
    visit(root);
    flush();
  }

  function cardNodeUsable(el, tag) {
    if (!CARD_TAGS[tag]) return false;
    if (isPageChrome(el, tag)) return false;
    if (cleanChrome && isAdElement(el)) return false;
    return !isHidden(el, win.getComputedStyle(el));
  }

  function isCardShell(el) {
    const tag = el.tagName.toUpperCase();
    if (!cardNodeUsable(el, tag)) return false;
    const anchor = tag === 'A' ? el : el.querySelector ? el.querySelector('a[href]') : null;
    if (!anchor || !safeLink(anchor)) return false;
    const text = elementText(el);
    if (text.length < 4 || text.length > MAX_CARD_TEXT) return false;
    return !!el.querySelector?.('h1,h2,h3,h4,h5,h6,img,p');
  }

  function hasChildCardShellRun(parent) {
    if (!parent.children || parent.children.length < 2) return false;
    let run = 0;
    for (let child = parent.firstElementChild; child; child = child.nextElementSibling) {
      if (isCardShell(child)) {
        run += 1;
        if (run >= 2) return true;
      } else {
        run = 0;
      }
    }
    return false;
  }

  // A repeated grid inside a candidate means the outer element is layout, not one card.
  function hasNestedCardGroup(root) {
    if (hasChildCardShellRun(root)) return true;
    if (!root.querySelectorAll) return false;
    const descendants = root.querySelectorAll('div, article, li, a, ul, ol');
    const limit = Math.min(descendants.length, 140);
    for (let i = 0; i < limit; i++) {
      if (hasChildCardShellRun(descendants[i])) return true;
    }
    return false;
  }

  function analyzeCardNode(el) {
    const tag = el.tagName.toUpperCase();
    if (!cardNodeUsable(el, tag)) return null;
    if (hasNestedCardGroup(el)) return null;
    const wholeText = plainVisibleText(el, MAX_CARD_TEXT + 1);
    if (wholeText.length < 4 || wholeText.length > MAX_CARD_TEXT) return null;

    const linksData = [];
    const imagesData = [];
    const headingCands = [];
    const titleCands = [];
    const descCands = [];
    const metaCands = [];
    const liCands = [];
    const dlPairs = [];
    const skipText = new Set();
    // The candidate itself can be the destination link (for example, an entire movie tile).
    // scan(el) only visits descendants, so record an anchor root before scanning its children.
    if (tag === 'A') {
      const href = safeLink(el);
      if (href) {
        linksData.push({
          node: el,
          url: href,
          text: plainVisibleText(el, MAX_CARD_LINK_TEXT + 1),
        });
      }
    }
    let nodeCount = 0;
    let tooBig = false;

    function collectDl(dl) {
      if (!dl.querySelectorAll) return;
      const nodes = dl.querySelectorAll('dt, dd');
      let pending = '';
      for (let i = 0; i < nodes.length; i++) {
        const item = nodes[i];
        const itemTag = item.tagName.toUpperCase();
        const style = win.getComputedStyle(item);
        if (isHidden(item, style)) continue;
        skipText.add(item);
        if (itemTag === 'DT') {
          pending = plainVisibleText(item, MAX_CARD_DETAIL_LABEL + 1);
        } else if (itemTag === 'DD' && pending) {
          const value = plainVisibleText(item, MAX_CARD_DETAIL_VALUE + 1);
          if (value) dlPairs.push({ label: pending, value: value });
          pending = '';
        }
      }
    }

    function scan(node) {
      for (let child = node.firstChild; child && !tooBig; child = child.nextSibling) {
        if (child.nodeType !== 1) continue;
        if (++nodeCount > MAX_CARD_NODES) {
          tooBig = true;
          return;
        }
        const ctag = child.tagName.toUpperCase();
        if (ctag === 'IMG') {
          const image = readImageData(child);
          if (image) imagesData.push({ data: image, node: child });
          skipText.add(child);
          continue;
        }
        if (SKIP[ctag]) {
          skipText.add(child);
          continue;
        }
        if (isPageChrome(child, ctag)) {
          skipText.add(child);
          continue;
        }
        if (cleanChrome && isAdElement(child)) {
          skipText.add(child);
          continue;
        }
        if (isHidden(child, win.getComputedStyle(child))) {
          skipText.add(child);
          continue;
        }
        if (ctag === 'A') {
          const href = safeLink(child);
          if (href) {
            linksData.push({
              node: child,
              url: href,
              text: plainVisibleText(child, MAX_CARD_LINK_TEXT + 1),
            });
          }
          skipText.add(child);
        }
        if (/^H[1-6]$/.test(ctag)) {
          const text = plainVisibleText(child, MAX_CARD_TITLE);
          if (text) headingCands.push({ node: child, text: text });
          skipText.add(child);
        }
        if (ctag === 'P') {
          const text = plainVisibleText(child, MAX_CARD_DESC + 1);
          if (text) descCands.push({ node: child, text: text, paragraph: true });
          skipText.add(child);
        } else if (hasCardToken(child, CARD_DESC_TOKEN)) {
          const text = plainVisibleText(child, MAX_CARD_DESC + 1);
          if (text) descCands.push({ node: child, text: text, paragraph: false });
          skipText.add(child);
        } else if (hasCardToken(child, CARD_TITLE_TOKEN)) {
          const text = plainVisibleText(child, MAX_CARD_TITLE + 1);
          if (text && text !== wholeText) titleCands.push({ node: child, text: text });
          skipText.add(child);
        }
        if (hasCardToken(child, CARD_META_TOKEN)) {
          const text = plainVisibleText(child, 261);
          if (text && text !== wholeText) metaCands.push({ node: child, text: text });
        }
        if (ctag === 'LI') {
          const text = plainVisibleText(child, MAX_CARD_SUPP_ITEM + 1);
          if (text) liCands.push({ node: child, text: text });
          skipText.add(child);
        }
        if (ctag === 'DL') {
          collectDl(child);
          skipText.add(child);
          continue;
        }
        scan(child);
      }
    }

    scan(el);
    if (tooBig) return null;
    return finishCardAnalysis(el, tag, wholeText, {
      headingCands,
      titleCands,
      descCands,
      metaCands,
      liCands,
      dlPairs,
      linksData,
      imagesData,
      skipText,
    });
  }

  function finishCardAnalysis(el, tag, wholeText, found) {
    const norm = (text) => clean(text).toLowerCase();
    const headingCands = found.headingCands;
    const titleCands = found.titleCands;
    const descCands = found.descCands;
    const metaCands = found.metaCands;
    const liCands = found.liCands;
    const dlPairs = found.dlPairs;
    const linksData = found.linksData;
    const imagesData = found.imagesData;
    const skipText = found.skipText;

    let title = '';
    let titleNode = null;
    let titleSource = '';
    for (let i = 0; i < headingCands.length && !title; i++) {
      const text = clean(headingCands[i].text);
      if (text) {
        title = text.slice(0, MAX_CARD_TITLE);
        titleNode = headingCands[i].node;
        titleSource = 'heading';
      }
    }
    for (let i = 0; i < titleCands.length && !title; i++) {
      const text = clean(titleCands[i].text);
      if (text && text !== wholeText) {
        title = text.slice(0, MAX_CARD_TITLE);
        titleNode = titleCands[i].node;
        titleSource = 'title';
      }
    }
    for (let i = 0; i < linksData.length && !title; i++) {
      const text = clean(linksData[i].text);
      if (text && text.length <= 160 && !CARD_CTA.test(text)) {
        title = text.slice(0, MAX_CARD_TITLE);
        titleNode = linksData[i].node;
        titleSource = 'link';
      }
    }
    if (!title) return null;

    let imageData = null;
    const primaryImage = imagesData.length > 0 ? imagesData[0] : null;
    const imageNode = primaryImage ? primaryImage.node : null;
    if (primaryImage) {
      imageData = {
        src: primaryImage.data.src,
        alt: primaryImage.data.alt,
        naturalWidth: primaryImage.data.naturalWidth,
        naturalHeight: primaryImage.data.naturalHeight,
        renderedWidth: primaryImage.data.renderedWidth,
        renderedHeight: primaryImage.data.renderedHeight,
      };
      if (norm(imageData.alt) === norm(title)) imageData.alt = '';
    }

    const links = [];
    for (let i = 0; i < linksData.length; i++) {
      const rawLink = linksData[i];
      if (!rawLink.url) continue;
      let text = clean(rawLink.text);
      if (text.length > MAX_CARD_LINK_TEXT) text = '';
      if (
        titleNode &&
        (rawLink.node === titleNode || rawLink.node.contains?.(titleNode))
      ) {
        text = '';
      }
      if (norm(text) === norm(title)) text = '';
      const existing = links.find((link) => link.url === rawLink.url);
      if (existing) {
        if (!existing.text && text) existing.text = text;
        continue;
      }
      if (links.length >= MAX_CARD_LINKS) continue;
      links.push({ node: rawLink.node, url: rawLink.url, text: text });
    }
    if (links.length === 0) return null;

    let primaryIndex = -1;
    if (titleNode) {
      for (let i = 0; i < links.length && primaryIndex < 0; i++) {
        const node = links[i].node;
        if (node === titleNode || node.contains?.(titleNode)) primaryIndex = i;
      }
    }
    if (primaryIndex < 0 && imageNode) {
      for (let i = 0; i < links.length && primaryIndex < 0; i++) {
        const node = links[i].node;
        if (node.contains?.(imageNode)) primaryIndex = i;
      }
    }
    if (primaryIndex < 0) primaryIndex = 0;
    if (primaryIndex > 0) links.unshift(links.splice(primaryIndex, 1)[0]);
    links[0].text = '';

    let description = '';
    const extraDescTexts = [];
    for (let i = 0; i < descCands.length; i++) {
      const text = clean(descCands[i].text);
      if (!text || norm(text) === norm(title) || norm(text) === norm(wholeText)) continue;
      if (!description) {
        const pair = descCands[i].paragraph ? null : cardKv(text);
        if (pair && text.length <= 120) {
          extraDescTexts.push(text);
          continue;
        }
        description = text.slice(0, MAX_CARD_DESC);
      } else {
        extraDescTexts.push(text);
      }
    }
    if (description) {
      for (let i = 0; i < links.length; i++) {
        if (links[i].text && norm(links[i].text) === norm(description)) links[i].text = '';
      }
    }
    return buildCardResult(el, tag, title, titleSource, imageData, description, links, {
      descCands,
      metaCands,
      liCands,
      dlPairs,
      extraDescTexts,
      skipText,
    });
  }

  function buildCardResult(el, tag, title, titleSource, imageData, description, links, extra) {
    const norm = (text) => clean(text).toLowerCase();
    const labels = [];
    const details = [];
    const supplementary = [];

    function addDetail(label, value) {
      const key = clean(label).slice(0, MAX_CARD_DETAIL_LABEL);
      const text = clean(value).slice(0, MAX_CARD_DETAIL_VALUE);
      if (!key || !text) return;
      if (norm(text) === norm(title)) return;
      if (description && norm(text) === norm(description)) return;
      const id = `${norm(key)}\u0000${norm(text)}`;
      if (details.some((entry) => `${norm(entry.label)}\u0000${norm(entry.value)}` === id)) {
        return;
      }
      if (details.length >= MAX_CARD_DETAILS) return;
      details.push({ label: key, value: text });
    }

    function addSupp(text) {
      const value = clean(text).slice(0, MAX_CARD_SUPP_ITEM);
      if (!value) return;
      const id = norm(value);
      if (!id || id === norm(title)) return;
      if (description && id === norm(description)) return;
      if (labels.some((label) => norm(label) === id)) return;
      if (supplementary.some((entry) => norm(entry) === id)) return;
      if (supplementary.length >= MAX_CARD_SUPP) return;
      supplementary.push(value);
    }

    function addLabel(text) {
      const value = clean(text);
      if (!value) return;
      const id = norm(value);
      if (!id || id === norm(title)) return;
      if (description && id === norm(description)) return;
      if (value.length > MAX_CARD_LABEL || labels.length >= MAX_CARD_LABELS) {
        addSupp(value);
        return;
      }
      if (labels.some((label) => norm(label) === id)) return;
      labels.push(value);
    }

    function addText(text, kind) {
      const value = clean(text);
      if (!value) return;
      const id = norm(value);
      if (!id || id === norm(title)) return;
      if (description && id === norm(description)) return;
      const pair = kind === 'paragraph' ? null : cardKv(value);
      if (pair) {
        addDetail(pair.label, pair.value);
        return;
      }
      if (kind === 'meta') {
        if (value.length <= MAX_CARD_LABEL) addLabel(value);
        else addSupp(value);
      } else if (kind === 'paragraph') {
        addSupp(value);
      } else if (value.length <= 40 && value.split(/\s+/).length <= 5 && !/[.!?]$/.test(value)) {
        addLabel(value);
      } else {
        addSupp(value);
      }
    }

    const metaCands = extra.metaCands;
    const keptMeta = metaCands.filter(
      (cand) =>
        !metaCands.some(
          (other) =>
            other !== cand && other.node !== cand.node && cand.node.contains(other.node),
        ),
    );
    for (let i = 0; i < extra.dlPairs.length; i++) {
      addDetail(extra.dlPairs[i].label, extra.dlPairs[i].value);
    }
    for (let i = 0; i < keptMeta.length; i++) addText(keptMeta[i].text, 'meta');
    for (let i = 0; i < extra.liCands.length; i++) addText(extra.liCands[i].text, 'meta');
    for (let i = 0; i < extra.extraDescTexts.length; i++) {
      addText(extra.extraDescTexts[i], 'paragraph');
    }
    for (let i = 0; i < keptMeta.length; i++) extra.skipText.add(keptMeta[i].node);
    const chunks = [];
    collectGenericCardText(el, extra.skipText, chunks);
    for (let i = 0; i < chunks.length; i++) addText(chunks[i], 'chunk');

    const hasImage = !!imageData;
    const hasDescription = description !== '';
    const hasMetadata = labels.length > 0 || details.length > 0;
    const hasSupplementary = supplementary.length > 0;
    const hasMultipleLinks = links.length > 1;
    let score = titleSource ? 1 : 0;
    if (hasImage) score += 2;
    if (hasDescription) score += 1;
    if (hasMetadata) score += 1;
    if (hasSupplementary) score += 1;
    if (hasMultipleLinks) score += 1;
    const hasSupport = hasImage || hasDescription || hasMetadata || hasSupplementary || hasMultipleLinks;
    if (!hasSupport || score < 2) return null;

    const data = {
      title: title,
      labels: labels,
      details: details,
      links: links.map((link) => ({ url: link.url, text: link.text })),
      supplementary: supplementary,
    };
    if (description) data.description = description;
    if (imageData) data.image = imageData;
    return {
      node: el,
      data: data,
      shape: {
        tag: tag,
        titleSource: titleSource,
        hasImage: hasImage,
        hasDescription: hasDescription,
        hasMetadata: hasMetadata,
        hasMultipleLinks: hasMultipleLinks,
      },
    };
  }

  function cardShapesCompatible(first, second) {
    if (first.tag !== second.tag) return false;
    let matches = 0;
    if (first.titleSource === second.titleSource) matches += 1;
    if (first.hasImage === second.hasImage) matches += 1;
    if (first.hasDescription === second.hasDescription) matches += 1;
    if (first.hasMetadata === second.hasMetadata) matches += 1;
    if (first.hasMultipleLinks === second.hasMultipleLinks) matches += 1;
    return matches >= 3;
  }

  function finalizeCard(info) {
    const data = info.data;
    const card = {
      id: '',
      title: data.title,
      labels: data.labels.slice(0),
      details: data.details.map((entry) => ({ label: entry.label, value: entry.value })),
      links: data.links.map((entry) => ({ url: entry.url, text: entry.text })),
      supplementary: data.supplementary.slice(0),
    };
    if (data.description) card.description = data.description;
    if (includeImages && data.image) {
      card.image = {
        src: data.image.src,
        alt: data.image.alt,
        naturalWidth: data.image.naturalWidth,
        naturalHeight: data.image.naturalHeight,
        renderedWidth: data.image.renderedWidth,
        renderedHeight: data.image.renderedHeight,
      };
    }
    return card;
  }

  function estimateCardSize(card) {
    let size = 120 + card.title.length;
    if (card.description) size += card.description.length;
    if (card.image) size += 80;
    for (let i = 0; i < card.labels.length; i++) size += card.labels[i].length + 2;
    for (let i = 0; i < card.details.length; i++) {
      size += card.details[i].label.length + card.details[i].value.length + 4;
    }
    for (let i = 0; i < card.links.length; i++) {
      size += card.links[i].url.length + card.links[i].text.length + 8;
    }
    for (let i = 0; i < card.supplementary.length; i++) {
      size += card.supplementary[i].length + 4;
    }
    return size;
  }

  // Finds adjacent same-tag runs of repeated card-like siblings, then keeps confident,
  // structurally similar cards. Anything else falls through to the ordinary DOM walk.
  function findCardGroups(parent) {
    const runs = [];
    let current = null;
    let currentTag = '';
    function finishRun() {
      if (current && current.length > 1) runs.push(current);
      current = null;
      currentTag = '';
    }
    for (let child = parent.firstElementChild; child; child = child.nextElementSibling) {
      const tag = child.tagName.toUpperCase();
      if (!CARD_TAGS[tag] || !cardNodeUsable(child, tag)) {
        finishRun();
        continue;
      }
      if (current && tag === currentTag) {
        current.push(child);
      } else {
        finishRun();
        current = [child];
        currentTag = tag;
      }
    }
    finishRun();
    if (runs.length === 0) return null;

    const map = new Map();
    for (let r = 0; r < runs.length; r++) {
      const run = runs[r];
      let active = [];
      function flushActive() {
        if (active.length >= 2) {
          const group = { infos: active.slice(0), emitted: false };
          for (let i = 0; i < active.length; i++) map.set(active[i].node, group);
        }
        active = [];
      }
      for (let i = 0; i < run.length; i++) {
        const info = analyzeCardNode(run[i]);
        if (!info) {
          flushActive();
          continue;
        }
        if (active.length === 0 || cardShapesCompatible(active[0].shape, info.shape)) {
          active.push(info);
        } else {
          flushActive();
          active = [info];
        }
      }
      flushActive();
    }
    return map.size > 0 ? map : null;
  }

  function walk(el, listDepth, ordered, counter) {
    const cardGroups = detectCards && !truncated ? findCardGroups(el) : null;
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
      if (cardGroups) {
        const group = cardGroups.get(node);
        if (group) {
          if (!group.emitted) {
            group.emitted = true;
            flush();
            for (let i = 0; i < group.infos.length; i++) {
              if (cards >= MAX_CARDS) {
                truncated = true;
                break;
              }
              const card = finalizeCard(group.infos[i]);
              card.id = `card-${cards + 1}`;
              if (!push({ type: 'card', card: card }, estimateCardSize(card))) break;
              cards += 1;
              if (card.image) seenImages[card.image.src] = true;
            }
          }
          continue;
        }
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
