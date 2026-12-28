// One text-only grammar for the worker, the workspace and offline reports.
// Tags come from the parser; message text is never interpreted as HTML.
globalThis.prototypeNotesMarkdown = (() => {
  function inline(text) {
    const parts = [];
    let start = 0;
    for (const match of text.matchAll(/`([^`\n]+)`|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~/g)) {
      if (match.index > start) parts.push({ text: text.slice(start, match.index) });
      const [, code, bold, deleted] = match;
      parts.push({ tag: code ? 'code' : bold ? 'strong' : 'del', text: code ?? bold ?? deleted });
      start = match.index + match[0].length;
    }
    if (start < text.length) parts.push({ text: text.slice(start) });
    return parts;
  }

  function cells(line) {
    if (!line?.includes('|')) return [];
    return line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map(value =>
      value.trim().replaceAll('\\|', '|'));
  }

  function fenceStart(line) {
    const match = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line);
    if (!match || (match[2][0] === '`' && match[3].includes('`'))) return;
    return { marker: match[2], indent: match[1].length };
  }

  function tableAt(lines, i) {
    if (!lines[i].includes('|') || !lines[i + 1]?.includes('-')) return;
    const header = cells(lines[i]);
    const rule = cells(lines[i + 1]);
    if (rule.length !== header.length || !rule.every(value => /^:?-+:?$/.test(value))) return;
    const rows = [header];
    for (let j = i + 2; j < lines.length; j++) {
      if (fenceStart(lines[j])) break;
      const row = cells(lines[j]);
      if (row.length !== header.length) break;
      rows.push(row);
    }
    const align = rule.map((value, col) => {
      if (value.endsWith(':')) return value.startsWith(':') ? 'center' : 'right';
      if (value.startsWith(':')) return 'left';
      return rows.length > 1 && rows.slice(1).every(row =>
        /^[+−-]?[¥￥]?\d[\d,.]*\s*(元|%|％)?$/.test(row[col].replaceAll('**', ''))) ? 'right' : 'left';
    });
    return { tag: 'table', rows, align };
  }

  function blocks(body) {
    const lines = body.replaceAll('\r\n', '\n').split('\n');
    const result = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const fence = fenceStart(lines[i]);
      if (fence) {
        // Render partial replies as code even before the closing line arrives.
        const content = [];
        while (++i < lines.length) {
          const end = /^ {0,3}(`+|~+)[ \t]*$/.exec(lines[i]);
          if (end?.[1].startsWith(fence.marker)) break;
          let offset = 0;
          while (offset < fence.indent && lines[i][offset] === ' ') offset++;
          content.push(lines[i].slice(offset));
        }
        result.push({ tag: 'pre', text: content.join('\n') });
        continue;
      }
      const table = tableAt(lines, i);
      if (table) {
        result.push(table);
        i += table.rows.length;
        continue;
      }
      const heading = /^(#{1,3})\s+(.+)$/.exec(line);
      const list = /^(?:[-*+]|\d{1,9}[.)])\s+(.+)$/.exec(line);
      const last = result.at(-1);
      if (heading) {
        result.push({ tag: 'h' + (heading[1].length + 1), text: heading[2] });
      } else if (list) {
        const tag = /^\d/.test(line) ? 'ol' : 'ul';
        if (last?.tag === tag && lines[i - 1].trim()) last.items.push(list[1]);
        else result.push({ tag, items: [list[1]], start: tag === 'ol' ? parseInt(line, 10) : 1 });
      } else {
        const tag = line.startsWith('>') ? 'blockquote' : 'p';
        const text = tag === 'p' ? lines[i] : line.slice(1).trimStart();
        if (last?.tag === tag && lines[i - 1].trim()) last.text += '\n' + text;
        else result.push({ tag, text });
      }
    }
    return result;
  }

  const plain = text => inline(text).map(part => part.text).join('');
  function readable(item) {
    if (item.format !== 'markdown') return item.body;
    return blocks(item.body).map(block => {
      if (block.tag === 'pre') return block.text;
      if (block.rows) return block.rows.map(row => row.map(plain).join(' ')).join('\n');
      if (block.items) return block.items.map(plain).join('\n');
      return plain(block.text);
    }).join('\n');
  }

  function appendInline(node, text) {
    for (const part of inline(text)) {
      const target = part.tag ? document.createElement(part.tag) : node;
      if (part.tag) node.append(target);
      // Keep a signed amount and its unit together without changing copied text.
      const amounts = /(?<![\d,.])[+−-]?[¥￥]?\d[\d,.]{0,18}[ \t]*元/g;
      let start = 0;
      for (const match of part.text.matchAll(amounts)) {
        target.append(part.text.slice(start, match.index));
        const amount = document.createElement('span');
        amount.className = 'amount';
        amount.textContent = match[0];
        target.append(amount);
        start = match.index + match[0].length;
      }
      target.append(part.text.slice(start));
    }
  }

  function render(item) {
    if (item.format !== 'markdown') {
      const p = document.createElement('p');
      p.className = 'note';
      p.textContent = item.body;
      return p;
    }
    return renderBlocks(blocks(item.body));
  }

  function renderBlocks(parsed) {
    const root = document.createElement('div');
    root.className = 'note prose';
    for (const block of parsed) {
      const node = document.createElement(block.tag);
      if (block.rows) {
        const head = node.createTHead(), body = node.createTBody();
        block.rows.forEach((row, i) => {
          const tr = (i ? body : head).insertRow();
          row.forEach((value, col) => {
            const cell = document.createElement(i ? 'td' : 'th');
            cell.className = block.align[col];
            appendInline(cell, value);
            tr.append(cell);
          });
        });
        const scroller = document.createElement('div');
        scroller.className = 'table-wrap';
        scroller.append(node);
        root.append(scroller);
      } else {
        if (block.tag === 'pre') {
          const code = document.createElement('code');
          code.textContent = block.text;
          node.append(code);
        } else if (block.items) {
          if (block.tag === 'ol') node.start = block.start;
          for (const value of block.items) {
            const li = document.createElement('li');
            appendInline(li, value);
            node.append(li);
          }
        } else appendInline(node, block.text);
        root.append(node);
      }
    }
    return root;
  }

  const style = `
.note{line-height:1.68;overflow-wrap:anywhere;white-space:pre-wrap}
.note.prose{white-space:normal;min-width:0;color:#282829;font-weight:400}
.prose>:is(p,pre,h2,h3,h4,blockquote,ol,ul,.table-wrap){margin:0}
.prose>:is(p,pre,h2,h3,h4,blockquote,ol,ul,.table-wrap)+*{margin-top:.78em}
.prose :is(p,blockquote){white-space:pre-wrap}
.prose :is(h2,h3,h4){color:#202124;font-size:1.15em;line-height:1.45;font-weight:650;break-after:avoid}
.prose h2{font-size:1.25em}
.prose h4{font-size:1.08em}
.note.prose strong,.pin-context strong{color:#dc0032;font-size:inherit;font-weight:650}
.prose :not(pre)>code{color:#137327;background:#f6f6f6;border:1px solid #e0e0e1;border-radius:5px;font: .9em ui-monospace,monospace;padding:1px 4px}
.prose pre{padding:.85em 1em;overflow-x:auto;white-space:pre;tab-size:4;background:#f6f6f8;
  border:1px solid #e9e9ee;border-radius:10px;font:.94em/1.65 ui-monospace,Menlo,Consolas,monospace}
.prose pre>code{font:inherit}
@media print{.prose pre{white-space:pre-wrap;overflow:visible}}
.prose :is(ol,ul){padding-left:1.55em}
.prose ul{list-style:disc}
.prose ol{list-style:decimal}
.prose li+li{margin-top:.32em}
.prose blockquote,.pin-quote{color:#68686c;padding:0 0 0 .85em;border-left:3px solid #e6e6e8;font-weight:400}
.prose .table-wrap{overflow-x:auto;max-width:100%}
.prose table{border-spacing:0;border:1px solid #e6e6e9;border-radius:8px;width:100%;font-size:.95em;line-height:1.5;overflow:hidden;font-variant-numeric:tabular-nums}
.prose :is(th,td){padding:.5em .7em;text-align:left;min-width:4em}
.prose th{background:#f8f8f9;font-weight:600}
.prose td{border-top:1px solid #ebebed}
.prose :is(th,td)+*{border-left:1px solid #ebebed}
.prose table .right{text-align:right;white-space:nowrap}
.prose .amount{white-space:nowrap;font-variant-numeric:tabular-nums}
.prose table .center{text-align:center}
.prose tr{break-inside:avoid}
`;
  return { blocks, inline, readable, appendInline, render, renderBlocks, style };
})();
