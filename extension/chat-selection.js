// Injected only on enabled pages. Stay in DraftPins' existing closed shadow
// root so neither the page nor a second overlay owns any conversation UI.
(() => {
  const entry = globalThis.prototypeNotesEntry;
  if (entry.hideSelection) return;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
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
      void send('chat:open', { text, target }).then(() => {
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
    main.prepend(icon('M10 3c1 7.6 1.5 8.2 8.5 9.5-7 1.2-7.5 1.9-8.5 9.5-1.2-7.6-1.8-8.3-8.5-9.5C8.2 11.2 8.8 10.6 10 3ZM19 1v6m-3-3h6', 16));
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
