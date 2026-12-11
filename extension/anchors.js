(() => {
  const controls = 'button, a, input, textarea, select, summary, label, [role], [contenteditable=true]';
  const blocks = 'article, section, div, p, li, td, th, blockquote, h1, h2, h3, h4, h5, h6, dd, dt, pre, label, button';
  const skip = 'script, style, noscript, template, textarea, select, [hidden]';
  const stable = ['id', 'data-testid', 'data-test', 'data-qa', 'name'];
  const normalize = value => value.replace(/\s+/g, ' ').trim();
  const label = element => normalize(
    element.getAttribute('aria-label') ||
    ([...element.labels ?? []].map(item => item.textContent).join(' ')) ||
    element.getAttribute('placeholder') || element.getAttribute('title') ||
    (element.matches('input[type=submit],input[type=button],input[type=reset]') ? element.getAttribute('value') : '') ||
    element.textContent || ''
  ).slice(0, 180);
  const attribute = (key, value) => `[${key}=${CSS.escape(value)}]`;
  const visible = node => node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible';

  function identify(target) {
    const element = target.closest(controls) ?? target.closest(blocks) ?? target.closest('img,svg');
    if (!element || !element.matches('*:not(html,body)')) return null;
    const key = stable.find(name => element.getAttribute(name));
    let scope;
    for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const name = stable.slice(0, 4).find(item => parent.getAttribute(item));
      if (name) {
        scope = { key: name, value: parent.getAttribute(name) };
        break;
      }
    }
    const text = label(element);
    const value = key ? element.getAttribute(key) : null;
    if (!key && !text) return null;
    return {
      kind: 'element', tag: element.localName, text, key: key ?? null, value, scope,
      role: element.getAttribute('role'), type: element.getAttribute('type'),
      description: text || `${element.localName} · ${value}`
    };
  }

  function elementMatch(anchor) {
    const selector = CSS.escape(anchor.tag) + (anchor.key ? attribute(anchor.key, anchor.value) : '');
    const candidates = [...document.querySelectorAll(selector)].filter(element =>
      element.getAttribute('role') === anchor.role && element.getAttribute('type') === anchor.type &&
      label(element) === anchor.text
    );
    const scoped = anchor.scope
      ? candidates.filter(element => element.parentElement?.closest(attribute(anchor.scope.key, anchor.scope.value)))
      : candidates;
    const strong = anchor.key && anchor.key !== 'name';
    const matches = scoped.length ? scoped : strong ? candidates : [];
    if (matches.length !== 1) return { reason: matches.length > 1 ? 'ambiguous' : 'missing' };
    const node = matches[0];
    return visible(node) ? { node, rect: () => node.getBoundingClientRect() } : { reason: 'hidden' };
  }

  // Build a normalized text stream and keep an offset map back to the live text nodes.
  function textIndex() {
    const walker = document.createTreeWalker(document.body ?? document.documentElement, NodeFilter.SHOW_TEXT);
    const nodes = [];
    const chunks = [];
    const eligibility = new Map();
    let priorBlock, offset = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!eligibility.has(parent)) eligibility.set(parent, !parent.closest(skip) && visible(parent));
      // display:contents has no box of its own but can still contribute text.
      if (!eligibility.get(parent) && (parent.closest(skip) || getComputedStyle(parent).display !== 'contents')) continue;
      const block = parent.closest(blocks);
      if (nodes.length && block !== priorBlock) {
        chunks.push('\n');
        offset++;
      }
      const start = offset;
      offset += node.length;
      chunks.push(node.data);
      nodes.push({ node, start, end: offset });
      priorBlock = block;
    }
    const raw = chunks.join('');
    const map = [];
    const tokens = [];
    for (const match of raw.matchAll(/\s+|\S+/g)) {
      if (/^\s/.test(match[0])) {
        if (map.length && match.index + match[0].length < raw.length) {
          tokens.push(' ');
          map.push(match.index);
        }
      } else {
        tokens.push(match[0]);
        for (let i = 0; i < match[0].length; i++) map.push(match.index + i);
      }
    }
    return { text: tokens.join(''), map, nodes, raw };
  }

  function quoteFrom(selection) {
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
    const range = selection.getRangeAt(0);
    const index = textIndex();
    const selected = index.nodes.filter(({ node }) => range.intersectsNode(node));
    if (!selected.length) return null;
    const first = selected[0];
    const last = selected.at(-1);
    const start = first.start + (range.startContainer === first.node ? range.startOffset : 0);
    const end = range.endContainer === last.node ? last.start + range.endOffset : last.end;
    const exact = normalize(index.raw.slice(start, end));
    if (!exact || exact.length > 4000) return null;
    return {
      kind: 'quote', exact,
      prefix: normalize(index.raw.slice(0, start)).slice(-56),
      suffix: normalize(index.raw.slice(end)).slice(0, 56),
      description: exact
    };
  }

  function quoteMatch(anchor, index) {
    const { text, map, nodes } = index;
    const hits = [];
    for (let start = text.indexOf(anchor.exact); start !== -1; start = text.indexOf(anchor.exact, start + 1)) hits.push(start);
    if (!hits.length) return { reason: 'missing' };
    const length = anchor.exact.length;
    const options = hits.length === 1 ? hits : hits.filter(i =>
      text.slice(0, i).trimEnd().endsWith(anchor.prefix) &&
      text.slice(i + length).trimStart().startsWith(anchor.suffix)
    );
    if (options.length !== 1) return { reason: 'ambiguous' };
    const start = map[options[0]];
    const end = map[options[0] + length - 1];
    const from = nodes.find(item => item.start <= start && start < item.end);
    const to = nodes.find(item => item.start <= end && end < item.end);
    if (!(from && to)) return { reason: 'missing' };
    return {
      node: from.node.parentElement,
      rect: () => {
        const range = document.createRange();
        range.setStart(from.node, start - from.start);
        range.setEnd(to.node, end - to.start + 1);
        return range.getClientRects()[0] ?? range.getBoundingClientRect();
      }
    };
  }

  globalThis.prototypeNotesAnchors = { identify, textIndex, quoteFrom, quoteMatch, elementMatch };
})();
