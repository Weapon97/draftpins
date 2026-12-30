import { pagePicker } from './page-picker.js';
import { chatImages } from './chat-images.js';
import { conversationHistory } from './side-history.js';
import { appendText, draftKey } from './side-chat.js';

const $ = id => document.getElementById(id);
const input = $('question');
const log = $('messages');
const scroll = $('scroll');
const historyNav = conversationHistory(log, scroll);
const pages = pagePicker(post, input);
const images = chatImages(post, composer);
const models = $('models');
const permissions = $('permissions');
const modes = new Map([...permissions.querySelectorAll('button')].map(option => [option.dataset.mode, option]));
const descriptions = new Map([...modes].map(([name, option]) => [name, option.querySelector('small').textContent]));
const grokDescriptions = {
  'read-only': '使用 Grok 只读沙箱，拒绝额外授权',
  ask: '使用工作区沙箱，由你处理 Grok 的审批请求',
  auto: '使用工作区沙箱，由 Grok 自动审核操作'
};
const modeName = mode => modes.get(mode).querySelector('strong').textContent;
const key = draftKey(new URL(location.href).searchParams.get('tab'));
const markdown = globalThis.prototypeNotesMarkdown;
const style = new CSSStyleSheet();
style.replaceSync(markdown.style);
document.adoptedStyleSheets.push(style);

let port, frameKey, chat, connection, supportsModels, pickingProject, pendingEnd, frame, retryOnFocus = false;
let providers = [], browsing, grokProxy = false, restoring = false;
const providerFor = id => providers.find(item => item.id === id);
const providerName = id => providerFor(id)?.name ?? (id === 'grok' ? 'Grok Build' : 'Codex');
const running = () => chat?.status === 'running' || chat?.status === 'stopping';
const atEnd = () => scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 48;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, action, className, text) {
  const node = element('button', className, text);
  node.title = label;
  node.type = 'button';
  node.setAttribute('aria-label', label);
  node.addEventListener('click', action);
  return node;
}

function post(type, data = {}) {
  if (!port && chat && connection !== 'ready' && chrome.runtime.id) attach();
  if (!port) return;
  port.postMessage({ type, id: chat?.id, ...data });
}

function reference(ref, removable) {
  const row = element('div', 'ref');
  const details = element('details');
  const summary = element('summary');
  summary.title = '展开或收起原文';
  summary.append(element('span', 'reference-title', ref.title), element('span', 'excerpt', ref.text));
  details.append(summary);
  row.append(details);
  if (removable) row.append(button('移除引用', () => post('remove', { reference: ref.id }), 'icon remove', '×'));
  return row;
}

function renderMessage(message) {
  const row = element('div', message.role);
  if (message.role === 'user') {
    for (const ref of message.references) row.append(reference(ref, false));
    if (message.images?.length) {
      const photos = element('div', 'photos');
      photos.append(...message.images.map((id, i) => images.tile(id, i)));
      row.append(photos);
    }
    row.append(element('p', '', message.text));
  } else if (message.role === 'assistant') {
    const heading = element('h2', '', providerName(chat.provider));
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.append($('spark').cloneNode());
    icon.firstChild.removeAttribute('id');
    heading.prepend(icon);
    row.append(heading, markdown.render({ format: 'markdown', body: message.text }));
  } else row.textContent = message.text;
  return row;
}

function stream(event) {
  if (chat?.id !== event.id) return;
  appendText(chat, event);
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const follow = atEnd();
    if (chat.status === 'running') $('progress').textContent = '正在回答';
    const last = chat.messages.at(-1);
    if (log.childElementCount < chat.messages.length) {
      log.append(...chat.messages.slice(log.childElementCount).map(renderMessage));
    } else if (last?.role === 'assistant') {
      log.lastChild.querySelector('.note').replaceWith(markdown.render({ format: 'markdown', body: last.text }));
    }
    if (follow) scroll.scrollTop = scroll.scrollHeight;
    historyNav.replyChanged();
  });
}

