// Injected only on enabled pages. Keep both entry points in DraftPins'
// existing closed shadow root and the conversation in an extension frame.
(() => {
  const entry = globalThis.prototypeNotesEntry;
  if (entry.hideSelection) return;
  const documentKey = crypto.randomUUID();
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    .chat-window{position:fixed;z-index:10;margin:0;padding:0;
      background:white;border:1px solid #dfdce4;border-radius:20px;box-sizing:border-box;
      box-shadow:0 16px 56px #201c1926,0 3px 12px #201c1914;pointer-events:auto;color-scheme:light}
    @media(prefers-reduced-motion:no-preference){
      .chat-window{animation:chat-open .16s ease-out;transform-origin:bottom right}
      @keyframes chat-open{from{opacity:0;transform:translateY(6px) scale(.98)}}
    }
    .quote-actions,.quote-menu{background:#fff;color:#242425;border:1px solid #e4e2e7;
      box-shadow:0 4px 20px #1c19231a,0 1px 4px #1c192312;font:13px/1.5 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;
      border-radius:12px;padding:4px;pointer-events:auto;box-sizing:border-box}
    .quote-actions{position:fixed;inset:auto;margin:0;overflow:visible;user-select:none}
    .quote-actions:popover-open{display:flex;align-items:center;gap:2px}
    .quote-actions button{display:flex;align-items:center;gap:6px;white-space:nowrap;
      padding:0 10px;min-height:30px;border-radius:8px;border:0;cursor:pointer;background:none;
      color:inherit;font:inherit;font-weight:550}
    .quote-actions button:hover,.quote-actions button:focus-visible{background:#f4f3f6}
    .quote-actions .ask,.quote-actions .choices{color:#6844a2}
    .quote-actions .ask{padding-right:4px}
    .quote-actions .choices{padding:0 6px}
    .quote-actions .divider{height:16px;width:1px;background:#e7e4e9}
    .quote-menu{position:absolute;width:min(254px,100vw - 16px);overflow:auto;overscroll-behavior:contain}
    .quote-menu button{width:100%;min-height:34px}
    .quote-menu button span{overflow:hidden;text-overflow:ellipsis}
    .quote-menu [aria-pressed=true]{color:#6844a2;background:#f4f0fb}
    .quote-menu [aria-pressed=true]::after{content:"✓";margin-left:auto}
    .quote-menu small{display:block;color:#69696e;padding:6px 10px;border-top:1px solid #eee;margin-top:3px}
    .quote-menu .failure{color:#ab2535}
  `);

  let bar;
  function hide() {
    bar?.remove();
    bar = null;
  }
  entry.hideSelection = hide;

  // Keep the user's preferred rectangle when the frame is minimized or
  // the viewport shrinks. Until the first drag, follow the launcher.
  let panel, preferred, maximized = false;
  const margin = 12, minWidth = 320, minHeight = 360;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function defaultBox(trigger) {
    const bar = trigger.parentElement;
    const rect = bar.getBoundingClientRect();
    const above = rect.top >= innerHeight - rect.bottom;
    const gap = Math.round(12 + (above ? innerHeight - rect.top : rect.bottom));
    const width = clamp(innerWidth - 32, minWidth, 400);
    const height = Math.min(612, Math.max(minHeight, innerHeight - gap - 16));
    const right = bar.classList.contains('quick-tools') ? Math.round(rect.right) : innerWidth - 16;
    return {
      left: clamp(right - width, 16, innerWidth - width - 16),
      top: above ? innerHeight - gap - height : gap, width, height
    };
  }

  function place(box) {
    const width = Math.min(box.width, Math.max(1, innerWidth - margin * 2));
    const height = Math.min(box.height, Math.max(1, innerHeight - margin * 2));
    const left = clamp(box.left, margin, innerWidth - width - margin);
    const top = clamp(box.top, margin, innerHeight - height - margin);
    panel.box = { left, top, width, height };
    Object.assign(panel.frame.style, {
      left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px'
    });
    return panel.box;
  }

  entry.placeChat = () => {
    if (!panel) return;
    place(maximized ? { left: margin, top: margin, width: innerWidth, height: innerHeight } :
      preferred ?? defaultBox(panel.trigger));
  };

  function adjustWindow(event) {
    if (event.type === 'maximize') {
      panel.drag = null;
      maximized = event.maximized;
      return entry.placeChat();
    }
    if (maximized) return;
    if (event.type === 'pointerdown') {
      panel.drag = { ...event, box: panel.box };
      return;
    }
    const start = panel.drag;
    if (!start || start.pointerId !== event.pointerId) return;
    if (event.type !== 'pointermove' || !(event.buttons & 1)) {
      panel.drag = null;
      return;
    }
    const dx = Math.round(event.screenX - start.screenX), dy = Math.round(event.screenY - start.screenY);
    if (!start.moved && Math.hypot(dx, dy) < 4) return;
    start.moved = true;
    const { edge } = start;
    let { left, top, width, height } = start.box;
    const right = left + width, bottom = top + height;
    if (!edge) {
      left += dx;
      top += dy;
    } else {
      if (edge.includes('w')) {
        left = clamp(left + dx, margin, right - minWidth);
        width = right - left;
      }
      if (edge.includes('n')) {
        top = clamp(top + dy, margin, bottom - minHeight);
        height = bottom - top;
      }
      if (edge.includes('e')) width = clamp(width + dx, minWidth, innerWidth - left - margin);
      if (edge.includes('s')) height = clamp(height + dy, minHeight, innerHeight - top - margin);
    }
    preferred = place({ left, top, width, height });
  }
  // Chromium can route fast drags outside the extension iframe to the
  // top document despite pointer capture. Both use the same screen origin.
  for (const type of ['pointermove', 'pointerup', 'pointercancel']) {
    window.addEventListener(type, event => {
      if (panel?.drag && event.isTrusted) adjustWindow(event);
    }, true);
  }
  window.addEventListener('resize', entry.placeChat);

  entry.closeChat = () => {
    if (!panel) return;
    panel.port?.close();
    panel.frame.remove();
    panel.trigger.setAttribute('aria-expanded', 'false');
    panel = null;
  };

  // Only this content script knows which frame it mounted. Do not put the
  // credential in a frame URL, page DOM attribute or page-wide message.
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.type === 'chat:read' || message.type === 'chat:identify') {
      const root = entry.chatRoot();
      if (!root || entry.address() !== message.url) return;
      if (message.groupId) {
        const status = entry.status?.();
        if (status?.groupId !== message.groupId || status.pageId !== message.pageId) return;
        if (message.type === 'chat:identify') return void respond(documentKey);
        if (message.key !== documentKey) return;
      }
      const layer = globalThis.prototypeNotesAnchors.activeModal(root.host);
      respond(globalThis.prototypeNotesDocumentText.readPage(layer, message.options));
      return;
    }
    if (!panel || panel.key !== message.key) return;
    if (message.type === 'chat:verify') {
      respond(panel.frame.isConnected && panel.frame.getRootNode() === entry.chatRoot());
    } else if (message.type === 'chat:minimize') {
      panel.trigger.focus({ preventScroll: true });
      entry.closeChat();
      respond(true);
    }
  });

  entry.openChat = async (data = {}) => {
    const url = entry.address();
    const reply = await chrome.runtime.sendMessage({ type: 'chat:open', url, ...data });
    if (reply.error) throw new Error(reply.error);
    const root = entry.chatRoot();
    if (!root || url !== entry.address()) throw new Error('页面已切换，请重新打开对话。');
    if (panel?.frame.isConnected) return;
    const { tabId, key } = reply.data;
    if (!root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets.push(sheet);
    const trigger = root.querySelector('.quick-chat, .chat-trigger');
    const frame = document.createElement('iframe');
    frame.className = 'chat-window';
    frame.title = 'DraftPins · 询问 Agent';
    frame.allow = 'clipboard-write';
    frame.referrerPolicy = 'no-referrer';
    frame.src = chrome.runtime.getURL('side-chat.html?tab=' + tabId);
    frame.addEventListener('load', () => {
      if (panel?.frame !== frame) return;
      // Send only geometry over this private channel, not through the page
      // or the service worker on every pointer movement.
      const { port1, port2 } = new MessageChannel();
      panel.port?.close();
      panel.port = port1;
      port1.onmessage = event => {
        if (panel?.port === port1) adjustWindow(event.data);
      };
      frame.contentWindow.postMessage({ key, maximized }, chrome.runtime.getURL(''), [port2]);
    });
    panel = { frame, key, trigger };
    trigger.setAttribute('aria-expanded', 'true');
    (trigger.closest('.ui') ?? root).append(frame);
    entry.placeChat();
  };
  entry.toggleChat = event => {
    if (!event.isTrusted) return;
    event.stopPropagation();
    if (panel?.frame.isConnected) return entry.closeChat();
    const trigger = event.currentTarget;
    void entry.openChat().catch(error => { trigger.title = error.message; });
  };

  function button(label, action, className = '') {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = className;
    node.textContent = label;
    node.addEventListener('click', event => {
      event.stopPropagation();
      if (event.isTrusted) action();
    });
    return node;
  }

  function icon(path, size) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('aria-hidden', 'true');
    const glyph = document.createElementNS(svg.namespaceURI, 'path');
    glyph.setAttribute('d', path);
    glyph.setAttribute('fill', 'none');
    glyph.setAttribute('stroke', 'currentColor');
    glyph.setAttribute('stroke-width', '1.8');
    glyph.setAttribute('stroke-linejoin', 'round');
    glyph.setAttribute('stroke-linecap', 'round');
    svg.append(glyph);
    return svg;
  }

  function show(root, range, text) {
    hide();
    const rect = range.getBoundingClientRect();
    if (!rect.height || rect.bottom <= 0 || rect.top >= innerHeight) return;
    const url = entry.address();
    const actions = bar = document.createElement('div');
    actions.className = 'quote-actions';
    actions.popover = 'manual';
    const menu = document.createElement('div');
    menu.className = 'quote-menu';
    function showMenu(...children) {
      if (actions !== bar) return;
      menu.replaceChildren(...children);
      actions.append(menu);
      const box = actions.getBoundingClientRect();
      const above = box.top > innerHeight - box.bottom;
      menu.style.left = Math.max(8 - box.left, box.width - menu.offsetWidth) + 'px';
      menu.style.maxHeight = Math.max(60, (above ? box.top : innerHeight - box.bottom) - 16) + 'px';
      menu.style.top = above ? 'auto' : 'calc(100% + 6px)';
      menu.style.bottom = above ? 'calc(100% + 6px)' : 'auto';
      arrow.setAttribute('aria-expanded', 'true');
    }
    function failed(error) {
      const note = document.createElement('small');
      note.className = 'failure';
      note.textContent = error.message;
      showMenu(note);
    }
    async function send(type, data) {
      const result = await chrome.runtime.sendMessage({ type, url, ...data });
      if (result.error) throw new Error(result.error);
      return result.data;
    }
    function ask(target) {
      void entry.openChat({ text, target }).then(() => {
        if (bar !== actions) return;
        hide();
        window.getSelection()?.removeAllRanges();
      }, failed);
    }
    function choices() {
      if (menu.isConnected) {
        arrow.setAttribute('aria-expanded', 'false');
        return menu.remove();
      }
      void send('chat:choices').then(({ current, chats }) => {
        const items = [button('＋ 新建对话', () => ask('new'))];
        if (chats.length) {
          const caption = document.createElement('small');
          caption.textContent = '引用到本标签页的对话';
          items.push(caption);
        }
        for (const chat of chats) {
          const option = button('', () => ask(chat.id));
          const name = document.createElement('span');
          name.textContent = chat.title;
          option.append(name);
          option.setAttribute('aria-pressed', String(chat.id === current));
          items.push(option);
        }
        showMenu(...items);
      }, failed);
    }
    const annotate = button('写批注', () => {
      hide();
      void entry.annotateSelection(range).catch(error => console.warn('DraftPins:', error.message));
    });
    const divider = document.createElement('span');
    divider.className = 'divider';
    const main = button('询问 Agent', () => ask(), 'ask');
    main.prepend(icon(entry.sparkPath, 16));
    main.title = '引用到当前对话，不会自动发送';
    const arrow = button('', choices, 'choices');
    arrow.append(icon('M6 9l6 6 6-6', 14));
    arrow.setAttribute('aria-label', '选择对话');
    arrow.setAttribute('aria-expanded', 'false');
    actions.append(annotate, divider, main, arrow);
    actions.addEventListener('mousedown', event => event.preventDefault());
    if (!root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets.push(sheet);
    (root.querySelector('.ui') ?? root).append(actions);
    actions.showPopover();
    const left = Math.min(innerWidth - actions.offsetWidth - 8, rect.left + (rect.width - actions.offsetWidth) / 2);
    const top = rect.top > actions.offsetHeight + 12 ? rect.top - actions.offsetHeight - 8 :
      Math.min(rect.bottom + 8, innerHeight - actions.offsetHeight - 8);
    actions.style.left = Math.max(8, left) + 'px';
    actions.style.top = Math.max(8, top) + 'px';
  }

  const privateFields = 'input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]';
  function selected(event) {
    if (!event.isTrusted || document.hidden) return;
    const root = entry.selectionRoot();
    const selection = window.getSelection();
    if (!root || event.target === root.host || !selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const node = range.commonAncestorContainer;
    const parent = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (node.getRootNode() !== document || !parent || parent.closest(privateFields) ||
        document.activeElement?.matches(privateFields)) return;
    if (node === parent && [...parent.querySelectorAll(privateFields)].some(field => range.intersectsNode(field))) return;
    const text = selection.toString().trim();
    if (text && text.length <= 4000) show(root, range.cloneRange(), text);
  }
  window.addEventListener('pointerup', event => { if (event.button === 0) selected(event); }, true);
  window.addEventListener('pointerdown', event => {
    if (bar && event.target !== bar.getRootNode().host) hide();
  }, true);
  window.addEventListener('keyup', event => {
    if (event.key === 'Escape') hide();
    else if (event.shiftKey || event.key === 'Shift') selected(event);
  }, true);
  window.addEventListener('scroll', hide, { passive: true, capture: true });
  window.addEventListener('resize', hide);
  window.addEventListener('pagehide', hide);
})();
