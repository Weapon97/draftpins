(() => {
  if (globalThis.prototypeNotesStarted) return;
  globalThis.prototypeNotesStarted = true;

  const anchors = globalThis.prototypeNotesAnchors;
  const diff = globalThis.prototypeNotesDiff;
  const pageAddress = (hashRoute = true) => {
    const [base, fragment] = location.href.split('#', 2);
    return hashRoute && /^!?\//.test(fragment ?? '') ? `${base}#${fragment}` : base;
  };
  const documentUrl = performance.getEntriesByType('navigation')[0]?.name ?? location.href;
  let url = pageAddress(), generation = 0;
  const time = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  });
  const kindName = { create: '写下批注', add: '补充', correct: '更正', verify: '核对', move: '更换位置' };
  const reasonText = {
    ambiguous: '找到多个相似位置，请重新选一个',
    missing: '当前页面没找到原位置',
    hidden: '原位置暂未显示，打开对应界面后再试'
  };
  const versionLabel = n => n ? `V${n}` : '未记录';
  const clock = iso => time.format(new Date(iso));
  const origin = thread => thread.records[0];
  const placement = thread => thread.records.findLast(record => record.anchor);
  const latest = thread => thread.records.findLast(record => record.body);
  const svgNS = 'http://www.w3.org/2000/svg';
  const pinCorner = 6, pinTipHalfWidth = 2.5, pinTipDepth = 4;

  let page, sourceUrl, pinColors, version, transition, issue = '', refreshing;
  let host, shadow, drawer, pins, outline, banner, launcher, picker, composer, content, status;
  let writeButton, listButton, returnButton, pickHint, pickCancel;
  let open = false, view = 'threads', threadId, pick, compose, historyView;
  let timelineOpen = false, revealing = false;
  let matches = new Map(), pinsById = new Map(), rowStatus = new Map();
  const replyDrafts = new Map();
  let frame = 0, resolveNext = false, highlight;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(text, onClick, style = 'action') {
    const item = el('button', style, text);
    item.type = 'button';
    item.addEventListener('click', onClick);
    return item;
  }

  function toolbarButton(text, path, onClick, primary = false) {
    const item = button(text, onClick, primary ? 'launcher-action primary' : 'launcher-action');
    const icon = document.createElementNS(svgNS, 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '1.8');
    icon.setAttribute('stroke-linejoin', 'round');
    icon.setAttribute('stroke-linecap', 'round');
    const glyph = document.createElementNS(svgNS, 'path');
    glyph.setAttribute('d', path);
    icon.append(glyph);
    item.prepend(icon);
    return item;
  }

  function setIssue(text) {
    issue = text;
    if (status) {
      status.hidden = !text;
      status.textContent = text;
    }
    if (compose) {
      const feedback = composer.querySelector('.compose-status');
      feedback.hidden = !text;
      feedback.textContent = text;
    }
  }

  async function send(type, data = {}) {
    const response = await chrome.runtime.sendMessage({ type, url: pageAddress(), pageId: page?.id, ...data });
    if (response.error) throw new Error(response.error);
    return response.data;
  }

  async function getSource() {
    if (document.contentType !== 'text/html') throw new Error('当前页面不是 HTML 文档。');
    const response = await fetch(sourceUrl, {
      credentials: 'same-origin', cache: 'no-cache', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { Accept: 'text/html' }
    });
    if (!response.ok || !/^text\/html\b/i.test(response.headers.get('content-type') ?? '')) {
      throw new Error(`未取得 HTML（HTTP ${response.status}）。`);
    }
    return new TextDecoder(document.characterSet).decode(await response.arrayBuffer());
  }

  function refresh() {
    if (refreshing) return refreshing;
    const active = generation;
    refreshing = readVersion(active);
    render();
    return refreshing;
  }

  async function readVersion(active) {
    try {
      const source = await getSource();
      if (active !== generation) return;
      const result = await send('observe', { source });
      if (active !== generation) return;
      ({ page, version, transition } = result);
      setIssue('');
    } catch {
      if (active === generation) setIssue('暂时无法读取页面版本。重试成功后就能写批注。');
    } finally {
      if (active === generation) {
        refreshing = undefined;
        render();
      }
    }
  }

  function resetPage() {
    generation++;
    page = sourceUrl = version = transition = refreshing = undefined;
    open = timelineOpen = revealing = false;
    view = 'threads';
    threadId = pick = compose = historyView = highlight = undefined;
    matches.clear();
    rowStatus.clear();
    pinsById.clear();
    replyDrafts.clear();
    setIssue('');
    if (!host) return;
    pins.replaceChildren();
    composer.replaceChildren();
    drawer.hidden = banner.hidden = outline.hidden = picker.hidden = launcher.hidden = composer.hidden = true;
  }

  function updateAddress() {
    const next = pageAddress(!page || Boolean(page.prototypeId));
    if (next === url) return false;
    url = next;
    resetPage();
    return true;
  }

  async function load(intent, keepOpenIn) {
    updateAddress();
    let active = generation;
    const resolved = await send('page', { documentUrl });
    if (active !== generation) return false;
    if (!resolved) {
      if (page) resetPage();
      return false;
    }
    const { sourceUrl: source, pinColors: colors, ...saved } = resolved;
    if (page && page.id !== saved.id) {
      resetPage();
      active = generation;
    }
    page = saved;
    sourceUrl = source;
    pinColors = colors;
    url = pageAddress(Boolean(saved.prototypeId));
    if (intent === 'view' && revealing) {
      returnToThread();
      return true;
    }
    if (intent === 'view' || (keepOpenIn && keepOpenIn === saved.prototypeId)) open = true;
    mount();
    render();
    if (!version && !issue) await refresh();
    if (active === generation && intent === 'write') writeComment();
    return active === generation;
  }

  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.type === 'workspace:removed' && message.url === pageAddress(false)) {
      resetPage();
      return;
    }
    if (message.url !== pageAddress()) return;
    if (message.type === 'workspace:labels' && page?.id === message.pageId) {
      page.title = message.title;
      page.projectName = message.projectName;
      const heading = drawer.querySelector('h1');
      if (heading) {
        heading.textContent = page.title;
        drawer.querySelector('.project').textContent = projectLabel();
      }
      return;
    }
    if (message.type !== 'workspace:open') return;
    load(message.intent).then(ok => respond({ ok }), error => respond({ error: error.message }));
    return true;
  });
  function loadCurrentPage(keepOpenIn) {
    load(undefined, keepOpenIn).catch(error => console.warn('DraftPins:', error.message));
  }
  navigation.addEventListener('currententrychange', () => {
    const keepOpenIn = open && !revealing ? page?.prototypeId : null;
    if (updateAddress()) loadCurrentPage(keepOpenIn);
  });
  loadCurrentPage();

  function placeHost() {
    const modal = [...document.querySelectorAll('dialog:modal')].at(-1);
    const parent = modal ?? document.documentElement;
    if (parent !== host.parentNode) parent.append(host);
    if (!host.matches(':popover-open')) host.showPopover();
  }

  function mount() {
    if (host) return;
    host = el('div');
    host.popover = 'manual';
    shadow = host.attachShadow({ mode: 'closed' });
    for (const type of ['click', 'pointerdown', 'pointerup', 'keydown', 'keyup', 'input', 'change', 'submit']) {
      shadow.addEventListener(type, event => event.stopPropagation());
    }
    const stylesheet = new CSSStyleSheet();
    stylesheet.replaceSync(globalThis.prototypeNotesStyle);
    shadow.adoptedStyleSheets = [stylesheet];
    const ui = el('div', 'ui');
    pins = el('div');
    drawer = el('aside', 'drawer');
    drawer.setAttribute('aria-label', 'DraftPins 批注面板');
    outline = el('div', 'focus-mark');
    banner = el('div', 'banner');
    banner.setAttribute('role', 'status');
    launcher = el('div', 'launcher');
    launcher.setAttribute('role', 'group');
    launcher.setAttribute('aria-label', 'DraftPins 批注工具栏');
    writeButton = toolbarButton('写批注', 'M12 3h1a8 8 0 0 1 0 16H8l-3 2v-9a9 9 0 0 1 7-9Z', writeComment, true);
    listButton = toolbarButton('本页批注', 'M9 6h11M9 12h11M9 18h11M4 6h.2M4 12h.2M4 18h.2', openPageComments);
    returnButton = toolbarButton('返回批注', 'M10 5l-7 7 7 7M3 12h17', returnToThread);
    picker = el('div', 'pick');
    pickHint = el('span');
    pickHint.setAttribute('role', 'status');
    pickCancel = button('取消', stopPick, 'launcher-action');
    picker.append(pickHint, pickCancel);
    launcher.append(writeButton, listButton, returnButton, picker);
    composer = el('section', 'composer');
    composer.setAttribute('aria-label', '新批注');
    status = el('div', 'status');
    status.setAttribute('role', 'alert');
    ui.append(pins, outline, drawer, banner, launcher, composer);
    shadow.append(ui);
    placeHost();
    const observer = new MutationObserver(() => schedule(true));
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true });
    window.addEventListener('scroll', () => schedule(), { passive: true, capture: true });
    window.addEventListener('resize', () => schedule(true));
    window.addEventListener('pointermove', onHover, true);
    window.addEventListener('pointerdown', onPickDown, true);
    window.addEventListener('pointerup', onPickUp, true);
    window.addEventListener('click', onPageClick, true);
    window.addEventListener('keydown', onKey, true);
  }

  function schedule(resolve = false) {
    if (!page) return;
    resolveNext ||= resolve;
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      const runResolve = resolveNext;
      resolveNext = false;
      if (!page) return;
      placeHost();
      if (runResolve) resolveAll();
      positionPins();
    });
  }

  function resolveAll() {
    const locations = page.threads.map(thread => [thread.id, placement(thread).anchor]);
    const index = locations.some(([, anchor]) => anchor.kind === 'quote') ? anchors.textIndex() : null;
    matches = new Map(locations.map(([id, anchor]) => [
      id, anchor.kind === 'quote' ? anchors.quoteMatch(anchor, index) : anchors.elementMatch(anchor)
    ]));
    for (const [id, node] of rowStatus) {
      const match = matches.get(id);
      const message = reasonText[match?.reason] ?? '';
      if (node.textContent !== message) node.textContent = message;
      node.hidden = !message;
    }
    if (locateButton) {
      locateButton.disabled = !matches.get(threadId)?.node;
    }
  }

  function overlaps(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }

  const pageControls = 'button,a[href],input,textarea,select,summary,[role="button"],[role="link"],[contenteditable="true"]';

  function coversPageContent(box, boxesByElement, range) {
    // Inspect the page underneath the proposed badge, not the badge itself.
    const { left, top, right, bottom } = box;
    const points = [
      [(left + right) / 2, (top + bottom) / 2],
      [left + 1, top + 1], [right - 1, top + 1],
      [left + 1, bottom - 1], [right - 1, bottom - 1]
    ];
    for (const [x, y] of points) {
      for (const element of document.elementsFromPoint(x, y)) {
        if (element === host) continue;
        if (!boxesByElement.has(element)) {
          const boxes = element.matches(pageControls) ? [...element.getClientRects()] : [];
          for (const node of element.childNodes) {
            if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
            range.selectNodeContents(node);
            boxes.push(...range.getClientRects());
          }
          boxesByElement.set(element, boxes);
        }
        if (boxesByElement.get(element).some(rect => overlaps(box, rect))) return true;
      }
    }
    return false;
  }

  function pinTip(box, target, direction) {
    const horizontal = direction === 'left' || direction === 'right';
    const inset = 0.5 + pinCorner + pinTipHalfWidth;
    const start = horizontal ? Math.max(box.top + inset, target.top) : Math.max(box.left + inset, target.left);
    const end = horizontal ? Math.min(box.bottom - inset, target.bottom) : Math.min(box.right - inset, target.right);
    if (end < start) return null;
    const center = (start + end) / 2;
    const offset = center - (horizontal ? box.top : box.left);
    // Reserve the tip's footprint as well as the numbered body.
    const reach = pinTipDepth + 1;
    const bounds = {
      left: { left: box.left - reach, right: box.left, top: center - reach, bottom: center + reach },
      right: { left: box.right, right: box.right + reach, top: center - reach, bottom: center + reach },
      up: { left: center - reach, right: center + reach, top: box.top - reach, bottom: box.top },
      down: { left: center - reach, right: center + reach, top: box.bottom, bottom: box.bottom + reach }
    }[direction];
    return { offset, direction, bounds };
  }

  function placePin(rect, width, height, occupied, boxesByElement, range) {
    const inset = 4;
    const maxLeft = innerWidth - width - inset, maxTop = innerHeight - height - inset;
    const alignLeft = Math.max(inset, Math.min(maxLeft, rect.left));
    const alignRight = Math.max(inset, Math.min(maxLeft, rect.right - width));
    const alignTop = Math.max(inset, Math.min(maxTop, rect.top));
    const alignBottom = Math.max(inset, Math.min(maxTop, rect.bottom - height));
    const alignMiddle = Math.max(inset, Math.min(maxTop, (rect.top + rect.bottom - height) / 2));
    const compact = rect.width <= 240 && rect.height <= 48;

    for (const gap of [6, 10]) {
      const left = rect.left - width - gap, right = rect.right + gap;
      const above = rect.top - height - gap, below = rect.bottom + gap;
      const positions = [
        ['right', left, alignTop], ['down', alignLeft, above], ['left', right, alignTop], ['up', alignLeft, below],
        ['right', left, alignBottom], ['down', alignRight, above], ['left', right, alignBottom], ['up', alignRight, below]
      ];
      if (compact) positions.unshift(['left', right, alignMiddle], ['right', left, alignMiddle]);
      for (const [direction, x, y] of positions) {
        if (x < inset || y < inset || x > maxLeft || y > maxTop) continue;
        const box = { left: x, top: y, right: x + width, bottom: y + height };
        const tip = pinTip(box, rect, direction);
        if (!tip || [box, tip.bounds].some(part =>
          occupied.some(other => overlaps(part, other)) || coversPageContent(part, boxesByElement, range))) continue;
        return { box, tip };
      }
    }
    return null;
  }

  function pinSilhouette(box, tip) {
    const left = 0.5, top = 0.5, right = box.right - box.left - 0.5, bottom = box.bottom - box.top - 0.5;
    const r = pinCorner, w = pinTipHalfWidth, d = pinTipDepth;
    const { direction, offset } = tip;
    // The tip replaces a segment of the outline, so no border sits across its base.
    return [
      `M ${left + r} ${top}`,
      direction === 'up' && `H ${offset - w} l ${w} ${-d} ${w} ${d}`,
      `H ${right - r} Q ${right} ${top} ${right} ${top + r}`,
      direction === 'right' && `V ${offset - w} l ${d} ${w} ${-d} ${w}`,
      `V ${bottom - r} Q ${right} ${bottom} ${right - r} ${bottom}`,
      direction === 'down' && `H ${offset + w} l ${-w} ${d} ${-w} ${-d}`,
      `H ${left + r} Q ${left} ${bottom} ${left} ${bottom - r}`,
      direction === 'left' && `V ${offset + w} l ${-d} ${-w} ${d} ${-w}`,
      `V ${top + r} Q ${left} ${top} ${left + r} ${top} Z`
    ].filter(Boolean).join(' ');
  }

  function positionPins() {
    const targets = [];
    for (const [id, pin] of pinsById) {
      const target = matches.get(id);
      const rect = target?.node?.isConnected ? target.rect() : null;
      pin.hidden = !rect || !rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight ||
        rect.right < 0 || rect.left > innerWidth || Boolean(pick || compose);
      if (!pin.hidden) targets.push({ pin, rect });
    }
    if (targets.length) {
      const occupied = [drawer, launcher, banner].filter(surface => !surface.hidden)
        .map(surface => surface.getBoundingClientRect());
      const boxesByElement = new Map();
      const range = document.createRange();
      const positions = targets.map(({ pin, rect }) => {
        const { width, height } = pin.getBoundingClientRect();
        const placement = placePin(rect, width, height, occupied, boxesByElement, range);
        if (placement) occupied.push(placement.box, placement.tip.bounds);
        return { pin, placement };
      });
      for (const { pin, placement } of positions) {
        pin.hidden = !placement;
        if (!placement) continue;
        const { box, tip } = placement;
        pin.style.left = `${box.left}px`;
        pin.style.top = `${box.top}px`;
        pin.querySelector('path').setAttribute('d', pinSilhouette(box, tip));
      }
    }
    if (compose) {
      positionComposer();
    } else if (!pick && highlight) {
      const match = matches.get(highlight);
      const thread = page.threads.find(item => item.id === highlight);
      drawOutline(match?.node?.isConnected ? match.rect() : null, thread?.pinColor);
    }
  }

  function markColor(id) {
    return pinColors.find(color => color.id === id) ?? pinColors[0];
  }

  function tint(node, id) {
    node.style.setProperty('--pin-color', markColor(id).value);
  }

  function drawOutline(rect, pinColor) {
    outline.hidden = !rect;
    if (!rect) return;
    tint(outline, pinColor);
    outline.style.left = `${rect.left - 2}px`;
    outline.style.top = `${rect.top - 2}px`;
    outline.style.width = `${rect.width + 4}px`;
    outline.style.height = `${rect.height + 4}px`;
  }

  function openThread(id) {
    if (revealing && id === threadId) {
      returnToThread();
      return;
    }
    revealing = false;
    view = 'thread';
    threadId = id;
    timelineOpen = false;
    open = true;
    highlight = id;
    render();
  }

  function writeComment() {
    if (pick || compose) return;
    if (version) startPick();
    else openPageComments();
  }

  function openPageComments() {
    open = true;
    view = 'threads';
    highlight = null;
    drawOutline(null);
    render();
    drawer.querySelector('.tabs [aria-pressed=true]')?.focus({ preventScroll: true });
  }

  function startPick(move = false) {
    if (!version) return;
    pick = { move };
    window.getSelection()?.removeAllRanges();
    pickHint.textContent = move
      ? '点一下新位置，或拖选一段文字' : '点一下要批注的位置，或拖选一段文字';
    highlight = null;
    drawOutline(null);
    render();
    pickCancel.focus({ preventScroll: true });
  }

  function stopPick() {
    pick = null;
    drawOutline(null);
    render();
    (open ? drawer.querySelector('.pick-entry') : writeButton)?.focus({ preventScroll: true });
  }

  function outside(event) {
    return !event.composedPath().includes(host);
  }

  function onHover(event) {
    if (!pick || pick.pointer || !outside(event) || !(event.target instanceof Element)) return;
    const anchor = anchors.identify(event.target);
    const target = anchor ? anchors.elementMatch(anchor) : null;
    drawOutline(target?.rect?.() ?? null);
  }

  function onPickDown(event) {
    if (!pick || !outside(event) || event.button !== 0 || !event.isPrimary) return;
    window.getSelection()?.removeAllRanges();
    pick.pointer = [event.clientX, event.clientY];
  }

  function onPickUp(event) {
    if (!pick?.pointer || !event.isPrimary) return;
    const [x, y] = pick.pointer;
    pick.pointer = null;
    pick.dragged = Math.hypot(event.clientX - x, event.clientY - y) > 5;
    if (!pick.dragged) return;
    // A drag across different elements may not produce a click.
    const active = pick;
    requestAnimationFrame(() => {
      if (pick === active && active.dragged) chooseQuote();
    });
  }

  function chooseQuote() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;
    const anchor = anchors.quoteFrom(selection);
    if (!anchor) {
      pickHint.textContent = '请选择一段不超过 4000 字的网页文字';
      return;
    }
    const range = selection.getRangeAt(0);
    selection.removeAllRanges();
    choose(anchor, () => range.getClientRects()[0] ?? range.getBoundingClientRect());
  }

  function onPageClick(event) {
    if (!outside(event)) return;
    if (!pick) {
      if (event.isTrusted && !drawer.hidden) closeDrawer();
      return;
    }
    if (!(event.target instanceof Element)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (pick.dragged) {
      pick.dragged = false;
      chooseQuote();
    } else {
      const anchor = anchors.identify(event.target);
      const target = anchor ? anchors.elementMatch(anchor) : null;
      choose(anchor, target?.rect ?? (() => event.target.getBoundingClientRect()));
    }
  }

  function onKey(event) {
    if (event.isComposing || !((event.key === 'Escape' && (pick || compose)) ||
      (event.key === 'Enter' && pick && !window.getSelection()?.isCollapsed))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === 'Enter') chooseQuote();
    else if (pick) stopPick();
    else cancelCompose();
  }

  function choose(anchor, rect) {
    if (!anchor) {
      pickHint.textContent = '这里无法添加批注，试试附近的按钮或文字';
      return;
    }
    const { move } = pick;
    pick = null;
    drawOutline(null);
    if (move) record('move', null, anchor);
    else {
      setIssue('');
      compose = { anchor, rect };
      renderComposer();
      render();
      positionComposer();
      composer.querySelector('textarea').focus({ preventScroll: true });
    }
  }

  async function record(kind, body, anchor, form) {
    const active = generation;
    const controls = form ? [...form.querySelectorAll('button,textarea,select')] : [];
    for (const control of controls) control.disabled = true;
    try {
      const result = await send('record', { kind, body, anchor, threadId, version });
      if (active !== generation) return;
      page = result.page;
      if (form && kind !== 'create') replyDrafts.delete(result.threadId);
      if (kind !== 'create' && !open) {
        setIssue('');
        render();
        return;
      }
      clearCompose();
      view = 'thread';
      threadId = result.threadId;
      timelineOpen = kind !== 'create';
      revealing = false;
      highlight = threadId;
      open = true;
      setIssue('');
      render();
    } catch (error) {
      if (active !== generation) return;
      setIssue(error.message);
      for (const control of controls) control.disabled = false;
      if (kind === 'move') render();
    }
  }

  function locate(id) {
    const match = matches.get(id);
    if (!match?.node?.isConnected) return;
    revealing = true;
    highlight = id;
    showSurfaces();
    returnButton.focus({ preventScroll: true });
    match.node.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center', inline: 'center' });
    schedule();
  }

  function returnToThread() {
    revealing = false;
    showSurfaces();
    locateButton?.focus({ preventScroll: true });
    schedule(true);
  }

  function closeDrawer() {
    open = false;
    highlight = null;
    drawOutline(null);
    render();
  }

  let locateButton;
  function projectLabel() {
    return page.prototypeName && page.prototypeName !== page.title
      ? `${page.projectName} / ${page.prototypeName}`
      : page.projectName;
  }

  function showSurfaces() {
    drawer.hidden = !open || Boolean(pick || compose || revealing);
    launcher.hidden = Boolean(compose || (open && !revealing && !pick));
    writeButton.hidden = listButton.hidden = Boolean(pick || revealing);
    returnButton.hidden = !revealing || Boolean(pick);
    writeButton.disabled = Boolean(refreshing);
    picker.hidden = !pick;
    composer.hidden = !compose;
  }

  function render() {
    if (!drawer) return;
    showSurfaces();
    banner.hidden = open || Boolean(pick || compose) || !transition?.from;
    if (!banner.hidden) {
      const notice = transition.kind === 'return'
        ? `页面回到 ${versionLabel(transition.to)}（此前为 ${versionLabel(transition.from)}）`
        : `页面已更新：${versionLabel(transition.from)} → ${versionLabel(transition.to)}`;
      banner.replaceChildren(
        el('strong', '', notice),
        button('查看变化', () => { open = true; openVersion(transition.to, 'diff', transition.from); }, 'action primary'),
        closeButton(() => { transition = null; render(); })
      );
    }
    renderPins();
    if (!drawer.hidden) {
      const heading = el('div', 'heading');
      const identity = el('div', 'identity');
      identity.append(el('h1', '', page.title));
      heading.append(identity, closeButton(() => {
        closeDrawer();
        listButton.focus({ preventScroll: true });
      }));
      const header = el('header', 'header');
      const meta = el('div', 'header-meta actions');
      meta.append(el('span', 'chip', version ? `当前 ${versionLabel(version)}` : '尚未读取版本'),
        el('span', 'project', projectLabel()));
      if (!version) {
        if (refreshing) meta.append(el('span', '', '正在读取页面…'));
        else meta.append(button('重试', refresh, 'link'));
      }
      identity.append(meta);
      header.append(heading);
      const tabs = el('nav', 'tabs');
      tabs.setAttribute('aria-label', '批注视图');
      for (const [name, text, active] of [
        ['threads', '批注', view === 'thread' || view === 'threads'],
        ['history', '版本历史', view === 'history' || view === 'version']
      ]) {
        const tab = button(text, () => {
          view = name; highlight = null; drawOutline(null); render();
        }, '');
        tab.setAttribute('aria-pressed', String(active));
        tabs.append(tab);
      }
      content = el('div', 'content');
      status.hidden = !issue;
      status.textContent = issue;
      locateButton = null;
      rowStatus = new Map();
      drawer.replaceChildren(header, tabs, content, status);
      if (view === 'threads') renderThreads();
      else if (view === 'thread') renderThread();
      else if (view === 'history') renderHistory();
      else if (view === 'version') renderVersion();
    } else {
      locateButton = null;
      rowStatus = new Map();
    }
    schedule(true);
  }

  function closeButton(onClick) {
    const close = button('×', onClick, 'close');
    close.setAttribute('aria-label', '关闭');
    return close;
  }

  function renderPins() {
    const next = new Map();
    const sorted = [...page.threads].sort((a, b) => a.number - b.number);
    for (const thread of sorted) {
      const pin = pinsById.get(thread.id) ?? button(String(thread.number), () => openThread(thread.id), 'pin');
      if (!pinsById.has(thread.id)) {
        pin.hidden = true;
        pin.setAttribute('aria-label', `批注 ${thread.number}`);
        const shape = document.createElementNS(svgNS, 'svg');
        shape.setAttribute('aria-hidden', 'true');
        shape.append(document.createElementNS(svgNS, 'path'));
        pin.prepend(shape);
        pins.append(pin);
      }
      tint(pin, thread.pinColor);
      pin.setAttribute('aria-current', String(open && view === 'thread' && thread.id === threadId));
      next.set(thread.id, pin);
    }
    for (const [id, pin] of pinsById) if (!next.has(id)) pin.remove();
    pinsById = next;
  }

  function renderThreads() {
    const tools = el('div', 'actions');
    const write = button('＋ 写批注', writeComment, 'action primary pick-entry');
    write.disabled = !version;
    tools.append(write);
    content.append(tools);
    if (!page.threads.length) {
      content.append(el('p', 'empty', '这页还没有批注。可以在按钮旁记一条规则，也可以给一段原文加说明。'));
      return;
    }
    const list = el('ul', 'list');
    for (const thread of [...page.threads].reverse()) {
      const created = origin(thread);
      const item = button('', () => openThread(thread.id), 'thread');
      const text = el('div');
      const position = el('div', 'meta uncertain');
      rowStatus.set(thread.id, position);
      text.append(
        el('strong', 'thread-target', placement(thread).anchor.description),
        el('p', 'note', created.body),
        el('div', 'meta', `写于 ${versionLabel(created.version)} · ${clock(created.at)}`),
        position
      );
      const badge = el('span', 'num', thread.number);
      badge.dataset.threadId = thread.id;
      tint(badge, thread.pinColor);
      item.append(badge, text);
      const row = el('li');
      row.append(item);
      list.append(row);
    }
    content.append(list);
  }

  function editor(onSave, replyTo) {
    const draft = replyDrafts.get(replyTo);
    const form = el('form', 'form');
    const body = el('textarea');
    body.placeholder = replyTo ? '写下要补充的内容…' : '例如：已结算订单不能退款。';
    body.value = draft?.body ?? '';
    body.required = true;
    body.maxLength = 10000;
    body.setAttribute('aria-label', replyTo ? '补充内容' : '批注内容');
    let type;
    if (replyTo) {
      type = el('select');
      type.setAttribute('aria-label', '记录类型');
      for (const name of ['add', 'correct', 'verify']) type.add(new Option(kindName[name], name));
      type.value = draft?.kind ?? 'add';
      form.append(type);
    }
    const actions = el('div', 'actions');
    const submit = button(type ? `保存${kindName[type.value]}` : '保存批注', () => {}, 'action primary');
    submit.type = 'submit';
    submit.disabled = body.disabled = !version;
    if (type) {
      type.disabled = !version;
      const remember = () => replyDrafts.set(replyTo, { body: body.value, kind: type.value });
      body.addEventListener('input', remember);
      type.addEventListener('change', () => {
        remember();
        submit.textContent = `保存${kindName[type.value]}`;
      });
    }
    actions.append(submit);
    if (!replyTo) actions.append(button('取消', cancelCompose));
    form.append(body, actions);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (body.value.trim()) onSave(type?.value ?? 'create', body.value, form);
      else body.focus();
    });
    return form;
  }

  function renderComposer() {
    const feedback = el('p', 'meta uncertain compose-status');
    feedback.setAttribute('role', 'alert');
    feedback.hidden = true;
    composer.replaceChildren(
      el('h2', '', '新批注'),
      el('div', 'quote compact', compose.anchor.description),
      el('p', 'meta', `当前 ${versionLabel(version)}`),
      editor((kind, body, form) => record(kind, body, compose.anchor, form)),
      feedback
    );
  }

  function positionComposer() {
    const rect = compose.rect();
    const gap = 10;
    const width = composer.offsetWidth, height = composer.offsetHeight;
    const left = Math.min(innerWidth - width - gap, Math.max(gap, rect.left));
    const below = rect.bottom + gap;
    const top = below + height <= innerHeight - gap ? below : rect.top - height - gap;
    composer.style.left = `${left}px`;
    composer.style.top = `${Math.max(gap, Math.min(innerHeight - height - gap, top))}px`;
    drawOutline(rect);
  }

  function clearCompose() {
    compose = null;
    composer.replaceChildren();
  }

  function cancelCompose() {
    if (composer.querySelector('textarea')?.disabled) return;
    clearCompose();
    setIssue('');
    stopPick();
  }

  function versionLink(at) {
    return button(versionLabel(at), () => openVersion(at, 'source'), 'link');
  }

  function selectSwatch(palette, id) {
    for (const swatch of palette.querySelectorAll('.pin-swatch')) {
      swatch.setAttribute('aria-pressed', String(swatch.dataset.color === id));
    }
  }

  async function updatePinColor(id, pinColor, palette, feedback) {
    if (palette.getAttribute('aria-busy') === 'true') return;
    const active = generation;
    palette.setAttribute('aria-busy', 'true');
    feedback.textContent = '';
    try {
      const saved = await send('set-pin-color', { threadId: id, pinColor });
      if (active !== generation) return;
      const thread = page.threads.find(item => item.id === id);
      thread.pinColor = saved;
      selectSwatch(palette, saved);
      tint(pinsById.get(id), saved);
      const selector = `[data-thread-id="${CSS.escape(id)}"]`;
      const visiblePalette = content.querySelector(`.pin-palette${selector}`);
      if (visiblePalette && visiblePalette !== palette) selectSwatch(visiblePalette, saved);
      const badge = content.querySelector(`.num${selector}`);
      if (badge) tint(badge, saved);
      schedule();
    } catch (error) {
      if (active === generation) feedback.textContent = `颜色未保存：${error.message}`;
    } finally {
      palette.removeAttribute('aria-busy');
    }
  }

  function renderPinPalette(thread) {
    const settings = el('div', 'pin-settings');
    const palette = el('div', 'pin-palette');
    palette.dataset.threadId = thread.id;
    palette.setAttribute('role', 'group');
    palette.setAttribute('aria-label', '标注颜色');
    const feedback = el('p', 'meta uncertain pin-feedback');
    feedback.setAttribute('role', 'status');
    for (const color of pinColors) {
      const swatch = button('', () => {
        if (swatch.getAttribute('aria-pressed') !== 'true') updatePinColor(thread.id, color.id, palette, feedback);
      }, 'pin-swatch');
      swatch.dataset.color = color.id;
      swatch.setAttribute('aria-label', color.label);
      swatch.title = color.label;
      tint(swatch, color.id);
      palette.append(swatch);
    }
    selectSwatch(palette, markColor(thread.pinColor).id);
    settings.append(el('span', 'meta', '标注颜色'), palette, feedback);
    return settings;
  }

  function renderThread() {
    const thread = page.threads.find(item => item.id === threadId);
    if (!thread) return;
    const created = origin(thread);
    const recent = latest(thread);
    const verified = thread.records.findLast(entry => entry.kind === 'verify');
    content.append(button('‹ 本页批注', () => {
      view = 'threads';
      highlight = null;
      drawOutline(null);
      render();
    }, 'link'));

    const current = placement(thread);
    const target = el('section', 'target-card');
    const identity = el('div', 'target-heading');
    const badge = el('span', 'num', thread.number);
    badge.dataset.threadId = thread.id;
    badge.setAttribute('aria-label', `批注 ${thread.number}`);
    tint(badge, thread.pinColor);
    const name = el('div', 'target-name');
    name.append(el('div', 'meta', '批注位置'), el('h2', '', current.anchor.description));
    identity.append(badge, name);
    const label = el('div', 'meta uncertain');
    rowStatus.set(thread.id, label);
    const actions = el('div', 'actions');
    locateButton = button('在页面上定位', () => locate(thread.id), 'action primary');
    locateButton.disabled = !matches.get(thread.id)?.node;
    const move = button('重新选位置', () => startPick(true), 'link pick-entry');
    move.disabled = !version;
    actions.append(locateButton, move);
    target.append(identity, label, actions);

    const notes = el('section', 'thread-notes');
    const createdLine = el('div', 'meta actions');
    createdLine.append(el('strong', '', '写于'), versionLink(created.version), el('time', '', clock(created.at)));
    notes.append(el('p', 'note original-note', created.body), createdLine);
    if (recent !== created) {
      const addition = el('div', 'note-update');
      const currentLine = el('div', 'meta actions');
      currentLine.append(el('strong', '', `最新${kindName[recent.kind]}`), versionLink(recent.version), el('time', '', clock(recent.at)));
      addition.append(currentLine, el('p', 'note', recent.body));
      notes.append(addition);
    }
    if (verified && verified !== recent) {
      notes.append(el('div', 'meta', `最近核对：${versionLabel(verified.version)} · ${clock(verified.at)}`));
    }
    content.append(target, notes, renderPinPalette(thread));

    const history = el('details');
    history.open = timelineOpen;
    history.append(el('summary', '', `这条批注的记录 · ${thread.records.length} 条`));
    history.addEventListener('toggle', () => { if (history.isConnected) timelineOpen = history.open; });
    const entries = el('ol', 'timeline');
    for (const item of thread.records) {
      const row = el('li');
      const meta = el('div', 'meta actions');
      meta.append(el('strong', '', kindName[item.kind]), versionLink(item.version), el('time', '', clock(item.at)));
      row.append(meta, el('p', 'note', item.body ?? item.anchor.description));
      if (item === created && current !== created) {
        row.append(el('p', 'meta', `原位置：${created.anchor.description}`));
      }
      entries.append(row);
    }
    history.append(entries);
    content.append(history, editor((kind, body, form) => record(kind, body, null, form), thread.id));
  }

  function renderHistory() {
    if (!page.versions.length) {
      content.append(el('p', 'empty', '首次读取页面后，会在这里保存 V1。'));
      return;
    }
    const list = el('ul', 'list');
    for (const item of [...page.versions].reverse()) {
      const row = el('li', 'version-row');
      const heading = el('div', 'line');
      heading.append(el('strong', '', versionLabel(item.number)), el('time', 'meta', `首次发现 · ${clock(item.firstSeenAt)}`));
      const actions = el('div', 'actions');
      actions.append(button('查看 HTML', () => openVersion(item.number, 'source'), 'link'));
      if (item.firstFrom) actions.append(button(`与 ${versionLabel(item.firstFrom)} 对比`, () => openVersion(item.number, 'diff'), 'link'));
      row.append(heading, actions);
      list.append(row);
    }
    content.append(list);
    const returns = page.visits.filter(item => item.kind === 'return').reverse();
    if (returns.length) {
      const back = el('details');
      back.open = true;
      back.append(el('summary', '', '恢复旧版的记录'));
      const rows = el('ol', 'timeline');
      for (const item of returns) {
        const row = el('li');
        row.append(el('time', 'meta', clock(item.at)),
          button(`${versionLabel(item.from)} → ${versionLabel(item.to)}`, () => openVersion(item.to, 'diff', item.from), 'link'));
        rows.append(row);
      }
      back.append(rows);
      content.append(back);
    }
  }

  async function openVersion(target, mode, compare) {
    const item = page.versions.find(entry => entry.number === target);
    const from = compare ?? item.firstFrom;
    if (view !== 'version') {
      versionReturn = { view, threadId, timelineOpen };
    }
    const selection = { item, mode, from };
    historyView = selection;
    view = 'version';
    render();
    try {
      selection.source = await send('snapshot', { version: target });
      if (historyView !== selection) return;
      if (mode === 'diff' && from) {
        selection.rows = diff(await send('snapshot', { version: from }), selection.source);
      }
    } catch (error) {
      selection.error = error.message;
    }
    if (historyView === selection && view === 'version') render();
  }

  let versionReturn;
  function renderVersion() {
    const { item, from, mode, rows, error, source } = historyView;
    content.append(button('‹ 返回', () => {
      ({ view, threadId, timelineOpen } = versionReturn);
      render();
    }, 'link'));
    content.append(el('h2', '', mode === 'diff' && from
      ? `${versionLabel(from)} → ${versionLabel(item.number)}` : `${versionLabel(item.number)} · HTML 快照`));
    content.append(el('time', 'meta', `首次发现 · ${clock(item.firstSeenAt)}`));
    const tools = el('div', 'actions');
    const switchMode = mode === 'source' ? 'diff' : 'source';
    if (from) tools.append(button(mode === 'source' ? '查看差异' : '查看完整 HTML', () => openVersion(item.number, switchMode, from), 'link'));
    content.append(tools);

    if (error) content.append(el('p', 'uncertain', error));
    else if (source === undefined || (mode === 'diff' && from && !rows)) content.append(el('p', 'meta', '正在读取本地快照…'));
    else {
      const code = el('pre', 'diff');
      code.tabIndex = 0;
      if (rows) {
        for (const [sign, line] of rows) {
          code.append(el('span', sign === '+' ? 'plus' : sign === '−' ? 'minus' : '', `${sign}  ${line}`));
        }
        if (!rows.length) code.textContent = '无可显示的行差异，请查看完整 HTML。';
      } else code.textContent = source;
      content.append(code);
    }

    const threads = page.threads.filter(thread => origin(thread).version === item.number);
    if (threads.length) {
      content.append(el('h3', '', '写在这个版本的批注'));
      for (const thread of threads) {
        const row = el('p');
        row.append(button(`#${thread.number} ${origin(thread).body.slice(0, 64)}`, () => openThread(thread.id), 'link'));
        content.append(row);
      }
    }
  }
})();