function showChoices(chats) {
  const current = chats.find(item => item.id === chat.id);
  $('title').textContent = current.title;
  $('switch').title = current.title + ' · 切换临时对话';
  $('switch').classList.toggle('unread', chats.some(item => item.id !== chat.id && (item.unread || item.approval)));
  $('choices').replaceChildren(...chats.map(item => {
    const row = element('div', 'choice');
    const selected = item.id === chat.id;
    row.classList.toggle('current', selected);
    const choose = button(item.title, () => {
      $('menu').hidePopover();
      post('select', { id: item.id });
    });
    choose.setAttribute('aria-pressed', String(selected));
    choose.append(element('span', '', item.title));
    if (providers.length > 1) choose.append(element('small', '', providerName(item.provider)));
    if (item.approval) choose.append(element('small', '', '待确认'));
    else if (item.status === 'ended') choose.append(element('small', '', '已断开'));
    else if (item.status !== 'idle') choose.append(element('small', '', '回答中'));
    else if (selected) choose.append(element('small', '', '✓'));
    else if (item.unread) choose.append(element('small', 'dot'));
    row.append(choose, button('结束对话：' + item.title, () => {
      $('menu').hidePopover();
      pendingEnd = item.id;
      $('end-title').textContent = item.title;
      $('confirm').returnValue = '';
      $('confirm').showModal();
    }, 'icon', '×'));
    return row;
  }));
}

function showApproval() {
  const request = chat.approvals[0];
  const box = $('approval');
  box.hidden = !request || chat.status !== 'running';
  if (box.hidden || box.dataset.request === request.requestId) return;
  box.dataset.request = request.requestId;
  $('request').textContent = ({
    command: '允许这次操作？', file: '允许这次文件修改？', permissions: '授予本轮额外权限？'
  })[request.kind] ?? '允许这次工具调用？';
  $('tool').textContent = request.server ? `${request.server} · ${request.tool}` : request.tool;
  $('details').textContent = request.details;
  $('allow').textContent = request.kind === 'permissions' ? '允许本轮' : '允许本次';
  box.scrollTop = 0;
  $('details').scrollTop = 0;
}

function showPermission(state) {
  const trigger = $('permission');
  trigger.hidden = connection !== 'ready';
  trigger.disabled = pickingProject || chat.missingProject || chat.needsModel;
  const mode = chat.permission ?? 'read-only';
  const queued = running() && chat.runningPermission !== mode;
  const note = $('permission-note');
  note.hidden = !queued;
  note.textContent = queued ? `本轮仍为「${modeName(chat.runningPermission)}」，下次发送使用「${modeName(mode)}」` : '';
  trigger.title = queued ? note.textContent : '对话权限：' + modeName(mode);
  trigger.setAttribute('aria-label', trigger.title);
  trigger.classList.toggle('full', mode === 'full' || (queued && chat.runningPermission === 'full'));
  $('permission-icon').setAttribute('href', '#' + modes.get(mode).querySelector('path').id);
  const provider = providerFor(chat.provider);
  const locked = provider?.fixedPermission && chat.messages.length;
  const grok = chat.provider === 'grok';
  for (const [name, option] of modes) {
    option.hidden = !provider?.permissions.includes(name);
    option.setAttribute('aria-pressed', String(name === mode));
    if (option.hidden) continue;
    option.querySelector('small').textContent = grok ? grokDescriptions[name] : descriptions.get(name);
    option.disabled = !state.supportsPermissions || !!locked;
  }
  const hint = $('permission-hint');
  hint.textContent = !state.supportsPermissions ? '当前仅支持只读。请重新运行本机安装命令，并在新标签页中使用。' :
    locked ? '要更改 Grok 权限，请点「＋」新建对话' :
    grok ? '本页记住所选权限，发送后本对话权限固定' :
    running() ? '更改从下次发送起生效' : '本页会记住所选权限，「完全访问」除外';
}

function choosePermission(permission, confirmed = false) {
  post('permission', { permission, project: chat.project, confirmed });
  input.focus();
}

for (const [mode, option] of modes) {
  option.addEventListener('click', event => {
    if (!event.isTrusted) return;
    permissions.hidePopover();
    if (mode === chat.permission) return input.focus();
    if (mode === 'full') return $('full-access').showModal();
    choosePermission(mode);
  });
}
$('enable-full').addEventListener('click', event => {
  if (!event.isTrusted || !$('full-access').open) return;
  $('full-access').close();
  choosePermission('full', true);
});

