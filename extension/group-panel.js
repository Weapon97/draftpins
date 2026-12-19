// Use the same choices on a fresh page and in the full toolbar.
globalThis.prototypeNotesGroups = function ({ el, button, iconFor, send, getPage, reload, open, exportGroup, quickTrigger }) {
  const menu = el('div', 'copy-options group-menu');
  menu.popover = 'auto';
  const trigger = quickTrigger ?? el('button', 'launcher-action group-trigger');
  trigger.type = 'button';
  if (!quickTrigger) trigger.append(el('span'), iconFor('M6 9l6 6 6-6'));
  trigger.popoverTargetElement = menu;
  menu.addEventListener('beforetoggle', event => {
    if (event.newState === 'open') showMenu();
  });

  function update(page) {
    trigger.firstChild.textContent = page.projectName;
    trigger.title = '分组 · ' + page.projectName;
  }

  function position() {
    if (!menu.matches(':popover-open')) return;
    const rect = trigger.getBoundingClientRect();
    const above = rect.top > innerHeight - rect.bottom;
    menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, rect.left)) + 'px';
    menu.style.top = above ? 'auto' : rect.bottom + 8 + 'px';
    menu.style.bottom = above ? innerHeight - rect.top + 8 + 'px' : 'auto';
    menu.style.maxHeight = Math.max(100, (above ? rect.top : innerHeight - rect.bottom) - 16) + 'px';
  }

  function actions(host) {
    const error = el('p', 'group-error');
    error.setAttribute('role', 'alert');
    host.append(error);
    return async action => {
      if (host.inert) return;
      host.inert = true;
      error.textContent = '';
      try { await action(); }
      catch (failure) { error.textContent = failure.message; }
      finally { host.inert = false; }
    };
  }

  async function change(type, data) {
    await send(type, data);
    if (menu.matches(':popover-open')) menu.hidePopover();
    await reload();
  }

  function nameForm(host, label, value, save) {
    const form = el('form', 'group-form');
    const field = el('input');
    field.required = true;
    field.maxLength = 100;
    field.placeholder = '分组名称';
    field.setAttribute('aria-label', field.placeholder);
    field.value = value;
    const submit = el('button', 'action primary', label);
    form.append(field, submit);
    form.onsubmit = event => {
      event.preventDefault();
      save(field.value.trim());
    };
    host.append(form);
    field.focus();
    field.select();
  }

  function migrationForm(page, groups, counts) {
    menu.replaceChildren();
    const run = actions(menu);
    const form = el('form', 'group-migration');
    const target = el('select');
    target.setAttribute('aria-label', '目标分组');
    const candidates = groups.filter(group => group.id !== 'personal');
    if (page.groupId === 'personal' && candidates.length > 1) {
      const prompt = new Option('选择目标分组', '', true, true);
      prompt.disabled = true;
      target.add(prompt);
    }
    for (const group of candidates) target.add(new Option(group.name, group.id));
    target.add(new Option('＋ 新建分组', ''));
    const submit = el('button', 'action primary', '确认迁移');
    const name = el('input');
    name.placeholder = '新分组名称';
    name.setAttribute('aria-label', name.placeholder);
    name.maxLength = 100;
    function updateTarget() {
      submit.disabled = target.selectedOptions[0].disabled;
      name.hidden = name.disabled = submit.disabled || Boolean(target.value);
      name.required = !target.value;
      position();
      if (!name.hidden) name.focus();
    }
    target.onchange = updateTarget;
    const totals = [];
    if (counts.comments) totals.push(counts.comments + ' 条批注');
    if (counts.memos) totals.push(counts.memos + ' 条备忘录');
    const actionsRow = el('div', 'actions');
    actionsRow.append(button('取消', showMenu), submit);
    form.append(el('strong', '', '迁移至分组'), el('span', '', '未分组 · ' + totals.join('、')), target, name,
      el('span', 'meta', '本页将移出「未分组」。截图、回复和复查记录会一起迁移。'), actionsRow);
    form.onsubmit = event => {
      event.preventDefault();
      const projectId = target.value;
      const projectName = projectId ? target.selectedOptions[0].textContent : name.value.trim();
      run(() => change('migrate-ungrouped', { pageId: page.id, groupId: page.groupId, projectId, projectName }));
    };
    menu.append(form);
    updateTarget();
  }

  function showMenu() {
    const page = getPage();
    menu.replaceChildren();
    const run = actions(menu);
    run(async () => {
      const groups = await send('list-groups');
      if (getPage()?.id !== page?.id || getPage()?.groupId !== page?.groupId) return;
      function option(text, action) {
        const item = button(text, action, 'menu-option');
        menu.append(item);
        return item;
      }
      for (const group of groups.filter(item => item.joined)) {
        const active = group.id === page.groupId;
        const item = option(group.name, () => active ? menu.hidePopover()
          : run(() => change('switch-group', { targetGroupId: group.id })));
        item.setAttribute('aria-pressed', String(active));
      }
      if (page) menu.append(el('hr'));
      const counts = groups.find(group => group.id === 'personal')?.counts;
      const hasHistory = counts?.comments || counts?.memos;
      if (hasHistory) {
        option(page.groupId === 'personal' ? '迁移至分组…' : '迁移未分组记录…', () => migrationForm(page, groups, counts));
      }
      const others = groups.filter(item => !item.joined && item.id !== 'personal');
      if (others.length) {
        menu.append(el('div', 'meta', hasHistory ? '仅加入页面，不迁移记录' : '将当前页面加入'));
        for (const item of others) option(item.name, () => run(() => change('join-group', { projectId: item.id })));
        menu.append(el('hr'));
      }
      option('＋ 新建分组', () => {
        menu.replaceChildren();
        const create = actions(menu);
        nameForm(menu, '创建', '', projectName => create(() => change('join-group', { projectName })));
      });
      position();
    });
  }

  async function mount(content) {
    const page = getPage();
    const host = el('section', 'group-panel');
    content.append(host);
    const run = actions(host);
    await run(async () => {
      const members = await send('group-pages');
      if (!host.isConnected) return;
      const current = members.find(item => item.id === page.id);
      const heading = el('div', 'line');
      const edit = button('重命名分组', () => {
        heading.replaceChildren();
        nameForm(heading, '保存', page.projectName, name => run(async () => {
          await send('edit-group', { name });
          await reload();
        }));
      }, 'link');
      heading.append(el('strong', '', '共 ' + members.length + ' 个页面'), edit);
      host.append(heading);
      for (const document of [true, false]) {
        const rows = members.filter(item => Boolean(item.document) === document);
        if (!rows.length) continue;
        host.append(el('h3', 'meta', document ? '需求文档' : '原型页面'));
        for (const item of rows) {
          const here = item.id === page.id;
          const row = button('', () => run(() => send('visit-result', { targetId: item.id })), 'group-page');
          row.append(el('span', '', item.title), el('small', '', item.url));
          if (here) {
            row.setAttribute('aria-current', 'page');
            row.append(el('b', '', '当前页'));
          }
          host.append(row);
        }
      }
      const tools = el('div', 'actions');
      tools.append(button('＋ 从已打开的标签页添加', () => run(async () => {
        const tabs = await send('group-tabs');
        if (!host.isConnected) return;
        if (!tabs.length) throw new Error('当前窗口没有可添加的标签页。请先在这个窗口打开其他网页。');
        chooseTabs(host, tabs);
      }), 'link'));
      const reports = el('div', 'group-reports');
      reports.append(button('导出本组评审单', () => run(exportGroup), 'action primary'),
        button('选择模板并预览', () => run(() => exportGroup(true)), 'action'));
      tools.append(reports);
      host.append(tools);
      const more = el('details');
      more.append(el('summary', '', '管理当前页'));
      more.append(button(current.document ? '设为原型页面' : '设为需求文档', () => run(async () => {
        await send('document-role', { document: !current.document });
        await reload();
      }), 'link'));
      more.append(button('从本组移出', () => {
        more.replaceChildren(el('p', 'meta', '移出后保留记录，重新加入即可恢复。其他分组不受影响。'),
          button('确认移出', () => run(() => change('leave-group'))), button('取消', open, 'link'));
      }, 'link'));
      const footer = el('div', 'group-footer');
      const remove = button('删除分组', () => {
        const confirm = el('section', 'delete-confirm group-confirm');
        host.replaceChildren(confirm);
        globalThis.prototypeNotesConfirmGroupDeletion(confirm, {
          name: page.projectName, pageIds: members.map(item => item.id), cancel: open,
          done() { host.textContent = '已删除分组「' + page.projectName + '」'; },
          submit: data => send('delete-group', { ...data, pageId: page.id, groupId: page.groupId })
        });
      }, 'delete-link');
      footer.append(more, remove);
      host.append(footer);
    });
  }

  function chooseTabs(host, tabs) {
    host.replaceChildren(el('h2', '', '选择当前窗口的标签页'));
    const choices = el('div', 'group-choices');
    const tools = el('div', 'actions');
    const selected = new Set();
    const run = actions(host);
    const save = button('加入分组', () => run(async () => {
      await send('add-group-tabs', { tabs: [...selected].map(({ tabId, url }) => ({ tabId, url })) });
      await reload();
    }), 'action primary');
    save.disabled = true;
    for (const tab of tabs) {
      const label = el('label', 'group-page');
      label.title = tab.url;
      const box = el('input');
      box.type = 'checkbox';
      box.onchange = () => {
        if (box.checked) selected.add(tab);
        else selected.delete(tab);
        save.disabled = !selected.size;
        save.textContent = selected.size ? '加入分组 (' + selected.size + ')' : '加入分组';
      };
      label.append(box, el('span', '', tab.title), el('small', '', tab.url));
      choices.append(label);
    }
    tools.append(save, button('取消', open));
    host.append(choices, tools);
    host.parentElement.scrollTop = 0;
  }

  return { menu, trigger, update, position, mount };
};
