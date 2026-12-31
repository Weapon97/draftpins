globalThis.prototypeNotesMemos = function ({
  el, button, iconButton, send, imageEditor, imageTile, clock, listTime, isCurrent, onIndex, onJump, hasGroup,
  stickyLayer, schedule, startPlace, showDrawer, showPage, inModal
}) {
  const root = el('section', 'memo-panel');
  const notice = el('div', 'memo-notice');
  notice.setAttribute('role', 'alert');
  const main = el('div', 'memo-main');
  root.append(notice, main);
  const scopes = { page: '本页', group: '整个分组' };
  let scope = 'page', query = '', items = [], selected, editing = false, sequence = 0;
  const label = item => item.title || item.body.trim().split('\n')[0].slice(0, 60) || '图片备忘录';
  const ref = ({ scope, memoId, revision }) => ({ scope, memoId, revision });
  const call = (action, args) => send('memo', { action, ...args });
  const report = error => { notice.textContent = error.message; };
  const readImage = (item, index) => call('get_memo_image', { ...ref(item), index: index + 1 });
  async function place(item, placement) {
    await call('place', { ...ref(item), placement });
    if (isCurrent()) await refresh();
  }
  const notes = globalThis.prototypeNotesStickies({
    layer: stickyLayer, el, button, iconButton, label, markdown, imageTile, readImage, schedule,
    onEdit: edit, onPlace: place,
    onDetails(item) {
      selected = item;
      editing = false;
      showDrawer();
    },
    async onToggle(item, body) {
      await call('update_memo', { ...ref(item), body });
      if (isCurrent()) await refresh();
    }
  });

  async function refresh() {
    try {
      const result = await send('memo-index');
      if (!isCurrent()) return;
      items = result;
      notes.sync(items);
      onIndex(items.length);
      if (editing) {
        if (selected && !items.some(item => item.memoId === selected.memoId && item.revision === selected.revision)) {
          notice.textContent = '备忘录已在其他地方更改或删除。请先复制草稿，再返回查看。';
        }
        return;
      }
      if (!root.isConnected || !root.getClientRects().length) return;
      if (!selected) list();
      else {
        const match = items.find(item => item.memoId === selected.memoId);
        if (!match) list();
        else if (selected.revision !== match.revision) open(match);
        else placementTools(match);
      }
    } catch (error) { if (isCurrent()) report(error); }
  }

  function backlinks(slot, threadId, show) {
    slot.replaceChildren();
    for (const item of items.filter(item => item.threadIds.includes(threadId))) {
      slot.append(button('备忘录 · ' + label(item), () => {
        selected = item;
        editing = false;
        show();
      }, 'link'));
    }
  }

  function replace(...children) {
    notice.textContent = '';
    main.replaceChildren(...children);
    if (root.parentElement) root.parentElement.scrollTop = 0;
  }

  function list() {
    sequence++;
    editing = false;
    selected = null;
    const bar = el('div', 'line memo-toolbar');
    const filters = el('div', 'search-scopes');
    if (hasGroup) {
      for (const [id, name] of Object.entries(scopes)) {
        const tab = button(name, () => { scope = id; list(); });
        tab.setAttribute('aria-pressed', String(scope === id));
        filters.append(tab);
      }
    } else filters.append(el('strong', '', '本页备忘录'));
    const actions = el('div', 'actions');
    const create = spot => edit({ scope, body: '' }, spot);
    if (!inModal()) {
      const post = button('贴便签', () => startPlace(create), 'action memo-place');
      post.title = '在页面上选位置，新建' + scopes[scope] + '备忘录';
      actions.append(post);
    }
    actions.append(button('＋ 新建', () => create(), 'action primary'));
    bar.append(filters, actions);
    const search = el('label', 'thread-search');
    const input = el('input');
    input.placeholder = '搜索标题或正文';
    input.setAttribute('aria-label', input.placeholder);
    input.type = 'search';
    input.value = query;
    const clear = button('×', () => { input.value = ''; filter(); input.focus(); }, 'search-clear');
    clear.setAttribute('aria-label', '清空搜索');
    search.append(el('span', 'search-glass'), input, clear);
    const results = el('div', 'memo-list');
    function filter() {
      query = input.value;
      clear.hidden = !query;
      const term = query.trim().toLowerCase();
      results.replaceChildren();
      for (const item of items) {
        if (item.scope !== scope || !(item.title + '\n' + item.body).toLowerCase().includes(term)) continue;
        const row = button('', () => open(item), 'memo-row');
        const heading = el('span', 'actions');
        if (item.pinned) heading.append(el('span', 'chip', '置顶'));
        heading.append(el('strong', '', label(item)));
        row.append(heading);
        const preview = item.title ? item.body : item.body.trim().split('\n').slice(1).join('\n');
        if (preview) row.append(el('span', 'memo-snippet', preview.replace(/^#{1,3} |\*\*/gm, '')));
        const info = [listTime(item.at, new Date())];
        if (!item.sticky.hidden) info.push('已贴本页');
        if (item.author === 'agent') info.push('Agent');
        if (item.imageIds.length) info.push(item.imageIds.length + ' 张图片');
        const tasks = item.body.match(/^- \[[ xX]\]/gm);
        if (tasks) info.push('已完成 ' + tasks.filter(line => !line.includes('[ ]')).length + '/' + tasks.length);
        row.append(el('span', 'meta', info.join(' · ')));
        results.append(row);
      }
      if (!results.children.length) results.append(el('div', 'empty', term ? '没有匹配的备忘录' :
        '还没有备忘录。可以在这里记下评审结论、待办或跨控件的规则。'));
    }
    input.addEventListener('input', filter);
    filter();
    replace(bar, search, results);
  }

  // A text-only Markdown subset: never interpret HTML or request remote resources.
  function markdown(body, toggle) {
    const section = el('div', 'memo-body');
    const lines = body.split('\n');
    lines.forEach((line, i) => {
      const todo = /^- \[([ xX])\] (.*)$/.exec(line);
      const heading = /^(#{1,3}) (.*)$/.exec(line);
      const row = el(todo ? 'label' : heading ? 'h' + (heading[1].length + 1) : 'div');
      if (todo) {
        const box = el('input');
        box.type = 'checkbox';
        box.checked = todo[1] !== ' ';
        box.disabled = !toggle;
        box.addEventListener('change', () => {
          const updated = lines.slice();
          updated[i] = '- [' + (box.checked ? 'x' : ' ') + '] ' + todo[2];
          box.checked = !box.checked;
          toggle(updated.join('\n'));
        });
        row.append(box);
      }
      const text = todo?.[2] ?? heading?.[2] ?? line.replace(/^[-*] /, '• ');
      const span = el('span');
      globalThis.prototypeNotesMarkdown.appendInline(span, text);
      row.append(span);
      section.append(row);
    });
    return section;
  }

  function placementTools(item) {
    const tools = main.querySelector('.sticky-tools');
    if (!tools || !item) return;
    tools.replaceChildren();
    if (inModal()) return;
    const post = () => startPlace(async spot => {
      try {
        await place(item, { ...spot, hidden: false, collapsed: false });
        if (isCurrent()) notes.reveal(item.memoId);
      } catch (error) { showDrawer(); report(error); }
    });
    if (item.sticky.hidden) {
      tools.append(button('贴到本页', post));
      return;
    }
    tools.append(button('定位便签', async () => {
      try {
        if (item.sticky.collapsed) await place(item, { collapsed: false });
        if (!isCurrent()) return;
        showPage();
        notes.reveal(item.memoId);
      } catch (error) { report(error); }
    }), button('换个位置', post, 'link'), button('从本页取下', () => place(item, { hidden: true }).catch(report), 'link'));
  }

  function revisionContent(item, options, historical = false) {
    const section = el('article', 'memo-entry');
    if (item.title) section.append(el('h2', '', item.title));
    const info = [scopes[item.scope], clock(item.at)];
    if (item.author === 'agent') info.push('Agent');
    if (item.pinned) info.push('置顶');
    section.append(el('div', 'meta', info.join(' · ')));
    if (item.body) section.append(markdown(item.body, historical ? null : body => save('update_memo', { ...ref(item), body })));
    if (item.imageIds.length) {
      const gallery = el('div', 'message-images');
      item.imageIds.forEach((id, i) => gallery.append(imageTile(readImage(item, i), i)));
      section.append(gallery);
    }
    const links = options.filter(option => item.threadIds.includes(option.threadId));
    if (links.length) {
      const group = el('div', 'memo-links');
      group.append(el('h3', '', '关联批注'));
      for (const link of links) group.append(button(linkLabel(link), () => onJump(link).catch(report), 'link'));
      section.append(group);
    }
    return section;
  }

  function linkLabel(link) {
    return '#' + link.number + '  ' + (scope === 'group' ? link.title + ' · ' : '') + link.text;
  }

  async function open(item) {
    const ticket = ++sequence;
    scope = item.scope;
    selected = item;
    editing = false;
    try {
      const memo = await call('get_memo', ref(item));
      if (ticket !== sequence || !isCurrent()) return;
      selected = memo;
      const bar = el('div', 'line');
      const actions = el('div', 'actions');
      const remove = button('删除', () => {
        const confirm = el('div', 'actions reply-confirm');
        confirm.append(el('span', '', '删除备忘录、历史和图片？关联批注将保留。'),
          button('取消', () => { confirm.remove(); remove.disabled = false; }),
          button('确认删除', () => save('delete_memo', ref(memo)), 'action danger'));
        remove.disabled = true;
        bar.after(confirm);
      }, 'delete-link');
      actions.append(remove, button(memo.pinned ? '取消置顶' : '置顶', () =>
        save('update_memo', { ...ref(memo), pinned: !memo.pinned }), 'link'),
        button('编辑', () => edit(memo)));
      bar.append(button('‹ ' + scopes[scope] + '备忘录', list, 'link'), actions);
      replace(bar, revisionContent(memo, memo.links), el('div', 'actions sticky-tools'));
      placementTools(items.find(row => row.memoId === memo.memoId));
      if (memo.history.length) {
        const details = el('details', 'memo-history');
        details.append(el('summary', '', '修改记录 · ' + memo.history.length));
        details.addEventListener('toggle', () => {
          for (let i = memo.history.length - 1; i >= 0; i--) {
            details.append(revisionContent({ ...memo.history[i], memoId: memo.memoId, scope: memo.scope, revision: i + 1 }, memo.links, true));
          }
        }, { once: true });
        main.append(details);
      }
    } catch (error) {
      if (ticket === sequence) {
        list();
        report(error);
      }
    }
  }

  async function save(action, args, inline = false) {
    const ticket = sequence;
    try {
      const result = await call(action, args);
      if (!isCurrent()) return;
      if (ticket === sequence) {
        if (inline) leavePaper();
        else if (result.deleted) list();
        else await open(result);
      }
      await refresh();
    } catch (error) { report(error); }
  }

  function leavePaper() {
    sequence++;
    editing = false;
    selected = null;
    notes.close();
    root.prepend(notice);
    notice.textContent = '';
  }

  async function edit(item, spot) {
    const ticket = ++sequence;
    editing = true;
    scope = item.scope;
    selected = item.memoId ? item : null;
    try {
      if (spot && item.memoId) item = await call('get_memo', ref(item));
      if (!isCurrent() || ticket !== sequence) return;
      const [draft, options] = await Promise.all([call('draft', ref(item)), call('options', { scope })]);
      if (!isCurrent() || ticket !== sequence) return;
      if (spot && stickyLayer.hidden) { editing = false; return; }
      const value = draft ?? item;
      const stale = value.revision !== item.revision;
      const original = stale ? item.history[value.revision - 1] : item;
      const form = el('form', 'form memo-form');
      const title = el('input', 'memo-title');
      title.placeholder = '标题（可选）';
      title.setAttribute('aria-label', '备忘录标题');
      title.maxLength = 120;
      title.value = value.title ?? '';
      const body = el('textarea');
      body.placeholder = '记下结论或待办… 支持 Markdown';
      body.setAttribute('aria-label', '备忘录正文');
      body.maxLength = 10000;
      body.value = value.body ?? '';
      const images = (value.keepImageIds ?? item.imageIds ?? []).map(id => ({ id }));
      for (const data of draft?.images ?? []) images.push({ data: Promise.resolve(data) });
      const additions = () => images.filter(image => image.data).map(image => image.data);
      let storedImages = additions();
      const choices = el('details', 'memo-choices');
      const summary = el('summary');
      choices.append(summary);
      const checked = new Set(value.threadIds);
      for (const option of options) {
        const row = el('label');
        const box = el('input');
        box.type = 'checkbox';
        box.value = option.threadId;
        box.checked = checked.has(box.value);
        row.append(box, el('span', '', linkLabel(option)));
        choices.append(row);
      }
      const status = el('span', 'meta', draft ? '已恢复草稿' : '');
      const actions = el('div', 'actions');
      const submit = el('button', 'action primary', spot ? '保存便签' : '保存备忘录');
      const back = () => item.memoId && items.some(row => row.memoId === item.memoId) ? open(item) : list();
      const cancel = button('放弃草稿', async () => {
        try {
          changes++;
          await call('draft', { ...ref(item), draft: null });
          if (spot) leavePaper();
          else back();
        } catch (error) { report(error); }
      }, 'delete-link');
      const tools = el('div', 'actions');
      tools.append(button('＋ 待办', () => {
        const prefix = body.selectionStart && body.value[body.selectionStart - 1] !== '\n' ? '\n' : '';
        body.setRangeText(prefix + '- [ ] ', body.selectionStart, body.selectionEnd, 'end');
        body.focus();
        change();
      }, 'link'), status);
      actions.append(cancel, submit);
      form.append(title, body, tools);
      if (options.length) form.append(choices);
      form.append(actions);
      let changes = 0, ready = false;
      let placement = item.memoId ? undefined : spot;
      function fields() {
        return { title: title.value, body: body.value, threadIds: [...choices.querySelectorAll(':checked')].map(box => box.value),
          keepImageIds: images.filter(image => image.id).map(image => image.id) };
      }
      function updateForm() {
        const fieldsNow = fields();
        summary.textContent = '关联批注' + (fieldsNow.threadIds.length ? ' · ' + fieldsNow.threadIds.length : '');
        const pending = additions();
        const unchanged = item.memoId && !pending.length && title.value.trim() === item.title && body.value === item.body &&
          fieldsNow.keepImageIds.join() === item.imageIds.join() && fieldsNow.threadIds.join() === item.threadIds.join();
        submit.disabled = stale || (unchanged && !placement) || !(title.value.trim() || body.value.trim() || images.length);
        return { fieldsNow, pending };
      }
      async function change() {
        const { fieldsNow, pending } = updateForm();
        if (!ready) return;
        const changeId = ++changes;
        status.textContent = '正在保存…';
        try {
          const changed = pending.length !== storedImages.length || pending.some((data, i) => data !== storedImages[i]);
          const data = changed ? await Promise.all(pending) : undefined;
          if (changeId !== changes || !isCurrent()) return;
          const request = call('draft', { ...ref(item), draft: { ...fieldsNow, revision: value.revision }, images: data });
          storedImages = pending;
          await request;
          if (changeId === changes) status.textContent = '草稿已保存';
        } catch (error) {
          storedImages = [];
          status.textContent = '草稿未保存';
          report(error);
        }
      }
      title.addEventListener('input', change);
      choices.addEventListener('change', change);
      imageEditor(form, body, submit, tools, { memo: { draft: { body: body.value, images }, change,
        showIssue: message => { notice.textContent = message; },
        read: id => readImage({ ...ref(item), revision: value.revision }, original.imageIds.indexOf(id)) } });
      ready = true;
      form.addEventListener('submit', async event => {
        event.preventDefault();
        submit.disabled = true;
        changes++;
        try {
          const data = await Promise.all(additions());
          if (ticket !== sequence || !isCurrent()) return;
          await save(item.memoId ? 'update_memo' : 'create_memo', {
            ...ref(item), ...fields(), images: data, fromEditor: true, revision: value.revision, placement
          }, Boolean(spot));
        } catch (error) { report(error); }
        finally { submit.disabled = false; }
      });
      if (spot) {
        notice.textContent = '';
        notes.compose(item, spot, form, notice, leavePaper, patch => {
          placement = { ...placement, ...patch };
          updateForm();
        });
      } else {
        const heading = el('div', 'line');
        heading.append(button('‹ 返回', back, 'link'), el('strong', '', (item.memoId ? '编辑' : '新建') + ' · ' + scopes[scope]));
        replace(heading, form);
      }
      if (stale) {
        notice.textContent = '原备忘录已更新。请先复制草稿，放弃草稿后再编辑最新版本。';
      }
      (spot ? body : title).focus({ preventScroll: true });
    } catch (error) {
      editing = false;
      if (spot && isCurrent()) showDrawer();
      report(error);
    }
  }

  return {
    refresh, backlinks, visible: notes.visible, position: notes.position, destroy: notes.destroy,
    mount(parent) {
      parent.append(root);
      if (editing) return;
      if (selected) open(selected);
      else list();
    }
  };
};