function chooseModel(model) {
  models.hidePopover();
  post('model', { provider: browsing, project: chat.project, model: model && { model: model.model, displayName: model.displayName } });
  input.focus();
}

const effortNames = new Map([
  ['none', '关闭'], ['minimal', '最低'], ['low', '低'], ['medium', '中'], ['high', '高'],
  ['xhigh', '超高'], ['max', '最高'], ['ultra', 'Ultra'], ['persistent', '持续']
]);
const effortName = value => effortNames.get(value) ?? value;
const catalogs = new Map();
const catalogKey = (provider = chat.provider, project = chat.project) => provider + ':' + project;

// Inherited values are display data, not overrides to persist or send.
// Once a thread exists, its settings take precedence over the CLI preview.
function modelSettings() {
  const catalog = catalogs.get(catalogKey());
  const id = chat.model?.model ?? chat.threadModel ?? catalog?.configuredModel;
  const model = catalog?.models?.find(item => id ? item.model === id : item.isDefault);
  const name = chat.needsModel ? '请选择模型' : model?.displayName ?? chat.model?.displayName ?? id ?? providerName(chat.provider);
  const inherited = chat.model ? model?.defaultEffort :
    chat.threadEffort ?? model?.defaultEffort ?? catalog?.configuredEffort;
  return { model, name, inherited, effort: chat.effort ?? inherited };
}

function showModelLabel() {
  const { name, effort, model } = modelSettings();
  const connected = connection === 'ready' && !chat.missingProject && !chat.needsModel;
  const loading = catalogs.get(catalogKey()) === null;
  const level = effortName(effort) ?? (loading ? '读取中…' : model?.efforts?.length === 0 ? '不可调节' : '未提供');
  $('model-name').textContent = name;
  $('effort-name').hidden = !connected;
  $('effort-name').textContent = connected ? '· ' + level : '';
  $('agent').title = '选择模型：' + (providers.length > 1 ? providerName(chat.provider) + ' · ' : '') + name + (connected ? ' · 思考级别：' + level : '');
  $('agent').setAttribute('aria-label', $('agent').title);
}

function showEfforts() {
  const { model, inherited, effort } = modelSettings();
  $('effort-row').hidden = false;
  $('effort-toggle').disabled = !model?.efforts?.length;
  if ($('effort-toggle').disabled) {
    const reason = !model ? '请先指定模型' : model.efforts ? '不可调节' : '请更新本机连接程序';
    $('effort-value').textContent = effort ? effortName(effort) + '（' + reason + '）' : reason;
    return;
  }
  $('effort-value').textContent = effortName(effort) ?? '未提供';
  $('effort-model').textContent = model.displayName;
  $('effort-options').replaceChildren(...model.efforts.map(value => {
    const name = effortName(value);
    const option = button(name, () => {
      models.hidePopover();
      post('effort', { project: chat.project, model: chat.model?.model, effort: value === inherited ? null : value });
      input.focus();
    }, '', name);
    option.title = value;
    option.dataset.effort = value;
    option.setAttribute('aria-pressed', String(effort === value));
    if (value === 'ultra') option.append(element('small', '', '可自动分派子任务'));
    if (value === 'persistent') option.append(element('small', '', '适合长时间任务'));
    return option;
  }));
}

function toggleEfforts(open) {
  $('providers').hidden = open || providers.length < 2;
  showProxy(open);
  $('model-list').hidden = $('effort-row').hidden = open;
  $('effort-picker').hidden = !open;
  if (open) {
    const options = $('effort-options');
    (options.querySelector('[aria-pressed=true]') ?? options.firstChild).focus();
  } else {
    $('model-options').querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
    $('effort-toggle').focus();
  }
}
$('effort-toggle').addEventListener('click', () => toggleEfforts(true));
$('back-models').addEventListener('click', () => toggleEfforts(false));

function positionPicker(picker) {
  picker.style.setProperty('--bottom', (innerHeight - $('agent').getBoundingClientRect().top + 6) + 'px');
}

