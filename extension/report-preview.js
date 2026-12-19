// A native modal keeps the page, group and filter context without sending notes to another tab.
globalThis.exportNotesReport = async function (source, parent) {
  const { create, templates, fields, presets, reportStyle, el } = globalThis.prototypeNotesReport;
  const report = create(source);
  if (!parent) return report.download();

  const dialog = el('dialog', 'report-preview');
  dialog.setAttribute('aria-label', '选择模板并预览');
  dialog.style.cssText = 'pointer-events:auto;width:min(900px,96vw);height:min(960px,94dvh);max-width:96vw;max-height:94dvh;padding:0;border:0;border-radius:16px;box-shadow:0 16px 72px #18191c40;overflow:hidden';
  const host = el('div');
  host.style.height = '100%';
  const root = host.attachShadow({ mode: 'open' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(reportStyle + `
    :host{display:flex;flex-direction:column;height:100%;background:#f7f7f8;color:#222225;font:14px/1.5 system-ui,sans-serif}
    [hidden]{display:none!important}
    .tools,.actions,.options label,button{display:flex;align-items:center;justify-content:center;gap:7px}
    .tools{padding:16px 20px 14px;gap:14px;flex-wrap:wrap}
    .tabs{display:grid;grid-template-columns:repeat(5,1fr);gap:2px;background:#eaeaec;border-radius:12px;padding:4px;flex:1}
    button{border:0;border-radius:9px;background:none;cursor:pointer;font:inherit;font-weight:500;color:#62626a;min-height:35px;white-space:nowrap;padding-inline:10px}
    button:focus-visible{outline:2px solid #222;outline-offset:2px}
    button:hover{background:#e3e3e6;color:#191a1c}
    .tabs button[aria-pressed=true]{background:white;color:#191a1c;font-weight:650;box-shadow:0 1px 4px #191b261c}
    .download{background:#202123;color:white;padding-inline:18px;font-weight:600;min-height:38px}
    .download:hover{color:white;background:#37383b}
    .download:before{content:'';width:14px;height:15px;background:currentColor;clip-path:polygon(45% 0,55% 0,55% 54%,78% 32%,85% 40%,50% 75%,15% 40%,22% 32%,45% 54%,45% 0,0 0,0 67%,10% 67%,10% 90%,90% 90%,90% 67%,100% 67%,100% 100%,0 100%,0 0)}
    .more:after{content:'';width:6px;height:6px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:translateY(-2px) rotate(45deg)}
    .more[aria-expanded=true]:after{transform:translateY(1px) rotate(225deg)}
    .close{font-size:24px;line-height:1;width:34px}
    .options{display:grid;grid-template-columns:repeat(6,1fr);margin:0 20px;padding:0 0 14px;font-size:13px}
    .options label,input{cursor:pointer}
    input{width:15px;height:15px;accent-color:#232327;margin:0}
    .scroll{overflow:auto;overscroll-behavior:contain;padding:0 20px 20px;min-height:0;flex:1}
    .notice{padding:0 24px 12px;color:#126e4d}
    .notice:empty{display:none}
    .notice.error{color:#bd1830}
    img:not([src]){min-height:42px}
    @media(max-width:760px){
      .tools{padding:12px;gap:8px}
      .tabs{flex-basis:100%}
      .tabs button{padding:0 1px;font-size:clamp(12px,3.4vw,14px)}
      .actions{width:100%}
      .more{margin-right:auto}
      .options{grid-template-columns:repeat(3,1fr);gap:10px 4px;margin:0 6px}
      .scroll{padding:0 0 10px}
    }
  `);
  root.adoptedStyleSheets = [sheet];
  function button(text, cls, action) {
    const control = el('button', cls, text);
    control.type = 'button';
    control.onclick = action;
    return control;
  }

  let template = 'product';
  const choices = new Map();
  const tools = el('div', 'tools');
  const tabs = el('div', 'tabs');
  tabs.role = 'group';
  tabs.setAttribute('aria-label', '导出模板');
  for (const [id, [name]] of Object.entries(templates)) {
    choices.set(id, presets(id));
    const tab = button(name, '', () => {
      if (template === id) return;
      template = id;
      refresh();
    });
    tab.dataset.template = id;
    tabs.append(tab);
  }
  const options = el('div', 'options');
  options.id = 'options';
  options.hidden = true;
  for (const [field, label] of Object.entries(fields)) {
    const box = el('input');
    box.type = 'checkbox';
    box.name = field;
    box.onchange = () => {
      choices.get(template)[field] = box.checked;
      refresh(true, box.checked && field !== 'totals' ? field : null);
    };
    const wrap = el('label');
    wrap.append(box, label);
    options.append(wrap);
  }
  const actions = el('div', 'actions');
  const more = button('更多设置', 'more', () => {
    options.hidden = !options.hidden;
    more.setAttribute('aria-expanded', !options.hidden);
  });
  more.setAttribute('aria-controls', options.id);
  more.setAttribute('aria-expanded', 'false');
  const close = button('×', 'close', () => dialog.close());
  close.setAttribute('aria-label', '关闭预览');
  const save = button('导出', 'download', async () => {
    tools.inert = options.inert = true;
    save.textContent = '正在导出…';
    notice.classList.remove('error');
    notice.textContent = '';
    try {
      await report.download(template, choices.get(template));
      notice.textContent = templates[template][0] + '已生成，下载已开始。';
    } catch (error) {
      notice.classList.add('error');
      notice.textContent = '导出失败：' + error.message;
    } finally {
      tools.inert = options.inert = false;
      save.textContent = '导出';
    }
  });
  actions.append(more, save, close);
  tools.append(tabs, actions);
  const notice = el('div', 'notice');
  notice.role = 'status';
  const scroll = el('div', 'scroll');
  root.append(tools, options, notice, scroll);
  dialog.append(host);
  parent.append(dialog);

  // Only fetch images when their record is visible. A missing attachment must not block a text-only export.
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting || !target.isConnected) continue;
      observer.unobserve(target);
      report.loadImage(target).then(data => { target.src = data; }, error => { target.alt = error.message; });
    }
  }, { root: scroll });
  function refresh(keepPosition = false, reveal = null) {
    notice.textContent = '';
    const config = choices.get(template);
    for (const tab of tabs.children) tab.setAttribute('aria-pressed', tab.dataset.template === template);
    for (const box of options.querySelectorAll('input')) box.checked = Boolean(config[box.name]);
    const opened = new Set([...scroll.querySelectorAll('.record[open]')].map(row => row.id));
    observer.disconnect();
    const paper = report.build(template, config, true);
    if (keepPosition) {
      for (const record of paper.querySelectorAll('.record')) record.open = opened.has(record.id);
      const selectors = { quotes: '.pin-quote', photos: '.photo', body: '.note', replies: '.reply', solutions: '.solutions' };
      if (reveal) {
        const field = paper.querySelector('.record[open] ' + selectors[reveal]) ?? paper.querySelector(selectors[reveal]);
        if (field) {
          field.closest('.record').open = true;
          if (reveal === 'photos') field.open = true;
        }
      }
    } else scroll.scrollTop = 0;
    scroll.replaceChildren(paper);
    for (const img of paper.querySelectorAll('img')) observer.observe(img);
  }
  scroll.onclick = event => {
    const link = event.target.closest('nav a');
    if (!link) return;
    event.preventDefault();
    const target = root.getElementById(link.hash.slice(1));
    if (target.matches('details')) target.open = true;
    target.scrollIntoView({ block: 'start' });
  };
  dialog.onclose = () => {
    observer.disconnect();
    dialog.remove();
  };
  refresh();
  dialog.showModal();
};
