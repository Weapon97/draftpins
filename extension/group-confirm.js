// Both the toolbar and the extension popup use the same two-stage confirmation.
globalThis.prototypeNotesConfirmGroupDeletion = function (host, { name, pageIds, submit, cancel, done }) {
  const title = document.createElement('strong');
  const notice = document.createElement('p');
  const error = document.createElement('p');
  error.setAttribute('role', 'alert');
  const actions = document.createElement('div');
  actions.className = 'actions';
  const back = document.createElement('button');
  back.className = 'action';
  back.type = 'button';
  back.textContent = '取消';
  back.onclick = cancel;
  const erase = document.createElement('button');
  erase.className = 'action danger';
  erase.type = 'button';
  erase.textContent = '确认删除';
  title.textContent = '删除分组「' + name + '」？';
  notice.textContent = (pageIds.length ? '保留组内 ' + pageIds.length + ' 个页面及其版本历史。' : '当前组内没有页面。') +
    '如有记录，删除前还需再次确认。';
  actions.append(back, erase);
  host.replaceChildren(title, notice, error, actions);
  back.focus();

  let revision;
  erase.onclick = async event => {
    if (event.detail > 1) return;
    back.disabled = erase.disabled = true;
    error.textContent = '';
    try {
      const result = await submit({ name, pageIds, revision });
      if (result.deleted) return await done();
      const { comments, memos, drafts, reviews } = result.counts;
      const totals = [comments && comments + ' 条批注', memos && memos + ' 条备忘录',
        drafts && drafts + ' 份草稿', reviews && reviews + ' 条复查记录'].filter(Boolean);
      title.textContent = '永久删除「' + name + '」及其全部记录？';
      notice.replaceChildren(totals.join('、') + (result.detached ? '（含已移出页面的记录）' : ''),
        document.createElement('br'), '回复、截图和附件也会删除，无法撤销。');
      if (revision) error.textContent = '记录已变化，请重新确认。';
      revision = result.revision;
      erase.textContent = '删除分组及记录';
    } catch (failure) {
      error.textContent = failure.message;
    } finally {
      back.disabled = erase.disabled = false;
      back.focus();
    }
  };
};