function showModels(event, opening = false) {
  catalogs.set(catalogKey(event.provider, event.project), event);
  if (event.project !== chat.project) return;
  if (event.provider === chat.provider) {
    showModelLabel();
    composer();
  }
  if (event.provider !== browsing || (!opening && !models.matches(':popover-open')) || !$('effort-picker').hidden) return;
  const options = $('model-options');
  const current = browsing === chat.provider;
  $('model-status').textContent = event.error ?? '';
  if (event.error) {
    options.replaceChildren(button('重新读取模型', () => loadModels(browsing), '', '重试'));
    return;
  }
  options.replaceChildren(...event.models.map(item => {
    const option = button(item.displayName, () => chooseModel(item), '', item.displayName);
    option.title = item.model;
    option.setAttribute('aria-pressed', String(current && chat.model?.model === item.model));
    return option;
  }));
  if (current && !chat.needsModel) showEfforts();
  options.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
}

function showProxy(effortsOpen) {
  const address = providerFor('grok')?.proxyAddress;
  const toggle = $('grok-proxy');
  toggle.hidden = effortsOpen || browsing !== 'grok' || !address;
  toggle.setAttribute('aria-checked', String(grokProxy));
  $('proxy-address').textContent = address ?? '';
  $('proxy-note').hidden = toggle.hidden || chat.provider !== 'grok' || !chat.messages.length;
}

$('grok-proxy').addEventListener('click', event => {
  if (event.isTrusted) post('grok-proxy', { enabled: !grokProxy });
});

function loadModels(provider = chat.provider) {
  browsing = provider;
  showProxy(false);
  const groups = $('providers');
  groups.hidden = providers.length < 2;
  groups.replaceChildren(...providers.map(({ id, name }) => {
    const group = button(name, () => loadModels(id), '', name);
    group.disabled = restoring;
    group.dataset.provider = id;
    group.setAttribute('aria-pressed', String(provider === id));
    return group;
  }));
  $('effort-picker').hidden = $('effort-row').hidden = true;
  $('model-list').hidden = false;
  $('model-list').scrollTop = 0;
  $('model-options').replaceChildren();
  const follow = $('default-model');
  follow.disabled = restoring;
  follow.textContent = '跟随 ' + providerName(provider) + ' 配置';
  follow.setAttribute('aria-pressed', String(provider === chat.provider && !chat.model && !chat.needsModel));
  $('model-status').textContent = supportsModels ? '正在读取模型…' : '请重新运行本机安装命令，在新标签页中选择模型。';
  $('switch-note').hidden = provider === chat.provider;
  if (!supportsModels || restoring) return;
  const catalog = catalogs.get(catalogKey(provider));
  if (catalog?.models) showModels(catalog, true);
  else if (catalog !== null) post('models', { provider, preview: true });
}

$('default-model').addEventListener('click', () => chooseModel(null));
for (const picker of [models, permissions]) {
  picker.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') return;
    positionPicker(picker);
    if (picker === models) loadModels();
  });
  window.addEventListener('resize', () => {
    if (picker.matches(':popover-open')) positionPicker(picker);
  });
}

function composer() {
  input.style.height = 'auto';
  input.style.height = input.scrollHeight + 'px';
  const send = $('send');
  const blocked = images.blocked(modelSettings().model);
  send.classList.toggle('stop', running());
  send.disabled = !port || connection !== 'ready' || chat.status === 'stopping' ||
    (!running() && (blocked || pickingProject || chat.missingProject || chat.needsModel ||
      (!input.value.trim() && !chat.images.length)));
  send.title = running() ? '停止生成' : '发送 (Enter)';
  send.setAttribute('aria-label', running() ? '停止生成' : '发送');
}

function showConnection() {
  const connecting = connection === 'connecting';
  const unavailable = connection === 'unavailable';
  const retryFirst = unavailable || connection === 'offline';
  const [title, hint] = {
    connecting: ['正在连接本地 CLI…', ''],
    unavailable: ['本机通信不可用', '请先复制草稿，再到 chrome://extensions 重新加载 DraftPins，确认本机通信权限后再打开对话。'],
    missing: ['连接本地 CLI', '首次使用时，在终端进入 DraftPins 仓库根目录，粘贴并运行一次安装命令。'],
    forbidden: ['需要重新注册', '当前扩展没有连接权限。请在 DraftPins 仓库根目录运行新的安装命令。'],
    offline: ['本地连接已断开', '请重试。若仍无法连接，请检查 Node.js 和本地 CLI，再重新安装本地连接程序。']
  }[connection];
  $('setup-title').textContent = title;
  $('connection').textContent = hint;
  $('setup-actions').hidden = connecting;
  $('copy').hidden = $('install-help').hidden = unavailable || connecting;
  $('connect').classList.toggle('primary', retryFirst);
  $('copy').classList.toggle('primary', !retryFirst);
}

