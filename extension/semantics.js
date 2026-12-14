// Derive identities from the page's own headings and column labels, not DOM
// positions. The same matcher runs on live pages and detached HTML snapshots.
globalThis.prototypeNotesSemantics = (() => {
  const rowSelector = 'tr,[role=row]';
  const tableSelector = 'table,[role=table],[role=grid],[role=treegrid]';
  const cellSelector = 'td,th,[role=cell],[role=gridcell],[role=columnheader],[role=rowheader]';
  const groups = {
    section: 'section,[role=region]',
    card: 'article,[role=article],[data-card],.card,.el-card,.ant-card',
    form: 'form,[role=form]',
    group: 'fieldset,[role=group]'
  };
  const groupSelector = Object.values(groups).join(',');
  const headings = 'legend,h1,h2,h3,h4,h5,h6,[role=heading],.card-title,.el-card__header,.ant-card-head-title';
  const excluded = 'script,style,noscript,template,input,textarea,select,[contenteditable],[hidden],[inert],[aria-hidden=true]';
  const normalize = text => text.replace(/\s+/g, ' ').trim().slice(0, 120);

  function reader(layer, visible) {
    const cache = new Map();
    const contexts = new Map();
    const titles = new Map();
    const columnsByTable = new Map();
    function read(node) {
      if (!node) return '';
      if (cache.has(node)) return cache.get(node);
      const parts = [];
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      for (let text; (text = walker.nextNode());) {
        const parent = text.parentElement;
        if (!text.data.trim() || parent.closest(excluded)) continue;
        if (visible && !visible(text)) continue;
        if (!visible && node.isConnected && !parent.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue;
        parts.push(text.data);
      }
      const result = normalize(parts.join(' '));
      cache.set(node, result);
      return result;
    }

    function within(node, selector) {
      const parent = node.closest(selector);
      return parent && parent !== layer && (!layer || layer.contains(parent)) ? parent : null;
    }
    function referenced(parent) {
      const ids = parent.getAttribute('aria-labelledby')?.split(/\s+/) ?? [];
      const labels = ids.map(id => parent.getRootNode().getElementById(id))
        .filter(node => node && (!layer || layer.contains(node))).map(read).filter(Boolean);
      return normalize(labels.join(' '));
    }

    function title(parent) {
      const name = parent.getAttribute('aria-label') || referenced(parent);
      if (name) return normalize(name);
      return read([...parent.querySelectorAll(headings)].find(node => node.closest(groupSelector) === parent));
    }

    function cells(row) {
      return [...row.querySelectorAll(cellSelector)].filter(cell => cell.closest(rowSelector) === row);
    }

    return function context(node) {
      if (contexts.has(node)) return contexts.get(node);
      const info = {};
      contexts.set(node, info);
      for (const [key, selector] of Object.entries(groups)) {
        const parent = within(node, selector);
        if (!parent) continue;
        if (!titles.has(parent)) titles.set(parent, title(parent));
        const name = titles.get(parent);
        if (name) info[key] = name;
      }
      const field = within(node, '.form-item,.form-group,.el-form-item,.ant-form-item,[data-field]');
      const fieldName = referenced(node) || read(field?.querySelector('label,.el-form-item__label,.ant-form-item-label'));
      if (fieldName) info.field = fieldName;
      const row = within(node, rowSelector);
      const table = within(node, tableSelector);
      if (!row || !table) return info;
      if (!columnsByTable.has(table)) {
        const header = table.querySelector('thead tr:last-child,[role=columnheader],tr:first-child th')?.closest(rowSelector);
        const columns = header ? cells(header).map(read) : [];
        columnsByTable.set(table, { header, columns });
      }
      const { header, columns } = columnsByTable.get(table);
      if (row === header) return info;
      const values = [];
      for (const [index, cell] of cells(row).entries()) {
        const name = columns[index];
        const position = '第' + (index + 1) + '列';
        const key = name && columns.indexOf(name) === columns.lastIndexOf(name) ? name : position;
        if (cell.contains(node)) {
          info.column = key;
          // A header may have scrolled out of the original viewport. Match its
          // positional alias internally, without exposing off-screen labels.
          if (!visible) info.columnPosition = position;
        } else if ((!visible || values.length < 12) && !cell.querySelector('button,[role=button],input,textarea,select')) {
          const value = read(cell);
          if (!value) continue;
          values.push([key, value]);
          if (!visible && key !== position) values.push([position, value]);
        }
      }
      if (values.length) info.row = Object.fromEntries(values);
      return info;
    };
  }

  function matches(actual, expected) {
    return Object.entries(expected).every(([key, value]) => {
      if (key === 'column' && actual.columnPosition === value) return true;
      if (key !== 'row') return actual[key] === value;
      return Object.entries(value).every(([column, text]) => actual.row?.[column] === text);
    });
  }
  return { reader, matches };
})();
