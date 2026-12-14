// The page and the drawer share one memo. Only its paper position and appearance
// are local to this page; dragging must never invalidate an open content edit.
globalThis.prototypeNotesStickies = function ({
  layer, el, button, iconButton, label, markdown, imageTile, readImage,
  onEdit, onDetails, onPlace, onToggle, schedule
}) {
  const anchors = globalThis.prototypeNotesAnchors;
  const papers = new Map();
  const resize = new ResizeObserver(() => schedule());
  const colors = { yellow: '柠檬黄', green: '薄荷绿', blue: '雾蓝', pink: '樱花粉' };
  let editor, top = 0;
  const margin = 10;
  const clamp = (value, high) => Math.max(margin, Math.min(value, high - margin));

  function scrollMatch(paper) {
    const { scroll } = paper.spot;
    if (!scroll) return null;
    if (paper.match?.node?.isConnected && paper.anchor === scroll) return paper.match;
    // A saved page can be redesigned. Keep the document point usable if its
    // former scroll container no longer exists.
    if (!CSS.supports('selector(' + scroll.selector + ')')) return null;
    paper.anchor = scroll;
    paper.match = anchors.areaMatch({ kind: 'point', ...scroll }, null);
    return paper.match.node ? paper.match : null;
  }

  function position() {
    if (layer.hidden || !layer.children.length) return;
    const width = Math.max(innerWidth, document.documentElement.scrollWidth);
    const height = Math.max(innerHeight, document.documentElement.scrollHeight);
    const rows = [...papers.values()].filter(paper => !paper.node.hidden);
    if (editor) rows.push(editor);
    const automatic = rows.filter(row => row.spot.x === undefined);
    let y = 68;
    const step = Math.max(0, (height - 68 - 260) / Math.max(1, automatic.length - 1));
    const places = rows.map(paper => {
      const { node, spot, moving } = paper;
      const w = node.offsetWidth, h = node.offsetHeight;
      if (paper === editor || moving) {
        return { node, left: clamp(spot.x - scrollX, innerWidth - w), top: clamp(spot.y - scrollY, innerHeight - h) };
      }
      const match = scrollMatch(paper);
      if (match) {
        const rect = match.rect();
        if (!rect) return { node, clipped: true };
        return { node, left: clamp(rect.left, innerWidth - w), top: rect.top };
      }
      const left = spot.x ?? width - w - 24;
      const start = spot.y ?? y;
      if (spot.y === undefined) y += Math.min(h + 14, step);
      return { node, left: clamp(left, width - w) - scrollX, top: clamp(start, height - h) - scrollY };
    });
    for (const place of places) {
      place.node.style.visibility = place.clipped ? 'hidden' : '';
      if (place.clipped) continue;
      place.node.style.left = place.left + 'px';
      place.node.style.top = place.top + 'px';
    }
  }

  const raise = paper => { paper.node.style.zIndex = ++top; };

  function change(paper, patch) {
    Object.assign(paper.spot, patch);
    if (paper === editor) return paper.update(patch);
    onPlace(paper.item, patch).catch(error => {
      paper.error.textContent = error.message;
    });
  }

  function handle(paper) {
    const grip = el('button', 'sticky-grip');
    grip.type = 'button';
    grip.title = '拖动便签，也可用方向键移动';
    grip.setAttribute('aria-label', '移动便签');
    let drag;
    function move(x, y) {
      const { node, spot } = paper;
      spot.x = scrollX + clamp(x, innerWidth - node.offsetWidth);
      spot.y = scrollY + clamp(y, innerHeight - node.offsetHeight);
      schedule();
    }
    function drop() {
      const { x, y } = paper.spot;
      change(paper, anchors.stickyPoint(x - scrollX, y - scrollY, layer.getRootNode().host));
    }
    grip.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      const rect = paper.node.getBoundingClientRect();
      drag = { id: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top, before: { x: paper.spot.x, y: paper.spot.y } };
      grip.setPointerCapture(event.pointerId);
    });
    grip.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      paper.moving = true;
      move(event.clientX - drag.dx, event.clientY - drag.dy);
    });
    grip.addEventListener('pointerup', event => {
      if (drag?.id !== event.pointerId) return;
      drag = null;
      if (paper.moving) {
        paper.moving = false;
        drop();
      }
    });
    grip.addEventListener('lostpointercapture', () => {
      if (!drag) return;
      Object.assign(paper.spot, drag.before);
      paper.moving = false;
      drag = null;
      schedule();
    });
    grip.addEventListener('keydown', event => {
      const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (!direction) return;
      event.preventDefault();
      const rect = paper.node.getBoundingClientRect();
      move(rect.left + direction[0] * 12, rect.top + direction[1] * 12);
      drop();
    });
    return grip;
  }

  function makePaper(item, spot) {
    const node = el('article', 'sticky');
    node.dataset.color = spot.color ?? 'yellow';
    node.setAttribute('aria-label', '便签 · ' + (label(item) || '新建'));
    const header = el('div', 'sticky-head');
    const error = el('div', 'sticky-error');
    error.setAttribute('role', 'alert');
    const paper = { item, spot, node, header, error };
    header.append(handle(paper));
    node.addEventListener('pointerdown', () => raise(paper));
    node.addEventListener('focusin', () => raise(paper));
    node.append(header, error);
    layer.append(node);
    resize.observe(node);
    return paper;
  }

  function create(item) {
    const paper = makePaper(item, { ...item.sticky });
    const { node, header, error } = paper;
    const { collapsed } = paper.spot;
    const fold = () => change(paper, { collapsed: !collapsed });
    if (collapsed) {
      node.classList.add('folded');
      header.append(button(label(item), fold, 'sticky-label'));
    } else {
      header.append(iconButton('编辑便签', 'M15 5l4 4M3 21l5-1L21 7l-4-4L4 16Z', () => {
        const rect = node.getBoundingClientRect();
        onEdit(item, { ...paper.spot, x: scrollX + rect.left, y: scrollY + rect.top });
      }), iconButton('在备忘录中查看', 'M4 4h16v16H4ZM14 4v16', () => onDetails(item)));
      const content = el('div', 'sticky-content');
      if (item.title) content.append(el('h2', '', item.title));
      if (item.body) content.append(markdown(item.body, body => {
        onToggle(item, body).catch(reason => { error.textContent = reason.message; });
      }));
      if (item.imageIds.length) {
        const images = el('div', 'message-images');
        item.imageIds.forEach((_, i) => images.append(imageTile(readImage(item, i), i)));
        content.append(images);
      }
      node.append(content);
    }
    header.append(iconButton(collapsed ? '展开便签' : '收起便签', collapsed ? 'M6 9l6 6 6-6' : 'M5 12h14', fold));
    return paper;
  }

  function remove(paper) {
    resize.unobserve(paper.node);
    paper.node.remove();
  }

  function sync(items) {
    const visible = items.filter(item => !item.sticky.hidden).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const ids = new Set(visible.map(item => item.memoId));
    for (const [id, paper] of papers) {
      if (!ids.has(id)) {
        remove(paper);
        papers.delete(id);
      }
    }
    for (const item of visible) {
      const previous = papers.get(item.memoId);
      if (previous && previous.item.revision === item.revision && previous.item.sticky.collapsed === item.sticky.collapsed) {
        if (!previous.moving) previous.spot = { ...item.sticky };
        previous.node.dataset.color = item.sticky.color;
        previous.item = item;
        continue;
      }
      if (previous) remove(previous);
      const paper = create(item);
      paper.node.hidden = editor?.item.memoId === item.memoId;
      if (previous) paper.node.style.zIndex = previous.node.style.zIndex;
      papers.set(item.memoId, paper);
    }
    schedule();
  }

  function reveal(id) {
    const paper = papers.get(id);
    if (!paper) return;
    const match = scrollMatch(paper);
    if (match && !match.rect()) match.reveal();
    position();
    const rect = paper.node.getBoundingClientRect();
    if (rect.top < 0 || rect.bottom > innerHeight - 74 || rect.left < 0 || rect.right > innerWidth) {
      window.scrollBy({ top: rect.top + (rect.height - innerHeight) / 2,
        left: rect.left + (rect.width - innerWidth) / 2, behavior: 'instant' });
    }
    raise(paper);
    paper.node.querySelector('.sticky-grip').focus({ preventScroll: true });
  }

  function close() {
    if (!editor) return;
    const paper = papers.get(editor.item.memoId);
    if (paper) paper.node.hidden = false;
    remove(editor);
    editor = null;
    schedule();
  }

  function compose(item, spot, form, notice, leave, update) {
    const original = papers.get(item.memoId);
    if (original) original.node.hidden = true;
    const paper = editor = makePaper(item, spot);
    paper.leave = leave;
    paper.update = update;
    const { node, header } = paper;
    node.classList.add('sticky-editor');
    node.setAttribute('aria-label', item.memoId ? '编辑便签' : '新建便签');
    for (const [color, name] of Object.entries(colors)) {
      const swatch = button('', () => {
        change(paper, { color });
        node.dataset.color = color;
        for (const option of header.querySelectorAll('.paper-color')) {
          option.setAttribute('aria-pressed', String(option === swatch));
        }
      }, 'paper-color');
      swatch.dataset.color = color;
      swatch.title = name;
      swatch.setAttribute('aria-label', name);
      swatch.setAttribute('aria-pressed', String(node.dataset.color === color));
      header.append(swatch);
    }
    header.append(iconButton('关闭便签编辑，保留草稿', 'M6 6l12 12M6 18L18 6', leave));
    node.append(notice, form);
    node.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !node.querySelector('.photo-viewer:modal')) {
        event.preventDefault();
        leave();
      }
    });
    raise(paper);
    position();
  }

  return {
    sync, position, reveal, compose, close, destroy: () => resize.disconnect(),
    visible(show) {
      if (!show) editor?.leave();
      layer.hidden = !show;
    }
  };
};
