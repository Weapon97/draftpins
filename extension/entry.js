// Only this small entry point runs on ordinary pages. Load the editor on
// demand, or when revisiting a page the user already follows.
(() => {
  if (globalThis.prototypeNotesEntry || document.contentType !== 'text/html' ||
      !['http:', 'https:', 'file:'].includes(location.protocol) || chrome.extension.inIncognitoContext) return;
  if (location.protocol === 'file:' && (location.host || !/\.html?$/i.test(location.pathname))) return;

  function rawAddress() {
    const [base, fragment] = location.href.split('#', 2);
    return /^!?\//.test(fragment ?? '') ? base + '#' + fragment : base;
  }

  // Only the worker has the complete registry, including historic URLs
  // which would otherwise collide after stripping a timestamp.
  function address() {
    const raw = rawAddress();
    return raw === current ? identity : raw;
  }

  const host = document.createElement('div');
  host.popover = 'manual';
  const root = host.attachShadow({ mode: 'closed' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    :host{all:initial!important;position:fixed!important;inset:var(--draftpins-position,auto 16px 22px auto)!important;
      margin:0!important;padding:0!important;border:0!important;overflow:visible!important;
      background:transparent!important;pointer-events:none!important;color-scheme:light!important}
    :host::backdrop{pointer-events:none;background:none}
    .quick-tools{display:flex;align-items:center;border-radius:18px;pointer-events:auto;background:#222120;
      border:1px solid #ffffff38;box-shadow:0 2px 6px #201c1926,0 6px 18px #201c191c}
    .quick-tools button{display:flex;align-items:center;gap:7px;height:34px;padding:0 11px;cursor:pointer;border:0;
      background:none;color:#fff;font:600 13px/1.4 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;touch-action:none}
    .quick-write{border-radius:18px 0 0 18px}
    .quick-chat{border-radius:0 18px 18px 0}
    .quick-tools button:hover{background:#393633}
    .quick-tools button:focus-visible{outline:2px solid #1456f0;outline-offset:2px}
    .quick-tools button+button{position:relative}
    .quick-tools button+button::before{content:'';position:absolute;left:0;width:1px;height:15px;background:#ffffff45}
    .quick-tools .quick-chat[aria-expanded=true]{background:#503583}
    .quick-tools svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
    .quick-chat svg{color:#d8c0ff}
  `);
  root.adoptedStyleSheets = [sheet];
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'quick-write';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const glyph = document.createElementNS(svg.namespaceURI, 'path');
  glyph.setAttribute('d', 'M12 3h1a8 8 0 0 1 0 16H8l-3 2v-9a9 9 0 0 1 7-7ZM9 11h8m-4-4v8');
  svg.append(glyph);
  button.append(svg, '写批注');
  const group = document.createElement('button');
  group.type = 'button';
  group.className = 'quick-group';
  group.textContent = '分组';
  group.title = '将当前页面加入分组';
  const chat = document.createElement('button');
  chat.type = 'button';
  chat.className = 'quick-chat';
  chat.setAttribute('aria-expanded', 'false');
  const spark = svg.cloneNode(true);
  const sparkPath = 'M10 3c1 7.6 1.5 8.2 8.5 9.5-7 1.2-7.5 1.9-8.5 9.5-1.2-7.6-1.8-8.3-8.5-9.5C8.2 11.2 8.8 10.6 10 3ZM19 1v6m-3-3h6';
  spark.firstChild.setAttribute('d', sparkPath);
  chat.append(spark, '问 Agent');
  chat.addEventListener('click', event => globalThis.prototypeNotesEntry.toggleChat(event));
  const tools = document.createElement('div');
  tools.className = 'quick-tools';
  tools.append(button, group, chat);
  root.append(tools);
  group.addEventListener('click', event => {
    if (!event.isTrusted) return;
    globalThis.prototypeNotesEntry.closeChat();
    if (group.popoverTargetElement) return;
    event.preventDefault();
    void open('groups').catch(failed);
  });

  let drag, moved = false;
  button.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    const rect = tools.getBoundingClientRect();
    drag = { x: event.clientX, y: event.clientY, rect };
    moved = false;
    button.setPointerCapture(event.pointerId);
  });
  button.addEventListener('pointermove', event => {
    if (!drag || !button.hasPointerCapture(event.pointerId)) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    moved = true;
    const { rect } = drag;
    const x = Math.max(8, Math.min(innerWidth - rect.width - 8, rect.left + dx));
    const y = Math.max(8, Math.min(innerHeight - rect.height - 8, rect.top + dy));
    host.style.setProperty('--draftpins-position', 'min(' + y + 'px, 100vh - 44px) auto auto min(' + x + 'px, 100vw - ' + (rect.width + 8) + 'px)', 'important');
    globalThis.prototypeNotesEntry.placeChat();
  });
  button.addEventListener('lostpointercapture', () => { drag = null; });
  button.addEventListener('click', event => {
    event.stopPropagation();
    if (!event.isTrusted || (moved && event.detail)) return;
    void open('write').catch(failed);
  });

  // A native modal makes everything outside it inert.
  const dialogs = new MutationObserver(show);
  function show() {
    if (mode !== 'quick' && mode !== 'tracked') return;
    const parent = [...document.querySelectorAll('dialog:modal')].at(-1) ?? document.documentElement;
    button.lastChild.textContent = '写批注';
    button.title = 'DraftPins · 拖动可移动';
    if (host.parentNode !== parent) parent.append(host);
    if (!host.matches(':popover-open')) host.showPopover();
    dialogs.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['open'] });
  }
  function hide() {
    globalThis.prototypeNotesEntry.hideSelection?.();
    globalThis.prototypeNotesEntry.closeChat?.();
    dialogs.disconnect();
    host.remove();
  }

  let current = rawAddress(), identity = current, requested = current, revision = 0, mode, resuming;
  function reset(next) {
    mode = next;
    hide();
    globalThis.prototypeNotesEntry.reset?.();
  }

  async function open(intent, reconcile = false) {
    const active = ++revision;
    const raw = rawAddress();
    requested = raw;
    // A single document can navigate between enabled and paused routes.
    const reply = await chrome.runtime.sendMessage({
      type: 'prepare', url: raw, intent, loaded: Boolean(globalThis.prototypeNotesWorkspace),
      chatLoaded: Boolean(globalThis.prototypeNotesEntry.hideSelection)
    });
    if (active !== revision) return false;
    if (reply.error) throw new Error(reply.error);
    const { mode: next, url } = reply.data;
    current = raw;
    if (reconcile && identity === url && next === mode) return;
    const changed = identity !== url;
    identity = url;
    if (next === 'off' || next === 'paused') {
      reset(next);
      return false;
    }
    if (changed && mode) reset();
    mode = next;
    if (mode === 'quick' && !intent) {
      show();
      return false;
    }
    if (intent === 'groups') {
      const menu = globalThis.prototypeNotesEntry.createGroupMenu(group, () => open());
      const styles = new CSSStyleSheet();
      styles.replaceSync(globalThis.prototypeNotesStyle);
      root.adoptedStyleSheets = [styles, sheet];
      const container = document.createElement('div');
      container.className = 'ui';
      for (const event of ['click', 'pointerdown', 'keydown', 'keyup', 'input', 'submit']) {
        container.addEventListener(event, event => event.stopPropagation());
      }
      container.append(menu);
      root.append(container);
      menu.showPopover();
      return true;
    }
    hide();
    const loaded = await globalThis.prototypeNotesWorkspace(intent);
    if (!loaded && active === revision) show();
    return loaded;
  }
  function failed(error) {
    console.warn('DraftPins:', error.message);
    show();
    button.lastChild.textContent = chrome.runtime?.id ? '重试批注' : '请刷新页面';
    button.title = error.message;
  }
  globalThis.prototypeNotesEntry = {
    address, show, sparkPath,
    chatRoot() {
      if (mode !== 'quick' && mode !== 'tracked') return;
      return host.isConnected ? root : this.workspaceRoot?.();
    },
    selectionRoot() {
      if (mode !== 'quick' && mode !== 'tracked') return;
      return host.isConnected ? root : this.workspaceSelectionRoot?.();
    },
    async annotateSelection(range) {
      if (await open('write')) this.writeSelection(range);
    }
  };
  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.url !== address() && message.url !== rawAddress()) return;
    if (message.type === 'workspace:availability') {
      if (!message.enabled) {
        ++revision;
        reset('paused');
      } else if (!mode || mode === 'off' || mode === 'paused') resuming = open().catch(failed);
      return;
    }
    if (message.type === 'workspace:removed') {
      reset();
      void open().catch(failed);
      return;
    }
    // The popup can wait for a resume. Agent probes must stay synchronous:
    // version observation and Agent requests share the worker's write queue.
    if (message.type === 'workspace:agent-status') {
      const status = () => {
        if (mode === 'paused') return { paused: true };
        if (mode === 'off') return { inactive: true };
        return globalThis.prototypeNotesEntry.status?.() ?? { loading: true };
      };
      if (message.waitForResume && resuming) {
        resuming.then(() => respond(status()));
        return true;
      }
      respond(status());
      return;
    }
    if (mode === 'paused') {
      if (message.type === 'workspace:agent-target' || message.type === 'workspace:open') {
        respond({ error: '此页面已停用批注，请在 DraftPins 插件弹窗中重新启用。' });
      }
      return;
    }
    if (['workspace:thread-changed', 'workspace:enrolled'].includes(message.type) &&
        (!mode || mode === 'off' || host.isConnected)) {
      // An explicit add or first comment in another tab enrolled this URL.
      void open().catch(failed);
      return;
    }
    if (message.type !== 'workspace:open') return;
    if (message.intent === 'chat') {
      const entry = globalThis.prototypeNotesEntry;
      const ready = entry.chatRoot() ? Promise.resolve() : open();
      ready.then(() => entry.openChat()).then(() => respond({ ok: true }), error => respond({ error: error.message }));
      return true;
    }
    open(message.intent).then(ok => respond({ ok }), error => respond({ error: error.message }));
    return true;
  });
  navigation.addEventListener('currententrychange', () => {
    const next = rawAddress();
    if (next === requested) return;
    // A replaceState that only refreshes the cache stamp must not tear
    // down open editors or the chat window.
    const queryChange = location.protocol !== 'file:' &&
      next.replace(/\?[^#]*/, '') === current.replace(/\?[^#]*/, '');
    if (!queryChange) reset();
    void open(undefined, queryChange).catch(failed);
  });
  // A frozen document can miss scope changes or enrollment in another tab.
  const reconcile = () => void open(undefined, true).catch(failed);
  window.addEventListener('pageshow', event => {
    if (event.persisted) reconcile();
  });
  document.addEventListener('resume', reconcile);
  void open().catch(failed);
})();
