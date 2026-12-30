const $ = id => document.getElementById(id);
const labels = { current: '当前页面', group: '本组页面', selected: '指定页面', none: '不读取页面' };

export function pagePicker(post, input) {
  const trigger = $('page-context');
  const picker = $('page-picker');
  const options = $('scope-options');
  const choices = $('scope-pages');
  const list = $('page-options');
  const group = options.querySelector('[data-scope=group]');
  const select = options.querySelector('[data-scope=selected]');
  const hint = $('scope-hint');
  let scope, scopeId, grouped, supported, request;
  const checked = () => [...list.querySelectorAll('input:checked')].map(box => box.value);

  function position() {
    const top = trigger.getBoundingClientRect().top;
    picker.style.setProperty('--bottom', Math.max(10, Math.min(innerHeight - top + 6, innerHeight - 264)) + 'px');
  }

  function setMode(editing) {
    options.hidden = editing;
    choices.hidden = !editing;
    if (editing) $('back-scope').focus();
    else select.focus();
  }

  function load() {
    request = crypto.randomUUID();
    $('refresh-pages').disabled = $('apply-pages').disabled = true;
    group.disabled = select.disabled = true;
    $('group-count').textContent = '';
    hint.textContent = !grouped ? '加入分组后，可在这里选择同组页面。' :
      !supported ? '请更新本机连接程序以读取同组页面。' : '正在查找本组页面…';
    if (grouped && supported) post('pages', { request });
  }

  function count() {
    const n = checked().length;
    $('page-count').textContent = '已选 ' + n + ' 页';
    $('apply-pages').disabled = !n || $('refresh-pages').disabled;
  }

  function show(event) {
    if (request !== event.request || !picker.matches(':popover-open')) return;
    $('refresh-pages').disabled = false;
    if (!event.pages) {
      hint.textContent = '分组或页面已变化，请重新打开对话。';
      return setMode(false);
    }
    const { name, pages } = event;
    const ready = pages.filter(page => !page.reason && !page.canOpen);
    group.disabled = ready.length < 2;
    select.disabled = false;
    $('group-count').textContent = '可读 ' + ready.length + ' / ' + pages.length + ' 页';
    $('group-name').textContent = name;
    hint.textContent = '「' + name + '」仅按需读取本窗口已打开的同组页面。' +
      (ready.length < pages.length ? '可在「指定页面」中查看详情。' : '');
    const selected = new Set(choices.hidden ? event.selected : checked());
    list.replaceChildren(...pages.map(page => {
      const row = document.createElement('div');
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = page.pageId;
      box.disabled = !!(page.reason || page.canOpen);
      box.checked = !box.disabled && selected.has(page.pageId);
      const title = document.createElement('span');
      title.textContent = title.title = page.title;
      label.append(box, title);
      row.append(label);
      if (page.canOpen) {
        const open = document.createElement('button');
        open.textContent = '打开';
        open.title = '在新标签页中打开「' + page.title + '」';
        open.addEventListener('click', event => {
          if (event.isTrusted) post('open-page', { pageId: page.pageId, catalogId: request });
        });
        row.append(open);
      } else {
        const role = document.createElement('small');
        role.textContent = page.reason || (page.current ? '当前页' : page.document ? '需求文档' : '');
        row.append(role);
      }
      return row;
    }));
    count();
  }

  function apply(mode) {
    post('page-context', { mode, catalogId: request, pages: mode === 'selected' ? checked() : [] });
    picker.hidePopover();
    input.focus();
  }

  picker.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') return;
    choices.hidden = true;
    options.hidden = false;
    position();
    load();
  });
  window.addEventListener('resize', () => {
    if (picker.matches(':popover-open')) position();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && picker.matches(':popover-open') && !choices.hidden) load();
  });
  options.addEventListener('click', event => {
    const mode = event.target.closest('button')?.dataset.scope;
    if (!event.isTrusted || !mode) return;
    if (mode === 'selected') setMode(true);
    else apply(mode);
  });
  $('refresh-pages').addEventListener('click', load);
  $('back-scope').addEventListener('click', () => setMode(false));
  list.addEventListener('change', count);
  $('apply-pages').addEventListener('click', event => {
    if (event.isTrusted) apply('selected');
  });

  function render(state) {
    if (scope !== state.pageScope || scopeId !== state.scopeId || state.connection !== 'ready') picker.hidePopover();
    ({ pageScope: scope, scopeId, grouped, supportsGroupPages: supported } = state);
    trigger.hidden = state.connection !== 'ready';
    trigger.disabled = !state.supportsPage;
    trigger.dataset.scope = scope;
    const label = labels[scope] + (state.scopeCount ? ' · ' + state.scopeCount + ' 页' : '');
    $('page-label').textContent = label;
    trigger.title = !state.supportsPage ? '请更新本机连接程序以读取页面' :
      (scope === 'current' ? state.pageTitle : label) + '\n选择读取范围，已读内容仍留在对话中。';
    for (const option of options.querySelectorAll('button')) {
      option.setAttribute('aria-pressed', String(option.dataset.scope === scope));
    }
    $('page-hint').textContent = scope === 'none' ? '划词后点「询问 Agent」可添加多段引用。发送时，问题和引用会交给所选模型。' :
      scope === 'current' ? '模型可按需读取本页文字。划词后点「询问 Agent」可引用原文。' :
      '模型可按需查阅' + (scope === 'group' ? '同组' : '指定的') + state.scopeCount + ' 个页面，读取后会显示来源。';
  }

  return { render, show, selection: () => ({ pageScope: scope, scopeId }) };
}