function render(state) {
  const changed = state.chat.id !== chat?.id;
  const sent = state.chat.messages.length > (chat?.messages.length ?? 0) && state.chat.messages.at(-1)?.role === 'user';
  const follow = changed || sent || atEnd();
  const references = chat?.references;
  const wasRunning = running();
  const connectionChanged = connection !== state.connection;
  const connected = connectionChanged && state.connection === 'ready';
  const resetPickers = changed || connectionChanged || chat.project !== state.chat.project ||
    chat.missingProject !== state.chat.missingProject || state.chat.status === 'ended';
  if (models.matches(':popover-open') && (resetPickers || state.chat.status !== 'idle')) models.hidePopover();
  if (resetPickers) {
    permissions.hidePopover();
    $('full-access').close();
  }
  chat = state.chat;
  providers = state.providers;
  const proxyChanged = grokProxy !== state.grokProxy;
  const restored = restoring && !state.restoring;
  restoring = state.restoring;
  grokProxy = state.grokProxy;
  if (proxyChanged) {
    for (const key of catalogs.keys()) if (key.startsWith('grok:')) catalogs.delete(key);
  }
  $('retention').textContent = chat.provider === 'grok' ? 'Grok 的输入历史可能保留问题和引用' : '本页记住设置，关闭标签页后清除对话';
  connection = state.connection;
  if (connectionChanged) catalogs.clear();
  supportsModels = state.supportsModels;
  pickingProject = state.pickingProject || state.restoring;
  const ready = connection === 'ready';
  const note = $('settings-note');
  note.textContent = !ready ? '' : state.restoring ? '正在恢复本页设置…' : chat.warning ?? '';
  note.classList.toggle('warning', !!chat.warning);
  showChoices(state.chats);
  showPermission(state);
  $('setup').hidden = ready || chat.status === 'ended';
  if (connectionChanged && !ready) showConnection();
  $('agent').classList.toggle('connected', ready);
  // The proxy must be reachable even if loading the saved model has stalled.
  const canRetry = restoring && chat.provider === 'grok' && providerFor('grok')?.proxyAddress;
  $('agent').disabled = !ready || running() || (pickingProject && !canRetry) || chat.missingProject;
  if (ready && supportsModels && !state.restoring && !chat.missingProject && !catalogs.has(catalogKey())) {
    catalogs.set(catalogKey(), null);
    post('models', { preview: true, provider: chat.provider });
  }
  if ((restored || (proxyChanged && browsing === 'grok')) && models.matches(':popover-open')) loadModels(browsing);
  showModelLabel();
  $('project-label').hidden = !ready;
  const project = $('project');
  const count = state.projects.length + (state.supportsTemporary ? 2 : 0) + (chat.missingProject ? 1 : 0);
  if (ready && (resetPickers || project.options.length !== count)) {
    const names = state.projects.map(path => path.split('/').at(-1) || path);
    project.replaceChildren(...names.map((name, index) => {
      const path = state.projects[index];
      const option = new Option(name !== '无项目' && names.indexOf(name) === names.lastIndexOf(name) ? name : path, index);
      option.title = path;
      return option;
    }));
    if (state.supportsTemporary) {
      project.prepend(new Option('无项目', '-1'));
      const add = new Option('＋ 添加本地项目…', 'add');
      add.title = '选择可信目录，下次打开本页时沿用';
      project.append(add);
    }
    if (chat.missingProject) {
      const missing = new Option('重选项目', '');
      missing.disabled = true;
      project.prepend(missing);
    }
  }
  project.value = chat.missingProject ? '' : chat.project;
  project.disabled = !!chat.messages.length || chat.needsModel || pickingProject || project.options.length < 2;
  $('project-label').title = chat.missingProject ? chat.warning :
    chat.project === -1 ? '使用临时目录，关闭标签页后自动清理' : state.projects[chat.project] ?? '';
  pages.render(state);
  images.render(state);
  $('empty').hidden = !ready || !!chat.messages.length;
  $('intro').textContent = chat.references.length ? '想问哪一点？' : '想了解什么？';
  $('suggestions').hidden = !chat.references.length;
  $('explain').textContent = chat.project === -1 ? '用简单的话解释一下' : '结合项目解释一下';
  $('compare').textContent = chat.references.length > 1 ? '这几处规则有冲突吗？' :
    chat.project === -1 ? '有哪些需要确认的地方？' : '和现有实现有什么区别？';
  if (changed || sent || chat.messages.length !== log.childElementCount || (wasRunning && !running())) {
    log.replaceChildren(...chat.messages.map(renderMessage));
    historyNav.refresh(changed || sent);
  }
  $('progress').hidden = !running() || !!chat.approvals.length;
  $('progress').textContent = chat.status === 'stopping' ? '正在停止…' : chat.progress;
  showApproval();
  $('restart').hidden = chat.status !== 'ended';
  $('composer').hidden = chat.status === 'ended';
  if (changed || sent) input.value = chat.draft;
  input.placeholder = chat.images.length ? '补充问题，或直接发送图片…' :
    chat.messages.length ? '继续追问…' : state.supportsImages ? '输入问题、粘贴图片或在网页上划词…' : '输入问题，或在网页上划词…';
  if (changed || chat.references.length !== references?.length) {
    const list = $('references');
    list.replaceChildren(...chat.references.map(ref => reference(ref, true)));
    $('materials').scrollTop = $('materials').scrollHeight;
  }
  composer();
  if (follow) scroll.scrollTop = chat.messages.length ? scroll.scrollHeight : 0;
  if (state.focus || changed || connected) {
    $('error').textContent = '';
    if (ready) input.focus({ preventScroll: true });
  }
}

