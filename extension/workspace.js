(() => {
  if (globalThis.prototypeNotesStarted) return;
  globalThis.prototypeNotesStarted = true;

  const { versionLabel, clock, shortTime, positions, origin, isMessage, excerpt, firstMessage, messagesOf, latest,
    placement, listLocation, solutionStatus, resultPath, quotedMessage, recordVersion, shareThread, downloadFile } = globalThis.prototypeNotesSharing;
  const { render: renderMessage, readable } = globalThis.prototypeNotesMarkdown;
  const anchors = globalThis.prototypeNotesAnchors;
  const diff = globalThis.prototypeNotesDiff;
  const { address: pageAddress, show: showEntry } = globalThis.prototypeNotesEntry;
  const documentUrl = performance.getEntriesByType('navigation')[0]?.name ?? location.href;
  let url = pageAddress(), generation = 0;
  const reasonText = {
    ambiguous: '找到多个相似位置，请重新选一个',
    missing: '当前页面没找到原位置',
    hidden: '原位置暂未显示，打开对应界面后再试'
  };
  function listTime(iso, today) {
    const date = new Date(iso);
    const day = date.toDateString() === today.toDateString() ? '今天'
      : date.toLocaleDateString('zh-CN', { year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
        month: 'numeric', day: 'numeric' });
    return `${day} ${shortTime.format(date)}`;
  }
  const linked = thread => thread.locations?.length > 1;
  const chainPath = 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.8 1.8M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.8-1.8';
  let linking, linkBar, linkHint, pickLink;
  const picture = 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM3 17l5-5 4 4 5-6 4 5M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0';
  const svgNS = 'http://www.w3.org/2000/svg';
  const pinCorner = 6, pinTipHalfWidth = 2.5, pinTipDepth = 4;
  const modalSelector = 'dialog:modal,[role="dialog"][aria-modal="true"],[role="alertdialog"][aria-modal="true"]';

  let page, sourceUrl, pinColors, version, transition, issue = '', refreshing;
  let host, shadow, drawer, pins, outline, banner, launcher, picker, composer, content, status, observer;
  let card, areaButton, marquee, drag;
  const areaPath = 'M9 3H5a2 2 0 0 0-2 2v4M15 3h4a2 2 0 0 1 2 2v4M21 15v4a2 2 0 0 1-2 2h-4M9 21H5a2 2 0 0 1-2-2v-4';
  const pencilPath = 'M15 5l4 4M4 16 16.5 3.5a2.83 2.83 0 0 1 4 4L8 20l-5 1z';
  let writeButton, listButton, listLabel, listCount, returnButton, pickHint, pickCancel;
  let markerControls, eyeButton, markerMenu, groups, groupPagesButton, chatButton;
  let memos, memoButton, memoCount, stickyButton, stickyLayer;
  let grip, previousButton, nextButton, reviewButton, movingToolbar, toolbarToggle;
  let toolbarCollapsed = false;
  let markersHidden = false;
  const eyePath = 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z';
  const eyeOffPath = 'M3 3l18 18M10 5.2c.65-.13 1.32-.2 2-.2 6.4 0 10 7 10 7a21 21 0 0 1-3 3.9M6.3 6.8A22 22 0 0 0 2 12s3.6 7 10 7c1.9 0 3.6-.6 5.1-1.4M9.9 9.9a3 3 0 0 0 4.2 4.2';
  let panel = false, view = 'threads', threadId, pick, compose, historyView;
  let timelineOpen = false, revealing = false;
  let modal = null, modalIdentity = null, listedThreads = '';
  let threadQuery = '', wideSearch = false, searchPreview, resultScroll = 0;
  let filterColor = '';
  let filterStatus = 'all';
  let matches = new Map(), pinsById = new Map(), rowStatus = new Map();
  let preview, previewPin, reviewVisit, backToReview = false;
  const reviews = new Map();
  const replyDrafts = new Map();
  const replyQuotes = new Map();
  const solutionDrafts = new Map();
  const inspection = globalThis.prototypeNotesInspection({
    anchors, activeModal, captureArea, getHost: () => host, getUI: () => shadow?.querySelector('.ui')
  });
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

  function iconFor(path) {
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
    return icon;
  }

  function iconButton(label, path, onClick) {
    const item = button('', onClick, 'icon-button');
    item.title = label;
    item.setAttribute('aria-label', label);
    item.append(iconFor(path));
    return item;
  }

  function chainIcon() {
    const icon = iconFor(chainPath);
    icon.classList.add('chain');
    return icon;
  }

  function toolbarButton(text, path, onClick, primary = false) {
    const item = button(text, onClick, primary ? 'launcher-action primary' : 'launcher-action');
    item.prepend(iconFor(path));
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

  class DisconnectedPage extends Error {
    constructor() {
      super('当前页面已和 DraftPins 断开，请刷新原型页后重试。');
    }
  }

  async function send(type, data = {}) {
    let response;
    try {
      response = await chrome.runtime.sendMessage({ type, url: pageAddress(), pageId: page?.id, groupId: page?.groupId, ...data });
    } catch (error) {
      if (!chrome.runtime?.id || error.message.includes('Extension context invalidated')) throw new DisconnectedPage();
      throw error;
    }
    if (response.error) throw new Error(response.error);
    return response.data;
  }

  // Some HTML pages (e.g. POST results) cannot be fetched a second time.
  // Keep using the same source type for later comparisons. Work in an inert
  // document so cloning the page doesn't run its custom elements.
  function renderedSource() {
    const copy = document.implementation.createHTMLDocument().importNode(document.documentElement, true);
    const position = [...document.querySelectorAll('[popover]')].indexOf(host);
    if (position >= 0) copy.querySelectorAll('[popover]')[position]?.remove();
    for (const node of copy.querySelectorAll('script,iframe,template')) node.remove();
    for (const field of copy.querySelectorAll('input')) field.removeAttribute('value');
    for (const field of copy.querySelectorAll('textarea,[contenteditable]')) field.textContent = '';
    return { source: copy.outerHTML, rendered: true };
  }

  async function getSource() {
    // Use only the open document for local files, never a second file request.
    if (location.protocol === 'file:' || page.renderedSource) return renderedSource();
    const first = !page.versions.length;
    try {
      return { source: await fetchSource() };
    } catch (error) {
      if (!first) throw error;
      return renderedSource();
    }
  }

  async function fetchSource() {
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
      const snapshot = await getSource();
      if (active !== generation) return;
      const result = await send('observe', snapshot);
      if (active !== generation) return;
      ({ page, version, transition } = result);
      // Resume interrupted comparisons; for older installations only backfill the latest transition.
      const last = page.visits.at(-1);
      for (const visit of page.visits) {
        if (!visit.from || (visit.review && !visit.pendingReviewIds) || (visit !== last && visit.review === undefined)) continue;
        await readReview(visit, visit.to === version ? snapshot.source : undefined, true);
        if (active !== generation) return;
      }
      setIssue('');
    } catch (error) {
      if (active === generation) setIssue(error instanceof DisconnectedPage ? error.message :
        '暂时无法读取页面版本。重试成功后就能写批注。');
    } finally {
      if (active === generation) {
        refreshing = undefined;
        render();
      }
    }
  }

  function resetPage(keepDrafts = false) {
    generation++;
    observer?.disconnect();
    memos?.destroy();
    memos = null;
    threadQuery = '';
    filterColor = '';
    filterStatus = 'all';
    wideSearch = false;
    searchPreview = null;
    resultScroll = 0;
    linking = null;
    page = sourceUrl = version = transition = refreshing = undefined;
    markersHidden = false;
    panel = false;
    timelineOpen = revealing = false;
    modal = modalIdentity = null;
    view = 'threads';
    threadId = pick = compose = historyView = highlight = undefined;
    matches.clear();
    rowStatus.clear();
    pinsById.clear();
    if (!keepDrafts) {
      replyDrafts.clear();
      replyQuotes.clear();
      solutionDrafts.clear();
    }
    inspection.resetPage();
    reviews.clear();
    reviewVisit = undefined;
    backToReview = false;
    movingToolbar = null;
    toolbarCollapsed = false;
    hidePreview();
    setIssue('');
    if (!host) return;
    globalThis.prototypeNotesEntry.closeChat();
    shadow.querySelector('.report-preview')?.close();
    if (markerMenu.matches(':popover-open')) markerMenu.hidePopover();
    launcher.querySelector('.jump-hint')?.remove();
    pins.replaceChildren();
    stickyLayer.replaceChildren();
    composer.replaceChildren();
    card.replaceChildren();
    card.hidden = marquee.hidden = true;
    drag = null;
    drawer.hidden = banner.hidden = outline.hidden = picker.hidden = launcher.hidden = composer.hidden = true;
    host.remove();
  }

  function updateAddress() {
    const next = pageAddress();
    if (next === url) return false;
    url = next;
    resetPage();
    return true;
  }

  async function load(intent) {
    updateAddress();
    let active = generation;
    const resolved = await send('page', { documentUrl, draft: intent === 'write' });
    if (active !== generation) return false;
    if (!resolved) {
      if (page) resetPage();
      return false;
    }
    const { sourceUrl: source, pinColors: colors, markerStyle, linking: pending, jump, ...saved } = resolved;
    if (page && (page.id !== saved.id || page.groupId !== saved.groupId)) {
      resetPage(page.id === saved.id);
      active = generation;
    }
    page = saved;
    toolbarCollapsed = saved.toolbarCollapsed === true;
    linking = pending;
    sourceUrl = source;
    pinColors = colors;
    url = pageAddress();
    if (host) {
      syncLayer();
      placeHost();
    }
    if (intent === 'view' && revealing) {
      returnToThread();
      return true;
    }
    mount();
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true });
    pins.dataset.markerStyle = markerStyle;
    if (!page.id) {
      // V1 belongs to the first saved note. Cancelling never enrolls the URL.
      version = 1;
      startPick();
      return true;
    }
    loadMemos(active);
    if (intent === 'toolbar') {
      if (toolbarCollapsed) saveToolbarCollapsed(false);
      pick = null;
      revealing = false;
      closeDrawer();
    } else {
      if (intent === 'view') {
        panel = true;
        if (view === 'card') view = 'thread';
      }
      render();
    }
    if (!issue && (!version || page.visits.some(visit => visit.pendingReviewIds?.length))) await refresh();
    if (active === generation && jump && !intent) jumpToLocation(jump);
    if (active === generation && intent === 'write') writeComment();
    return active === generation;
  }

  function loadMemos(active) {
    if (!memos) {
      memoCount.textContent = '';
      memos = globalThis.prototypeNotesMemos({
        el, button, iconButton, send, imageEditor, imageTile, clock, listTime, hasGroup: page.groupId !== 'personal',
        stickyLayer, schedule, startPlace, showDrawer: openMemos, inModal: () => Boolean(modal),
        showPage() {
          markersHidden = false;
          closeDrawer();
        },
        isCurrent: () => active === generation,
        onIndex(count) {
          memoCount.textContent = count ? ' ' + count : '';
          memoCount.hidden = !count;
          updateMarkerControls();
          placeToolbar();
          for (const slot of shadow.querySelectorAll('.memo-backlinks')) {
            memos.backlinks(slot, slot.dataset.thread, openMemos);
          }
        },
        async onJump(link) {
          if (link.pageId !== page.id) return send('visit-result', { targetId: link.pageId, threadId: link.threadId });
          if (modal && !inLayer(matches.get(link.threadId)?.node)) throw new Error('请先关闭弹窗，再查看这条批注。');
          jumpToLocation(link);
        }
      });
    }
    void memos.refresh();
  }

  function agentChanged(updated) {
    const thread = page.threads.find(item => item.id === updated.id);
    // Resetting to blue removes pinColor from the stored thread.
    if (thread) Object.assign(thread, { pinColor: undefined }, updated);
    else page.threads.push(updated);
    hidePreview();
    renderPins();
    if (threadId === updated.id) syncPinDetails(updated);
    schedule(true);
    if (!panel || pick || compose || shadow.querySelector('.edit-form')) return;
    if (threadId === updated.id && (view === 'card' || view === 'thread')) {
      // Leave the live reply editor, focus and selection intact.
      const list = shadow.querySelector('.conversation');
      const top = list?.scrollTop ?? 0;
      const next = conversation(updated);
      list?.replaceWith(next);
      next.scrollTop = top;
    } else if (view === 'threads' || view === 'version') render();
  }

  globalThis.prototypeNotesEntry.status = () => ({
    pageId: page?.id, groupId: page?.groupId, version, loading: Boolean(!page || refreshing), failed: Boolean(issue && !version)
  });
  globalThis.prototypeNotesEntry.workspaceRoot = () => host?.isConnected ? shadow : null;
  globalThis.prototypeNotesEntry.workspaceSelectionRoot = () =>
    host?.isConnected && !pick && !compose && !panel && !revealing && !linking ? shadow : null;
  globalThis.prototypeNotesEntry.writeSelection = range => {
    if (!pick || range.collapsed || !range.commonAncestorContainer.isConnected) return;
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    chooseQuote();
  };

  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    // Switching groups preserves unsent replies. Deleting their group must clear them even in another view.
    if (message.type === 'workspace:group-change') message.deletedThreadIds?.forEach(clearThreadDrafts);
    if (message.groupId && message.groupId !== page?.groupId) return;
    if (message.type === 'workspace:group-change') {
      if (!message.membersOnly || (panel && (view === 'group' || wideSearch))) void load();
      return;
    }
    if (message.type === 'workspace:marker-style') {
      if (page) setMarkers(markersHidden, message.markerStyle);
      return;
    }
    if (message.type === 'workspace:memos') {
      if (message.ownerId === (message.scope === 'page' ? page?.id : page?.groupId)) void memos?.refresh();
      return;
    }
    if (message.type === 'workspace:jump' && message.pageId === page?.id) {
      jumpToLocation(message);
      return;
    }
    if (message.type === 'workspace:agent-target') {
      if (page?.id === message.pageId && message.url === pageAddress()) {
        inspection.handle(message, refreshing ? null : version).then(respond, error => respond({ error: error.message }));
        return true;
      }
      return;
    }
    if (message.type === 'workspace:agent-change') {
      if (page?.id === message.pageId) agentChanged(message.thread);
      return;
    }
    if (message.type === 'workspace:reviews' && page?.id === message.pageId) {
      mergeReviews(message.visits);
      if (panel && view === 'review') render();
      else schedule(true);
      return;
    }
    if (['workspace:thread-deleted', 'workspace:thread-changed'].includes(message.type)) {
      const local = page?.id === message.pageId;
      if (!local && !(page && page.groupId !== 'personal' && wideSearch)) return;
      if (view === 'search-preview' && searchPreview.thread.id === message.threadId) view = 'threads';
      if (local && message.type === 'workspace:thread-deleted') forgetThread(message.threadId);
      else if (local) {
        const active = generation;
        send('page', { documentUrl }).then(saved => {
          if (generation !== active || saved?.id !== message.pageId || saved.groupId !== page.groupId) return;
          linking = saved.linking;
          const next = saved.threads.find(item => item.id === message.threadId);
          if (next && !page.threads.some(item => item.id === next.id)) {
            page.threads = saved.threads;
            render();
          } else updateConversation(message.threadId, next);
        }).catch(error => { if (generation === active) setIssue(error.message); });
      }
      else if (view === 'threads') render();
      return;
    }
    if (message.url !== pageAddress()) return;
    if (message.type === 'workspace:labels' && page?.id === message.pageId) void load(panel ? 'view' : undefined);
  });
  globalThis.prototypeNotesWorkspace = load;
  globalThis.prototypeNotesEntry.reset = () => resetPage(true);
  globalThis.prototypeNotesEntry.createGroupMenu = (quickTrigger, reload) => {
    const quick = globalThis.prototypeNotesGroups({ el, button, send, quickTrigger, getPage: () => null, reload });
    const observer = new ResizeObserver(quick.position);
    observer.observe(quick.menu);
    return quick.menu;
  };

  function activeModal() {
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

  function inLayer(node) {
    if (!modal) return true;
    if (!node || !modal.contains(node)) return false;
    const element = node instanceof Element ? node : node.parentElement;
    return !element?.closest('[inert],[aria-hidden="true"]');
  }

  function threadsHere() {
    return modal ? page.threads.filter(thread => {
      const match = matches.get(thread.id);
      return match?.layer === modal || inLayer(match?.node);
    }) : page.threads;
  }

  function layerListLabel() {
    return modal ? '这里的批注' : '本页批注';
  }

  function placeHost() {
    const parent = modal?.closest('dialog:modal') ?? document.documentElement;
    if (parent !== host.parentNode) parent.append(host);
    if (!host.matches(':popover-open')) host.showPopover();
  }

  function sameLayer(a, b) {
    return a === b || Boolean(a && b && a.title === b.title && a.key === b.key && a.value === b.value);
  }

  function syncLayer() {
    const next = activeModal();
    const identity = anchors.layerIdentity(next);
    if (next === modal && sameLayer(identity, modalIdentity)) return false;
    modal = next;
    modalIdentity = identity;
    threadQuery = '';
    filterColor = '';
    filterStatus = 'all';
    wideSearch = false;
    searchPreview = null;
    resultScroll = 0;
    panel = false;
    revealing = timelineOpen = false;
    view = 'threads';
    threadId = pick = highlight = historyView = undefined;
    clearCompose();
    drawOutline(null);
    placeHost();
    return true;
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
    card = el('section', 'thread-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', '批注对话');
    outline = el('div', 'focus-mark');
    outline.hidden = true;
    marquee = el('div', 'marquee');
    marquee.addEventListener('pointerdown', event => {
      if (!pick?.memo) return beginArea(event);
      event.preventDefault();
    });
    marquee.addEventListener('click', event => {
      if (!pick?.memo) return;
      const place = pick.memo;
      pick = null;
      markersHidden = false;
      closeDrawer();
      place(anchors.stickyPoint(event.clientX, event.clientY, host));
    });
    for (const corner of ['nw', 'ne', 'sw', 'se']) {
      const handle = el('span', 'handle ' + corner);
      handle.addEventListener('pointerdown', event => beginArea(event, corner));
      outline.append(handle);
    }
    banner = el('div', 'banner');
    banner.setAttribute('role', 'status');
    launcher = el('div', 'launcher');
    launcher.setAttribute('role', 'group');
    launcher.setAttribute('aria-label', 'DraftPins 批注工具栏');
    grip = button('', event => {
      if (event.detail === 0 || event.detail === 2) saveToolbarPosition(null);
    }, 'toolbar-grip');
    grip.title = '拖动工具栏，双击恢复居中';
    grip.setAttribute('aria-label', '移动工具栏');
    grip.addEventListener('pointerdown', startToolbarDrag);
    grip.addEventListener('pointermove', moveToolbar);
    grip.addEventListener('pointerup', finishToolbarDrag);
    grip.addEventListener('lostpointercapture', () => {
      movingToolbar = null;
      schedule();
    });
    grip.addEventListener('keydown', moveToolbarByKey);
    const bubblePath = 'M12 3h1a8 8 0 0 1 0 16H8l-3 2v-9a9 9 0 0 1 7-9Z';
    writeButton = toolbarButton('写批注', bubblePath, writeComment, true);
    const entry = globalThis.prototypeNotesEntry;
    chatButton = toolbarButton('问 Agent', entry.sparkPath, entry.toggleChat);
    chatButton.classList.add('chat-trigger');
    chatButton.setAttribute('aria-expanded', 'false');
    listButton = toolbarButton('', 'M9 6h11M9 12h11M9 18h11M4 6h.2M4 12h.2M4 18h.2', openPageComments);
    listLabel = el('span', '', layerListLabel());
    listCount = el('span', 'list-count');
    listButton.append(listLabel, listCount);
    memoButton = toolbarButton('备忘录', 'M5 3h14a2 2 0 0 1 2 2v10l-6 6H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM15 21v-6h6M8 8h8M8 12h4', openMemos);
    memoButton.setAttribute('aria-label', '备忘录');
    memoCount = el('span', 'memo-count');
    memoButton.append(memoCount);
    stickyButton = toolbarButton('贴便签', 'M5 3h14a2 2 0 0 1 2 2v10l-6 6H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM15 21v-6h6M7 10h8M11 6v8',
      () => startPlace(memos.newSticky));
    stickyButton.classList.add('sticky-button');
    stickyLayer = el('div', 'sticky-layer');
    previousButton = iconButton('上一条批注', 'M15 5l-7 7 7 7', () => stepThread(-1));
    nextButton = iconButton('下一条批注', 'M9 5l7 7-7 7', () => stepThread(1));
    reviewButton = button('', () => {
      transition = null;
      openReview();
    }, 'launcher-action pending-button');
    groups = globalThis.prototypeNotesGroups({
      el, button, iconFor, send, getPage: () => page, reload: () => load(), exportGroup, open: openGroupPages
    });
    groupPagesButton = toolbarButton('本组页面', 'M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18', openGroupPages);
    markerControls = createMarkerControls();
    toolbarToggle = iconButton('收起工具栏', 'M5 12h14', () => {
      saveToolbarCollapsed(!toolbarCollapsed);
      showSurfaces();
      schedule();
    });
    toolbarToggle.classList.add('toolbar-toggle');
    toolbarToggle.append(iconFor(bubblePath), iconFor('M6 15l6-6 6 6'));
    returnButton = toolbarButton('返回批注', 'M10 5l-7 7 7 7M3 12h17', returnToThread);
    picker = el('div', 'pick');
    pickHint = el('span');
    pickHint.setAttribute('role', 'status');
    pickCancel = button('取消', stopPick, 'launcher-action');
    areaButton = toolbarButton('框选区域', areaPath, () => {
      pick.area = !pick.area;
      drawOutline(null);
      updatePickHint();
      showSurfaces();
    });
    picker.append(pickHint, areaButton, pickCancel);
    linkBar = el('div', 'pick link-bar');
    linkHint = el('span');
    pickLink = button('选择位置', () => startPick(), 'launcher-action primary');
    linkBar.append(iconFor(chainPath), linkHint, pickLink, button('取消', cancelLink, 'launcher-action'));
    launcher.append(grip, groups.trigger, groups.menu, groupPagesButton, writeButton, previousButton, listButton,
      nextButton, stickyButton, memoButton, chatButton, reviewButton, markerControls, toolbarToggle, returnButton, picker, linkBar);
    composer = el('section', 'composer');
    composer.setAttribute('aria-label', '新批注');
    status = el('div', 'status');
    status.setAttribute('role', 'alert');
    preview = el('div', 'pin-preview');
    preview.id = 'pin-preview';
    preview.setAttribute('role', 'tooltip');
    preview.hidden = true;
    ui.append(outline, pins, preview, drawer, banner, marquee, launcher, composer, card, stickyLayer);
    const resize = new ResizeObserver(() => schedule());
    resize.observe(card);
    resize.observe(composer);
    resize.observe(launcher);
    resize.observe(markerMenu);
    resize.observe(groups.menu);
    shadow.append(ui);
    modal = activeModal();
    modalIdentity = anchors.layerIdentity(modal);
    placeHost();
    observer = new MutationObserver(() => {
      inspection.afterMutation();
      schedule(true);
    });
    window.addEventListener('scroll', () => schedule(), { passive: true, capture: true });
    window.addEventListener('resize', () => {
      drawer.querySelector('.detail-menu:popover-open')?.hidePopover();
      schedule(true);
    });
    window.addEventListener('pointermove', onHover, true);
    window.addEventListener('pointerdown', onPickDown, true);
    window.addEventListener('pointerup', onPickUp, true);
    window.addEventListener('pointercancel', event => {
      if (pick?.pointer?.id === event.pointerId) pick.pointer = null;
      cancelDrag();
    }, true);
    window.addEventListener('click', onPageClick, true);
    window.addEventListener('keydown', onKey, true);
  }

  function toolbarBounds() {
    return {
      x: Math.max(0, innerWidth - launcher.offsetWidth - 24),
      y: Math.max(0, innerHeight - launcher.offsetHeight - 24)
    };
  }

  function placeToolbar() {
    if (launcher.hidden) return;
    const point = movingToolbar?.position ?? page.toolbarPosition;
    launcher.classList.toggle('moved', Boolean(point));
    if (point) {
      const bounds = toolbarBounds();
      launcher.style.left = Math.round(12 + bounds.x * point.x) + 'px';
      launcher.style.top = Math.round(12 + bounds.y * point.y) + 'px';
    } else {
      launcher.style.removeProperty('left');
      launcher.style.removeProperty('top');
    }
    if (markerMenu.matches(':popover-open')) positionMarkerMenu();
    groups.position();
    globalThis.prototypeNotesEntry.placeChat();
  }

  function toolbarPoint(left, top) {
    const bounds = toolbarBounds();
    const fraction = (value, span) => span ? Math.max(0, Math.min(1, (value - 12) / span)) : 0.5;
    return { x: fraction(left, bounds.x), y: fraction(top, bounds.y) };
  }

  async function saveToolbarCollapsed(collapsed) {
    const active = generation;
    toolbarCollapsed = collapsed;
    try {
      await send('toolbar-collapsed', { collapsed });
    } catch (error) {
      if (active === generation) setIssue('工具栏状态未保存：' + error.message);
    }
  }

  async function saveToolbarPosition(position) {
    const active = generation;
    page.toolbarPosition = position;
    placeToolbar();
    schedule();
    try {
      await send('toolbar-position', { position });
    } catch (error) {
      if (active === generation) setIssue('工具栏位置未保存：' + error.message);
    }
  }

  function startToolbarDrag(event) {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    grip.setPointerCapture(event.pointerId);
    const rect = launcher.getBoundingClientRect();
    movingToolbar = { id: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function moveToolbar(event) {
    if (movingToolbar?.id !== event.pointerId) return;
    movingToolbar.position = toolbarPoint(event.clientX - movingToolbar.x, event.clientY - movingToolbar.y);
    schedule();
  }

  function finishToolbarDrag(event) {
    if (movingToolbar?.id !== event.pointerId) return;
    const { position } = movingToolbar;
    movingToolbar = null;
    if (position) saveToolbarPosition(position);
  }

  function moveToolbarByKey(event) {
    const delta = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[event.key];
    if (event.key === 'Home') {
      event.preventDefault();
      return saveToolbarPosition(null);
    }
    if (!delta) return;
    event.preventDefault();
    const rect = launcher.getBoundingClientRect();
    saveToolbarPosition(toolbarPoint(rect.left + delta[0], rect.top + delta[1]));
  }

  function schedule(resolve = false) {
    if (!page) return;
    resolveNext ||= resolve;
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      const runResolve = resolveNext;
      resolveNext = false;
      if (!page) return;
      const changedLayer = runResolve && syncLayer();
      placeHost();
      if (runResolve) resolveAll();
      if (changedLayer) render();
      placeToolbar();
      memos?.position();
      positionPins();
    });
  }

  function resolveAll() {
    const duplicate = modal && [...document.querySelectorAll(anchors.modalBoundary)].some(node =>
      node !== modal && sameLayer(modalIdentity, anchors.layerIdentity(node)));
    const indices = new Map(), documents = new Map();
    function find(anchor, layer) {
      if (anchor.kind === 'area') return anchors.areaMatch(anchor, layer);
      if (anchor.kind !== 'quote') return anchors.elementMatch(anchor, layer);
      if (anchor.documentContext) {
        if (!documents.has(layer)) documents.set(layer, globalThis.prototypeNotesDocumentText.index(layer));
        return anchors.quoteMatch(anchor, documents.get(layer));
      }
      if (!indices.has(layer)) indices.set(layer, anchors.textIndex(layer));
      return anchors.quoteMatch(anchor, indices.get(layer));
    }
    matches = new Map(page.threads.map(thread => {
      const anchor = placement(thread).anchor;
      if (anchor.layer) {
        if (!sameLayer(anchor.layer, modalIdentity)) return [thread.id, { reason: 'closed', title: anchor.layer.title }];
        if (duplicate) return [thread.id, { reason: 'ambiguous', layer: modal }];
        return [thread.id, { ...find(anchor, modal), layer: modal }];
      }
      // Missing layer = older record. Keep its document-wide matching contract.
      const match = find(anchor, anchor.layer);
      if (modal && anchor.layer === undefined && match.reason === 'ambiguous' && find(anchor, modal).node) {
        return [thread.id, { reason: 'confirmLayer', layer: modal }];
      }
      return [thread.id, match];
    }));
    const here = threadsHere();
    updateToolbar(here);
    if (modal && !drawer.hidden && view === 'threads' && listedThreads !== threadListKey(here)) {
      content.replaceChildren();
      rowStatus.clear();
      renderThreads();
    }
    for (const [id, { label, group, move }] of rowStatus) {
      const match = matches.get(id);
      const reason = match?.reason;
      const message = reason === 'closed' ? (match.title ? `打开「${match.title}」后可定位` : '请打开原来的弹窗')
        : reason === 'confirmLayer' ? '旧批注未记录弹窗，请确认位置'
        : (move ? listReasonText : reasonText)[reason] ?? '';
      if (label.textContent !== message) label.textContent = message;
      group.hidden = !message;
      if (move) {
        move.hidden = !['ambiguous', 'missing', 'confirmLayer'].includes(reason);
        label.classList.toggle('uncertain', !move.hidden);
      }
    }
    if (locateButton) {
      const node = matches.get(threadId)?.node;
      locateButton.disabled = !node || !inLayer(node);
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
      let front;
      for (const element of document.elementsFromPoint(x, y)) {
        if (element === host || (modal && !modal.contains(element))) continue;
        // Cells moving behind a frozen column must not displace its pins.
        front ??= element;
        if (!element.contains(front)) continue;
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

  function pinPlacement(box, target, direction, node, numbered) {
    const horizontal = direction === 'left' || direction === 'right';
    const inset = 0.5 + pinCorner + pinTipHalfWidth;
    const start = horizontal ? Math.max(box.top + inset, target.top) : Math.max(box.left + inset, target.left);
    const end = horizontal ? Math.min(box.bottom - inset, target.bottom) : Math.min(box.right - inset, target.right);
    if (end < start) return null;
    const center = (start + end) / 2;
    // A partially covered label can still take a pin on an exposed edge.
    const x = horizontal ? (direction === 'right' ? target.left + 0.5 : target.right - 0.5) : center;
    const y = horizontal ? center : (direction === 'down' ? target.top + 0.5 : target.bottom - 0.5);
    if (!anchors.visibleAt(node, x, y, host)) return null;
    if (!numbered) return { box, footprint: [box] };
    const offset = center - (horizontal ? box.top : box.left);
    // Reserve the tip's footprint as well as the numbered body.
    const reach = pinTipDepth + 1;
    const bounds = {
      left: { left: box.left - reach, right: box.left, top: center - reach, bottom: center + reach },
      right: { left: box.right, right: box.right + reach, top: center - reach, bottom: center + reach },
      up: { left: center - reach, right: center + reach, top: box.top - reach, bottom: box.top },
      down: { left: center - reach, right: center + reach, top: box.bottom, bottom: box.bottom + reach }
    }[direction];
    return { box, tip: { offset, direction }, footprint: [box, bounds] };
  }

  function placePin(node, rect, width, height, occupied, boxesByElement, range, layerBounds, area) {
    const inset = 4;
    const maxLeft = innerWidth - width - inset, maxTop = innerHeight - height - inset;
    const alignLeft = Math.max(inset, Math.min(maxLeft, rect.left));
    const alignRight = Math.max(inset, Math.min(maxLeft, rect.right - width));
    const alignTop = Math.max(inset, Math.min(maxTop, rect.top));
    const alignBottom = Math.max(inset, Math.min(maxTop, rect.bottom - height));
    const alignMiddle = Math.max(inset, Math.min(maxTop, (rect.top + rect.bottom - height) / 2));
    const compact = rect.width <= 240 && rect.height <= 48;
    const numbered = pins.dataset.markerStyle === 'numbers';

    for (const gap of numbered ? [6, 10] : [2, 6]) {
      const left = rect.left - width - gap, right = rect.right + gap;
      const above = rect.top - height - gap, below = rect.bottom + gap;
      const positions = [
        ['right', left, alignTop], ['down', alignLeft, above], ['left', right, alignTop], ['up', alignLeft, below],
        ['right', left, alignBottom], ['down', alignRight, above], ['left', right, alignBottom], ['up', alignRight, below]
      ];
      if (area) {
        const preferRight = innerWidth - rect.right >= rect.left;
        positions.unshift(['down', preferRight ? alignRight : alignLeft, above],
          preferRight ? ['left', right, alignTop] : ['right', left, alignTop]);
      } else if (compact) positions.unshift(['left', right, alignMiddle], ['right', left, alignMiddle]);
      for (const [direction, x, y] of positions) {
        if (x < inset || y < inset || x > maxLeft || y > maxTop) continue;
        const box = { left: x, top: y, right: x + width, bottom: y + height };
        const candidate = pinPlacement(box, rect, direction, node, numbered);
        if (!candidate || candidate.footprint.some(part =>
          (layerBounds && (part.left < layerBounds.left || part.right > layerBounds.right ||
            part.top < layerBounds.top || part.bottom > layerBounds.bottom)) ||
          occupied.some(other => overlaps(part, other)) || coversPageContent(part, boxesByElement, range))) continue;
        return candidate;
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

  function visibleTarget(match) {
    if (!match?.node?.isConnected || !inLayer(match.node)) return null;
    const box = match.rect();
    const rect = box && viewportRect(box);
    if (!rect) return null;
    const text = match.labelRect?.();
    let label;
    if (text?.width && text.height) {
      label = viewportRect(text, rect);
      if (!label) return null;
    }
    const edge = label ?? rect;
    if (!anchors.visibleAt(match.node, edge.left + edge.width / 2, edge.top + edge.height / 2, host)) return null;
    return { node: match.node, rect, label };
  }

  function positionPins() {
    const targets = [];
    for (const [id, pin] of pinsById) {
      const filtered = panel && view === 'threads'
        ? !matchesFilters(pin.thread) || (filterStatus === 'all' && Boolean(pin.thread.resolution))
        : Boolean(pin.thread.resolution);
      const target = !markersHidden && !filtered && !pick && !compose && visibleTarget(matches.get(id));
      pin.hidden = !target;
      if (target) targets.push({ pin, ...target });
    }
    if (targets.length) {
      const occupied = [drawer, launcher, banner].filter(surface => !surface.hidden)
        .map(surface => surface.getBoundingClientRect());
      const boxesByElement = new Map();
      const range = document.createRange();
      const layerBounds = modal?.getBoundingClientRect();
      const positions = targets.map(({ pin, node, rect, label }) => {
        const { width, height } = pin.getBoundingClientRect();
        const fit = edge => placePin(node, edge, width, height, occupied, boxesByElement, range, layerBounds, pin.classList.contains('area-pin'));
        const placement = (label && fit(label)) ?? fit(rect);
        if (placement) occupied.push(...placement.footprint);
        return { pin, placement };
      });
      for (const { pin, placement } of positions) {
        pin.hidden = !placement;
        if (!placement) continue;
        const { box, tip } = placement;
        pin.style.left = `${box.left}px`;
        pin.style.top = `${box.top}px`;
        if (tip) pin.querySelector('path').setAttribute('d', pinSilhouette(box, tip));
      }
    }
    if (previewPin) positionPreview();
    if (drag) return;
    if (compose) {
      positionComposer();
    } else if (!pick && highlight) {
      const thread = page.threads.find(item => item.id === highlight);
      const rect = visibleTarget(matches.get(highlight))?.rect;
      drawOutline(rect, thread?.pinColor);
      if (!card.hidden && rect) positionFloating(card, rect, pinsById.get(highlight));
    }
  }

  function markColor(id) {
    return pinColors.find(color => color.id === id) ?? pinColors[0];
  }

  function tint(node, id) {
    const color = markColor(id);
    node.style.setProperty('--pin-color', color.value);
    // Use the swatch hue for pale backgrounds, keeping the darker ink for numbers.
    node.style.setProperty('--pin-accent', color.fill ?? color.value);
    node.style.setProperty('--pin-tint', color.fill ? '24%' : '');
    node.style.setProperty('--pin-on-accent', color.fill ? 'var(--ink)' : 'white');
  }

  function colorButton(id, label, onClick) {
    const option = button(id ? '' : label, onClick, id ? 'pin-swatch' : 'all-colors');
    option.dataset.color = id;
    option.title = label;
    option.setAttribute('aria-label', label);
    if (id) {
      tint(option, id);
      option.append(iconFor('M4 12l5 6L20 6'));
    }
    return option;
  }

  function drawOutline(rect, pinColor, handles = false) {
    outline.classList.toggle('resizable', handles);
    outline.hidden = !rect;
    if (!rect) return;
    tint(outline, pinColor);
    outline.style.left = `${rect.left - 2}px`;
    outline.style.top = `${rect.top - 2}px`;
    outline.style.width = `${rect.width + 4}px`;
    outline.style.height = `${rect.height + 4}px`;
    if (handles) {
      outline.style.setProperty('--handle-left', Math.max(0, 8 - rect.left) + 'px');
      outline.style.setProperty('--handle-top', Math.max(0, 8 - rect.top) + 'px');
      outline.style.setProperty('--handle-right', Math.max(0, rect.right + 8 - innerWidth) + 'px');
      outline.style.setProperty('--handle-bottom', Math.max(0, rect.bottom + 8 - innerHeight) + 'px');
    }
  }

  function jumpToLocation(target) {
    if (target.pageId !== page.id) {
      launcher.querySelector('.jump-hint')?.remove();
      const hint = el('div', 'pick jump-hint');
      const dismiss = button('取消', async () => {
        await send('cancel-jump');
        hint.remove();
        placeToolbar();
      }, 'launcher-action');
      hint.append(el('span', '', '请从菜单进入「' + target.title + '」查看关联批注'), dismiss);
      launcher.prepend(hint);
      placeToolbar();
      return;
    }
    if (pick || compose || !page.threads.some(thread => thread.id === target.threadId)) return;
    syncLayer();
    resolveAll();
    const match = matches.get(target.threadId);
    if (match?.node && inLayer(match.node)) {
      revealMatch(match, 'instant');
      openThread(target.threadId, true);
    } else openThread(target.threadId);
  }

  function openThread(id, floating = false) {
    if (syncLayer()) render();
    const match = matches.get(id);
    if (modal && match?.layer !== modal && !inLayer(match?.node)) return;
    if (revealing && id === threadId) {
      returnToThread();
      return;
    }
    if (version && (!panel || id !== threadId)) setIssue('');
    revealing = false;
    backToReview = panel && view === 'review';
    card.classList.remove('expanded');
    view = floating ? 'card' : 'thread';
    threadId = id;
    timelineOpen = false;
    panel = true;
    highlight = id;
    render();
    (floating ? card : drawer).querySelector('.reply-form textarea')?.focus({ preventScroll: true });
  }

  function navigableThreads(threads) {
    return threads.filter(thread => {
      const match = matches.get(thread.id);
      return !thread.resolution && match?.node?.isConnected && inLayer(match.node);
    });
  }

  function stepThread(direction) {
    if (syncLayer()) return render();
    resolveAll();
    const threads = navigableThreads(threadsHere());
    if (!threads.length) return;
    const current = card.hidden ? -1 : threads.findIndex(thread => thread.id === threadId);
    const start = current < 0 && direction < 0 ? 0 : current;
    const index = (start + direction + threads.length) % threads.length;
    const target = threads[index];
    const match = matches.get(target.id);
    revealMatch(match, 'instant');
    openThread(target.id, true);
    (direction > 0 ? nextButton : previousButton).focus({ preventScroll: true });
  }

  function writeComment() {
    if (pick || compose) return;
    if (!card.hidden) closeDrawer();
    if (version) startPick();
    else openPageComments();
  }

  function openMemos() {
    panel = true;
    view = 'memos';
    highlight = null;
    drawOutline(null);
    render();
  }

  function appendMemos(parent, thread) {
    const slot = el('div', 'memo-backlinks');
    slot.dataset.thread = thread.id;
    memos.backlinks(slot, thread.id, openMemos);
    parent.append(slot);
  }

  function openGroupPages() {
    openList('group');
  }

  function openPageComments() {
    syncLayer();
    resolveAll();
    openList('threads');
  }

  function openList(name) {
    panel = true;
    view = name;
    highlight = null;
    drawOutline(null);
    render();
    drawer.querySelector('.tabs [aria-pressed=true]')?.focus({ preventScroll: true });
  }

  async function beginLink(thread) {
    const active = generation;
    try {
      const pending = await send('start-link', { threadId: thread.id });
      if (active !== generation) return;
      linking = pending;
      closeDrawer();
    } catch (error) { setIssue(error.message); }
  }

  async function cancelLink() {
    const active = generation;
    try {
      await send('cancel-link');
      if (active !== generation) return;
      linking = null;
      render();
    } catch (error) { linkHint.textContent = error.message; }
  }

  function startPlace(memo) {
    if (syncLayer()) render();
    if (modal) return;
    pick = { memo };
    highlight = null;
    drawOutline(null);
    pickHint.textContent = '在页面上点一下，贴便签';
    render();
    pickCancel.focus({ preventScroll: true });
  }

  function startPick(move = false) {
    if (!version) return;
    if (syncLayer() && move) {
      render();
      return;
    }
    pick = { move, link: !move && linking };
    window.getSelection()?.removeAllRanges();
    updatePickHint();
    highlight = null;
    drawOutline(null);
    render();
    pickCancel.focus({ preventScroll: true });
  }

  function stopPick() {
    pick = null;
    drawOutline(null);
    render();
    (panel ? drawer.querySelector('.pick-entry') : writeButton)?.focus({ preventScroll: true });
  }

  function updatePickHint() {
    pickHint.textContent = (pick.link ? '#' + pick.link.number + ' · ' : '') + (pick.area ? (modal ? '在弹窗内拖出一个框' : '拖动鼠标框选要批注的区域')
      : modal ? '点弹窗内的位置，或拖选文字'
      : pick.move ? '点一下新位置，或拖选一段文字' : '点一下要批注的位置，或拖选一段文字');
    areaButton.setAttribute('aria-pressed', String(Boolean(pick.area)));
  }

  function beginArea(event, corner) {
    if (event.button !== 0 || !event.isPrimary || composer.querySelector('button.close:disabled, textarea:disabled')) return;
    event.preventDefault();
    const layer = modal?.getBoundingClientRect();
    const { clientX, clientY } = event;
    if (!corner && layer && (clientX < layer.left || clientX > layer.right || clientY < layer.top || clientY > layer.bottom)) {
      pickHint.textContent = '只能在当前弹窗里框选';
      return;
    }
    const rect = compose && viewportRect(compose.rect());
    drag = { id: event.pointerId, layer, clientX, clientY,
      x: rect ? (corner.includes('w') ? rect.right : rect.left) : clientX,
      y: rect ? (corner.includes('n') ? rect.bottom : rect.top) : clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function dragBox(event) {
    const { layer, x, y } = drag;
    const right = Math.min(innerWidth, layer?.right ?? innerWidth);
    const bottom = Math.min(innerHeight, layer?.bottom ?? innerHeight);
    const endX = Math.max(0, layer?.left ?? 0, Math.min(right, event.clientX));
    const endY = Math.max(0, layer?.top ?? 0, Math.min(bottom, event.clientY));
    return new DOMRect(Math.min(x, endX), Math.min(y, endY), Math.abs(x - endX), Math.abs(y - endY));
  }

  function cancelDrag() {
    if (!drag) return;
    drag = null;
    if (compose) positionComposer();
    else drawOutline(null);
  }

  function finishArea(event) {
    if (compose && Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < 3) return cancelDrag();
    const box = dragBox(event);
    cancelDrag();
    if (syncLayer()) return render();
    if (box.width < 8 || box.height < 8) {
      if (pick) pickHint.textContent = '请拖出一个更大的框';
      return;
    }
    const anchor = anchors.areaFrom(box, modal, host);
    const target = anchors.areaMatch(anchor, modal);
    if (!target.fullRect) {
      if (pick) pickHint.textContent = '无法确定区域，请重新框选';
      else setIssue('无法调整到这里，请重新框选。');
      return;
    }
    if (!compose) return choose(anchor, target.fullRect);
    anchor.layer = modalIdentity;
    const converting = !compose.move && !compose.link && compose.anchor.kind !== 'area';
    Object.assign(compose, { anchor, rect: target.fullRect, captureRect: target.fullRect });
    if (converting) {
      // Keep the live form (including text, undo stack and screenshot preference).
      composer.classList.add('area-composer');
      composer.querySelector('h2').replaceWith(areaHeader());
      composer.querySelector('.quote').remove();
      composer.querySelector('.meta').remove();
    }
    if (compose.move) composer.querySelector('.primary').disabled = false;
    setIssue('');
    positionComposer();
  }

  function outside(event) {
    return !event.composedPath().includes(host);
  }

  function onHover(event) {
    if (drag?.id === event.pointerId) return drawOutline(dragBox(event), null, true);
    if (!pick || pick.area || pick.memo || pick.pointer || !outside(event) || !(event.target instanceof Element)) return;
    const anchor = inLayer(event.target) ? anchors.identify(event.target, modal) : null;
    const target = anchor ? anchors.elementMatch(anchor, modal) : null;
    drawOutline(target?.rect?.() ?? null);
  }

  const pickControls = pageControls + ',[role="combobox"],[role="textbox"],[role="searchbox"],[aria-haspopup]';

  function onPickDown(event) {
    const target = event.target;
    if (!pick || pick.area || pick.memo || !outside(event) || event.button !== 0 || !event.isPrimary || !(target instanceof Element)) return;
    // Pickers often open on pointerdown, mousedown or focus, before click.
    // Cancel the native press on controls, but keep native text selection elsewhere.
    if (target.closest(pickControls) || target.hasAttribute('tabindex')) event.preventDefault();
    event.stopImmediatePropagation();
    window.getSelection()?.removeAllRanges();
    pick.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, target };
  }

  function onPickUp(event) {
    if (drag?.id === event.pointerId) return finishArea(event);
    if (pick?.pointer?.id !== event.pointerId) return;
    event.stopImmediatePropagation();
    const { x, y, target } = pick.pointer;
    pick.pointer = null;
    pick.dragged = Math.hypot(event.clientX - x, event.clientY - y) > 5;
    // Disabled fields and drags across elements may never dispatch click.
    const disabled = !pick.dragged && target === event.target && target.matches(':disabled');
    if (!pick.dragged && !disabled) return;
    const active = pick;
    requestAnimationFrame(() => {
      if (pick !== active || active.pointer) return;
      if (active.dragged) chooseQuote();
      else if (disabled && target.isConnected && inLayer(target)) chooseElement(target);
    });
  }

  function chooseElement(clicked) {
    const anchor = anchors.identify(clicked, modal);
    const target = anchor ? anchors.elementMatch(anchor, modal) : null;
    choose(anchor, target?.fullRect ?? (() => clicked.getBoundingClientRect()));
  }

  function chooseQuote() {
    if (syncLayer()) {
      render();
      return;
    }
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!inLayer(range.startContainer) || !inLayer(range.endContainer)) {
      pickHint.textContent = '只能选中弹窗内的文字';
      selection.removeAllRanges();
      return;
    }
    const anchor = anchors.quoteFrom(selection, modal);
    if (!anchor) {
      pickHint.textContent = '请选择一段不超过 4000 字的网页文字';
      return;
    }
    selection.removeAllRanges();
    choose(anchor, () => range.getClientRects()[0] ?? range.getBoundingClientRect(), () => range.getBoundingClientRect());
  }

  function onPageClick(event) {
    if (!outside(event)) return;
    if (pick && syncLayer()) render();
    if (!pick) {
      if (event.isTrusted && (!drawer.hidden || !card.hidden)) closeDrawer();
      return;
    }
    if (!(event.target instanceof Element)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (pick.memo) return;
    if (!inLayer(event.target) || (modal?.matches('dialog:modal') && event.target === modal &&
      ![...modal.getClientRects()].some(rect => event.clientX >= rect.left && event.clientX <= rect.right &&
        event.clientY >= rect.top && event.clientY <= rect.bottom))) {
      pickHint.textContent = '只能在当前弹窗里选位置';
      return;
    }
    if (pick.dragged) {
      pick.dragged = false;
      chooseQuote();
    } else chooseElement(event.target);
  }

  function onKey(event) {
    if (event.isComposing) return;
    if (linking && !panel && !pick && !compose && event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      return cancelLink();
    }
    if (event.key === 'Escape' && shadow.querySelector(':popover-open,dialog:modal')) return;
    if (event.key === 'Escape' && previewPin) {
      event.preventDefault();
      event.stopImmediatePropagation();
      hidePreview();
      return;
    }
    if (event.key === 'Escape' && (drag || !card.hidden || (!drawer.hidden && drawer.querySelector('.edit-form,.resolution-form')))) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (drag) return cancelDrag();
      const cancel = shadow.querySelector('.edit-form .cancel-edit,.resolution-form .cancel-edit');
      if (cancel) cancel.click();
      else closeDrawer();
      return;
    }
    if (!((event.key === 'Escape' && (pick || compose)) ||
      (event.key === 'Enter' && pick && !pick.area && !pick.memo && !window.getSelection()?.isCollapsed))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === 'Enter') chooseQuote();
    else if (pick) stopPick();
    else cancelCompose();
  }

  function choose(anchor, rect, captureRect = rect) {
    if (!anchor) {
      pickHint.textContent = '这里无法添加批注，试试附近的按钮或文字';
      return;
    }
    const { move, link } = pick;
    anchor.layer = modalIdentity;
    pick = null;
    drawOutline(null);
    if (move && anchor.kind !== 'area') return record('move', null, anchor);
    openComposer({ anchor, rect, captureRect, move, link });
  }

  function openComposer(draft) {
    setIssue('');
    compose = draft;
    renderComposer();
    render();
    positionComposer();
    composer.querySelector(draft.move || draft.link ? '.close' : 'textarea').focus({ preventScroll: true });
  }

  function adjustArea(thread) {
    const match = matches.get(thread.id);
    if (!match?.node?.isConnected || !inLayer(match.node)) {
      setIssue('找不到原位置，请重新选位置。');
      return;
    }
    if (match.reveal) match.reveal();
    else match.node.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    openComposer({ anchor: placement(thread).anchor, rect: match.fullRect, move: true, adjusting: true });
  }

  function captureArea(box, layer) {
    // Skip pinch zoom instead of cropping against the wrong viewport.
    if (!box || document.hidden || visualViewport?.scale !== 1) return null;
    const left = Math.max(0, layer?.left ?? 0), top = Math.max(0, layer?.top ?? 0);
    const right = Math.min(innerWidth, layer?.right ?? innerWidth), bottom = Math.min(innerHeight, layer?.bottom ?? innerHeight);
    if (!box.width || !box.height || box.right <= left || box.left >= right || box.bottom <= top || box.top >= bottom) return null;
    const visibleLeft = Math.max(left, box.left), visibleTop = Math.max(top, box.top);
    const visibleWidth = Math.min(right, box.right) - visibleLeft;
    const visibleHeight = Math.min(bottom, box.bottom) - visibleTop;
    const large = visibleWidth > 448 || visibleHeight > 208;
    const width = Math.min(right - left, large ? visibleWidth + 32 : 480);
    const height = Math.min(bottom - top, large ? visibleHeight + 32 : 240);
    if (width < 1 || height < 1) return null;
    const cx = visibleLeft + visibleWidth / 2, cy = visibleTop + visibleHeight / 2;
    return { x: Math.min(right - width, Math.max(left, cx - width / 2)),
      y: Math.min(bottom - height, Math.max(top, cy - height / 2)), width, height,
      viewportWidth: innerWidth, viewportHeight: innerHeight,
      targetX: box.left, targetY: box.top, targetWidth: box.width, targetHeight: box.height };
  }

  async function captureDraft(draft) {
    const ui = shadow.querySelector('.ui');
    ui.classList.add('capturing');
    try {
      // Let the compositor paint the prototype without our editor, toolbar or pins.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const area = captureArea(draft.captureRect(), modal?.getBoundingClientRect());
      if (!area || draft !== compose) throw new Error('当前位置不可见，未附图。');
      const image = await send('capture-region', { area });
      const after = captureArea(draft.captureRect(), modal?.getBoundingClientRect());
      if (draft !== compose || !after || Object.keys(area).some(key => area[key] !== after[key])) {
        throw new Error('截图时位置发生变化，未附图。');
      }
      return image;
    } finally {
      ui.classList.remove('capturing');
    }
  }

  async function record(kind, body, anchor, form, editing, attachments = []) {
    if (syncLayer()) {
      render();
      return;
    }
    const active = generation;
    const savedIn = modalIdentity;
    const destination = kind === 'link' ? compose.link.threadId : threadId;
    const quote = kind === 'add' ? replyQuotes.get(destination) : undefined;
    const format = form?.dataset.format;
    const controls = form ? [...form.querySelectorAll('button,textarea,input')] : [];
    for (const control of controls) control.disabled = true;
    try {
      const keepImageIds = attachments.filter(item => item.id).map(item => item.id);
      const additions = attachments.filter(item => !item.id);
      const images = additions.length ? await Promise.all(additions.map(item => item.data)) : [];
      if (active !== generation) return;
      let image, imageIssue = '';
      if ((kind === 'create' || kind === 'link') && form.querySelector('[name="with-image"]').checked) {
        const draft = compose;
        try {
          image = await captureDraft(draft);
        } catch (error) {
          imageIssue = (kind === 'link' ? '已关联，' : '批注已保存。') + error.message;
        }
        if (active !== generation || compose !== draft) return;
      }
      const first = !page.id;
      const snapshot = first ? await getSource() : undefined;
      if (active !== generation) return;
      const result = await send('record', { kind, body, format, anchor, threadId: destination, version, quote, ...snapshot,
        images, keepImageIds, image: image?.data, attachmentBounds: image?.bounds,
        ...(editing && { at: editing.at, revision: editing.edits?.length ?? 0 }) });
      if (active !== generation) return;
      page = result.page;
      if (first) {
        version = page.visits.at(-1).to;
        loadMemos(active);
      }
      if (kind === 'link') linking = null;
      if (kind === 'add') {
        replyDrafts.delete(result.threadId);
        replyQuotes.delete(result.threadId);
      }
      if (syncLayer() || savedIn !== modalIdentity || (!['create', 'link'].includes(kind) && (!panel || threadId !== result.threadId))) {
        setIssue('');
        render();
        return;
      }
      clearCompose();
      const floating = kind === 'link' || (kind === 'create' ? anchor.kind === 'area' : view === 'card');
      if (threadId !== result.threadId) card.classList.remove('expanded');
      view = floating ? 'card' : 'thread';
      threadId = result.threadId;
      if (kind !== 'add') timelineOpen = false;
      revealing = false;
      highlight = threadId;
      panel = true;
      setIssue(imageIssue);
      render();
      if (kind === 'add') {
        const surface = floating ? card : drawer;
        surface.querySelector('.conversation > li:last-child').scrollIntoView({ block: 'nearest' });
        surface.querySelector('.reply-form textarea').focus({ preventScroll: true });
      }
    } catch (error) {
      if (active !== generation) return;
      if (syncLayer() || savedIn !== modalIdentity) {
        render();
        return;
      }
      setIssue(error.message);
      for (const control of controls) control.disabled = false;
      if (kind === 'move' && !compose) render();
    }
  }

  function revealMatch(match, behavior) {
    if (match.reveal) match.reveal();
    else match.node.scrollIntoView({ block: 'center', inline: 'center', behavior });
  }

  function locate(id) {
    if (syncLayer()) {
      render();
      return;
    }
    const match = matches.get(id);
    if (!match?.node?.isConnected || !inLayer(match.node)) return;
    revealing = true;
    highlight = id;
    showSurfaces();
    returnButton.focus({ preventScroll: true });
    revealMatch(match, matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth');
    schedule();
  }

  function returnToThread() {
    revealing = false;
    showSurfaces();
    locateButton?.focus({ preventScroll: true });
    schedule(true);
  }

  function closeDrawer() {
    panel = false;
    if (view === 'search-preview') view = 'threads';
    if (version) setIssue('');
    threadQuery = '';
    filterColor = '';
    filterStatus = 'all';
    wideSearch = false;
    searchPreview = null;
    resultScroll = 0;
    highlight = null;
    drawOutline(null);
    render();
  }

  let locateButton;
  async function exportGroup(preview = false) {
    const active = generation;
    const pages = await send('group-threads');
    if (generation !== active) return;
    const rows = pages.flatMap(section => section.threads.toReversed().map(thread => ({ section, owner: section, thread })));
    if (!rows.length) throw new Error('本组还没有批注。');
    await globalThis.exportNotesReport({ title: page.projectName, rows, loadThread: reportThread }, preview ? shadow : null);
  }

  function updateToolbar(here) {
    const targets = navigableThreads(here);
    const index = card.hidden ? -1 : targets.findIndex(thread => thread.id === threadId);
    const browsing = index >= 0 && targets.length > 1;
    previousButton.hidden = nextButton.hidden = listButton.hidden || targets.length < 2;
    launcher.classList.toggle('has-navigation', !previousButton.hidden);
    listLabel.textContent = browsing ? `${index + 1} / ${targets.length}` : layerListLabel();
    listCount.textContent = browsing ? '' : ' ' + here.length;
    listButton.classList.toggle('browsing', browsing);
    listButton.title = browsing ? '可定位的批注 · 点击查看' + layerListLabel() : layerListLabel();
    listButton.setAttribute('aria-label', browsing ? `第 ${index + 1} 条，共 ${targets.length} 条可定位，查看${layerListLabel()}` : layerListLabel() + ' ' + here.length);
    const pending = pendingReviews(here).size;
    reviewButton.hidden = listButton.hidden || !pending;
    reviewButton.textContent = pending + ' 条待复查';
    placeToolbar();
  }

  function createMarkerControls() {
    const group = el('div', 'marker-controls');
    eyeButton = toolbarButton('', eyePath, () => setMarkers(!markersHidden));
    eyeButton.classList.add('marker-toggle');
    const feedback = el('div', 'meta uncertain');
    feedback.setAttribute('role', 'alert');
    const more = iconButton('批注标记样式', 'M6 9l6 6 6-6', () => {
      feedback.textContent = '';
      schedule();
    });
    markerMenu = el('div', 'marker-options');
    markerMenu.popover = 'auto';
    more.popoverTargetElement = markerMenu;
    for (const [mode, label, icon] of [
      ['dots', '彩色圆点', 'M12 5a7 7 0 1 0 0 14 7 7 0 1 0 0-14'],
      ['numbers', '数字编号', 'M10 4 6 20M18 4l-4 16M4 9h17M3 15h17'],
      ['hidden', '隐藏标记', eyeOffPath]
    ]) {
      const item = button(label, async () => {
        const active = generation;
        const style = mode === 'hidden' ? pins.dataset.markerStyle : mode;
        feedback.textContent = '';
        if (style !== pins.dataset.markerStyle) {
          try {
            await send('marker-style', { markerStyle: style });
          } catch (error) {
            if (active === generation) feedback.textContent = '样式未保存：' + error.message;
            return;
          }
          if (active !== generation) return;
        }
        markerMenu.hidePopover();
        setMarkers(mode === 'hidden', style);
      }, 'menu-option');
      item.dataset.mode = mode;
      item.prepend(iconFor(icon));
      markerMenu.append(item);
    }
    markerMenu.append(feedback);
    group.append(eyeButton, more, markerMenu);
    return group;
  }

  function positionMarkerMenu() {
    const rect = markerControls.getBoundingClientRect();
    const left = Math.min(innerWidth - 8, rect.right) - markerMenu.offsetWidth;
    const top = rect.top > innerHeight - rect.bottom ? rect.top - markerMenu.offsetHeight - 13 : rect.bottom + 13;
    markerMenu.style.left = Math.max(8, left) + 'px';
    markerMenu.style.top = Math.max(8, Math.min(innerHeight - markerMenu.offsetHeight - 8, top)) + 'px';
  }

  function setMarkers(hidden, style = pins.dataset.markerStyle) {
    hidePreview();
    pins.dataset.markerStyle = style;
    if (markersHidden !== hidden) {
      markersHidden = hidden;
      showSurfaces();
    } else updateMarkerControls();
    positionPins();
  }

  function updateMarkerControls() {
    const extra = memoCount.textContent ? '和便签' : '';
    eyeButton.title = (markersHidden ? '显示批注标记' : '隐藏批注标记') + extra;
    eyeButton.setAttribute('aria-label', eyeButton.title);
    eyeButton.querySelector('path').setAttribute('d', markersHidden ? eyeOffPath : eyePath);
    const mode = markersHidden ? 'hidden' : pins.dataset.markerStyle;
    for (const item of markerMenu.querySelectorAll('button')) {
      item.setAttribute('aria-pressed', String(item.dataset.mode === mode));
      if (item.dataset.mode === 'hidden') item.lastChild.textContent = '隐藏标记' + extra;
    }
  }

  function showSurfaces() {
    drag = null;
    marquee.hidden = !pick?.area && !pick?.memo;
    marquee.classList.toggle('placing-sticky', Boolean(pick?.memo));
    areaButton.hidden = Boolean(pick?.memo);
    toolbarToggle.hidden = Boolean(pick || revealing || linking);
    toolbarToggle.title = toolbarCollapsed ? '展开工具栏' : '收起工具栏';
    toolbarToggle.setAttribute('aria-label', toolbarToggle.title);
    toolbarToggle.setAttribute('aria-expanded', String(!toolbarCollapsed));
    launcher.classList.toggle('collapsed', toolbarCollapsed && !toolbarToggle.hidden);
    const hideTools = toolbarToggle.hidden || toolbarCollapsed;
    stickyButton.hidden = hideTools || Boolean(modal);
    memos?.visible(!panel && !markersHidden && !modal && !pick && !compose && !revealing && !linking);
    card.hidden = !panel || view !== 'card' || Boolean(pick || compose || revealing);
    drawer.hidden = !panel || view === 'card' || Boolean(pick || compose || revealing);
    launcher.hidden = Boolean(compose || (panel && view !== 'card' && !revealing && !pick));
    linkBar.hidden = !linking || Boolean(pick || revealing);
    if (linking) {
      const here = page.threads.some(item => item.id === linking.threadId);
      linkHint.textContent = '关联 #' + linking.number + (here ? ' · 请在此标签页切换到其他页面' : ' · ' + linking.body);
      pickLink.hidden = here;
      pickLink.disabled = !version;
    }
    writeButton.hidden = listButton.hidden = memoButton.hidden = chatButton.hidden = markerControls.hidden = hideTools;
    if (panel || compose || pick || revealing || linking) globalThis.prototypeNotesEntry.closeChat();
    if ((markerControls.hidden || launcher.hidden) && markerMenu.matches(':popover-open')) markerMenu.hidePopover();
    groups.update(page);
    groups.trigger.hidden = !page.id || hideTools;
    groupPagesButton.hidden = groups.trigger.hidden || page.groupId === 'personal';
    if ((groups.trigger.hidden || launcher.hidden) && groups.menu.matches(':popover-open')) groups.menu.hidePopover();
    grip.hidden = hideTools;
    updateMarkerControls();
    returnButton.hidden = !revealing || Boolean(pick);
    writeButton.disabled = Boolean(refreshing);
    picker.hidden = !pick;
    composer.hidden = !compose;
    updateToolbar(threadsHere());
  }

  function render() {
    if (!drawer || !page) return;
    if (!page.id && !pick && !compose) {
      resetPage();
      showEntry();
      return;
    }
    hidePreview();
    showSurfaces();
    const hasNotice = transition?.from && !modal && !pick && !compose && !revealing;
    banner.hidden = panel || !hasNotice;
    let inlineNotice;
    if (hasNotice && (!panel || view === 'threads')) {
      if (panel) inlineNotice = el('div', 'version-notice');
      const dismiss = closeButton(() => { transition = null; render(); });
      dismiss.setAttribute('aria-label', '关闭版本提醒');
      const notice = transition.kind === 'return'
        ? `页面回到 ${versionLabel(transition.to)}（此前为 ${versionLabel(transition.from)}）`
        : `页面已更新：${versionLabel(transition.from)} → ${versionLabel(transition.to)}`;
      const count = page.visits.find(visit => visit.at === transition.at)?.review?.filter(item => !item.confirmed).length;
      (inlineNotice ?? banner).replaceChildren(
        el('strong', '', count ? notice + ' · ' + count + ' 条批注值得复查' : notice),
        ...(count ? [button('查看批注', () => {
          const visit = transition;
          transition = null;
          openReview(visit);
        }, 'action primary')] : []),
        button('查看变化', () => {
          const { to, from } = transition;
          transition = null;
          panel = true;
          openVersion(to, 'diff', from);
        }, panel || count ? 'link' : 'action primary'),
        dismiss
      );
    }
    renderPins();
    card.replaceChildren();
    if (!card.hidden) {
      drawer.replaceChildren();
      renderCard();
    }
    if (!drawer.hidden) {
      const heading = el('div', 'heading');
      drawer.classList.toggle('thread-detail', view === 'thread');
      const identity = el('div', 'identity');
      identity.append(el('h1', '', page.title));
      heading.append(identity, closeButton(() => {
        closeDrawer();
        (view === 'group' ? groupPagesButton : listButton).focus({ preventScroll: true });
      }));
      const header = el('header', 'header');
      const meta = el('div', 'header-meta actions');
      const chip = el('span', 'chip', version ? `当前 ${versionLabel(version)}` : '尚未读取版本');
      if (view === 'thread') identity.append(chip);
      else meta.append(chip);
      meta.append(el('span', 'project', page.projectName));
      if (!version) {
        if (refreshing) meta.append(el('span', '', '正在读取页面…'));
        else meta.append(button('重试', refresh, 'link'));
      }
      identity.append(meta);
      header.append(heading);
      const tabs = el('nav', 'tabs');
      tabs.setAttribute('aria-label', '批注视图');
      for (const [name, text, active] of [
        ['threads', '批注', view === 'thread' || view === 'threads' || view === 'search-preview'],
        ['memos', '备忘录', view === 'memos'],
        ['history', '版本历史', view === 'history' || view === 'version' || view === 'review'],
        ...(page.groupId === 'personal' ? [] : [['group', '本组', view === 'group']])
      ]) {
        const tab = button(text, () => {
          view = name; highlight = null; drawOutline(null); render();
        }, '');
        tab.setAttribute('aria-pressed', String(active));
        tabs.append(tab);
      }
      content = el('div', 'content');
      const navigationRow = el('div', 'drawer-tools');
      navigationRow.append(tabs);
      if (view === 'threads') {
        const write = button('＋ 写批注', writeComment, 'action primary pick-entry');
        write.disabled = !version;
        navigationRow.append(write);
      }
      status.hidden = !issue;
      status.textContent = issue;
      locateButton = null;
      rowStatus = new Map();
      drawer.replaceChildren(header, navigationRow, content, status);
      if (inlineNotice) navigationRow.after(inlineNotice);
      if (view === 'threads') renderThreads();
      else if (view === 'memos') memos.mount(content);
      else if (view === 'group') void groups.mount(content);
      else if (view === 'thread') renderThread();
      else if (view === 'search-preview') renderSearchPreview();
      else if (view === 'history') renderHistory();
      else if (view === 'version') renderVersion();
      else if (view === 'review') renderReview();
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

  function hidePreview() {
    previewPin?.removeAttribute('aria-describedby');
    previewPin = null;
    if (preview) preview.hidden = true;
  }

  function positionPreview() {
    if (previewPin.hidden || !previewPin.isConnected) return hidePreview();
    const box = previewPin.getBoundingClientRect();
    preview.style.left = Math.max(6, Math.min(innerWidth - preview.offsetWidth - 6, box.left)) + 'px';
    const above = box.top - preview.offsetHeight - 12;
    const top = above >= 6 ? above : Math.min(box.bottom + 12, innerHeight - preview.offsetHeight - 6);
    preview.style.top = Math.max(6, top) + 'px';
  }

  function showPreview(pin) {
    const thread = pin.thread;
    if (pick || compose || (panel && ['card', 'thread'].includes(view) && threadId === thread.id)) return;
    hidePreview();
    previewPin = pin;
    const text = excerpt(thread.resolution && thread.solutions?.[0] || latest(firstMessage(thread)));
    const body = el('div');
    body.append(el('span', 'pin-summary', text.replace(/\s+/g, ' ').trim()));
    if (linked(thread)) body.append(el('div', 'meta', '关联 ' + thread.locations.length + ' 个页面'));
    tint(preview, thread.pinColor);
    preview.replaceChildren(el('strong', 'pin-number', '#' + thread.number), body);
    preview.hidden = false;
    pin.setAttribute('aria-describedby', preview.id);
    positionPreview();
  }

  function renderPins() {
    const next = new Map();
    const sorted = [...page.threads].sort((a, b) => a.number - b.number);
    for (const thread of sorted) {
      const pin = pinsById.get(thread.id) ?? button('', () => openThread(thread.id, true), 'pin');
      if (!pinsById.has(thread.id)) {
        pin.hidden = true;
        const shape = document.createElementNS(svgNS, 'svg');
        shape.setAttribute('aria-hidden', 'true');
        shape.append(document.createElementNS(svgNS, 'path'));
        pin.append(shape, el('span'));
        pin.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') showPreview(pin); });
        pin.addEventListener('focus', () => showPreview(pin));
        pin.addEventListener('pointerleave', hidePreview);
        pin.addEventListener('blur', hidePreview);
        pins.append(pin);
      }
      tint(pin, thread.pinColor);
      pin.thread = thread;
      const marker = pin.querySelector('.chain');
      if (linked(thread) && !marker) pin.append(chainIcon());
      else if (!linked(thread)) marker?.remove();
      pin.setAttribute('aria-label', '批注 ' + thread.number);
      pin.querySelector('span').textContent = thread.number;
      pin.dataset.color = markColor(thread.pinColor).id;
      pin.classList.toggle('area-pin', placement(thread).anchor.kind === 'area');
      pin.setAttribute('aria-current', String(panel && ['thread', 'card'].includes(view) && thread.id === threadId));
      next.set(thread.id, pin);
    }
    for (const [id, pin] of pinsById) if (!next.has(id)) pin.remove();
    pinsById = next;
  }

  function threadListKey(threads) {
    return threads.map(thread => thread.id).join(',');
  }

  const listReasonText = { ambiguous: '有多个相似位置', missing: '未找到原位置', hidden: '原位置未显示' };

  function threadButton(thread, today, historical = false) {
    const created = origin(thread);
    const item = button('', () => openThread(thread.id), 'thread');
    const text = el('span', 'thread-copy');
    const meta = el('span', 'meta thread-meta');
    const displayed = historical ? { ...created, format: thread.records[0].format, body: thread.records[0].body, imageIds: thread.records[0].imageIds, agentId: thread.records[0].agentId }
      : latest(firstMessage(thread));
    const when = el('time', '', listTime(displayed.at, today));
    when.dateTime = displayed.at;
    when.title = clock(displayed.at);
    const place = historical ? listLocation(created.anchor) : listLocation(placement(thread).anchor, matches.get(thread.id)?.node);
    meta.append(el('span', 'thread-place', place), el('span', '', historical ? ' · ' : ` · ${recordVersion(displayed, thread, page.id)} · `), when);
    if (linked(thread)) meta.prepend(chainIcon());
    if (displayed.agentId) meta.prepend(el('span', 'agent-label', 'Agent'));
    if (!historical && thread.resolution) meta.prepend(el('span', 'solved-label', '✓ 已解决'));
    else if (!historical && thread.solutions?.length) meta.prepend(el('span', 'partial-label', '部分解决'));
    text.append(el('strong', 'thread-body', excerpt(displayed)), meta);
    const badge = el('span', 'num', thread.number);
    badge.dataset.threadId = thread.id;
    tint(badge, thread.pinColor);
    item.append(badge, text);
    return item;
  }

  function renderThreads() {
    const threads = threadsHere();
    listedThreads = threadListKey(threads);
    const empty = el('p', 'empty', modal ? '这个弹窗还没有批注。'
      : '这页还没有批注。可以在按钮旁记一条规则，也可以给一段原文加说明。');
    const choosePages = button('选网址', async () => {
      try { await send('choose-report-pages'); }
      catch (error) { setIssue(error.message); }
    }, 'choose-report-pages');
    choosePages.title = '选择网址，导出多页评审单';
    if (!threads.length && page.groupId === 'personal') {
      choosePages.textContent = '选择其他网址导出评审单';
      choosePages.className = 'link';
      content.append(empty, choosePages);
      return;
    }
    const list = el('ul', 'list');
    const search = el('div', 'thread-search');
    const field = el('input');
    field.type = 'search';
    field.placeholder = '搜索批注、回复或位置';
    field.setAttribute('aria-label', field.placeholder);
    field.value = threadQuery;
    const clear = button('×', () => {
      field.value = '';
      if (!filterColor) wideSearch = false;
      filter();
      field.focus();
    }, 'search-clear');
    clear.setAttribute('aria-label', '清除搜索');
    const glass = el('span', 'search-glass');
    glass.setAttribute('aria-hidden', 'true');
    search.append(glass, field, clear);
    const states = el('div', 'status-filter');
    states.setAttribute('role', 'group');
    states.setAttribute('aria-label', '按解决状态筛选');
    const counts = { all: threads.length, open: 0, partial: 0, resolved: 0 };
    for (const thread of threads) counts[solutionStatus(thread)]++;
    for (const [id, label] of [['all', '全部'], ['open', '未解决'], ['partial', '部分解决'], ['resolved', '已解决']]) {
      const option = button(label, () => {
        filterStatus = id;
        resultScroll = 0;
        filter();
        schedule();
      }, 'state-option');
      option.dataset.state = id;
      option.setAttribute('aria-label', label);
      option.append(el('span', '', counts[id]));
      states.append(option);
    }
    const colors = el('div', 'color-filter');
    colors.setAttribute('role', 'group');
    colors.setAttribute('aria-label', '按标注颜色筛选');
    for (const { id, label } of [{ id: '', label: '全部颜色' }, ...pinColors]) {
      const option = colorButton(id, id ? '只看' + label : label, () => {
        filterColor = filterColor === id ? '' : id;
        resultScroll = 0;
        filter();
        schedule();
      });
      colors.append(option);
    }
    const tools = el('div', 'list-tools');
    const download = button('导出评审单', () => exportReport(false), 'export-report');
    const preview = button('模板', () => exportReport(true), 'preview-report');
    preview.title = '选择模板并预览';
    preview.setAttribute('aria-label', preview.title);
    const reportActions = el('div', 'report-actions');
    reportActions.append(download, preview, choosePages);
    tools.append(colors, reportActions);
    const exportError = el('p', 'meta');
    exportError.setAttribute('role', 'alert');
    exportError.hidden = true;
    let reportRows = [];
    function setReportRows(rows) {
      reportRows = rows;
      preview.disabled = download.disabled = !rows.length || download.hasAttribute('aria-busy');
      download.title = rows.length ? `直接导出列表中的 ${rows.length} 条完整批注` : '没有可导出的批注';
    }
    async function exportReport(previewing) {
      exportError.hidden = true;
      preview.disabled = download.disabled = true;
      download.setAttribute('aria-busy', 'true');
      if (!previewing) download.textContent = '正在导出…';
      const source = wideSearch ? { title: page.projectName } :
        { title: page.title, group: page.projectName, version };
      try {
        await globalThis.exportNotesReport({ ...source, rows: reportRows, loadThread: reportThread }, previewing ? shadow : null);
      } catch (error) {
        exportError.hidden = false;
        exportError.textContent = '评审单导出失败：' + error.message;
      } finally {
        download.removeAttribute('aria-busy');
        download.textContent = '导出评审单';
        preview.disabled = download.disabled = !reportRows.length;
      }
    }
    const scopes = el('div', 'search-scopes');
    const nearby = button(modal ? '当前弹窗' : '本页', () => switchScope(false));
    const whole = button('整个分组', () => switchScope(true));
    scopes.append(nearby, whole);
    const results = el('ul', 'list prototype-results');
    let pagesRequest, revision = 0;
    function switchScope(wide) {
      wideSearch = wide;
      resultScroll = 0;
      filter();
    }
    const feedback = el('p', 'meta search-result');
    feedback.setAttribute('role', 'status');
    const entries = [];
    const today = new Date();
    for (const thread of [...threads].reverse()) {
      const item = threadButton(thread, today);
      const row = el('li');
      const position = el('div', 'meta thread-status');
      const label = el('span');
      const move = button('重新选位置', () => {
        threadId = thread.id;
        startPick(true);
      }, 'link');
      move.disabled = !version;
      position.hidden = true;
      position.append(label, move);
      rowStatus.set(thread.id, { label, group: position, move });
      row.append(item, position);
      const place = item.querySelector('.thread-place').textContent;
      const [first, ...replies] = messagesOf(thread).map(latest);
      const terms = [excerpt(first), place, placement(thread).anchor.description,
        versionLabel(origin(thread).version), versionLabel(first.version), String(thread.number)].map(text => text.toLowerCase());
      const snippet = el('span', 'search-reply');
      entries.push({ row, terms, replies, snippet, copy: item.querySelector('.thread-copy'), thread });
      list.append(row);
    }
    async function filter() {
      const revisionNow = ++revision;
      threadQuery = field.value;
      const term = threadQuery.trim().toLowerCase();
      const filtering = Boolean(term || filterColor);
      for (const option of states.children) {
        option.setAttribute('aria-pressed', String(option.dataset.state === filterStatus));
        option.lastChild.hidden = wideSearch;
      }
      for (const option of colors.children) {
        option.setAttribute('aria-pressed', String(option.dataset.color === filterColor));
      }
      clear.hidden = !field.value;
      scopes.hidden = page.groupId === 'personal';
      nearby.setAttribute('aria-pressed', String(!wideSearch));
      whole.setAttribute('aria-pressed', String(wideSearch));
      feedback.hidden = !filtering && !wideSearch;
      empty.hidden = Boolean(wideSearch || filtering || threads.length);
      list.hidden = wideSearch;
      results.hidden = !wideSearch;
      if (wideSearch) {
        setReportRows([]);
        feedback.textContent = '正在搜索…';
        results.replaceChildren();
        try {
          pagesRequest ??= send('group-threads');
          const pages = await pagesRequest;
          if (revisionNow !== revision || !field.isConnected) return;
          const found = groupHits(pages, term);
          for (const hit of found) results.append(resultRow(hit, term));
          setReportRows(found);
          feedback.textContent = found.length ? `找到 ${found.length} 条批注` : '整个分组里没有匹配的批注。';
          if (resultScroll) { content.scrollTop = resultScroll; resultScroll = 0; }
        } catch (error) {
          pagesRequest = null;
          if (revisionNow === revision) feedback.textContent = error.message;
        }
        return;
      }
      const byNumber = /^#(\d+)$/.exec(term);
      const visible = [];
      for (const { row, terms, replies, snippet, copy, thread } of entries) {
        const direct = byNumber ? [thread.number, thread.previousNumber].includes(Number(byNumber[1])) : terms.some(value => value.includes(term));
        const reply = !direct && !byNumber && replies.find(record => excerpt(record).toLowerCase().includes(term));
        const solution = term && !byNumber && solutionsOf(thread).find(item => readable(item).toLowerCase().includes(term));
        row.hidden = (!direct && !reply && !solution) || !matchesFilters(thread);
        if (solution || (thread.solutions?.length && !reply)) {
          const entry = solution || thread.solutions.at(-1);
          const label = thread.solutions?.includes(entry)
            ? (thread.solutions.length > 1 ? thread.solutions.length + ' 条方案' : '解决方案') : '历史方案';
          snippet.textContent = label + '：' + readable(entry);
          copy.append(snippet);
        } else if (reply) {
          snippet.textContent = '回复：' + excerpt(reply);
          copy.append(snippet);
        } else snippet.remove();
        if (!row.hidden) visible.push({ thread });
      }
      setReportRows(visible);
      const count = visible.length;
      feedback.textContent = count ? `找到 ${count} 条批注` : filterColor
        ? '没找到匹配的批注，试试其他颜色。' : '没找到匹配的批注，试试其他关键词。';
      if (!filtering && threads.length && !count) {
        empty.hidden = false;
        empty.textContent = '没有符合这个状态的批注。';
      }
    }
    field.addEventListener('input', filter);
    content.append(search, states, tools, exportError, scopes, feedback, empty, list, results);
    filter();
  }

  function matchesFilters(thread) {
    return (filterStatus === 'all' || solutionStatus(thread) === filterStatus) &&
      (!filterColor || markColor(thread.pinColor).id === filterColor);
  }

  function solutionsOf(thread) {
    return [...(thread.solutions ?? []), ...(thread.resolutionHistory ?? [])].filter(item => item.body);
  }

  function groupHits(pages, term) {
    const hits = new Map();
    const byNumber = /^#(\d+)$/.exec(term);
    for (const owner of pages) {
      for (const thread of owner.threads) {
        if (!matchesFilters(thread)) continue;
        const [first, ...replies] = messagesOf(thread).map(latest);
        const placed = placement(thread);
        const candidates = [[first, '批注', excerpt(first)],
          ...solutionsOf(thread).map(item => [item, thread.solutions?.includes(item) ? '解决方案' : '历史方案', readable(item)]),
          ...replies.reverse().map(record => [record, '回复', excerpt(record)]),
          [placed, '位置', placed.anchor.description], [placed, '位置', placed.anchor.layer?.title]];
        const match = byNumber ? [thread.number, thread.previousNumber].includes(Number(byNumber[1])) && candidates[0]
          : candidates.find(([, , value]) => value?.toLowerCase().includes(term));
        if (!match) continue;
        // Keep one search result, but preserve each matching page's own screenshot for export.
        const places = hits.get(thread.id)?.places ?? [];
        places.push({ owner, thread });
        if (places.length === 1 || owner.id === page.id) {
          const [record, kind, text] = match;
          hits.set(thread.id, { owner, thread, record, kind, text, places });
        }
      }
    }
    return [...hits.values()].sort((a, b) => b.record.at.localeCompare(a.record.at));
  }

  function resultRow(hit, term) {
    const { owner, thread, kind, text, record } = hit;
    const row = el('li');
    const item = button('', () => {
      resultScroll = content.scrollTop;
      searchPreview = hit;
      view = 'search-preview';
      render();
      content.querySelector('button').focus({ preventScroll: true });
    }, 'thread');
    const badge = el('span', 'num', thread.number);
    tint(badge, thread.pinColor);
    const copy = el('span', 'thread-copy');
    const title = el('strong', 'thread-body');
    const offset = text.toLowerCase().indexOf(term), start = Math.max(0, offset - 14);
    if (!term || offset < 0) title.textContent = text;
    else title.append((start ? '…' : '') + text.slice(start, offset), el('mark', '', text.slice(offset, offset + term.length)),
      text.slice(offset + term.length, offset + term.length + 80));
    const state = thread.resolution ? '✓ 已解决 · ' : thread.solutions?.length ? '部分解决 · ' : '';
    const context = state + (linked(thread) ? '关联 ' + thread.locations.length + ' 个页面 · ' : '') +
      (term && offset >= 0 ? '匹配到' + kind : listLocation(placement(thread).anchor));
    copy.append(title, el('span', 'result-path', resultPath(owner, thread)),
      el('span', 'meta', `${context} · ${recordVersion(record, thread, owner.id)}`));
    item.append(badge, copy);
    row.append(item);
    return row;
  }

  function renderSearchPreview() {
    const { owner, thread } = searchPreview;
    const placed = placement(thread), anchor = placed.anchor;
    const nav = el('div', 'line');
    nav.append(button('‹ 搜索结果', () => { view = 'threads'; render(); }, 'link'), copyImageButton(thread, owner));
    content.append(nav);
    const target = el('section', 'search-target');
    const title = el('h2', '', resultPath(owner, thread));
    target.append(title, el('p', 'meta', `批注 #${thread.number} · ${listLocation(anchor)}`));
    const hint = el('p', 'meta');
    const onPage = owner.id === page.id;
    if (!onPage && owner.entryUrl) hint.textContent = '如果打开的是原型入口，请从菜单进入「' + owner.title + '」。';
    const needsLayer = anchor.layer && (!onPage || !sameLayer(anchor.layer, modalIdentity));
    if (needsLayer) hint.textContent += anchor.layer.title ? '请打开「' + anchor.layer.title + '」弹窗。' : '请打开写这条批注时的弹窗。';
    if (hint.textContent) target.append(hint);
    if (!onPage) target.append(button('去所在页面', async () => {
      try { await send('visit-result', { targetId: owner.id }); }
      catch (error) { setIssue(error.message); }
    }, 'action'));
    else if (matches.get(thread.id)?.node && inLayer(matches.get(thread.id).node)) {
      target.append(button('在页面上定位', () => { openThread(thread.id); locate(thread.id); }, 'action'));
    } else if (!needsLayer) target.append(el('p', 'meta', modal && !anchor.layer ? '关闭当前弹窗后可回到页面查找。' : '当前位置不可见。'));
    appendPhoto(target, thread, owner.id);
    if (linked(thread)) appendLocations(target, thread, true);
    appendResolution(content, thread, { readOnly: true });
    content.append(target, conversation(thread, record => {
      const meta = el('div', 'meta');
      const when = el('time', '', clock(record.at));
      when.dateTime = record.at;
      meta.append(recordVersion(record, thread, owner.id) + ' · ', when);
      return meta;
    }));
  }

  function showQuote(form, thread) {
    form.querySelector('.quote-draft')?.remove();
    const quote = replyQuotes.get(thread.id);
    if (!quote) return;
    const source = quotedMessage(thread, quote);
    if (!source) {
      replyQuotes.delete(thread.id);
      return;
    }
    const preview = el('div', 'quote-draft');
    const cancel = button('×', () => {
      replyQuotes.delete(thread.id);
      preview.remove();
      form.querySelector('textarea').focus();
      schedule();
    }, 'close');
    cancel.setAttribute('aria-label', '取消引用');
    preview.append(el('span', 'quote-text', excerpt(source)), cancel);
    form.prepend(preview);
  }

  function readMessageImage(threadId, id, targetId) {
    return send('message-image', { threadId, imageId: id, targetId });
  }

  function imageTile(data, index, remove) {
    const tile = el('div', 'image-tile');
    const title = '图片 ' + (index + 1);
    const img = el('img');
    img.alt = title;
    img.draggable = false;
    const open = button('', () => showPhoto(img, title, tile), 'image-thumb');
    open.setAttribute('aria-label', '查看' + title);
    open.disabled = true;
    open.append(img);
    tile.append(open);
    data.then(async src => {
      img.src = src;
      await img.decode();
      open.disabled = false;
    }).catch(() => { img.alt = '加载失败'; });
    if (remove) {
      const drop = button('×', remove, 'image-remove');
      drop.setAttribute('aria-label', '移除' + title);
      tile.append(drop);
    }
    return tile;
  }

  function appendImages(parent, thread, revision) {
    if (!revision.imageIds?.length) return;
    const gallery = el('div', 'message-images');
    const ownerId = view === 'search-preview' ? searchPreview.owner.id : undefined;
    function load() {
      revision.imageIds.forEach((id, index) => {
        gallery.append(imageTile(readMessageImage(thread.id, id, ownerId), index));
      });
    }
    parent.append(gallery);
    if (parent.tagName === 'DETAILS') parent.addEventListener('toggle', load, { once: true });
    else load();
  }

  function formatEditor(form, body, actions, format = 'plain') {
    const bar = el('div', 'format-tools');
    const preview = el('div', 'format-preview');
    const toggle = button('Aa', () => {
      form.dataset.format = form.dataset.format === 'markdown' ? 'plain' : 'markdown';
      refresh(false);
      body.dispatchEvent(new Event('input'));
      body.focus({ preventScroll: true });
    }, 'icon-button format-button');
    toggle.title = 'Markdown 排版';
    toggle.setAttribute('aria-label', toggle.title);
    actions.prepend(toggle);

    function insert(before, after, sample) {
      const { selectionEnd: end, value } = body;
      const start = before ? body.selectionStart : end;
      const selected = value.slice(start, end) || sample;
      const prefix = !after && start && value[start - 1] !== '\n' ? '\n' : '';
      const suffix = !after && end < value.length && value[end] !== '\n' ? '\n' : '';
      const text = prefix + before + selected + after + suffix;
      if (value.length - (end - start) + text.length > body.maxLength) return setIssue('文字最多 10000 字。');
      body.setRangeText(text, start, end, 'end');
      const from = start + prefix.length + before.length;
      body.focus({ preventScroll: true });
      body.setSelectionRange(from, from + selected.length);
      body.dispatchEvent(new Event('input'));
    }
    for (const [label, title, before, after, sample] of [
      ['H', '标题', '### ', '', '标题'], ['B', '加粗', '**', '**', '重点'],
      ['「」', '引用', '> ', '', '原文'], ['•', '列表', '- ', '', '事项'],
      ['1.', '有序列表', '1. ', '', '事项'], ['<>', '行内代码', '`', '`', '变量'],
      ['S', '删除线', '~~', '~~', '原文'], ['表格', '插入表格', '', '', '| 项目 | 数值 |\n| --- | ---: |\n| 内容 | 0 |']
    ]) {
      const tool = button(label, () => insert(before, after, sample), 'format-tool');
      tool.title = title;
      tool.setAttribute('aria-label', title);
      bar.append(tool);
    }
    const switchView = button('预览', () => {
      refresh(preview.hidden);
      if (preview.hidden) body.focus({ preventScroll: true });
    }, 'format-tool format-switch');
    bar.append(switchView);
    body.before(bar, preview);
    form.dataset.format = format;

    function refresh(show) {
      const enabled = form.dataset.format === 'markdown';
      toggle.setAttribute('aria-pressed', String(enabled));
      bar.hidden = !enabled;
      body.hidden = show;
      preview.hidden = !show;
      for (const tool of bar.children) tool.hidden = show && tool !== switchView;
      switchView.textContent = show ? '编辑' : '预览';
      preview.replaceChildren();
      if (show) preview.append(renderMessage({ body: body.value.trim() || '暂无正文', format: 'markdown' }));
      schedule();
    }
    refresh(false);
  }

  function imageEditor(form, body, submit, actions, { replyTo, current, memo } = {}) {
    const showIssue = memo?.showIssue ?? setIssue;
    const picker = el('input');
    picker.type = 'file';
    picker.multiple = true;
    picker.accept = 'image/png,image/jpeg,image/webp';
    picker.hidden = true;
    const add = iconButton('添加图片', picture, () => picker.click());
    add.title = '添加图片（也可粘贴或拖入，最多 9 张）';
    add.classList.add('add-image');
    actions.prepend(add);
    form.append(picker);
    const tray = el('div', 'message-images draft-images');
    if (replyTo) actions.after(tray);
    else body.after(tray);
    const draft = memo?.draft ?? replyDrafts.get(replyTo) ?? { body: body.value, images: (current?.imageIds ?? []).map(id => ({ id })) };
    body.value = draft.body;
    const images = draft.images;
    if (!memo) formatEditor(form, body, actions, draft.format ?? current?.format);
    function update() {
      draft.body = body.value;
      if (memo) {
        add.disabled = images.length >= 9;
        memo.change();
        return;
      }
      draft.format = form.dataset.format;
      if (replyTo) {
        if (draft.body || images.length) replyDrafts.set(replyTo, draft);
        else replyDrafts.delete(replyTo);
      }
      const original = current?.imageIds ?? [];
      const unchanged = current && (current.format ?? 'plain') === draft.format && body.value.trim() === current.body &&
        images.length === original.length && images.every((item, i) => item.id === original[i]);
      submit.disabled = !version || (!images.length && !body.value.trim()) || unchanged;
      add.disabled = !version || images.length >= 9;
    }
    function renderTray() {
      tray.replaceChildren();
      images.forEach((item, index) => {
        const data = item.data ?? (memo ? memo.read(item.id) : readMessageImage(threadId, item.id));
        tray.append(imageTile(data, index, () => {
          images.splice(index, 1);
          showIssue('');
          renderTray();
          body.focus();
        }));
      });
      update();
      schedule();
    }
    function attach(files) {
      if (body.disabled || !files.length) return;
      if (images.length + files.length > 9) return showIssue('每条消息最多添加 9 张图片。');
      if (files.some(file => !picker.accept.split(',').includes(file.type) || file.size > 5 * 1024 * 1024)) {
        return showIssue('请添加不超过 5 MB 的 PNG、JPEG 或 WebP 图片。');
      }
      for (const file of files) {
        const data = new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('图片读取失败，请移除后重试。'));
          reader.readAsDataURL(file);
        });
        images.push({ data });
      }
      showIssue('');
      renderTray();
      body.focus({ preventScroll: true });
    }
    picker.addEventListener('change', () => {
      attach([...picker.files]);
      picker.value = '';
    });
    form.addEventListener('paste', event => {
      event.stopPropagation();
      if (!event.clipboardData.files.length) return;
      event.preventDefault();
      attach([...event.clipboardData.files]);
    });
    for (const type of ['dragover', 'drop']) form.addEventListener(type, event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      event.stopPropagation();
      if (type === 'drop') attach([...event.dataTransfer.files]);
    });
    body.addEventListener('input', update);
    renderTray();
    return images;
  }

  function editor(replyTo) {
    const form = el('form', replyTo ? 'form reply-form' : 'form');
    const body = el('textarea');
    body.placeholder = replyTo ? '写回复…' : '例如：已结算订单不能退款。';
    body.maxLength = 10000;
    body.setAttribute('aria-label', replyTo ? '回复内容' : '批注内容');
    const actions = el('div', 'actions');
    const compact = replyTo && view === 'card';
    const submit = compact ? iconButton('发送', 'M3 3l18 9-18 9 3-9zM6 12h15', () => {})
      : button(replyTo ? '发送' : '保存批注', () => {}, 'action primary');
    if (compact) submit.classList.add('primary');
    submit.type = 'submit';
    submit.disabled = body.disabled = !version;
    if (replyTo) {
      showQuote(form, page.threads.find(item => item.id === replyTo));
    }
    actions.append(submit);
    form.append(body);
    if (!replyTo) {
      actions.prepend(button('取消', cancelCompose));
      const label = el('label', 'capture-option');
      const check = el('input');
      check.type = 'checkbox';
      check.name = 'with-image';
      check.checked = true;
      if (compose.anchor.kind === 'area') {
        label.append(check, '附上截图');
        label.title = '附上位置截图（仅本机）';
        actions.prepend(label);
      } else {
        label.append(check, '附上位置截图（仅本机）');
        form.append(label);
      }
    }
    form.append(actions);
    const images = imageEditor(form, body, submit, actions, { replyTo });
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!submit.disabled) record(replyTo ? 'add' : 'create', body.value, replyTo ? null : compose.anchor, form, null, images);
    });
    return form;
  }

  function areaHeader() {
    const header = el('div', 'line');
    const title = el('strong', 'actions', compose.move ? '调整范围' : '框选区域');
    title.prepend(iconFor(areaPath));
    header.append(title, closeButton(cancelCompose));
    return header;
  }

  function renderComposer() {
    const feedback = el('p', 'meta uncertain compose-status');
    feedback.setAttribute('role', 'alert');
    feedback.hidden = true;
    const area = compose.move || compose.link || compose.anchor.kind === 'area';
    composer.classList.toggle('area-composer', area);
    if (compose.link) {
      const header = el('div', 'line');
      const title = el('strong', 'actions', '关联批注 #' + compose.link.number);
      title.prepend(chainIcon());
      header.append(title, closeButton(cancelCompose));
      const photo = el('label', 'capture-option');
      const check = el('input');
      check.type = 'checkbox';
      check.name = 'with-image';
      check.checked = true;
      photo.append(check, '附上截图');
      const controls = el('div', 'actions');
      controls.append(photo, button('取消', cancelCompose),
        button('确认关联', () => record('link', null, compose.anchor, composer), 'action primary'));
      composer.replaceChildren(header, el('p', 'quote compact', compose.link.body),
        el('p', 'meta', page.title + ' · ' + versionLabel(version) + ' · 共享对话和解决状态'), controls, feedback);
      return;
    }
    if (compose.move) {
      const controls = el('div', 'actions');
      const save = button('保存范围', () => record('move', null, compose.anchor, composer), 'action primary');
      save.disabled = Boolean(compose.adjusting);
      controls.append(button('取消', cancelCompose), save);
      composer.replaceChildren(areaHeader(), el('p', 'meta', '拖动蓝框四角调整范围，原来的附图会保留。'), controls, feedback);
      return;
    }
    if (area) {
      const form = editor();
      form.querySelector('textarea').placeholder = '写下这块区域的批注…';
      composer.replaceChildren(areaHeader(), form, feedback);
      return;
    }
    composer.replaceChildren(
      el('h2', '', '新批注'),
      el('div', 'quote compact', compose.anchor.description),
      el('p', 'meta', `当前 ${versionLabel(version)}`),
      editor(),
      feedback
    );
  }

  function positionFloating(surface, rect, pin) {
    const gap = 12;
    if (surface === card) {
      // Leave room for the default bottom toolbar when the card can't sit beside it.
      const bar = launcher.getBoundingClientRect();
      const stacked = !launcher.hidden && !launcher.classList.contains('moved') &&
        Math.max(bar.left, innerWidth - bar.right) < surface.offsetWidth + 2 * gap;
      surface.style.setProperty('--available-height', stacked ? Math.max(180, bar.top - 2 * gap) + 'px' : '100dvh');
    }
    const w = surface.offsetWidth, h = surface.offsetHeight;
    const bounds = [rect];
    let badge;
    if (surface === card) {
      // A control and its text can have separate pins on opposite edges.
      const nearby = { left: rect.left - gap, right: rect.right + gap, top: rect.top - gap, bottom: rect.bottom + gap };
      for (const marker of pinsById.values()) {
        if (marker.hidden) continue;
        const box = marker.getBoundingClientRect();
        if (marker === pin) badge = box;
        if (marker === pin || overlaps(nearby, box)) bounds.push(box);
      }
    }
    const right = Math.max(...bounds.map(box => box.right)) + gap;
    const left = Math.min(...bounds.map(box => box.left)) - gap - w;
    const below = Math.max(...bounds.map(box => box.bottom)) + gap;
    const above = Math.min(...bounds.map(box => box.top)) - gap - h;
    const preferLeft = badge ? badge.left + badge.width / 2 < rect.left + rect.width / 2 : rect.left > innerWidth - rect.right;
    let x, y;
    if (right + w <= innerWidth - gap || left >= gap) {
      x = left >= gap && (preferLeft || right + w > innerWidth - gap) ? left : right;
      y = badge ? badge.top - 14 : rect.top + (rect.height - h) / 2;
    } else if (surface === composer && below + h > innerHeight - gap && above < gap) {
      // On a narrow screen a very tall selection may leave no room outside it.
      // Keep the editor between its handles instead of covering the top corners.
      x = rect.left + (rect.width - w) / 2;
      y = rect.top + (rect.height - h) / 2;
    } else {
      x = rect.left;
      y = below + h <= innerHeight - gap || (above < gap && rect.top < innerHeight - rect.bottom) ? below : above;
    }
    x = Math.max(gap, Math.min(innerWidth - w - gap, x));
    y = Math.max(gap, Math.min(innerHeight - h - gap, y));
    if (surface === card && !launcher.hidden) {
      const bar = launcher.getBoundingClientRect();
      if (overlaps({ left: x, right: x + w, top: y, bottom: y + h }, bar)) {
        const choices = [[x, bar.top - gap - h], [x, bar.bottom + gap],
          [bar.left - gap - w, y], [bar.right + gap, y]];
        const free = choices.filter(([left, top]) => left >= gap && left + w <= innerWidth - gap &&
          top >= gap && top + h <= innerHeight - gap);
        const best = free.find(([left, top]) =>
          !overlaps({ left, top, right: left + w, bottom: top + h }, rect)) ?? free[0];
        if (best) [x, y] = best;
      }
    }
    surface.style.left = x + 'px';
    surface.style.top = y + 'px';
  }

  function viewportRect(rect, bounds = modal?.getBoundingClientRect()) {
    const left = Math.max(0, bounds?.left ?? 0, rect.left);
    const top = Math.max(0, bounds?.top ?? 0, rect.top);
    const right = Math.min(innerWidth, bounds?.right ?? innerWidth, rect.right);
    const bottom = Math.min(innerHeight, bounds?.bottom ?? innerHeight, rect.bottom);
    return right > left && bottom > top ? new DOMRect(left, top, right - left, bottom - top) : null;
  }

  function positionComposer() {
    const rect = compose.rect();
    const resizable = compose.anchor.kind !== 'quote';
    const selection = resizable ? viewportRect(rect) : rect;
    drawOutline(selection, null, resizable);
    if (compose.move || compose.link || compose.anchor.kind === 'area' ||
        (resizable && rect.bottom + composer.offsetHeight + 20 > innerHeight && rect.top < composer.offsetHeight + 20)) {
      positionFloating(composer, selection ?? rect);
      return;
    }
    const gap = 10;
    const width = composer.offsetWidth, height = composer.offsetHeight;
    const left = Math.min(innerWidth - width - gap, Math.max(gap, rect.left));
    const below = rect.bottom + gap;
    const top = below + height <= innerHeight - gap ? below : rect.top - height - gap;
    composer.style.left = `${left}px`;
    composer.style.top = `${Math.max(gap, Math.min(innerHeight - height - gap, top))}px`;
  }

  function clearCompose() {
    compose = null;
    composer.replaceChildren();
  }

  function cancelCompose() {
    if (composer.querySelector('button.close:disabled, textarea:disabled')) return;
    clearCompose();
    setIssue('');
    stopPick();
  }

  function versionLink(at) {
    return button(versionLabel(at), () => openVersion(at, 'overview'), 'link');
  }

  function selectSwatch(palette, id) {
    for (const swatch of palette.querySelectorAll('.pin-swatch')) {
      swatch.setAttribute('aria-pressed', String(swatch.dataset.color === id));
    }
  }

  function syncPinDetails(thread) {
    const selector = `[data-thread-id="${CSS.escape(thread.id)}"]`;
    const palette = shadow.querySelector(`.pin-palette${selector}`);
    if (palette) selectSwatch(palette, markColor(thread.pinColor).id);
    const badge = shadow.querySelector(`.num${selector}`);
    if (badge) tint(badge, thread.pinColor);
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
      const pin = pinsById.get(id);
      tint(pin, saved);
      pin.dataset.color = saved;
      syncPinDetails(thread);
      schedule();
    } catch (error) {
      if (active !== generation) return;
      feedback.textContent = `颜色未保存：${error.message}`;
      if (error instanceof DisconnectedPage) {
        if ([...replyDrafts.values()].some(draft => draft.body.trim() || draft.images.length)) feedback.append('刷新前请先复制未发送的回复。');
        feedback.append(' ', button('刷新原型页', () => location.reload(), 'link'));
      }
    } finally {
      palette.removeAttribute('aria-busy');
    }
  }

  function bindDetailMenu(trigger, menu) {
    menu.classList.add('detail-menu');
    menu.popover = 'auto';
    trigger.popoverTargetElement = menu;
    menu.addEventListener('beforetoggle', event => {
      if (event.newState === 'open') requestAnimationFrame(position);
    });

    function position() {
      if (!menu.matches(':popover-open')) return;
      const rect = trigger.getBoundingClientRect();
      const left = menu.classList.contains('pin-settings') ? rect.left : rect.right - menu.offsetWidth;
      menu.style.left = Math.max(8, Math.min(left, innerWidth - menu.offsetWidth - 8)) + 'px';
      const above = rect.bottom + menu.offsetHeight + 14 > innerHeight && rect.top > innerHeight - rect.bottom;
      menu.style.top = Math.max(8, Math.min(innerHeight - menu.offsetHeight - 8,
        above ? rect.top - menu.offsetHeight - 6 : rect.bottom + 6)) + 'px';
    }
  }

  const morePath = 'M4 12h.01M12 12h.01M20 12h.01';
  const trashPath = 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7';

  function detailActions(label, items) {
    const trigger = iconButton(label, morePath, () => {});
    trigger.classList.add('detail-more');
    const menu = el('div', 'detail-options');
    menu.setAttribute('aria-label', label);
    bindDetailMenu(trigger, menu);
    for (const [control, path] of items) {
      control.classList.add('menu-option');
      control.prepend(iconFor(path));
      menu.append(control);
    }
    menu.addEventListener('click', event => {
      if (event.target.closest('button:enabled')) menu.hidePopover();
    }, true);
    return { trigger, menu };
  }

  function renderPinPalette(thread, badge) {
    const settings = el('div', 'pin-settings');
    bindDetailMenu(badge, settings);
    const palette = el('div', 'pin-palette');
    palette.dataset.threadId = thread.id;
    palette.setAttribute('role', 'group');
    palette.setAttribute('aria-label', '标注颜色');
    const feedback = el('p', 'meta pin-feedback');
    feedback.setAttribute('role', 'status');
    for (const color of pinColors) {
      const swatch = colorButton(color.id, color.label, () => {
        if (settings.matches(':popover-open')) settings.hidePopover();
        if (swatch.getAttribute('aria-pressed') !== 'true') updatePinColor(thread.id, color.id, palette, feedback);
      });
      palette.append(swatch);
    }
    selectSwatch(palette, markColor(thread.pinColor).id);
    settings.append(palette);
    return { settings, feedback };
  }

  function showPhoto(img, title, parent) {
    const viewer = el('dialog', 'photo-viewer');
    viewer.setAttribute('aria-label', title);
    const close = closeButton(() => viewer.close());
    close.setAttribute('aria-label', '关闭大图');
    const header = el('div', 'line');
    header.append(el('strong', '', title), close);
    viewer.append(header, img.cloneNode());
    viewer.addEventListener('click', event => {
      if (event.target !== viewer) return;
      const box = viewer.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX >= box.right ||
          event.clientY < box.top || event.clientY >= box.bottom) viewer.close();
    });
    viewer.addEventListener('close', () => viewer.remove(), { once: true });
    parent.append(viewer);
    viewer.showModal();
  }

  function readPhoto(thread, targetId) {
    return send(targetId ? 'result-image' : 'location-image', { targetId, threadId: thread.id });
  }

  function imageSources(thread, owner) {
    return {
      color: markColor(thread.pinColor).value,
      loadImage: id => readMessageImage(thread.id, id, owner?.id),
      loadPhoto: () => readPhoto(thread, owner?.id)
    };
  }

  function prepareShare(thread, owner, mode) {
    return shareThread(thread, owner ?? page, mode, imageSources(thread, owner));
  }

  async function threadImage(thread, owner, mode) {
    return globalThis.prototypeNotesImage(await prepareShare(thread, owner, mode));
  }

  function reportThread({ thread, owner }) {
    return globalThis.prototypeNotesSharing.shareContent(thread, owner ?? page, 'thread', imageSources(thread, owner));
  }

  function copyImageButton(thread, owner) {
    const group = el('div', 'copy-group');
    const menu = el('div', 'copy-options');
    for (const [mode, label, icon] of [
      ['current', '复制当前批注', 'M8 18H6a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-6l-5 4z'],
      ['thread', '复制整段对话', 'M6 15 3 18v-4a3 3 0 0 1-2-3V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v1M11 9h9a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3v3l-4-3h-5a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3Z'],
      ['photo', '仅复制截图', picture]
    ]) {
      const item = button(label, () => exportImage(mode), 'menu-option');
      item.prepend(iconFor(icon));
      if (mode === 'current') item.append(iconFor('M5 12l5 5L20 7'));
      if (mode === 'photo' && !thread.attachmentId) {
        item.disabled = true;
        item.append(el('span', '', '无截图'));
      }
      menu.append(item);
    }
    if (view === 'thread') {
      const choose = iconButton('选择复制方式', picture, () => {});
      bindDetailMenu(choose, menu);
      group.append(choose, menu);
    } else {
      const copy = iconButton('复制批注为图片', picture, () => exportImage('current'));
      copy.title = '复制当前批注为图片';
      const more = iconButton('选择复制方式', 'M6 9l6 6 6-6', positionMenu);
      menu.popover = 'auto';
      more.popoverTargetElement = menu;
      group.append(copy, more, menu);
    }
    return group;

    function positionMenu(event) {
      const rect = event.currentTarget.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(innerWidth - 210, rect.right - 180)) + 'px';
      const above = innerHeight - rect.bottom < 148 && rect.top > innerHeight - rect.bottom;
      menu.style.top = above ? 'auto' : rect.bottom + 6 + 'px';
      menu.style.bottom = above ? innerHeight - rect.top + 6 + 'px' : 'auto';
    }

    async function exportImage(mode) {
      if (menu.matches(':popover-open')) menu.hidePopover();
      const header = group.closest('.line');
      header.parentElement.querySelector('.copy-result')?.remove();
      const feedback = el('div', 'copy-result', '正在生成图片…');
      feedback.setAttribute('role', 'status');
      header.after(feedback);
      const controls = group.querySelectorAll('.icon-button');
      for (const control of controls) control.disabled = true;
      const png = threadImage(thread, owner, mode);
      try {
        // Start the write within the click, before waiting for the saved attachment.
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
        feedback.textContent = '图片已复制，可以粘贴了';
        setTimeout(() => feedback.remove(), 2200);
      } catch {
        try {
          const blob = await png;
          feedback.textContent = '浏览器不允许复制图片。';
          feedback.append(button('下载 PNG', () => downloadFile(blob, 'DraftPins-' + thread.number + '.png'), 'link'));
        } catch (error) {
          feedback.textContent = '图片生成失败：' + error.message;
        }
      } finally {
        for (const control of controls) control.disabled = false;
      }
    }
  }

  function appendPhoto(target, thread, targetId) {
    if (!thread.attachmentId) return;
    const details = el('details', 'location-photo');
    const summary = el('summary', '', (view === 'thread' ? '查看原图 · ' : '看当时的位置 · ') + versionLabel(origin(thread).version));
    if (view === 'thread') summary.prepend(iconFor(picture));
    details.append(summary);
    details.addEventListener('toggle', async () => {
      if (!details.open || details.childElementCount > 1) return;
      const caption = el('p', 'meta', '正在读取本机截图…');
      details.append(caption);
      try {
        const data = await readPhoto(thread, targetId);
        if (!details.isConnected) return;
        const img = el('img');
        img.alt = '批注 ' + thread.number + ' 的原位置：' + origin(thread).anchor.description;
        img.src = data;
        const title = '批注 ' + thread.number + ' · ' + versionLabel(origin(thread).version) + ' 的位置截图';
        const enlarge = button('', () => showPhoto(img, title, details), 'photo-thumb');
        enlarge.setAttribute('aria-label', '查看大图');
        enlarge.append(img, el('span', '', '查看大图'));
        caption.replaceWith(enlarge);
      } catch (error) {
        caption.textContent = error.message;
      }
    });
    target.append(details);
  }

  function recordMeta(item, thread) {
    const meta = el('div', 'meta actions');
    const when = el('time', '', listTime(item.at, new Date()));
    when.dateTime = item.at;
    when.title = clock(item.at);
    meta.append(item.pageId && item.pageId !== page.id ? recordVersion(item, thread, page.id) : versionLink(item.version), '·', when);
    return meta;
  }

  function updateConversation(id, updated) {
    if (!updated) return forgetThread(id);
    const index = page.threads.findIndex(item => item.id === id);
    if (index === -1) return;
    page.threads[index] = updated;
    if (threadId === id || ['threads', 'version', 'review'].includes(view)) render();
    else {
      hidePreview();
      renderPins();
      schedule(true);
    }
  }

  async function changeResolution(thread, trigger, action, options = {}) {
    const active = generation;
    trigger.disabled = true;
    try {
      const updated = await send('change-solutions', {
        threadId: thread.id, version, revision: thread.solutionRevision ?? 0, action, ...options
      });
      if (active !== generation) return;
      if (options.body) solutionDrafts.delete(thread.id);
      setIssue('');
      updateConversation(thread.id, updated);
    } catch (error) {
      if (active === generation) setIssue(error.message);
      trigger.disabled = false;
    }
  }

  function addSolutionButton(thread) {
    const start = button('＋ 添加解决方案', () => {
      const surface = start.closest('.thread-card, .drawer');
      const form = el('form', 'form resolution-form');
      const body = el('textarea');
      body.placeholder = '写下一条已确认的规则或处理方式…';
      body.setAttribute('aria-label', '解决方案');
      body.required = true;
      body.maxLength = 10000;
      const draft = solutionDrafts.get(thread.id);
      body.value = draft?.body ?? '';
      const save = el('button', 'action primary', '保存方案');
      save.type = 'submit';
      save.disabled = !body.value.trim();
      body.addEventListener('input', () => {
        solutionDrafts.set(thread.id, { body: body.value, format: form.dataset.format });
        save.disabled = !body.value.trim();
      });
      const cancel = button('取消', () => {
        solutionDrafts.delete(thread.id);
        setIssue('');
        render();
        surface.querySelector('.resolve-button')?.focus({ preventScroll: true });
      }, 'action cancel-edit');
      const actions = el('div', 'actions');
      actions.append(cancel, save);
      form.append(el('strong', '', '添加解决方案'), body, actions);
      formatEditor(form, body, actions, draft?.format);
      form.addEventListener('submit', event => {
        event.preventDefault();
        if (!save.disabled) changeResolution(thread, save, 'add', { body: body.value, format: form.dataset.format });
      });
      surface.querySelector('.reply-form').replaceWith(form);
      body.focus({ preventScroll: true });
      schedule();
    }, 'link resolve-button');
    start.disabled = !version;
    return start;
  }

  function appendResolution(parent, thread, { readOnly = false, statusRow } = {}) {
    const { resolution, solutions = [], resolutionHistory = [] } = thread;
    if (readOnly && !resolution && !solutions.length && !resolutionHistory.length) return;
    const block = el('section', 'resolution');
    block.dataset.state = solutionStatus(thread);
    function stamp(item, label) {
      const meta = el('div', 'meta');
      const when = el('time', '', listTime(item.at, new Date()));
      when.dateTime = item.at;
      when.title = clock(item.at);
      meta.append(label + recordVersion(item, thread, page.id) + ' · ', when);
      return meta;
    }
    if (resolution || solutions.length) {
      const line = statusRow ?? el('div', 'line');
      const label = resolution ? '✓ 已解决' : '部分解决';
      line.append(el('strong', resolution ? 'solved-label' : 'partial-label',
        label + (solutions.length ? ' · ' + solutions.length + ' 条方案' : '')));
      if (resolution && !readOnly) {
        const reopen = button('重新打开', () => changeResolution(thread, reopen, 'reopen'), 'link reopen');
        reopen.disabled = !version;
        line.append(reopen);
      }
      if (!statusRow) {
        block.append(line);
        if (resolution) block.append(stamp(resolution, '全部解决 · '));
      }
    }
    if (solutions.length) {
      if (statusRow) block.append(el('strong', 'solutions-title', '解决方案'));
      const list = el('ol', 'solutions');
      for (const solution of [...solutions].reverse()) {
        const entry = el('li');
        const line = el('div', 'line');
        line.append(stamp(solution, solution.reply ? '采纳回复（' + versionLabel(solution.reply.version) + '） · ' : '手写 · '));
        if (!readOnly && !resolution) {
          const withdraw = button('撤销', () => changeResolution(thread, withdraw, 'withdraw', {
            solutionId: solution.id
          }), 'link withdraw');
          withdraw.title = '仅撤销这条方案，保留历史记录';
          withdraw.disabled = !version;
          line.append(withdraw);
        }
        entry.append(renderMessage(solution), line);
        list.append(entry);
      }
      block.append(list);
    }
    if (!resolution && !readOnly) {
      const actions = el('div', 'line solution-actions');
      const finish = button('标记全部已解决', () => changeResolution(thread, finish, 'finish'), 'link finish');
      finish.prepend(iconFor('M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12l3 3 5-6'));
      finish.disabled = !version;
      actions.append(addSolutionButton(thread), finish);
      (statusRow ?? block).append(actions);
    }
    if (statusRow && resolution) {
      const log = stamp(resolution, '');
      log.classList.add('resolved-log');
      log.prepend(iconFor('M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12l3 3 5-6'));
      log.append('标记为已解决');
      block.append(log);
    }
    if (resolutionHistory.length) {
      const history = el('details', 'resolution-history');
      history.append(el('summary', '', '解决记录 · ' + resolutionHistory.length));
      for (const entry of [...resolutionHistory].reverse()) {
        history.append(stamp(entry, entry.withdrawn ? '已添加 · ' : '全部解决 · '));
        if (entry.body) history.append(renderMessage(entry));
        history.append(entry.withdrawn ? stamp(entry.withdrawn, '撤销方案 · ') : stamp(entry.reopened, '重新打开 · '));
      }
      history.addEventListener('toggle', () => schedule());
      block.append(history);
    }
    if (block.childElementCount) parent.append(block);
  }

  function messageDeletion(thread, item, row, first, last) {
    const confirm = el('div', 'reply-confirm actions');
    confirm.hidden = true;
    const remove = button(last ? '删除批注' : first ? '删除首条' : '删除回复', () => {
      confirm.hidden = false;
      if (!row.querySelector('.detail-more')) remove.hidden = true;
      cancel.focus();
    }, 'delete-link');
    const cancel = button('取消', () => {
      confirm.hidden = true;
      remove.hidden = false;
      (row.querySelector('.detail-more') ?? remove).focus();
    });
    const erase = button('确认删除', async () => {
      const active = generation;
      erase.disabled = cancel.disabled = true;
      try {
        const updated = await send('delete-message', {
          threadId: thread.id, at: item.at, revision: item.edits?.length ?? 0, last, locationCount: thread.locations?.length ?? 1
        });
        if (active !== generation) return;
        const surface = row.closest('.thread-card, .drawer');
        updateConversation(thread.id, updated);
        surface?.querySelector('.reply-form textarea')?.focus({ preventScroll: true });
      } catch (error) {
        if (active === generation) setIssue(error.message);
        erase.disabled = cancel.disabled = false;
      }
    }, 'action danger');
    let question = '只删除这条回复？';
    if (last) question = thread.resolution || thread.solutions?.length || thread.resolutionHistory?.length
      ? '这是最后一条，删除后解决记录、标记和附图也会移除。' : '这是最后一条，删除后标记和附图也会移除。';
    else if (first) question = (item.edits?.length ? '删除首条及其修改记录？' : '只删除首条？') + '回复、标记和附图会保留。';
    if (!last && [item, ...item.edits ?? []].some(entry => entry.imageIds?.length)) {
      question = first ? '删除首条及其图片和修改记录？回复、标记和位置截图会保留。' : '删除这条回复及其图片？';
    }
    if (last && linked(thread)) question = '删除最后一条消息将同时删除 ' + thread.locations.length + ' 个页面的标记、附图和解决记录。';
    if (!last && solutionsOf(thread).some(entry => entry.reply?.at === item.at)) question += '已采纳的解决方案会保留。';
    confirm.append(el('span', '', question), cancel, erase);
    row.append(confirm);
    return remove;
  }

  function conversation(thread, metadata = recordMeta) {
    const messages = el('ol', 'conversation');
    messages.setAttribute('aria-label', '批注对话');
    const entries = messagesOf(thread);
    const messageNodes = new Map();
    const detail = view === 'thread';
    for (const item of entries) {
      const row = el('li');
      const meta = metadata(latest(item), thread);
      if (detail) {
        const agent = latest(item).agentId;
        const author = el('strong', agent ? 'agent-label' : 'self-label', agent ? 'Agent' : '我');
        author.prepend(iconFor(agent
          ? 'M10 4c1 7 2 8 9 9-7 1-8 2-9 9-1-7-2-8-9-9 7-1 8-2 9-9ZM19 1v6m-3-3h6'
          : 'M15.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M5 20a7 6 0 0 1 14 0'));
        meta.prepend(author);
        row.append(meta);
      } else if (latest(item).agentId) meta.prepend(el('span', 'agent-label', 'Agent'));
      if (item.kind === 'correct' || item.kind === 'verify') meta.prepend(item.kind === 'correct' ? '更正' : '核对');
      if (item.quote) {
        const source = quotedMessage(thread, item.quote);
        const original = messageNodes.get(source);
        if (source && original) {
          const jump = button(excerpt(source), () => {
            const history = original.closest('details');
            if (history) history.open = true;
            original.scrollIntoView({ block: 'nearest' });
            original.animate([{ backgroundColor: '#ffedb3' }, { backgroundColor: 'transparent' }], 1400);
          }, 'quote-text');
          jump.title = '查看原消息 · ' + versionLabel(source.version) + ' · ' + clock(source.at);
          row.append(jump);
        } else row.append(el('span', 'quote-text', '引用的消息已删除'));
      }
      if (item === entries[0] && latest(item).format === 'markdown' && view === 'card') {
        const anchor = placement(thread).anchor;
        const context = el('div', 'pin-context');
        context.append(el('strong', '', '批注位置：'), listLocation(anchor));
        row.append(context);
      }
      const body = renderMessage(latest(item));
      messageNodes.set(latest(item), body);
      row.append(body);
      appendImages(row, thread, latest(item));
      if (!detail) row.append(meta);
      if (view !== 'search-preview') {
        const reply = button('引用回复', () => {
          const form = row.closest('.thread-card, .drawer').querySelector('.reply-form');
          if (!form || form.hidden || form.querySelector('textarea').disabled) return;
          replyQuotes.set(thread.id, { at: item.at, revision: item.edits?.length ?? 0 });
          showQuote(form, thread);
          form.querySelector('textarea').focus();
          schedule();
        }, 'quote-action');
        reply.disabled = !version;
        const actions = el('span', 'message-actions');
        const options = [];
        if (!thread.resolution && item.kind !== 'create' && latest(item).body) {
          const reply = { at: item.at, revision: item.edits?.length ?? 0 };
          if (thread.solutions?.some(entry => entry.reply?.at === reply.at && entry.reply.revision === reply.revision)) {
            actions.append(el('span', 'adopted', '已采纳'));
          } else {
            const adopt = button('设为解决方案', () => changeResolution(thread, adopt, 'add', { reply }), 'adopt');
            adopt.disabled = !version;
            if (detail) options.push([adopt, 'M4 12l5 5L20 6']);
            else actions.append(adopt);
          }
        }
        const first = item === entries[0];
        const remove = messageDeletion(thread, item, row, first, entries.length === 1);
        if (detail) {
          reply.prepend(iconFor('M10 5l-7 6 7 6v-4c6 0 9 2 11 6 0-8-4-10-11-10Z'));
          options.push([remove, trashPath]);
          const { trigger, menu } = detailActions(first ? '首条批注操作' : '回复操作', options);
          actions.append(reply, trigger, menu);
        } else actions.append(reply, remove);
        meta.append(actions);
      }
      if (item.edits?.length) {
        const history = el('details', 'edit-history');
        history.append(el('summary', '', '已编辑 · 查看修改记录'));
        for (const revision of [item, ...item.edits]) {
          const previous = renderMessage(revision);
          if (revision !== latest(item)) messageNodes.set(revision, previous);
          const revisionMeta = metadata(revision, thread);
          if (revision.agentId) revisionMeta.prepend(el('span', 'agent-label', 'Agent'));
          history.append(revisionMeta, previous);
          appendImages(history, thread, revision);
        }
        row.append(history);
      }
      messages.append(row);
    }
    return messages;
  }

  function editButton(thread) {
    const edit = iconButton('编辑批注', pencilPath, () => {
      const first = firstMessage(thread);
      const form = el('form', 'edit-form');
      const header = el('div', 'line');
      function cancel() {
        setIssue('');
        render();
        shadow.querySelector('.edit-button')?.focus({ preventScroll: true });
      }
      header.append(el('strong', '', '编辑批注'), closeButton(cancel));
      const body = el('textarea');
      body.setAttribute('aria-label', '修改批注内容');
      body.value = latest(first).body;
      body.maxLength = 10000;
      const footer = el('div', 'actions');
      const note = el('span', 'meta actions', '保留修改记录');
      note.prepend(iconFor('M3 5v6h6M3 11a9 9 0 1 1 2 7M12 7v5l3 2'));
      const save = el('button', 'action primary', '保存修改');
      save.type = 'submit';
      footer.append(note, button('取消', cancel, 'action cancel-edit'), save);
      form.append(header, body, footer);
      const images = imageEditor(form, body, save, footer, { current: latest(first) });
      form.addEventListener('submit', event => {
        event.preventDefault();
        if (!save.disabled) record('edit', body.value, null, form, first, images);
      });
      if (view === 'card') {
        launcher.hidden = true;
        card.replaceChildren(form, status);
      } else {
        edit.hidden = true;
        content.querySelector('.conversation > li').replaceChildren(form);
        drawer.querySelector('.reply-form').hidden = true;
      }
      body.focus({ preventScroll: true });
      body.setSelectionRange(body.value.length, body.value.length);
      form.scrollIntoView({ block: 'nearest' });
    });
    edit.classList.add('edit-button');
    edit.disabled = !version;
    return edit;
  }

  function appendLocations(parent, thread, readOnly = false) {
    if (page.groupId === 'personal') return;
    const section = el('section', 'linked-pages');
    const header = el('div', 'line');
    if (linked(thread)) {
      const label = el('span', 'actions', '关联 ' + thread.locations.length + ' 个页面');
      label.prepend(chainIcon());
      header.append(label);
    }
    if (!readOnly && view !== 'thread') {
      const link = button('关联其他页面', () => beginLink(thread), 'link add-location');
      if (!linked(thread)) link.prepend(chainIcon());
      else link.prepend('＋ ');
      link.setAttribute('aria-label', '关联其他页面');
      header.append(link);
    }
    section.append(header);
    if (linked(thread)) {
      const list = el('div', 'locations');
      for (const place of thread.locations) {
        const here = place.pageId === page.id;
        const row = el('div', 'line location-row');
        const name = [place.title, place.layer, place.description].filter(Boolean).join(' › ');
        const target = here ? el('span', '', name) : button(name, async () => {
          try {
            await send('visit-result', { targetId: place.pageId, threadId: thread.id });
          } catch (error) { setIssue(error.message); }
        }, 'link');
        target.classList.add('location-name');
        target.title = name + ' · ' + versionLabel(place.version);
        row.append(target);
        if (!here) row.append(el('span', 'meta', '↗'));
        else if (readOnly) row.append(el('span', 'meta', '当前'));
        else {
          const detach = button('取消关联', () => {
            confirm.hidden = false;
            detach.hidden = true;
          }, 'delete-link');
          const confirm = el('div', 'detach-confirm');
          confirm.hidden = true;
          const keep = button('取消', () => { confirm.hidden = true; detach.hidden = false; }, 'link');
          const remove = button('确认取消关联', async () => {
            const active = generation;
            remove.disabled = true;
            try {
              await send('unlink', { threadId: thread.id });
              if (active === generation) forgetThread(thread.id);
            } catch (error) { setIssue(error.message); remove.disabled = false; }
          }, 'link');
          confirm.append(el('p', 'meta', '仅移除本页标记和附图。其他页面的对话会保留。'), keep, remove);
          row.append(el('span', 'meta', '当前'), detach);
          list.append(row, confirm);
          continue;
        }
        list.append(row);
      }
      section.append(list);
    }
    if (header.childElementCount) parent.append(section);
  }

  function renderCard() {
    const thread = page.threads.find(item => item.id === threadId);
    const header = el('div', 'line card-header');
    const tools = el('div', 'actions');
    if (version && placement(thread).anchor.kind === 'area') {
      tools.append(iconButton('调整范围', areaPath, () => adjustArea(thread)));
    }
    const expand = iconButton('展开全文', 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5', () => {
      card.classList.toggle('expanded');
      updateExpand();
      schedule();
    });
    expand.classList.add('expand-card');
    function updateExpand() {
      const expanded = card.classList.contains('expanded');
      expand.title = expanded ? '收起全文' : '展开全文';
      expand.setAttribute('aria-label', expand.title);
      expand.setAttribute('aria-expanded', String(expanded));
    }
    updateExpand();
    tools.append(copyImageButton(thread), editButton(thread), expand,
      iconButton('在侧栏打开', 'M3 5h18v14H3zM15 5v14', () => openThread(thread.id)),
      closeButton(closeDrawer));
    const title = el('strong', '', '批注');
    const badge = el('span', 'num', thread.number);
    badge.dataset.threadId = thread.id;
    tint(badge, thread.pinColor);
    title.prepend(badge);
    header.append(title, tools);
    card.append(header);
    appendLocations(card, thread);
    appendMemos(card, thread);
    appendResolution(card, thread);
    card.append(conversation(thread), editor(thread.id), status);
    const rect = visibleTarget(matches.get(thread.id))?.rect;
    if (rect) positionFloating(card, rect, pinsById.get(thread.id));
  }

  function clearThreadDrafts(id) {
    replyDrafts.delete(id);
    replyQuotes.delete(id);
    solutionDrafts.delete(id);
  }

  function forgetThread(id) {
    page.threads = page.threads.filter(thread => thread.id !== id);
    clearThreadDrafts(id);
    for (const review of reviews.values()) {
      if (review.items) review.items = review.items.filter(item => item.id !== id);
    }
    for (const visit of page.visits) {
      if (visit.review) visit.review = visit.review.filter(item => item.id !== id);
    }
    if (versionReturn?.threadId === id) versionReturn = { view: 'threads', timelineOpen: false };
    if (threadId === id) {
      if (compose?.move) clearCompose();
      threadId = undefined;
      if (view === 'card') panel = false;
      if (view === 'thread' || view === 'card') view = 'threads';
      if (pick?.move) pick = null;
      revealing = false;
    }
    if (highlight === id) { highlight = null; drawOutline(null); }
    render();
  }

  function renderThread() {
    const thread = page.threads.find(item => item.id === threadId);
    if (!thread) return;
    const nav = el('div', 'line thread-nav');
    const confirm = el('div', 'delete-confirm');
    confirm.hidden = true;
    const remove = button('删除整段对话', () => {
      confirm.hidden = false;
      cancel.focus();
    }, 'delete-link');
    const cancel = button('取消', () => {
      confirm.hidden = true;
      trigger.focus();
    });
    const erase = button('确认删除', async () => {
      const active = generation;
      erase.disabled = cancel.disabled = true;
      try {
        await send('delete-thread', { threadId: thread.id, locationCount: thread.locations?.length ?? 1 });
        if (active === generation) {
          setIssue('');
          forgetThread(thread.id);
          drawer.querySelector('.thread-search input, .tabs [aria-pressed=true]')?.focus({ preventScroll: true });
        }
      } catch (error) {
        if (active === generation) setIssue(error.message);
        erase.disabled = cancel.disabled = false;
      }
    }, 'action danger');
    const actionsRow = el('div', 'actions');
    actionsRow.append(cancel, erase);
    confirm.append(el('strong', '', '删除批注 #' + thread.number + '？'),
      el('p', 'meta', linked(thread) ? '将从 ' + thread.locations.length + ' 个页面删除这条批注、回复、解决记录和附图，无法撤销。'
        : '这条批注、回复、解决记录和附图都会删除，无法撤销。'), actionsRow);
    const current = placement(thread);
    const options = [];
    if (page.groupId !== 'personal') {
      options.push([button('关联其他页面', () => beginLink(thread), 'add-location'), chainPath]);
    }
    const move = button('重新选位置', () => startPick(true), 'pick-entry');
    move.disabled = !version;
    options.push([move, 'M3 10V3h7m4 0h7v7m0 4v7h-7m-4 0H3v-7M12 8v8m-4-4h8']);
    if (version && current.anchor.kind !== 'quote' && matches.get(thread.id)?.node) {
      options.push([button('调整范围', () => adjustArea(thread), ''), areaPath]);
    }
    options.push([remove, trashPath]);
    const { trigger, menu } = detailActions('更多操作', options);
    const tools = el('div', 'actions');
    tools.append(copyImageButton(thread), editButton(thread), trigger, menu);
    nav.append(button(backToReview ? '‹ 返回复查' : `‹ ${layerListLabel()}`, () => {
      view = backToReview ? 'review' : 'threads';
      backToReview = false;
      highlight = null;
      drawOutline(null);
      render();
    }, 'link'), tools);
    content.append(nav, confirm);
    const target = el('section', 'target-card');
    const identity = el('div', 'target-heading');
    const badge = el('button', 'num', '#' + thread.number);
    badge.type = 'button';
    badge.dataset.threadId = thread.id;
    badge.title = '修改标注颜色';
    badge.setAttribute('aria-label', '修改标注颜色');
    badge.setAttribute('aria-description', '批注 #' + thread.number);
    tint(badge, thread.pinColor);
    const { settings, feedback } = renderPinPalette(thread, badge);
    identity.append(badge, settings);
    const targetName = el('h2', 'target-name', listLocation(current.anchor, matches.get(thread.id)?.node));
    targetName.title = current.anchor.description;
    const label = el('div', 'meta uncertain');
    rowStatus.set(thread.id, { label, group: label });
    const actions = el('div', 'actions target-actions');
    locateButton = button('在页面上定位', () => locate(thread.id), 'locate');
    locateButton.prepend(iconFor('M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M12 1v5m0 12v5M1 12h5m12 0h5M13.5 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0'));
    locateButton.disabled = !matches.get(thread.id)?.node;
    actions.append(locateButton);
    appendPhoto(actions, thread);
    target.append(identity, feedback);
    const { documentContext, prefix, suffix, exact } = current.anchor;
    if (documentContext) {
      const { section, row, column } = documentContext;
      const path = [section?.split(' › ').slice(-2).join(' › '), row, column].filter(Boolean).join(' › ');
      if (path) {
        const location = el('div', 'meta document-path', path);
        location.title = [section, row, column].filter(Boolean).join(' › ');
        target.append(location);
      }
    }
    target.append(targetName);
    if (documentContext && (prefix || suffix || exact.length > 60)) {
      const quote = targetName.textContent;
      const toggle = button('查看上下文', () => {
        const show = targetName.classList.toggle('document-excerpt');
        toggle.setAttribute('aria-expanded', String(show));
        toggle.textContent = show ? '收起上下文' : '查看上下文';
        if (show) targetName.replaceChildren(prefix, el('strong', '', exact), suffix);
        else targetName.textContent = quote;
      }, 'link excerpt-toggle');
      toggle.setAttribute('aria-expanded', 'false');
      actions.append(toggle);
    }
    target.append(label, actions);
    content.append(target);
    appendLocations(content, thread);
    appendMemos(content, thread);
    content.append(conversation(thread));
    appendResolution(content, thread, { statusRow: identity });
    content.addEventListener('scroll', event => {
      event.currentTarget.querySelector('.detail-menu:popover-open')?.hidePopover();
    });

    if (current !== origin(thread)) {
      const history = el('details', 'location-history');
      history.open = timelineOpen;
      history.addEventListener('toggle', () => { if (history.isConnected) timelineOpen = history.open; });
      const entries = el('ol', 'timeline');
      for (const item of positions(thread)) {
        const row = el('li');
        row.append(recordMeta(item), el('p', 'note',
          `${item === origin(thread) ? '原位置' : '移至'}：${item.anchor.description}`));
        entries.append(row);
      }
      history.append(el('summary', '', '位置变更记录'), entries);
      content.append(history);
    }
    content.after(editor(thread.id));
  }

  function mergeReviews(visits) {
    for (const update of visits) {
      const visit = page.visits.find(item => item.at === update.at);
      if (visit) visit.review = update.review;
    }
  }

  // Group by conversation so two changes to the same target count as one task.
  function pendingReviews(threads) {
    const ids = new Set(threads.map(thread => thread.id));
    const groups = new Map();
    for (const visit of page.visits) {
      for (const item of visit.review ?? []) {
        if (item.confirmed || !ids.has(item.id)) continue;
        if (!groups.has(item.id)) groups.set(item.id, []);
        groups.get(item.id).push({ visit, item });
      }
    }
    return groups;
  }

  async function readReview(visit, source, persist = false) {
    const pending = persist && visit.review && visit.pendingReviewIds;
    if ((!pending && visit.review) || (!persist && reviews.get(visit.at)?.items)) return;
    const threads = pending ? page.threads.filter(thread => pending.includes(thread.id)) : page.threads;
    if (pending && !threads.length) return;
    const active = generation;
    try {
      const [before, after] = await Promise.all([
        send('snapshot', { version: visit.from }), source ?? send('snapshot', { version: visit.to })
      ]);
      if (active !== generation) return;
      const items = globalThis.prototypeNotesReview(before, after, threads, visit);
      if (!persist) reviews.set(visit.at, { items });
      else {
        const saved = await send('save-review', { at: visit.at, items, compared: pending ? threads.map(t => t.id) : undefined });
        if (active === generation) mergeReviews(saved);
      }
    } catch (error) {
      if (active === generation) reviews.set(visit.at, { error: error.message });
    }
  }

  async function openReview(visit) {
    highlight = null;
    drawOutline(null);
    revealing = false;
    panel = true;
    view = 'review';
    reviewVisit = visit;
    render();
    if (!visit) return;
    await readReview(visit);
    if (view === 'review' && reviewVisit === visit) render();
  }

  function reviewRow(thread, changes, historical) {
    const row = el('div', 'review-item');
    const first = firstMessage(thread);
    const { visit, item } = changes.at(-1);
    const revision = historical ? first.edits?.findLast(edit => edit.at <= visit.at) ?? first : latest(first);
    const body = historical && revision.at > visit.at ? '首条批注已删除' : excerpt(revision);
    const link = button('#' + thread.number + '　' + body, () => openThread(thread.id), 'link thread-body');
    if (modal && !threadsHere().some(entry => entry.id === thread.id)) link.disabled = true;
    row.append(link);
    for (const { visit, item } of changes) {
      const prefix = historical ? '' : `V${visit.from} → V${visit.to} · `;
      row.append(el('p', 'meta', prefix + item.reason));
    }
    if (item.confirmed) row.append(el('span', 'meta checked', '✓ 已复查'));
    else if (visit.review) {
      const confirm = button('确认已复查', async () => {
        const active = generation;
        confirm.disabled = true;
        try {
          const saved = await send('confirm-review', {
            threadId: thread.id, visits: changes.map(change => change.visit.at)
          });
          if (active !== generation) return;
          mergeReviews(saved);
          if (view === 'review' && panel) render();
          else schedule(true);
        } catch (error) {
          if (active === generation) setIssue(error.message);
          confirm.disabled = false;
        }
      }, 'action check-review');
      row.append(confirm);
    }
    return row;
  }

  function renderReview() {
    if (!reviewVisit) {
      const threads = threadsHere();
      const groups = pendingReviews(threads);
      content.append(el('h2', 'pending-title', groups.size ? `待复查 · ${groups.size} 条批注` : '已全部复查'));
      for (const thread of threads) {
        const changes = groups.get(thread.id);
        if (changes) content.append(reviewRow(thread, changes, false));
      }
      if (!groups.size) content.append(el('p', 'meta', '可以在「版本历史」里回看每次变化。'));
      return;
    }
    const visit = page.visits.find(entry => entry.at === reviewVisit.at);
    const report = visit.review ? { items: visit.review } : reviews.get(visit.at);
    content.append(button('‹ 版本历史', () => { view = 'history'; render(); }, 'link'),
      el('h2', '', versionLabel(visit.from) + ' → ' + versionLabel(visit.to) + ' · 批注复查'),
      el('time', 'meta', clock(visit.at)));
    if (!report || report.error || !report.items.length) {
      content.append(el('p', 'meta', !report ? '正在对比两版 HTML…' : report.error ?
        '无法比较当时的位置：' + report.error : '两版 HTML 中，没有发现能确认的位置或文字变化。'));
      return;
    }
    for (const item of report.items) {
      const thread = page.threads.find(entry => entry.id === item.id);
      if (thread) content.append(reviewRow(thread, [{ visit, item }], true));
    }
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
      actions.append(button('查看版本', () => openVersion(item.number, 'overview'), 'link'));
      if (item.firstFrom) actions.append(button(`与 ${versionLabel(item.firstFrom)} 对比`, () => openVersion(item.number, 'diff'), 'link'));
      if (item.firstFrom) {
        const visit = page.visits.find(v => v.kind === 'new' && v.to === item.number);
        actions.append(button('批注复查', () => openReview(visit), 'link'));
      }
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
        row.append(button('批注复查', () => openReview(item), 'link'));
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
    if (mode !== 'diff') return;
    try {
      const [before, after] = await Promise.all([send('snapshot', { version: from }), send('snapshot', { version: target })]);
      selection.rows = diff(before, after);
    } catch (error) {
      selection.error = error.message;
    }
    if (historyView === selection && view === 'version') render();
  }

  let versionReturn;
  function renderVersion() {
    const selection = historyView;
    const { item, from, mode, rows, error } = selection;
    const comparing = mode === 'diff';
    const today = new Date();
    const backLabel = { thread: '返回批注', card: '返回批注', threads: layerListLabel(), history: '版本历史', review: '批注复查' }[versionReturn.view];
    content.append(button('‹ ' + backLabel, () => {
      ({ view, threadId, timelineOpen } = versionReturn);
      render();
    }, 'link version-back'));

    const header = el('div', 'version-heading');
    const title = el('h2', '', comparing ? `${versionLabel(from)} → ${versionLabel(item.number)}` : `版本 ${versionLabel(item.number)}`);
    const when = el('time', 'meta', '首次发现 · ' + listTime(item.firstSeenAt, today));
    when.dateTime = item.firstSeenAt;
    when.title = clock(item.firstSeenAt);
    header.append(title, when);
    if (from) header.append(button(comparing ? '查看完整 HTML' : '与 ' + versionLabel(from) + ' 对比',
      () => openVersion(item.number, comparing ? 'source' : 'diff', from), 'link'));
    content.append(header);

    if (comparing) {
      if (error) content.append(el('p', 'uncertain', error));
      else if (!rows) content.append(el('p', 'meta', '正在对比两版 HTML…'));
      else {
        const code = el('pre', 'diff');
        code.tabIndex = 0;
        for (const [sign, line] of rows) {
          code.append(el('span', sign === '+' ? 'plus' : sign === '−' ? 'minus' : '', `${sign}  ${line}`));
        }
        if (!rows.length) code.textContent = '无可显示的行差异，请查看完整 HTML。';
        content.append(code);
      }
    } else {
      const details = el('details', 'version-source');
      const code = el('pre', 'diff', '正在读取本地快照…');
      code.tabIndex = 0;
      details.append(el('summary', '', 'HTML 源码'), code);
      details.open = selection.sourceOpen ?? mode === 'source';
      details.addEventListener('toggle', async () => {
        if (!details.isConnected) return;
        selection.sourceOpen = details.open;
        if (!details.open) return;
        try {
          selection.snapshot ??= send('snapshot', { version: item.number });
          code.textContent = await selection.snapshot;
        } catch (error) {
          selection.snapshot = null;
          code.textContent = error.message;
        }
      });
      content.append(details);
    }

    const threads = threadsHere().filter(thread => origin(thread).version === item.number);
    const heading = el('h3', 'version-notes-title', modal ? '这个弹窗在此版本的批注' : '这个版本的批注');
    heading.append(el('span', 'meta', String(threads.length)));
    content.append(heading);
    if (!threads.length) {
      content.append(el('p', 'meta', '没有在这个版本新写的批注。'));
      return;
    }
    const list = el('ul', 'list');
    for (const thread of [...threads].reverse()) {
      const row = el('li');
      row.append(threadButton(thread, today, true));
      list.append(row);
    }
    content.append(list);
  }
})();
