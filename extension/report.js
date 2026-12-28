// Both the preview and the offline file use this renderer. No page HTML or scripts are copied.
globalThis.prototypeNotesReport = (() => {
  const { blocks, render, renderBlocks, readable, style } = globalThis.prototypeNotesMarkdown;
  const { solutionStatus, placement, clock, downloadFile } = globalThis.prototypeNotesSharing;
  const fields = { totals: '汇总统计', quotes: '原文引用', body: '完整正文', photos: '位置截图', replies: '讨论记录', solutions: '解决方案' };
  const templates = {
    full: ['完整批注', Object.keys(fields)],
    product: ['需求确认', ['totals', 'quotes', 'body', 'solutions']],
    list: ['问题清单', ['totals']],
    bugs: ['缺陷报告', ['totals', 'quotes', 'body', 'photos']],
    decisions: ['评审结论', ['totals', 'solutions']]
  };
  const states = { open: '未解决', partial: '部分解决', resolved: '已解决' };

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function subjectOf(message) {
    const text = readable(message).trim().split('\n')[0];
    const heading = message.format === 'markdown' && /^h[234]$/.test(blocks(message.body)[0]?.tag) &&
      !/^(复现步骤|实际结果|预期结果)[:：]?$/.test(text);
    const chars = Array.from(text);
    const subject = !heading && chars.length > 64 ? chars.slice(0, 64).join('') + '…' : text;
    return { heading, subject: subject || '［图片］' };
  }

  // A group search already folds linked hits. A whole-group or URL export supplies one row per page.
  function collect(rows, loadThread) {
    const discussions = new Map();
    for (const row of rows) {
      const { thread, section } = row;
      let item = discussions.get(thread.id);
      if (!item) {
        const entry = loadThread(row);
        item = {
          ...entry, id: 'pin-' + (discussions.size + 1), section, places: [],
          status: solutionStatus(thread), solutions: thread.solutions ?? [],
          ...subjectOf(entry.messages[0])
        };
        discussions.set(thread.id, item);
      }
      const others = (row.places ?? []).filter(place => place.thread !== thread);
      for (const place of [row, ...others]) {
        const entry = place === row && !item.places.length ? item : loadThread(place);
        const anchor = placement(place.thread).anchor;
        item.places.push({
          title: entry.title, photo: entry.photo, location: entry.location, context: anchor.documentContext,
          url: (place.section ?? place.owner)?.url,
          quote: anchor.kind === 'quote' ? anchor.exact : '', number: entry.number
        });
      }
    }
    return [...discussions.values()];
  }

  // Pair only explicit consecutive fields. Keep all unstructured text in its original order.
  function defectBody(entry) {
    // Adjacent labelled lines normally render as a single paragraph. Split only at
    // an explicit result label so each side retains its own Markdown or plain text.
    const parts = entry.format === 'markdown' ? blocks(entry.body) : [{ tag: 'p', text: entry.body }];
    for (const [i, block] of parts.entries()) {
      if (block.tag !== 'p') continue;
      const lines = block.text.split(/\r?\n/);
      const actual = lines.findIndex(line => /^(?:\*\*)?实际结果(?:\*\*)?[:：]/.test(line));
      if (actual < 0 || !/^(?:\*\*)?预期结果(?:\*\*)?[:：]/.test(lines[actual + 1])) continue;
      if (entry.format !== 'markdown') {
        const note = el('div', 'note');
        if (actual) note.append(el('p', '', lines.slice(0, actual).join('\n')));
        const pair = el('div', 'comparison');
        pair.append(el('p', '', lines[actual]), el('p', '', lines[actual + 1]));
        note.append(pair);
        if (lines.length > actual + 2) note.append(el('p', '', lines.slice(actual + 2).join('\n')));
        return note;
      }
      const sections = [lines.slice(0, actual).join('\n'), lines[actual], lines[actual + 1], lines.slice(actual + 2).join('\n')];
      parts.splice(i, 1, ...sections.filter(Boolean).map(text => ({ tag: 'p', text })));
      break;
    }
    return entry.format === 'markdown' ? renderBlocks(parts) : render(entry);
  }

  function compareResults(note) {
    const children = [...note.children];
    const field = node => {
      if (node.matches('h2,h3,h4')) return node.textContent.trim().replace(/[:：]$/, '');
      if (node.matches('p')) return node.textContent.match(/^(实际结果|预期结果)[:：]/)?.[1];
    };
    const actual = children.findIndex(node => field(node) === '实际结果');
    if (actual < 0) return;
    const end = start => {
      let i = start + 1;
      if (children[start].matches('p')) return i;
      while (i < children.length && !field(children[i])) i++;
      return i;
    };
    const expected = end(actual);
    if (!children[expected] || field(children[expected]) !== '预期结果') return;
    const pair = el('div', 'comparison');
    children[actual].before(pair);
    for (const start of [actual, expected]) {
      const side = el('div', 'prose');
      side.append(...children.slice(start, end(start)));
      pair.append(side);
    }
  }

  function create({ title, group, version, rows, loadThread }) {
    const items = collect(rows, loadThread);
    const date = clock(new Date());
    const images = new WeakMap();
    function image(load, alt) {
      const img = el('img');
      img.alt = alt;
      img.loading = 'lazy';
      img.decoding = 'async';
      images.set(img, load);
      return img;
    }

    function build(template, options, preview) {
      const label = templates[template][0];
      const compact = template === 'list' || template === 'decisions';
      const stateLabel = status => template === 'product' && status === 'open' ? '待确认' : states[status];
      const report = el('main', 'report ' + template);
      const header = el('header');
      const heading = el('h1', '', title);
      if (version) heading.append(el('small', '', 'V' + version));
      const brand = el('b', 'brand', 'DraftPins');
      const line = el('div', 'info', label);
      if (options.totals) {
        const totals = Object.keys(states).flatMap(key => {
          const count = items.filter(item => item.status === key).length;
          return count ? [count + ' 条' + stateLabel(key)] : [];
        });
        line.append(el('span', '', totals.join('　')));
      }
      header.append(heading, brand, line);
      report.append(header);
      const directory = el('details', 'directory');
      const nav = el('nav');
      nav.setAttribute('aria-label', '批注目录');
      directory.append(el('summary', '', '目录'), nav);
      if (items.length > 1) header.append(directory);

      function link(id, text, cls) {
        const a = el('a', cls, text);
        a.href = '#' + id;
        nav.append(a);
      }

      function locations(article, item) {
        for (const [i, place] of item.places.entries()) {
          const context = el('p', 'pin-context');
          const prefix = i ? '关联位置：' : '批注位置：';
          const { section, row, column } = place.context ?? {};
          const local = place.quote ? [section, row, column] : [place.location];
          const ownPage = template !== 'decisions' && !i && item.section?.title === place.title;
          const path = [ownPage || place.title === title ? '' : place.title, ...local].filter(Boolean).join(' › ') || place.title;
          context.append(el('strong', '', prefix), ' ' + path);
          if (i && place.number !== item.number) context.append(' · #' + place.number);
          article.append(context);
          if (place.url && (i || !item.section || template === 'decisions')) article.append(el('small', 'meta', place.url));
          if (place.quote && options.quotes) article.append(el('blockquote', 'pin-quote', place.quote));
          if (options.photos && place.photo) {
            const photo = el('details', 'photo');
            photo.open = !preview;
            photo.append(el('summary', '', place.photo.caption), image(place.photo.load, '原位置截图'));
            article.append(photo);
          }
        }
      }

      function message(parent, item, entry, reply) {
        if (entry.quote && options.quotes) parent.append(el('blockquote', 'pin-quote', entry.quote));
        if (entry.body) {
          const defect = !reply && template === 'bugs';
          const note = defect ? defectBody(entry) : render(entry);
          if (!reply && item.heading && note.firstElementChild?.matches('h2,h3,h4')) note.firstElementChild.remove();
          if (defect && note.matches('.prose')) compareResults(note);
          if (note.hasChildNodes()) parent.append(note);
        }
        for (const id of entry.imageIds) parent.append(image(() => item.loadImage(id), '消息图片'));
        parent.append(el('small', 'meta', (reply ? '回复 · ' : '') + entry.meta));
      }

      function solutions(article, item) {
        const box = el('section', 'solutions');
        if (template !== 'decisions') box.append(el('strong', '', '已采纳方案'));
        for (const solution of item.solutions) box.append(render(solution));
        article.append(box);
      }

      function appendItem(item, index) {
        const { status, subject, number, messages } = item;
        link(item.id, '#' + number + '　' + subject);
        const record = el('details', 'record');
        record.id = item.id;
        const adopted = template === 'decisions' && options.solutions && item.solutions.length;
        const extra = options.quotes || options.photos || options.body ||
          (options.replies && messages.length > 1) || (options.solutions && item.solutions.length);
        record.open = Boolean(adopted || (preview ? !compact && index === 0 : !compact || extra));
        const summary = el('summary', 'subject');
        const badge = el('b', 'number', '#' + number);
        badge.style.color = item.color;
        const name = el('span', !item.heading && !compact && options.body ? 'excerpt' : '', subject);
        summary.append(badge, name);
        if (compact) summary.append(el('span', 'module', item.places[0].context?.section?.split(' › ').at(-1) || item.title));
        summary.append(el('span', 'state ' + status, stateLabel(status)));
        const article = el('article');
        if (adopted) solutions(article, item);
        if (template !== 'bugs') locations(article, item);
        if (options.body) message(article, item, messages[0], false);
        if (template === 'bugs') locations(article, item);
        if (options.replies) {
          for (const reply of messages.slice(1)) {
            const block = el('section', 'reply');
            message(block, item, reply, true);
            article.append(block);
          }
        }
        if (!adopted && options.solutions && item.solutions.length) solutions(article, item);
        record.append(summary, article);
        report.append(record);
      }

      if (template === 'decisions') {
        const sections = new Map([['已采纳方案', []], ['已解决', []], ['仍待确认', []]]);
        for (const item of items) {
          const category = options.solutions && item.solutions.length ? '已采纳方案' :
            item.status === 'resolved' ? '已解决' : '仍待确认';
          sections.get(category).push(item);
        }
        for (const [name, entries] of sections) {
          if (!entries.length) continue;
          report.append(el('h2', 'section-title', name));
          entries.forEach(appendItem);
        }
      } else {
        let current, count = 0;
        for (const [index, item] of items.entries()) {
          if (item.section && current !== item.section) {
            current = item.section;
            const section = el('h2', 'page-title', current.title);
            section.id = 'page-' + ++count;
            section.append(el('small', '', current.url));
            link(section.id, current.title, 'page');
            report.append(section);
          }
          if (template === 'list' && (!index || report.lastElementChild.matches('.page-title'))) {
            const labels = el('div', 'columns');
            for (const key of ['编号', '问题', '模块', '状态']) labels.append(el('span', '', key));
            report.append(labels);
          }
          appendItem(item, index);
        }
      }
      if (preview && template === 'bugs') {
        const example = report.querySelector('.comparison')?.closest('.record');
        if (example) {
          report.querySelector('.record[open]').open = false;
          example.open = true;
        }
      }
      const footer = el('footer', '', group ?? 'DraftPins');
      footer.append(el('span', '', date));
      report.append(footer);
      return report;
    }

    async function download(template = 'full', options = presets(template)) {
      const report = build(template, options, false);
      const label = templates[template][0];
      const titleNode = el('title', '', title + ' · ' + label);
      const head = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width,initial-scale=1">
${titleNode.outerHTML}<style>${reportStyle}</style></head><body>`;
      // Only renderer-created images have these placeholders. Keep their data in separate Blob parts.
      const parts = [head];
      const segments = report.outerHTML.split(/<img [^>]*>/);
      parts.push(segments[0]);
      for (const [i, img] of report.querySelectorAll('img').entries()) {
        img.removeAttribute('loading');
        img.src = await images.get(img)();
        parts.push(img.outerHTML, segments[i + 1]);
      }
      parts.push('</body></html>');
      const fileTitle = group && group !== '未分组' ? group + ' · ' + title : title;
      const name = fileTitle.replace(/[\\/:*?"<>|]/g, '-').slice(0, 60);
      downloadFile(new Blob(parts, { type: 'text/html;charset=utf-8' }), `DraftPins-${name}-${label}.html`);
    }

    return { build, download, loadImage: img => images.get(img)() };
  }

  const presets = template => Object.fromEntries(templates[template][1].map(key => [key, true]));
  const reportStyle = globalThis.prototypeNotesReportStyle + style;
  return { create, templates, fields, presets, reportStyle, el };
})();
