// The same rendered text and table context drive search, write validation and
// subsequent pin placement. Never use textContent to fill in a hidden cell.
globalThis.prototypeNotesDocumentText = (() => {
  const anchors = globalThis.prototypeNotesAnchors;
  const heading = 'h1,h2,h3,h4,h5,h6,[role=heading]';
  const pageSize = 30;
  const stale = '原文、章节或页面已变化，或位置不唯一，请重新调用 find_text。';

  function tableContext(blocks) {
    const cells = new Map(), headers = new Map();
    for (const block of blocks) {
      const cell = block.element.closest('td,th');
      if (!cell) continue;
      block.cell = cell;
      cells.set(cell, ((cells.get(cell) || '') + ' ' + block.text).trim().slice(0, 180));
      const row = cell.parentElement;
      if (cell.matches('th:not([scope=row])') && row.cells && (row.rowIndex === 0 || row.closest('thead'))) {
        headers.set(cell.closest('table'), row);
      }
    }
    const rows = new Map();
    for (const { cell, context } of blocks) {
      const row = cell?.parentElement;
      if (!row?.cells) continue;
      const header = headers.get(cell.closest('table'));
      const column = cells.get(header?.cells[cell.cellIndex]);
      if (column) context.column = column;
      if (row === header) continue;
      if (!rows.has(row)) {
        const fields = [...row.cells].filter(item => cells.has(item));
        const name = fields.find(item => item.scope === 'row') ||
          fields.find(item => /^(字段(名|名称)?|名称|配置项|规则|项目|参数|功能|通知类型)$/.test(cells.get(header?.cells[item.cellIndex]))) ||
          fields.find(item => !/^(新增|修改|变更|删除|调整|不变)$/.test(cells.get(item))) || fields[0];
        rows.set(row, cells.get(name));
      }
      context.row = rows.get(row);
    }
  }

  function* occurrences(block, query) {
    for (let i = block.text.indexOf(query); i !== -1; i = block.text.indexOf(query, i + 1)) yield i;
  }

  function index(layer) {
    const stream = anchors.textIndex(layer, true);
    const blocks = [], path = [];
    // Map normalized offsets into contiguous blocks, retaining inline markup.
    let cursor = 0;
    for (let i = 0; i < stream.nodes.length; i++) {
      const first = stream.nodes[i];
      while (stream.nodes[i + 1]?.block === first.block) i++;
      const element = first.block ?? layer ?? document.body;
      while (stream.map[cursor] < first.start || stream.text[cursor] === ' ') cursor++;
      const start = cursor;
      while (stream.map[cursor] < stream.nodes[i].end) cursor++;
      const text = stream.text.slice(start, cursor).trimEnd();
      if (!text) continue;
      const block = { element, start, text, context: {} };
      if (element.matches(heading)) {
        block.level = Number(element.localName[1]) || Math.min(6, Math.max(1, Number(element.ariaLevel) || 2));
        while (path.length && path.at(-1).level >= block.level) path.pop();
        path.push(block);
      }
      if (path.length) block.context.section = path.map(item => item.text.slice(0, 180)).join(' › ');
      blocks.push(block);
    }
    tableContext(blocks);
    // If another row becomes the only occurrence later, it is still not the
    // chosen row. Disambiguate within the semantic location, not across it.
    function hits({ exact, documentContext }) {
      const results = [];
      for (const block of blocks) {
        if (!['section', 'row', 'column'].every(key => documentContext[key] === block.context[key])) continue;
        for (const position of occurrences(block, exact)) results.push(block.start + position);
      }
      return results;
    }
    return { ...stream, blocks, hits };
  }

  // Rebuild on demand so a later question sees edits and newly rendered rows.
  function readPage(layer, { outline, section, query, offset }) {
    const { blocks } = index(layer);
    const lines = [];
    const keyword = query.trim().toLowerCase();
    const heading = section.trim().toLowerCase();
    const limit = 8000;
    let length = 0;
    for (const { level, text, context } of blocks) {
      if (outline && !level) continue;
      if (heading && !context.section?.toLowerCase().includes(heading)) continue;
      const position = keyword ? text.toLowerCase().indexOf(keyword) : 0;
      if (position < 0) continue;
      const labels = [keyword && context.section, context.row, context.column].filter(label => label && label !== text);
      const prefix = labels.length ? '[' + labels.join(' · ') + '] ' : '';
      const body = keyword ? text.slice(Math.max(0, position - 160), position + keyword.length + 240) : text;
      const line = prefix + (level ? '#'.repeat(level) + ' ' : '') + body;
      lines.push(line);
      length += line.length + 1;
      if (length > offset + limit + 1) break;
    }
    const result = lines.join('\n');
    const end = offset + limit;
    return { text: result.slice(offset, end), nextOffset: result.length > end ? end : null };
  }

  function session(inViewport) {
    const handles = new Map();
    const ids = new WeakMap();
    function remember(block, data) {
      const key = JSON.stringify(data);
      if (!ids.has(block.element)) ids.set(block.element, new Map());
      const entries = ids.get(block.element);
      const entry = entries.get(key);
      if (entry?.text === block.text) return entry.id;
      // Only the live block retains the original text. A removed subtree
      // should not stay alive just because the client has a matchId.
      const saved = { ...data, id: crypto.randomUUID(), text: block.text, element: block.element };
      entries.set(key, saved);
      handles.set(saved.id, new WeakRef(saved));
      return saved.id;
    }

    function find(stream, { query, where = {}, offset = 0 }, scope) {
      const exact = query.replace(/\s+/g, ' ').trim();
      if (!exact) throw new Error('请提供要查找的原文。');
      const items = [];
      let count = 0;
      for (const block of stream.blocks) {
        if (!Object.entries(where).every(([key, value]) => block.context[key]?.includes(value))) continue;
        for (const position of occurrences(block, exact)) {
          if (count++ < offset) continue;
          if (items.length === pageSize) return { items, nextOffset: offset + items.length };
          const prefix = block.text.slice(Math.max(0, position - 56), position);
          const suffix = block.text.slice(position + exact.length, position + exact.length + 56);
          const anchor = { kind: 'quote', exact, description: exact, prefix, suffix,
            documentContext: block.context, layer: anchors.layerIdentity(stream.layer) };
          const matchId = remember(block, { scope, anchor, position });
          const match = anchors.quoteAt(stream, block.start + position, exact.length);
          items.push({ matchId, exact, prefix, suffix, ...block.context, inViewport: inViewport(match) });
        }
      }
      return { items, nextOffset: null };
    }

    function sections(blocks, { sectionId, offset = 0 }, scope) {
      const items = [];
      let level = 0, count = 0;
      const saved = sectionId && handles.get(sectionId)?.deref();
      for (const block of blocks) {
        if (!sectionId) {
          if (!block.level || count++ < offset) continue;
          if (items.length === pageSize) return { items, nextOffset: offset + items.length };
          const title = block.text.slice(0, 180);
          const id = remember(block, { scope, section: block.context.section, level: block.level });
          items.push({ sectionId: id, title, level: block.level, section: block.context.section });
        } else if (!level) {
          if (saved?.scope === scope && saved.element === block.element &&
              saved.level === block.level && saved.section === block.context.section) level = block.level;
        } else {
          if (block.level <= level) break;
          for (let start = 0; start < block.text.length; start += 4000) {
            if (count++ < offset) continue;
            if (items.length === pageSize) return { items, nextOffset: offset + items.length };
            items.push({ type: block.level ? 'heading' : block.cell ? 'cell' : 'text',
              ...block.context, text: block.text.slice(start, start + 4000), continued: start > 0 });
          }
        }
      }
      if (sectionId && !level) throw new Error('章节已变化，请重新调用 list_sections。');
      return { items, nextOffset: null };
    }

    function handle(message, layer, version) {
      const scope = JSON.stringify([message.groupId, message.pageId, version]);
      const stream = index(layer);
      if (handles.size > 500) {
        for (const [id, handle] of handles) if (!handle.deref()) handles.delete(id);
      }
      if (message.action === 'find_text') return find(stream, message, scope);
      if (message.action === 'list_sections' || message.action === 'read_section') return sections(stream.blocks, message, scope);
      const saved = handles.get(message.matchId)?.deref();
      if (!saved?.anchor || saved.scope !== scope ||
          JSON.stringify(saved.anchor.layer) !== JSON.stringify(anchors.layerIdentity(layer))) throw new Error(stale);
      const match = anchors.quoteMatch(saved.anchor, stream);
      if (!match.node || !stream.blocks.some(block => block.start + saved.position === match.offset &&
          block.text === saved.text && block.element === saved.element)) throw new Error(stale);
      return { anchor: saved.anchor, match, inViewport: inViewport(match) };
    }
    return { handle };
  }

  return { index, session, readPage };
})();
