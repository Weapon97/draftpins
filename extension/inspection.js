// An inspection belongs to one document and one visible layer. Only opaque
// handles and rendered information cross the extension boundary, never nodes.
globalThis.prototypeNotesInspection = ({ anchors, activeModal, captureArea, getHost, getUI }) => {
  const controls = 'button,a,input:not([type=hidden],[type=password]),select,textarea,summary,label,' +
    '[role=button],[role=tab],[role=menuitem],[role=checkbox],[role=switch],[role=radio],[role=link],' +
    '[role=combobox],[role=option],[role=treeitem],[role=menuitemcheckbox],[role=menuitemradio],h1,h2,h3,th';
  const semantics = globalThis.prototypeNotesSemantics;
  const interaction = globalThis.prototypeNotesInteraction;
  const privateFields = 'input:not([type=button],[type=submit],[type=reset],[type=checkbox],[type=radio],[type=hidden]),' +
    'textarea,[contenteditable]:not([contenteditable=false]),iframe';
  const stale = '界面或控件已变化，请重新调用 inspect_page。';
  let current, restoreTimer, photo, pendingEntrance;
  // Document handles survive viewport invalidation, not a different review.
  const newSession = () => globalThis.prototypeNotesDocumentText.session(match =>
    Boolean(match.node && visibleBox(match.node, match.rect(), { x: 0, y: 0, width: innerWidth, height: innerHeight })));
  let documents = newSession();

  function restore() {
    photo = null;
    clearTimeout(restoreTimer);
    getUI()?.classList.remove('agent-capturing');
  }

  function reset() {
    restore();
    current = null;
  }

  document.addEventListener('visibilitychange', () => {
    pendingEntrance = null;
    // A temporary activation for a background comment must not consume the
    // other targets in the same inspection. Still recheck layout at both ends.
    if (!photo?.background) reset();
  });
  window.addEventListener('scroll', ({ target }) => {
    if (!current) return;
    // A background tab can deliver the scroll event after the next scan has
    // already observed the new position. Only invalidate an older view.
    if (target === document && current.data.scrollX === scrollX && current.data.scrollY === scrollY) return;
    const saved = current.data.scrolls[current.scrollNodes.indexOf(target)];
    if (saved && saved.scrollLeft === target.scrollLeft && saved.scrollTop === target.scrollTop) return;
    reset();
  }, { capture: true, passive: true });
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

  // Run on DOM changes, not on a read. A slow MCP client may inspect the
  // result long after the click, and a dialog may appear asynchronously.
  function afterMutation() {
    if (!pendingEntrance) return;
    if (!document.hidden || performance.now() >= pendingEntrance.until) {
      pendingEntrance = null;
      return;
    }
    const layer = activeModal();
    if (!layer || layer === pendingEntrance.previous) return;
    pendingEntrance = null;
    interaction.finishEntrance(layer);
  }

  function scan(filter) {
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
    const targets = [], nodes = [], scrollNodes = [];
    const visited = new Set();
    data.scrolls = [];
    function scrollParents(node) {
      for (let part = node; part && part !== document.documentElement && !visited.has(part); part = part.parentElement) {
        visited.add(part);
        const maxX = part.scrollWidth - part.clientWidth;
        const maxY = part.scrollHeight - part.clientHeight;
        if (maxX > 0 || maxY > 0) {
          const style = getComputedStyle(part);
          if ((maxY > 0 && /auto|scroll/.test(style.overflowY)) || (maxX > 0 && /auto|scroll/.test(style.overflowX))) {
            const rect = clip(part.getBoundingClientRect(), bounds);
            if (rect) data.scrolls.push({ scrollId: scrollNodes.push(part), rect, maxX, maxY,
              scrollLeft: part.scrollLeft, scrollTop: part.scrollTop });
          }
        }
        if (part === layer) break;
      }
    }
    const range = document.createRange();
    const contextFor = semantics.reader(layer, text => {
      if (text.parentElement.closest(anchors.modalBoundary) !== layer) return false;
      range.selectNodeContents(text);
      return visibleBox(text.parentElement, range.getBoundingClientRect(), bounds);
    });
    const matchContext = semantics.reader(layer);
    for (const node of root.querySelectorAll(controls)) {
      if (node.closest(anchors.modalBoundary) !== layer || node.isContentEditable) continue;
      const rect = visibleBox(node, node.getBoundingClientRect(), bounds);
      if (!rect) continue;
      scrollParents(node);
      const context = contextFor(node);
      const anchor = anchors.identify(node, layer, context);
      // textContent can include hidden descendants or a textarea's initial value.
      const label = node.ariaLabel || [...node.labels ?? []].map(item => item.innerText).join(' ') ||
        node.placeholder || node.title || (node.matches('input,textarea,select')
          ? (node.matches('input[type=button],input[type=submit],input[type=reset]') ? node.value : '')
          : node.innerText ?? '') || context.field || '';
      const item = { label: label.slice(0, 180), type: anchor?.role || node.localName, rect, ...context, ...state(node) };
      if (node.localName === 'input') item.inputType = node.type;
      if (filter && (!item.label.toLowerCase().includes(filter.query.toLowerCase()) ||
          !semantics.matches({ ...item, dialog: data.dialog }, filter.where ?? {}))) continue;
      data.controls.push(item);
      if (filter?.action === 'wait_for_element') break;
      if (anchor && label && anchors.elementMatch(anchor, layer, matchContext).node === node) {
        anchor.description = item.label;
        targets.push({ node, anchor: { ...anchor, layer: identity }, index: data.controls.length - 1 });
      }
      if (data.controls.length >= 200) { data.truncated = true; break; }
    }

    if (filter?.action === 'wait_for_element') return { data };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let remaining = 24000;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!node.data.trim() || parent.closest(anchors.modalBoundary) !== layer ||
          parent.closest('script,style,noscript,select,textarea,[contenteditable]')) continue;
      range.selectNodeContents(node);
      const rect = visibleBox(parent, range.getBoundingClientRect(), bounds);
      if (!rect) continue;
      scrollParents(parent);
      const text = node.data.replace(/\s+/g, ' ').trim().slice(0, Math.min(4000, remaining));
      nodes.push(node);
      data.texts.push({ textId: nodes.length, text, rect });
      remaining -= text.length;
      if (!remaining || nodes.length >= 500) { data.truncated = true; break; }
    }
    return { layer, identity, masks, data, nodes, targets, scrollNodes, filter,
      signature: JSON.stringify([data, identity, masks]) };
  }

  function verify(id, version) {
    if (!current || current.viewId !== id || current.version !== version) throw new Error(stale);
    const fresh = scan(current.filter);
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
    return { anchor, rect: match.rect };
  }

  function areaAnchor(view, { x, y, width, height }) {
    const bounds = view.data.bounds;
    if (![x, y, width, height].every(Number.isFinite) || width < 8 || height < 8 ||
        x < bounds.x || y < bounds.y || x + width > bounds.x + bounds.width || y + height > bounds.y + bounds.height) {
      throw new Error('选区必须在当前视图的 bounds 内，宽高至少 8 个 CSS 像素。');
    }
    const anchor = anchors.areaFrom(new DOMRect(x, y, width, height), view.layer, getHost());
    const match = anchors.areaMatch(anchor, view.layer);
    if (!match.rect?.()) throw new Error(stale);
    return { anchor, rect: match.rect };
  }

  function commentTarget(view, anchor, rect) {
    photo = { rect, background: document.hidden };
    restoreTimer = setTimeout(reset, 4000);
    return { version: view.version, anchor: { ...anchor, layer: view.identity }, viewId: view.viewId };
  }

  async function hideForCapture() {
    getUI().classList.add('agent-capturing');
    // Switching away between frames must not stall the worker's request queue.
    await new Promise(resolve => {
      document.addEventListener('visibilitychange', resolve, { once: true });
      requestAnimationFrame(() => requestAnimationFrame(() => {
        document.removeEventListener('visibilitychange', resolve);
        resolve();
      }));
    });
  }

  async function handle(message, version) {
    const { action, viewId, targetId } = message;
    if (action === 'finish-photo') {
      if (photo && current?.viewId === viewId) restore();
      return { version };
    }
    if (action === 'finish') restore();
    if (!version) throw new Error('请等页面版本读取完成。');
    if (['find_text', 'list_sections', 'read_section'].includes(action)) {
      return { version, ...documents.handle(message, activeModal(), version) };
    }
    if (action === 'check-text' || (action === 'create_text_comment' && message.matchId)) {
      if (message.version !== version) throw new Error('版本已变化，请重新调用 find_text。');
      const { anchor, match, inViewport } = documents.handle(message, activeModal(), version);
      if (action === 'check-text') return { version };
      if (document.hidden || !message.foreground) return { version, anchor, screenshotError: '后台标签页，未切换前台截图。' };
      if (!inViewport) return { version, anchor, screenshotError: '原文不在当前可见区域，未滚动页面截图。' };
      if (visualViewport?.scale !== 1) return { version, anchor, screenshotError: '缩放状态下无法准确截图。' };
      reset();
      current = { ...scan(), version, viewId: crypto.randomUUID(), handles: new Map() };
      return commentTarget(current, anchor, match.rect);
    }
    if (action === 'wait_for_element') {
      return interaction.waitFor(() => scan(message).data.controls.length > 0, message.timeoutMs);
    }
    if (action === 'scroll_page') {
      const view = verify(viewId, version);
      if (message.version !== version) throw new Error(stale);
      reset();
      return { version, ...interaction.scroll(view, message) };
    }
    if (action === 'finish') {
      verify(viewId, version);
      return { version };
    }
    if (action === 'prepare-photo' || action === 'check-photo') {
      if (!photo || document.hidden || current?.viewId !== viewId) throw new Error(stale);
      if (action === 'prepare-photo') await hideForCapture();
      const view = verify(viewId, version);
      const area = captureArea(photo.rect(), view.layer?.getBoundingClientRect());
      if (!area) throw new Error(stale);
      if (action === 'prepare-photo') {
        photo.area = area;
        return { area, masks: view.masks };
      }
      if (Object.keys(area).some(key => area[key] !== photo.area[key])) throw new Error(stale);
      return { version };
    }
    if (action === 'create_text_comment' || action === 'create_area_comment') {
      const view = verify(viewId, version);
      const { anchor, rect } = action === 'create_text_comment' ? textAnchor(view, message) : areaAnchor(view, message);
      return commentTarget(view, anchor, rect);
    }
    if (['create_comment', 'click_element', 'hover_element'].includes(action)) {
      const target = current?.handles.get(targetId);
      if (!target || current.version !== version || message.version !== version || current.layer !== activeModal() ||
          anchors.elementMatch(target.anchor, current.layer).node !== target.node) throw new Error(stale);
      verify(current.viewId, version);
      if (action !== 'create_comment') {
        const { layer, data } = current;
        reset();
        interaction.activate(action, target.node, data.controls[target.index]);
        pendingEntrance = document.hidden && { previous: layer, until: performance.now() + 8000 };
        return { version, dispatched: true };
      }
      current.handles.delete(targetId);
      return commentTarget(current, target.anchor, () => target.node.getBoundingClientRect());
    }
    reset();
    const view = scan(action === 'find_element' ? message : null);
    const handles = new Map();
    current = { ...view, version, viewId: crypto.randomUUID(), handles };
    for (const target of view.targets) {
      const id = crypto.randomUUID();
      handles.set(id, target);
      view.data.controls[target.index].targetId = id;
    }
    if (action === 'list_targets' || action === 'find_element') {
      const offset = message.offset ?? 0;
      const matches = action === 'find_element' ? view.data.controls : view.data.controls.filter(item => item.targetId &&
        item.label.toLowerCase().includes((message.query ?? '').toLowerCase()));
      return { version, dialog: view.data.dialog, items: matches.slice(offset, offset + 30), truncated: view.data.truncated,
        nextOffset: matches.length > offset + 30 ? offset + 30 : null };
    }
    const result = { version, viewId: current.viewId, ...view.data };
    // Background tabs still have layout, but animation frames may be suspended.
    if (message.includeScreenshot && !document.hidden) {
      // A worker restart or background tab must not strand a hidden toolbar.
      restoreTimer = setTimeout(reset, 4000);
      await hideForCapture();
      if (current?.viewId !== result.viewId) throw new Error(stale);
      result.masks = view.masks;
    }
    return result;
  }
  return { resetPage() { reset(); pendingEntrance = null; documents = newSession(); }, handle, afterMutation };
};
