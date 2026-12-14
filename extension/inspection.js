// An inspection belongs to one document and one visible layer. Only opaque
// handles and rendered information cross the extension boundary, never nodes.
globalThis.prototypeNotesInspection = ({ anchors, activeModal, getHost, getUI }) => {
  const controls = 'button,a,input:not([type=hidden],[type=password]),select,textarea,summary,label,' +
    '[role=button],[role=tab],[role=menuitem],[role=checkbox],[role=switch],[role=radio],[role=link],h1,h2,h3,th';
  const privateFields = 'input:not([type=button],[type=submit],[type=reset],[type=checkbox],[type=radio],[type=hidden]),' +
    'textarea,[contenteditable]:not([contenteditable=false]),iframe';
  const stale = '界面或控件已变化，请重新调用 inspect_page。';
  let current, restoreTimer;

  function restore() {
    clearTimeout(restoreTimer);
    getUI()?.classList.remove('agent-capturing');
  }

  function reset() {
    restore();
    current = null;
  }

  document.addEventListener('visibilitychange', reset);
  window.addEventListener('scroll', reset, { capture: true, passive: true });
  window.addEventListener('resize', reset);

  function clip(rect, bounds) {
    const x = Math.max(bounds.x, Math.floor(rect.left));
    const y = Math.max(bounds.y, Math.floor(rect.top));
    const width = Math.min(bounds.x + bounds.width, Math.ceil(rect.right)) - x;
    const height = Math.min(bounds.y + bounds.height, Math.ceil(rect.bottom)) - y;
    return width > 0 && height > 0 ? { x, y, width, height } : null;
  }

  function visibleBox(node, rect, bounds) {
    if (!rect) return null;
    const box = clip(rect, bounds);
    if (!box || node.closest('[inert],[aria-hidden=true],[hidden]') ||
        !node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return null;
    return anchors.visibleAt(node, box.x + box.width / 2, box.y + box.height / 2, getHost()) ? box : null;
  }

  function state(node) {
    const info = { disabled: node.matches(':disabled,[aria-disabled=true]') };
    for (const key of ['checked', 'selected', 'expanded', 'required', 'readOnly', 'pressed']) {
      const value = node.getAttribute('aria-' + key.toLowerCase());
      if (value !== null) info[key] = value === 'mixed' ? value : value === 'true';
      else if (key === 'checked' && node.matches('input[type=checkbox],input[type=radio]')) info.checked = node.checked;
      else if (key !== 'checked' && typeof node[key] === 'boolean') info[key] = node[key];
    }
    return info;
  }

  function scan() {
    if (visualViewport?.scale !== 1) throw new Error('请先在原型页退出双指缩放。');
    const layer = activeModal();
    const root = layer ?? document.body;
    const viewport = { width: innerWidth, height: innerHeight };
    const screen = { x: 0, y: 0, ...viewport };
    const bounds = layer ? clip(layer.getBoundingClientRect(), screen) : screen;
    if (!bounds) throw new Error(stale);
    const identity = anchors.layerIdentity(layer);
    const masks = [];
    for (const field of root.querySelectorAll(privateFields)) {
      const mask = clip(field.getBoundingClientRect(), bounds);
      if (mask) masks.push(mask);
    }
    const data = { viewport, bounds, scrollX, scrollY, dialog: identity?.title.slice(0, 180), controls: [], texts: [] };
    const targets = [], nodes = [];
    for (const node of root.querySelectorAll(controls)) {
      if (node.closest(anchors.modalBoundary) !== layer || node.isContentEditable) continue;
      const rect = visibleBox(node, node.getBoundingClientRect(), bounds);
      if (!rect) continue;
      const anchor = anchors.identify(node, layer);
      // textContent can include hidden descendants or a textarea's initial value.
      const label = node.ariaLabel || [...node.labels ?? []].map(item => item.innerText).join(' ') ||
        node.placeholder || node.title || (node.matches('input,textarea,select')
          ? (node.matches('input[type=button],input[type=submit],input[type=reset]') ? node.value : '')
          : node.innerText ?? '');
      const item = { label: label.slice(0, 180), type: anchor?.role || node.localName, rect, ...state(node) };
      if (node.localName === 'input') item.inputType = node.type;
      data.controls.push(item);
      if (anchor?.text && label && anchors.elementMatch(anchor, layer).node === node) {
        anchor.description = item.label;
        targets.push({ node, anchor: { ...anchor, layer: identity }, index: data.controls.length - 1 });
      }
      if (data.controls.length >= 200) { data.truncated = true; break; }
    }

    const range = document.createRange();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let remaining = 24000;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!node.data.trim() || parent.closest(anchors.modalBoundary) !== layer ||
          parent.closest('script,style,noscript,select,textarea,[contenteditable]')) continue;
      range.selectNodeContents(node);
      const rect = visibleBox(parent, range.getBoundingClientRect(), bounds);
      if (!rect) continue;
      const text = node.data.replace(/\s+/g, ' ').trim().slice(0, Math.min(4000, remaining));
      nodes.push(node);
      data.texts.push({ textId: nodes.length, text, rect });
      remaining -= text.length;
      if (!remaining || nodes.length >= 500) { data.truncated = true; break; }
    }
    return { layer, identity, masks, data, nodes, targets, signature: JSON.stringify([data, identity, masks]) };
  }

  function verify(id, version) {
    if (!current || current.viewId !== id || current.version !== version) throw new Error(stale);
    const fresh = scan();
    if (fresh.layer !== current.layer || fresh.signature !== current.signature) throw new Error(stale);
    return current;
  }

  function textAnchor(view, { textId, exact }) {
    const node = view.nodes[textId - 1];
    const text = view.data.texts[textId - 1]?.text;
    const phrase = exact.replace(/\s+/g, ' ').trim();
    if (!node || !phrase || !text.includes(phrase) || text.indexOf(phrase) !== text.lastIndexOf(phrase)) {
      throw new Error('请从该 textId 中选择一段只出现一次的原文。');
    }
    const index = anchors.textIndex(view.layer);
    const entry = index.nodes.find(item => item.node === node);
    if (!entry) throw new Error(stale);
    const first = index.map.findIndex(offset => offset >= entry.start && offset < entry.end);
    const start = first + text.indexOf(phrase);
    const anchor = { kind: 'quote', exact: phrase, description: phrase,
      prefix: index.text.slice(0, start).trimEnd().slice(-56),
      suffix: index.text.slice(start + phrase.length).trimStart().slice(0, 56) };
    const match = anchors.quoteMatch(anchor, index);
    if (first < 0 || !node.isConnected || match.node !== node.parentElement ||
        !visibleBox(match.node, match.rect(), view.data.bounds)) {
      throw new Error('这段文字无法唯一定位，请重新查看或改用框选。');
    }
    return anchor;
  }

  function areaAnchor(view, { x, y, width, height }) {
    const bounds = view.data.bounds;
    if (![x, y, width, height].every(Number.isFinite) || width < 8 || height < 8 ||
        x < bounds.x || y < bounds.y || x + width > bounds.x + bounds.width || y + height > bounds.y + bounds.height) {
      throw new Error('选区必须在当前视图的 bounds 内，宽高至少 8 个 CSS 像素。');
    }
    const anchor = anchors.areaFrom(new DOMRect(x, y, width, height), view.layer, getHost());
    if (!anchors.areaMatch(anchor, view.layer).rect?.()) throw new Error(stale);
    return anchor;
  }

  async function handle(message, version) {
    const { action, viewId, targetId } = message;
    if (action === 'finish') restore();
    if (!version) throw new Error('请等页面版本读取完成。');
    if (action === 'finish') {
      verify(viewId, version);
      return { version };
    }
    if (action === 'create_text_comment' || action === 'create_area_comment') {
      const view = verify(viewId, version);
      const anchor = action === 'create_text_comment' ? textAnchor(view, message) : areaAnchor(view, message);
      return { version, anchor: { ...anchor, layer: view.identity } };
    }
    if (action === 'create_comment') {
      const target = current?.handles.get(targetId);
      if (!target || current.version !== version || current.layer !== activeModal() ||
          anchors.elementMatch(target.anchor, current.layer).node !== target.node) throw new Error(stale);
      verify(current.viewId, version);
      current.handles.delete(targetId);
      return { version, anchor: target.anchor };
    }
    reset();
    const view = scan();
    const handles = new Map();
    current = { ...view, version, viewId: crypto.randomUUID(), handles };
    for (const target of view.targets) {
      const id = crypto.randomUUID();
      handles.set(id, target);
      view.data.controls[target.index].targetId = id;
    }
    if (action === 'list_targets') {
      const offset = message.offset ?? 0;
      const matches = view.data.controls.filter(item => item.targetId &&
        item.label.toLowerCase().includes((message.query ?? '').toLowerCase()));
      return { version, dialog: view.data.dialog, items: matches.slice(offset, offset + 30),
        nextOffset: matches.length > offset + 30 ? offset + 30 : null };
    }
    const result = { version, viewId: current.viewId, ...view.data };
    // Background tabs still have layout, but animation frames may be suspended.
    if (message.includeScreenshot && !document.hidden) {
      getUI().classList.add('agent-capturing');
      // A worker restart or background tab must not strand a hidden toolbar.
      restoreTimer = setTimeout(reset, 4000);
      await new Promise(resolve => {
        // Switching away between frames must not stall the worker's request queue.
        document.addEventListener('visibilitychange', resolve, { once: true });
        requestAnimationFrame(() => requestAnimationFrame(() => {
          document.removeEventListener('visibilitychange', resolve);
          resolve();
        }));
      });
      if (current?.viewId !== result.viewId) throw new Error(stale);
      result.masks = view.masks;
    }
    return result;
  }
  return { reset, handle };
};
