// Compare saved HTML, never the transient state of a tab or a closed drawer.
(() => {
  const layers = 'dialog,[aria-modal="true"]:is([role="dialog"],[role="alertdialog"])';
  function snapshot(source) {
    const template = document.createElement('template');
    template.innerHTML = source;
    const root = template.content;
    for (const node of root.querySelectorAll('script,style,noscript,title')) node.remove();
    return root;
  }

  function scope(root, identity) {
    if (!identity) return root;
    if (identity.key === 'instance') return null;
    const matches = [...root.querySelectorAll(layers)].filter(layer => {
      const labelled = (layer.getAttribute('aria-labelledby') || '').split(/\s+/)
        .map(id => root.getElementById(id)?.textContent || '').join(' ').trim();
      const heading = [...layer.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]')]
        .find(node => node.closest(layers) === layer);
      const title = (labelled || layer.getAttribute('aria-label') || heading?.textContent || layer.title || '')
        .replace(/\s+/g, ' ').trim();
      return title === identity.title && (!identity.key || layer.getAttribute(identity.key) === identity.value);
    });
    return matches.length === 1 ? matches[0] : null;
  }

  function evidence(root, anchor) {
    if (anchor.kind === 'area') return null; // HTML snapshots have no layout coordinates.
    const area = scope(root, anchor.layer);
    if (!area) return null;
    const belongs = node => node.closest(layers) === (anchor.layer ? area : null);
    if (anchor.kind === 'quote') {
      const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
      const parts = [];
      for (let node; (node = walker.nextNode());) {
        if (node.parentElement && belongs(node.parentElement)) parts.push(node.data);
      }
      // Ignore markup and whitespace when deciding that earlier wording is gone.
      const text = parts.join('').replace(/\s/g, '');
      const exact = anchor.exact.replace(/\s/g, '');
      const i = text.indexOf(exact);
      return i < 0 ? '' : text.indexOf(exact, i + 1) < 0 ? anchor.exact : null;
    }
    let nodes = [...area.querySelectorAll(CSS.escape(anchor.tag))].filter(node =>
      belongs(node) && (!anchor.key || node.getAttribute(anchor.key) === anchor.value) &&
      node.getAttribute('role') === anchor.role && node.getAttribute('type') === anchor.type);
    if (anchor.scope) {
      const selector = '[' + CSS.escape(anchor.scope.key) + '=' + CSS.escape(anchor.scope.value) + ']';
      nodes = nodes.filter(node => node.parentElement?.closest(selector));
    }
    if (anchor.context) {
      const semantics = globalThis.prototypeNotesSemantics;
      const context = semantics.reader(anchor.layer ? area : null);
      nodes = nodes.filter(node => semantics.matches(context(node), anchor.context));
    }
    const labels = nodes.map(globalThis.prototypeNotesAnchors.label);
    const candidates = anchor.key ? labels : labels.filter(value => value === anchor.text);
    return candidates.length === 1 ? candidates[0] || anchor.value : candidates.length ? null : '';
  }

  globalThis.prototypeNotesReview = (before, after, threads, visit) => {
    const left = snapshot(before), right = snapshot(after), items = [];
    for (const thread of threads) {
      const placed = (thread.positions ?? thread.records).findLast(record => record.anchor && record.at <= visit.at);
      if (!placed) continue;
      const previous = evidence(left, placed.anchor), next = evidence(right, placed.anchor);
      if (!previous || next === null || previous === next) continue;
      const excerpt = text => text.length > 72 ? text.slice(0, 71) + '…' : text;
      const reason = next ? '文字变了：「' + excerpt(previous) + '」→「' + excerpt(next) + '」'
        : '新版 HTML 中没找到原来的' + (placed.anchor.kind === 'quote' ? '文字' : '位置') + '：「' + excerpt(previous) + '」';
      items.push({ id: thread.id, number: thread.number, reason });
    }
    return items;
  };
})();
