// Regex Find - page-side search engine.
// Highlights via the CSS Custom Highlight API, so the page DOM is never modified.
(() => {
  if (window.__rgxfLoaded) return;
  window.__rgxfLoaded = true;

  const ALL = 'rgxf-all';
  const ACTIVE = 'rgxf-active';
  const MAX_MATCHES = 2000;

  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'TITLE', 'SELECT', 'OPTION']);
  const BLOCK = new Set([
    'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BODY', 'DD', 'DIV', 'DL', 'DT',
    'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4',
    'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION',
    'TABLE', 'TBODY', 'TD', 'TH', 'THEAD', 'TR', 'UL'
  ]);

  let ranges = [];
  let idx = -1;
  let truncated = false;

  const supported = typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight === 'function';

  function injectStyle() {
    if (document.getElementById('rgxf-style')) return;
    const s = document.createElement('style');
    s.id = 'rgxf-style';
    s.textContent = `
      ::highlight(${ALL}) { background-color: #ffd54a; color: #000; }
      ::highlight(${ACTIVE}) { background-color: #ff8a1f; color: #000; }
    `;
    (document.head || document.documentElement).appendChild(s);
  }

  function clear() {
    if (supported) {
      CSS.highlights.delete(ALL);
      CSS.highlights.delete(ACTIVE);
    }
    ranges = [];
    idx = -1;
    truncated = false;
  }

  // Nearest block-level ancestor, cached per element for one collect() pass.
  function blockOf(el, cache) {
    let node = el;
    const seen = [];
    while (node) {
      const hit = cache.get(node);
      if (hit) {
        for (const e of seen) cache.set(e, hit);
        return hit;
      }
      if (BLOCK.has(node.tagName)) {
        for (const e of seen) cache.set(e, node);
        cache.set(node, node);
        return node;
      }
      seen.push(node);
      node = node.parentElement;
    }
    return null;
  }

  // Flatten visible page text into one string, remembering where each text node landed.
  function collect() {
    const segs = [];
    const parts = [];
    const blockCache = new Map();
    const visCache = new Map();
    let len = 0;
    let prevBlock;

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (!n.nodeValue) return NodeFilter.FILTER_REJECT;
        const p = n.parentElement;
        if (!p || SKIP.has(p.tagName)) return NodeFilter.FILTER_REJECT;
        let vis = visCache.get(p);
        if (vis === undefined) {
          vis = p.checkVisibility ? p.checkVisibility() : true;
          visCache.set(p, vis);
        }
        return vis ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });

    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      // A newline between blocks stops matches from running across paragraphs.
      const block = blockOf(n.parentElement, blockCache);
      if (prevBlock !== undefined && block !== prevBlock) {
        parts.push('\n');
        len += 1;
      }
      prevBlock = block;

      const text = n.nodeValue;
      segs.push({ node: n, start: len, end: len + text.length });
      parts.push(text);
      len += text.length;
    }

    return { text: parts.join(''), segs };
  }

  function makeRange(start, end, segs, from) {
    let i = from;
    while (i < segs.length && segs[i].end <= start) i++;
    if (i >= segs.length || segs[i].start >= end) return { range: null, next: i };

    const first = i;
    let last = i;
    while (i < segs.length && segs[i].start < end) {
      last = i;
      i++;
    }

    const r = document.createRange();
    try {
      r.setStart(segs[first].node, Math.max(0, start - segs[first].start));
      r.setEnd(segs[last].node, Math.min(segs[last].node.nodeValue.length, end - segs[last].start));
    } catch {
      return { range: null, next: first };
    }
    return { range: r, next: first };
  }

  function search(pattern, flags) {
    clear();
    if (!supported) return { error: 'This browser has no CSS Custom Highlight API.' };
    if (!pattern) return { count: 0, index: -1, truncated: false };

    let re;
    try {
      re = new RegExp(pattern, flags.includes('g') ? flags : flags + 'g');
    } catch (e) {
      return { error: e.message };
    }

    injectStyle();
    const { text, segs } = collect();
    let cursor = 0;
    let m;

    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex++; // never spin on a zero-width match
        continue;
      }
      const { range, next } = makeRange(m.index, m.index + m[0].length, segs, cursor);
      cursor = next;
      if (range) ranges.push(range);
      if (ranges.length >= MAX_MATCHES) {
        truncated = true;
        break;
      }
    }

    if (!ranges.length) return { count: 0, index: -1, truncated: false };

    CSS.highlights.set(ALL, new Highlight(...ranges));
    show(nearestToViewport());
    return { count: ranges.length, index: idx, truncated };
  }

  // Start from the first match at or below the current scroll position.
  function nearestToViewport() {
    for (let i = 0; i < ranges.length; i++) {
      const rect = ranges[i].getBoundingClientRect();
      if (rect.bottom > 0) return i;
    }
    return 0;
  }

  function show(i) {
    if (!ranges.length) return;
    idx = ((i % ranges.length) + ranges.length) % ranges.length;
    const r = ranges[idx];
    CSS.highlights.set(ACTIVE, new Highlight(r));

    const host = r.startContainer.parentElement;
    if (host) host.scrollIntoView({ block: 'center', inline: 'nearest' });

    // scrollIntoView targets the element; nudge if the match itself is still off-screen.
    const rect = r.getBoundingClientRect();
    const vh = window.innerHeight || document.documentElement.clientHeight;
    if (rect.top < 0 || rect.bottom > vh) {
      window.scrollBy(0, rect.top - vh / 2 + rect.height / 2);
    }
  }

  function state() {
    return { count: ranges.length, index: idx, truncated };
  }

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== 'rgxf') return;
    port.onMessage.addListener((msg) => {
      if (msg.type === 'search') {
        port.postMessage(search(msg.pattern, msg.flags));
      } else if (msg.type === 'nav') {
        show(idx + msg.delta);
        port.postMessage(state());
      }
    });
    // Popup closed - drop the highlights.
    port.onDisconnect.addListener(clear);
  });
})();