function attach() {
  const channel = port = chrome.runtime.connect({ name: 'side-chat:' + frameKey });
  port.onMessage.addListener(event => {
    if (event.type === 'state') render(event);
    else if (event.type === 'models') showModels(event);
    else if (event.type === 'pages') pages.show(event);
    else if (event.type === 'image') images.show(event);
    else if (event.type === 'text') stream(event);
    else if (event.type === 'error') $('error').textContent = event.text;
  });
  port.onDisconnect.addListener(() => {
    if (port !== channel) return;
    port = null;
    if (!chat || connection === 'ready') $('error').textContent = '对话连接中断，请重新打开。';
    $('send').disabled = true;
  });
}

function installCommand() {
  const flag = $('chromium').checked ? ' --chromium' : '';
  $('install').textContent = `node chat/install.mjs${flag} ${chrome.runtime.id}`;
}
installCommand();
$('chromium').addEventListener('change', () => {
  retryOnFocus = false;
  installCommand();
  showConnection();
});
function reconnect() {
  retryOnFocus = false;
  if (!port) attach();
  else post('connect');
}
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('install').textContent);
    $('connection').textContent = '已复制。在 DraftPins 仓库根目录运行命令，回到对话后会自动连接。';
  } catch {
    $('install-help').open = true;
    $('connection').textContent = '请手动复制下方命令，在 DraftPins 仓库根目录运行。';
  }
  retryOnFocus = true;
});
$('connect').addEventListener('click', reconnect);
$('minimize').addEventListener('click', () => post('minimize'));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.isComposing && !document.querySelector('dialog[open], :popover-open')) {
    post('minimize');
  }
});
window.addEventListener('focus', () => {
  if (retryOnFocus && connection !== 'ready') reconnect();
});
for (const id of ['new', 'new-choice', 'restart']) {
  $(id).addEventListener('click', () => {
    $('menu').hidePopover();
    post('new');
  });
}
$('confirm').addEventListener('close', () => {
  if ($('confirm').returnValue === 'end') post('end', { id: pendingEnd });
});
$('project').addEventListener('change', event => {
  const select = event.target;
  if (select.value !== 'add') return post('project', { project: Number(select.value) });
  select.value = chat.missingProject ? '' : chat.project;
  if (event.isTrusted) post('pick-project');
});
for (const id of ['decline', 'allow']) {
  $(id).addEventListener('click', event => {
    if (!event.isTrusted) return;
    post('decide', { requestId: $('approval').dataset.request, allow: id === 'allow' });
  });
}
function draft() {
  if (!chat) return;
  $('error').textContent = '';
  post('draft', { text: input.value });
  composer();
}
$('suggestions').addEventListener('click', event => {
  if (!event.target.matches('button')) return;
  input.setRangeText(event.target.textContent, input.selectionStart, input.selectionEnd, 'end');
  input.focus();
  draft();
});
input.addEventListener('input', draft);
input.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (!running() && !$('send').disabled) $('composer').requestSubmit();
});
$('composer').addEventListener('submit', event => {
  event.preventDefault();
  if ($('send').disabled) return;
  if (running()) post('stop');
  else post('send', {
    text: input.value, references: chat.references.map(ref => ref.id), images: chat.images,
    ...pages.selection()
  });
});
document.addEventListener('visibilitychange', () => post('visible', { visible: !document.hidden }));
// Before the native host is installed Chrome can suspend the worker. A new
// selection wakes it, even when the user has left this setup panel open.
chrome.storage.session.onChanged.addListener(changes => {
  if (!port && chat && changes[key]?.newValue) attach();
});

