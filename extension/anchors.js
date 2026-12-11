(() => {
  const controls = 'button, a, input, textarea, select, summary, label, [role]:not([role=dialog],[role=alertdialog]), [contenteditable=true]';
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
  const modalBoundary = 'dialog:modal,dialog:not([open]),[aria-modal="true"]:is([role="dialog"],[role="alertdialog"])';
  const unnamedLayers = new WeakMap();

  function layerIdentity(layer) {
    if (!layer) return null;
    const labelledBy = (layer.getAttribute('aria-labelledby') || '').split(/\s+/)
      .map(id => document.getElementById(id)?.textContent || '').join(' ').trim();
    const heading = [...layer.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]')]
      .find(node => node.closest(modalBoundary) === layer);
    const title = normalize(labelledBy || layer.getAttribute('aria-label') || heading?.textContent || layer.title || '');
    const key = ['data-testid', 'data-test', 'data-qa', ...(!title ? ['id'] : [])].find(name => layer.getAttribute(name));
    if (key || title) return { title, key: key ?? '', value: key ? layer.getAttribute(key) : '' };
    // Without an identifying label or key, never substitute another anonymous dialog.
    if (!unnamedLayers.has(layer)) unnamedLayers.set(layer, crypto.randomUUID());
    return { title: '', key: 'instance', value: unnamedLayers.get(layer) };
  }

  function belongsTo(node, layer) {
    return layer === undefined || node.closest(modalBoundary) === layer;
  }

  function identify(target, layer) {
    const element = [controls, blocks, 'img,svg'].map(selector => target.closest(selector))
      .find(node => node && (!layer || layer.contains(node)));
    if (!element || !element.matches('*:not(html,body)')) return null;
    const key = stable.find(name => element.getAttribute(name));
    let scope;
    for (let parent = element.parentElement; parent && parent !== document.body && parent !== layer; parent = parent.parentElement) {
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

  function elementMatch(anchor, layer) {
    const selector = CSS.escape(anchor.tag) + (anchor.key ? attribute(anchor.key, anchor.value) : '');
    const root = layer ?? document;
    const elements = [...root.querySelectorAll(selector)];
    if (layer?.matches(selector)) elements.push(layer);
    const candidates = elements.filter(element => belongsTo(element, layer) &&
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
    if (!visible(node)) return { reason: 'hidden' };
    const match = { node, rect: () => node.getBoundingClientRect() };
    // A cell can be much wider than its label. Keep the cell as the stored
    // target, but offer the actual lettering as an edge for the numbered pin.
    if (node.closest('td,th,[role="columnheader"],[role="rowheader"],[role="cell"],[role="gridcell"]')) {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, {
        acceptNode: text => text.data.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
      });
      const text = walker.nextNode();
      if (text && !walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(text);
        match.labelRect = () => {
          const boxes = range.getClientRects();
          return boxes.length === 1 ? boxes[0] : null;
        };
      }
    }
    return match;
  }

  // Build a normalized text stream and keep an offset map back to the live text nodes.
  function textIndex(layer) {
    const walker = document.createTreeWalker(layer ?? document.body ?? document.documentElement, NodeFilter.SHOW_TEXT);
    const nodes = [];
    const chunks = [];
    const eligibility = new Map();
    let priorBlock, offset = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!belongsTo(parent, layer)) continue;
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

  function quoteFrom(selection, layer) {
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
    const range = selection.getRangeAt(0);
    const index = textIndex(layer);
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

  globalThis.prototypeNotesAnchors = { label, identify, textIndex, quoteFrom, quoteMatch, elementMatch, layerIdentity, modalBoundary };
})();
