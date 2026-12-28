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
    const local = selector => [...layer.querySelectorAll(selector)].find(node => belongsTo(node, layer));
    // Component libraries can reuse a title ID across several mounted drawers.
    const labelledBy = (layer.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => {
      const label = local('#' + CSS.escape(id)) ?? document.getElementById(id);
      const owner = label?.closest(modalBoundary);
      return !owner || owner === layer ? label?.textContent : '';
    }).join(' ').trim();
    const name = layer.getAttribute('aria-label')?.trim();
    const heading = local('h1,h2,h3,h4,h5,h6,[role="heading"]');
    const fallback = name === 'dialog' ? local('header,[class$="-title"],[class$="__title"]') : null;
    const title = normalize(labelledBy || (name === 'dialog' ? '' : name) ||
      heading?.textContent || fallback?.textContent || layer.title || name || '');
    const key = ['data-testid', 'data-test', 'data-qa', ...(!title ? ['id'] : [])].find(name => layer.getAttribute(name));
    if (key || title) return { title, key: key ?? '', value: key ? layer.getAttribute(key) : '' };
    // Without an identifying label or key, never substitute another anonymous dialog.
    if (!unnamedLayers.has(layer)) unnamedLayers.set(layer, crypto.randomUUID());
    return { title: '', key: 'instance', value: unnamedLayers.get(layer) };
  }

  const modalSelector = 'dialog:modal,[role="dialog"][aria-modal="true"],[role="alertdialog"][aria-modal="true"]';
  function activeModal(host) {
    const layers = [...document.querySelectorAll(modalSelector)].filter(node => {
      if (node.closest('[inert],[aria-hidden="true"]') || getComputedStyle(node).visibility !== 'visible') return false;
      const rect = node.getBoundingClientRect();
      return rect.width && rect.height && rect.right > 0 && rect.bottom > 0 &&
        rect.left < innerWidth && rect.top < innerHeight;
    });
    if (layers.length <= 1) return layers[0] ?? null;

    // Paint order, not DOM order, determines which layer gets the pointer.
    for (const layer of layers.toReversed()) {
      const rect = layer.getBoundingClientRect();
      const x = (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2;
      const y = (Math.max(0, rect.top) + Math.min(innerHeight, rect.bottom)) / 2;
      const foreground = document.elementsFromPoint(x, y).find(node => node !== host)?.closest(modalSelector);
      if (layers.includes(foreground)) return foreground;
    }
    return layers.at(-1);
  }

  function belongsTo(node, layer) {
    return layer === undefined || node.closest(modalBoundary) === layer;
  }

  // Frozen columns and sticky headers can cover content inside a scrollport.
  // Ignore our own overlay, but not a sibling painted over the target.
  function visibleAt(node, x, y, host) {
    const top = document.elementsFromPoint(x, y).find(item => item !== host);
    return top && (node.contains(top) || top.contains(node));
  }

  function identify(target, layer, context) {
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
    if (!key && !text && !context?.field) return null;
    return {
      kind: 'element', tag: element.localName, text, key: key ?? null, value, scope,
      role: element.getAttribute('role'), type: element.getAttribute('type'),
      ...(context && Object.keys(context).length && { context }),
      description: text || `${element.localName} · ${value}`
    };
  }

  function elementMatch(anchor, layer, context) {
    const selector = CSS.escape(anchor.tag) + (anchor.key ? attribute(anchor.key, anchor.value) : '');
    const root = layer ?? document;
    const elements = [...root.querySelectorAll(selector)];
    if (layer?.matches(selector)) elements.push(layer);
    if (anchor.context) context ??= globalThis.prototypeNotesSemantics.reader(layer);
    const candidates = elements.filter(element => belongsTo(element, layer) &&
      element.getAttribute('role') === anchor.role && element.getAttribute('type') === anchor.type &&
      label(element) === anchor.text &&
      (!anchor.context || globalThis.prototypeNotesSemantics.matches(context(element), anchor.context))
    );
    const scoped = anchor.scope
      ? candidates.filter(element => element.parentElement?.closest(attribute(anchor.scope.key, anchor.scope.value)))
      : candidates;
    const strong = anchor.key && anchor.key !== 'name';
    const matches = scoped.length ? scoped : strong ? candidates : [];
    if (matches.length !== 1) return { reason: matches.length > 1 ? 'ambiguous' : 'missing' };
    const node = matches[0];
    if (!visible(node)) return { reason: 'hidden' };
    const match = clippedMatch(node, layer, () => node.getBoundingClientRect(), false);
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

  function readableText(parent) {
    if (parent.closest('input,iframe,[contenteditable],[inert],[aria-hidden=true]')) return false;
    const folded = parent.closest('details:not([open])');
    if (folded && !folded.querySelector(':scope > summary')?.contains(parent)) return false;
    // display:contents contributes text but has no box of its own.
    let box = parent;
    while (box && getComputedStyle(box).display === 'contents') box = box.parentElement;
    return box?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, contentVisibilityAuto: true }) &&
      getComputedStyle(parent).visibility === 'visible';
  }

  // Build a normalized text stream and keep an offset map back to the live text nodes.
  function textIndex(layer, publicOnly = false) {
    const walker = document.createTreeWalker(layer ?? document.body ?? document.documentElement, NodeFilter.SHOW_TEXT);
    const nodes = [];
    const chunks = [];
    const eligibility = new Map();
    let priorBlock, offset = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!belongsTo(parent, layer)) continue;
      if (!eligibility.has(parent)) {
        eligibility.set(parent, !parent.closest(skip) && (publicOnly
          ? readableText(parent) : visible(parent) || getComputedStyle(parent).display === 'contents'));
      }
      if (!eligibility.get(parent)) continue;
      const block = parent.closest(publicOnly ? blocks + ',[role=heading]' : blocks);
      if (nodes.length && block !== priorBlock) {
        chunks.push('\n');
        offset++;
      }
      const start = offset;
      offset += node.length;
      chunks.push(node.data);
      nodes.push({ node, start, end: offset, block });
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
    return { text: tokens.join(''), map, nodes, raw, layer };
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

  function occurrences(text, exact) {
    const hits = [];
    for (let start = text.indexOf(exact); start !== -1; start = text.indexOf(exact, start + 1)) hits.push(start);
    return hits;
  }

  function quoteMatch(anchor, index) {
    const { text } = index;
    const hits = index.hits?.(anchor) ?? occurrences(text, anchor.exact);
    if (!hits.length) return { reason: 'missing' };
    const length = anchor.exact.length;
    const options = hits.length === 1 ? hits : hits.filter(i => {
      if (index.hits) return text.endsWith(anchor.prefix, i) && text.startsWith(anchor.suffix, i + length);
      return text.slice(0, i).trimEnd().endsWith(anchor.prefix) &&
        text.slice(i + length).trimStart().startsWith(anchor.suffix);
    });
    if (options.length !== 1) return { reason: 'ambiguous' };
    return quoteAt(index, options[0], length);
  }

  function quoteAt({ map, nodes, layer, blocks }, offset, length) {
    const start = map[offset];
    const end = map[offset + length - 1];
    const from = nodes.find(item => item.start <= start && start < item.end);
    const to = nodes.find(item => item.start <= end && end < item.end);
    if (!(from && to)) return { reason: 'missing' };
    const range = document.createRange();
    range.setStart(from.node, start - from.start);
    range.setEnd(to.node, end - to.start + 1);
    // Include inline markup on the same line; a multiline quote still pins
    // to its first line, rather than a rectangle spanning unrelated text.
    function firstLine() {
      const rects = range.getClientRects();
      const first = rects[0];
      if (!first) return range.getBoundingClientRect();
      if (!blocks || rects.length === 1 || from.block !== to.block) return first;
      const center = (first.top + first.bottom) / 2;
      const line = [...rects].filter(box => box.top <= center && box.bottom >= center);
      const left = Math.min(...line.map(box => box.left));
      return new DOMRect(left, first.top, Math.max(...line.map(box => box.right)) - left, first.height);
    }
    const node = !blocks || from.node === to.node ? from.node.parentElement : range.commonAncestorContainer;
    const match = clippedMatch(node, layer, firstLine, true);
    return { ...match, offset };
  }

  // A marquee can span unrelated cells. Measure it against their smallest
  // enclosing box, not the viewport or the element under the initial click.
  function areaFrom(box, layer, host) {
    const root = layer ?? document.documentElement;
    const stack = document.elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    let node = stack.find(item => item !== host && root.contains(item)) ?? root;
    while (node !== root) {
      const r = node.getBoundingClientRect();
      if (r.left <= box.left && r.top <= box.top && r.right >= box.right && r.bottom >= box.bottom) break;
      node = node.parentElement;
    }
    const base = areaBase(node);
    return {
      kind: 'area', description: '框选区域', selector: pathTo(node, root),
      x: (box.left - base.left) / base.width, y: (box.top - base.top) / base.height,
      width: box.width / base.width, height: box.height / base.height
    };
  }

  function pathTo(node, root) {
    const path = [];
    for (let part = node; part !== root; part = part.parentElement) {
      const tag = CSS.escape(part.localName);
      const key = stable.slice(0, 4).find(name => part.getAttribute(name) &&
        root.querySelectorAll(tag + attribute(name, part.getAttribute(name))).length === 1);
      if (key) {
        path.unshift(tag + attribute(key, part.getAttribute(key)));
        break;
      }
      let index = 1;
      for (let prev = part.previousElementSibling; prev; prev = prev.previousElementSibling) {
        if (prev.localName === part.localName) index++;
      }
      path.unshift(tag + ':nth-of-type(' + index + ')');
      if (part.parentElement === root) path.unshift(':scope');
    }
    return path.join(' > ');
  }

  // Stick to the scrollable sheet rather than a field or a virtualized table row.
  function stickyPoint(x, y, host) {
    const point = { x: x + scrollX, y: y + scrollY, scroll: null };
    const root = document.documentElement;
    let node = document.elementsFromPoint(x, y).find(item => item !== host);
    for (; node && node !== root && node !== document.body; node = node.parentElement) {
      if (node.matches('input,textarea,select')) continue;
      const style = getComputedStyle(node);
      if ((node.scrollHeight > node.clientHeight && /auto|scroll/.test(style.overflowY)) ||
          (node.scrollWidth > node.clientWidth && /auto|scroll/.test(style.overflowX))) {
        const base = areaBase(node);
        point.scroll = { selector: pathTo(node, root), x: x - base.left, y: y - base.top };
        break;
      }
      if (style.position === 'fixed') break;
    }
    return point;
  }

  function areaBase(node) {
    // Document coordinates must not stretch when unrelated content is appended.
    if (node === document.documentElement || node === document.body) {
      return { left: -scrollX, top: -scrollY, width: 1, height: 1 };
    }
    const box = node.getBoundingClientRect();
    return { left: box.left - node.scrollLeft, top: box.top - node.scrollTop,
      width: box.width, height: box.height };
  }

  // Keep the full target for editing and navigation. Only its visible part can
  // carry a pin. A node clips its own text and regions, not its own border box.
  function clippedMatch(node, layer, fullRect, content) {
    const clips = [];
    for (let parent = node; parent && parent !== document.documentElement; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (parent !== node || content || parent === layer) {
        const x = parent === layer || style.overflowX !== 'visible';
        const y = parent === layer || style.overflowY !== 'visible';
        if (x || y) clips.push({ parent, x, y });
      }
      if (parent === layer || style.position === 'fixed') break;
    }
    function rect() {
      let { left, top, right, bottom } = fullRect();
      for (const { parent, x, y } of clips) {
        const box = parent.getBoundingClientRect();
        if (x) {
          left = Math.max(left, box.left);
          right = Math.min(right, box.right);
        }
        if (y) {
          top = Math.max(top, box.top);
          bottom = Math.min(bottom, box.bottom);
        }
        if (right <= left || bottom <= top) return null;
      }
      return new DOMRect(left, top, right - left, bottom - top);
    }
    return { node, rect, fullRect, clips };
  }

  function areaMatch(anchor, layer) {
    const root = layer ?? document.documentElement;
    const nodes = anchor.selector ? [...root.querySelectorAll(anchor.selector)].filter(item => belongsTo(item, layer)) : [root];
    if (nodes.length !== 1) return { reason: nodes.length ? 'ambiguous' : 'missing' };
    const node = nodes[0];
    if (!visible(node)) return { reason: 'hidden' };
    const rect = () => {
      const base = areaBase(node);
      if (anchor.kind === 'point') return new DOMRect(base.left + anchor.x, base.top + anchor.y, 1, 1);
      return new DOMRect(base.left + anchor.x * base.width, base.top + anchor.y * base.height,
        anchor.width * base.width, anchor.height * base.height);
    };
    const match = clippedMatch(node, layer, rect, true);
    function reveal() {
      if (node !== document.documentElement && node !== document.body) {
        node.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      }
      for (const { parent } of match.clips) {
        const box = parent.getBoundingClientRect(), target = rect();
        parent.scrollBy({ behavior: 'instant',
          left: (target.left + target.right - box.left - box.right) / 2,
          top: (target.top + target.bottom - box.top - box.bottom) / 2 });
      }
      const target = rect();
      if (!layer && (target.top < 0 || target.bottom > innerHeight || target.left < 0 || target.right > innerWidth)) {
        window.scrollBy({ behavior: 'instant', top: (target.top + target.bottom - innerHeight) / 2,
          left: (target.left + target.right - innerWidth) / 2 });
      }
    }
    return { ...match, reveal };
  }

  globalThis.prototypeNotesAnchors = { label, identify, textIndex, quoteFrom, quoteMatch, quoteAt, elementMatch, visibleAt,
    areaFrom, areaMatch, stickyPoint, layerIdentity, modalBoundary, activeModal };
})();