function windowControls(channel, maximized) {
  const header = document.querySelector('header');
  const maximize = $('maximize');
  function reflect() {
    document.body.classList.toggle('maximized', maximized);
    maximize.title = maximized ? '还原窗口' : '放大窗口';
    maximize.setAttribute('aria-label', maximize.title);
  }
  reflect();
  window.addEventListener('resize', () => {
    if (chat) composer();
  });
  function toggle() {
    maximized = !maximized;
    reflect();
    channel.postMessage({ type: 'maximize', maximized });
  }
  maximize.addEventListener('click', toggle);
  header.addEventListener('dblclick', event => {
    if (!event.target.closest('button')) toggle();
  });

  let drag, moved;
  // The title is also the conversation picker. Suppress its native popover
  // click after a drag, but preserve ordinary clicks and keyboard activation.
  function forward({ type, screenX, screenY, pointerId, buttons }) {
    channel.postMessage({ type, screenX, screenY, pointerId, buttons, edge: drag.edge });
  }
  function start(event) {
    if (!event.isTrusted || !event.isPrimary || event.button !== 0) return;
    moved = false;
    const button = event.target.closest('button');
    if (maximized || (button && button !== $('switch'))) return;
    const handle = button ?? event.currentTarget;
    const { screenX, screenY, pointerId } = event;
    drag = { screenX, screenY, pointerId, edge: handle.dataset.edge };
    handle.setPointerCapture(pointerId);
    forward(event);
  }
  header.addEventListener('pointerdown', start);
  for (const type of ['pointermove', 'pointerup', 'pointercancel']) {
    document.addEventListener(type, event => {
      if (!drag || event.pointerId !== drag.pointerId || !event.isTrusted) return;
      forward(event);
      if (type !== 'pointermove' || !(event.buttons & 1)) {
        drag = null;
        header.classList.remove('moving');
      } else if (!moved && Math.hypot(event.screenX - drag.screenX, event.screenY - drag.screenY) >= 4) {
        moved = true;
        if (!drag.edge) header.classList.add('moving');
      }
    });
  }
  $('switch').addEventListener('click', event => {
    if (moved && event.detail) event.preventDefault();
  });
  for (const edge of ['n', 's', 'w', 'e', 'nw', 'ne', 'sw', 'se']) {
    const handle = element('div', 'resize');
    handle.dataset.edge = edge;
    handle.style.cursor = edge + '-resize';
    handle.addEventListener('pointerdown', start);
    document.body.append(handle);
  }
}

if (window === parent) {
  $('error').textContent = '请从网页上的「问 Agent」打开对话。';
} else {
  window.addEventListener('message', event => {
    if (frameKey || event.source !== parent || typeof event.data?.key !== 'string' || !event.data.key) return;
    frameKey = event.data.key;
    attach();
    if (event.ports[0]) windowControls(event.ports[0], event.data.maximized);
  });
}
