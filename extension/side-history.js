// One mark per question, even when tools split a reply into several messages.
// Search the rendered conversation only; nothing is persisted or sent to a CLI.
export function conversationHistory(log, scroll) {
  const nav = document.getElementById('history');
  const marks = document.getElementById('turn-marks');
  const popup = document.getElementById('turn-popup');
  const list = document.getElementById('turn-list');
  const find = document.getElementById('find-turn');
  const filter = document.getElementById('turn-filter');
  const query = document.getElementById('turn-query');
  let turns = [], current = -1, selected = -1, clearHighlight;

  function counts() {
    const height = marks.firstChild?.offsetHeight;
    if (!height) return;
    const above = Math.round(marks.scrollTop / height);
    const below = Math.round((marks.scrollHeight - marks.clientHeight - marks.scrollTop) / height);
    document.getElementById('turns-before').textContent = above > 0 ? above : '';
    document.getElementById('turns-after').textContent = below > 0 ? below : '';
  }

  function center(container, row) {
    container.scrollTop = row.offsetTop - (container.clientHeight - row.offsetHeight) / 2;
  }

  function track() {
    if (nav.hidden) return;
    const bottom = scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2;
    const line = scroll.getBoundingClientRect().top + scroll.clientHeight * .25;
    const index = bottom ? turns.length - 1 : Math.max(0, turns.findLastIndex(turn => turn.row.getBoundingClientRect().top <= line));
    if (index !== current) {
      if (current >= 0) {
        marks.children[current].removeAttribute('aria-current');
        marks.children[current].tabIndex = -1;
      }
      current = index;
      marks.children[current].tabIndex = 0;
      marks.children[current].setAttribute('aria-current', 'true');
    }
    if (!marks.matches(':hover')) center(marks, marks.children[index]);
    counts();
  }

  function close() {
    popup.hidden = filter.hidden = true;
    query.value = '';
    find.setAttribute('aria-expanded', 'false');
    marks.children[selected]?.classList.remove('preview');
    selected = -1;
    list.replaceChildren();
  }

  // Use a range instead of inserting markup into the streamed reply. A
  // search term may cross inline formatting or sit far down a code block.
  function highlight(target, keyword) {
    let offset = target.textContent.toLowerCase().indexOf(keyword);
    if (offset < 0) return;
    const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
    const range = new Range();
    let end = offset + keyword.length;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (offset >= 0 && offset < node.length) range.setStart(node, offset);
      if (end <= node.length) {
        range.setEnd(node, end);
        CSS.highlights.set('turn-hit', new Highlight(range));
        clearHighlight = setTimeout(() => CSS.highlights.delete('turn-hit'), 2400);
        return range.getBoundingClientRect();
      }
      offset -= node.length;
      end -= node.length;
    }
  }

  function jump(index) {
    const keyword = query.value.trim().toLowerCase();
    const turn = turns[index];
    const { row } = turn;
    // A streamed reply may have been re-rendered since the preview opened.
    const target = keyword ? findMatch(turn, parts(turn), keyword) || row : row;
    close();
    clearTimeout(clearHighlight);
    CSS.highlights.delete('turn-hit');
    const details = target.closest('details');
    if (details) details.open = true;
    const hit = keyword && highlight(target, keyword);
    const rect = target.getBoundingClientRect();
    if (hit && target.tagName === 'PRE') target.scrollLeft += hit.left - rect.left - 24;
    const top = hit && rect.height > scroll.clientHeight - 32 ? hit.top - scroll.clientHeight / 3 : rect.top - 16;
    scroll.scrollTop += top - scroll.getBoundingClientRect().top;
    if (!hit && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      row.animate([{ backgroundColor: '#e9defa' }, {}], { duration: 1100 });
    }
    track();
  }

  function snippet(node, text, keyword) {
    const at = keyword ? text.toLowerCase().indexOf(keyword) : -1;
    if (at < 0) {
      node.textContent = text.slice(0, 220);
      return;
    }
    const mark = document.createElement('mark');
    mark.textContent = text.slice(at, at + keyword.length);
    const start = Math.max(0, at - 10);
    node.append((start ? '…' : '') + text.slice(start, at), mark, text.slice(at + keyword.length, at + keyword.length + 160));
  }

  function parts(turn) {
    const blocks = [];
    for (let row = turn.row.nextElementSibling; row && !row.classList.contains('user'); row = row.nextElementSibling) {
      blocks.push(...row.querySelectorAll('.note > :not(ol,ul,.table-wrap), .note li, .note td, .note th'));
    }
    return blocks;
  }

  function findMatch(turn, blocks, keyword) {
    return [turn.row.querySelector('p'), ...blocks, ...turn.row.querySelectorAll('.excerpt')].find(part =>
      part.textContent.toLowerCase().includes(keyword));
  }

  function select(row) {
    marks.children[selected]?.classList.remove('preview');
    selected = row ? Number(row.dataset.turn) : -1;
    marks.children[selected]?.classList.add('preview');
    list.querySelector('.selected')?.classList.remove('selected');
    if (row) {
      row.classList.add('selected');
      center(list, row);
    }
  }

  function preview(index) {
    const keyword = query.value.trim().toLowerCase();
    const rows = [];
    for (const [i, turn] of turns.entries()) {
      const blocks = (i === index || keyword) ? parts(turn) : [];
      const match = keyword && findMatch(turn, blocks, keyword);
      if (keyword && !match) continue;
      const row = document.createElement('button');
      row.dataset.turn = i;
      const label = document.createElement('span');
      snippet(label, turn.text, keyword);
      row.append(label);
      if (i === index || keyword) {
        const answer = document.createElement('small');
        const text = match && match.parentElement !== turn.row ? match.textContent : blocks.map(part => part.textContent).join(' ');
        snippet(answer, text.trim(), keyword);
        if (match && match.classList.contains('excerpt')) answer.prepend('引用：');
        if (answer.textContent) row.append(answer);
      }
      row.addEventListener('click', () => jump(i));
      rows.push(row);
    }
    const active = rows.find(row => Number(row.dataset.turn) === index) ?? rows[0];
    list.replaceChildren(...rows);
    document.getElementById('turn-count').textContent = keyword ? rows.length + ' 条' : '';
    if (!active) list.textContent = '没有找到匹配的问答';
    select(active);
  }

  function show(index) {
    if (!filter.hidden || (!popup.hidden && index === selected)) return;
    popup.hidden = false;
    preview(index);
  }

  function search() {
    filter.hidden = popup.hidden = false;
    find.setAttribute('aria-expanded', 'true');
    preview(current);
    query.focus();
    query.select();
  }

  function refresh(reset) {
    if (reset) {
      close();
      CSS.highlights.delete('turn-hit');
    }
    turns = Array.from(log.querySelectorAll(':scope > .user'), row => ({ row, text: row.querySelector('p').textContent }));
    nav.hidden = turns.length < 2;
    if (nav.hidden) {
      marks.replaceChildren();
      return;
    }
    if (reset || marks.childElementCount !== turns.length) {
      current = -1;
      marks.replaceChildren(...turns.map(({ text }, i) => {
        const mark = document.createElement('button');
        mark.tabIndex = -1;
        mark.setAttribute('aria-label', '第 ' + (i + 1) + ' 问：' + text.slice(0, 80));
        mark.addEventListener('pointerenter', () => show(i));
        mark.addEventListener('focus', () => show(i));
        mark.addEventListener('click', () => jump(i));
        return mark;
      }));
    }
    track();
    if (!popup.hidden) preview(selected);
  }

  marks.addEventListener('scroll', counts);
  marks.addEventListener('keydown', event => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const next = event.key === 'ArrowUp' ? event.target.previousElementSibling : event.target.nextElementSibling;
    next?.focus();
  });
  scroll.addEventListener('scroll', track);
  const resize = new ResizeObserver(track);
  resize.observe(scroll);
  resize.observe(log);
  find.addEventListener('click', () => filter.hidden ? search() : close());
  document.getElementById('close-search').addEventListener('click', close);
  query.addEventListener('input', () => preview(-1));
  nav.addEventListener('pointerleave', () => {
    if (filter.hidden) close();
  });
  nav.addEventListener('focusout', event => {
    if (event.relatedTarget && !nav.contains(event.relatedTarget)) close();
  });
  document.addEventListener('pointerdown', event => {
    if (!popup.hidden && !nav.contains(event.target)) close();
  });
  document.addEventListener('keydown', event => {
    if (nav.hidden || event.isComposing || document.querySelector('dialog[open], :popover-open')) return;
    if (event.key === 'Escape' && !popup.hidden) {
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
      find.focus();
    } else if ((event.metaKey || event.ctrlKey) && event.key === 'f') {
      event.preventDefault();
      search();
    } else if (event.target === query) {
      const active = list.querySelector('.selected');
      if (event.key === 'Enter') active?.click();
      if (!active || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'ArrowUp' ? active.previousElementSibling : active.nextElementSibling;
      if (!next) return;
      select(next);
    }
  });
  function replyChanged() {
    if (!popup.hidden && selected === turns.length - 1 && filter.hidden) preview(selected);
  }
  return { refresh, replyChanged };
}
