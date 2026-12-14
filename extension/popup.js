import { inPrototype, pageUrl, personalProject, sitePattern, suggestScope, webAddress, workspaceFiles } from './model.js';
import { exportBackup } from './backup.js';

const $ = id => document.getElementById(id);
const status = $('status');
const form = $('setup');
const project = $('project');
const setting = $('settings');
const prototypeSettings = $('prototype-settings');
const scopeInput = $('prototype-scope');
const replacement = $('replacement');
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const url = pageUrl(tab?.url, true);
const address = url && new URL(url);
const defaultTitle = (tab?.title?.trim() || address?.hostname || '').slice(0, 100);
let isTracked = false;
let trackedPageId;
let trackedProjectId;
let busy = false;

function showStatus(text = '', error = false) {
  status.textContent = text;
  status.classList.toggle('error', error);
}

async function send(message) {
  const response = await chrome.runtime.sendMessage({ url, ...message });
  if (response.error) throw new Error(response.error);
  return response.data;
}

function updatePageSettings() {
  const creatingProject = !project.value;
  $('project-name-label').hidden = !creatingProject;
  if (!isTracked) showPage($('title').value.trim() || defaultTitle);
}

function showPage(title) {
  $('page-title').textContent = title;
  $('page-title').title = title;
  $('page-meta').textContent = address.host;
  $('page-meta').title = url;
}

async function openWorkspace(intent) {
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: workspaceFiles });
  const response = await chrome.tabs.sendMessage(tab.id, { type: 'workspace:open', url, intent });
  if (!response?.ok) throw new Error(response?.error ?? '页面已切换，请在当前页面重新打开 DraftPins。');
  window.close();
}

async function launch(button, route = {}, action = isTracked ? 'enable' : 'track') {
  if (busy) return;
  busy = true;
  button.disabled = true;
  const label = button.textContent;
  button.textContent = '正在打开…';
  showStatus();
  try {
    const granted = await chrome.permissions.request({ origins: [sitePattern(url)] });
    if (!granted) throw new Error('请允许 DraftPins 访问此网站，才能保存批注和提醒页面更新。');
    await send({ type: action, ...route });
    isTracked = true;
    await openWorkspace(button.id === 'track' ? 'write' : 'view');
  } catch (error) {
    showStatus(error.message, true);
    button.textContent = label;
    button.disabled = false;
    busy = false;
  }
}

function describeScope() {
  const scope = webAddress(scopeInput.value.trim());
  const valid = scope && !scope.hash && inPrototype(scope.href, url);
  $('track-prototype').disabled = !valid;
  $('scope-examples').hidden = !valid;
  const example = $('scope-example'), hint = $('scope-hint');
  if (!valid) {
    $('scope-rule').textContent = '请输入同一网站的网址或上级目录，并包含当前页。';
    example.textContent = hint.textContent = '';
    return;
  }
  const directory = scope.pathname !== '/' && scope.pathname.endsWith('/');
  $('scope-rule').textContent = directory ? '在这个目录下开启批注' : '在这个页面和它的菜单里开启批注';
  example.textContent = scope.host + scope.pathname + scope.search;
  $('included-url').textContent = directory ? scope.pathname + 'orders.html' + scope.search
    : scope.pathname + scope.search + '#/orders';
  $('excluded-url').textContent = scope.pathname === '/' ? '/other.html' : '/';
  hint.textContent = (scope.search ? '网址须保留上面列出的参数。' : '') + '原型内统一编号，批注可关联到其他页面。';
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const projectName = $('project-name').value.trim();
  if (!project.value && !projectName) {
    setting.open = true;
    showStatus('请输入新分组的名称。', true);
    $('project-name').focus();
    return;
  }
  const title = $('title').value.trim() || (isTracked ? '' : defaultTitle);
  if (!title) {
    showStatus('请输入页面名称。', true);
    $('title').focus();
    return;
  }
  const settings = { title, projectId: project.value, projectName };
  if (isTracked) saveSettings(settings);
  else launch($('track'), settings);
});

async function saveSettings(settings) {
  if (busy) return;
  busy = true;
  const save = $('save');
  save.disabled = true;
  save.textContent = '正在保存…';
  showStatus();
  try {
    const { route, title, projectName } = await send({ type: 'update-page', pageId: trackedPageId, ...settings });
    if (![...project.options].some(option => option.value === route.projectId)) {
      project.add(new Option(projectName, route.projectId), project.options.length - 1);
    }
    project.value = route.projectId;
    trackedProjectId = route.projectId;
    $('title').value = title;
    $('project-name').value = '';
    updatePageSettings();
    showPage(title);
    setting.open = false;
    showStatus('已保存页面设置');
    // A tab without a running content script reads the latest settings when the panel is opened.
    void chrome.tabs.sendMessage(tab.id, {
      type: 'workspace:labels', url, pageId: route.id, title, projectName
    }).catch(() => {});
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    save.disabled = false;
    save.textContent = '保存';
    busy = false;
  }
}

$('replace-form').addEventListener('submit', event => {
  event.preventDefault();
  launch($('replace'), { previousId: $('previous').value });
});
$('prototype-form').addEventListener('submit', event => {
  event.preventDefault();
  const projectName = $('project-name').value.trim();
  if (!isTracked && !project.value && !projectName) {
    setting.open = true;
    showStatus('请输入新分组的名称。', true);
    $('project-name').focus();
    return;
  }
  launch($('track-prototype'), {
    scope: scopeInput.value, title: $('title').value.trim() || defaultTitle,
    projectId: project.value, projectName
  }, 'track-prototype');
});
const disclosures = [setting, prototypeSettings, replacement, $('agent')];
for (const section of disclosures) {
  section.addEventListener('toggle', () => {
    if (section.open) for (const other of disclosures) if (other !== section) other.open = false;
  });
}
scopeInput.addEventListener('input', describeScope);
$('track').addEventListener('click', () => { if (isTracked) launch($('track')); });
$('open').addEventListener('click', () => launch($('open')));
project.addEventListener('change', updatePageSettings);
$('title').addEventListener('input', updatePageSettings);
$('project-name').addEventListener('input', updatePageSettings);

const autoPhoto = $('auto-photo');
const photoPermission = { origins: ['<all_urls>'] };
let missingSites = [];
async function readPhotoPermission() {
  autoPhoto.checked = await chrome.permissions.contains(photoPermission);
  const sites = autoPhoto.checked ? [] : await send({ type: 'tracked-sites' });
  const missing = await Promise.all(sites.map(async site =>
    await chrome.permissions.contains({ origins: [site] }) ? null : site));
  missingSites = missing.filter(Boolean);
  $('site-recovery').hidden = !missingSites.length;
}
chrome.permissions.onAdded.addListener(readPhotoPermission);
chrome.permissions.onRemoved.addListener(readPhotoPermission);
autoPhoto.addEventListener('change', async () => {
  const enabling = autoPhoto.checked;
  autoPhoto.checked = !enabling;
  autoPhoto.disabled = true;
  try {
    if (enabling) await chrome.permissions.request(photoPermission);
    else await chrome.permissions.remove(photoPermission);
    await readPhotoPermission();
    if (autoPhoto.checked === enabling) showStatus();
    else showStatus(enabling ? '没有开启自动附图。仍可点插件图标，为当前标签页临时附图。' : '未能关闭自动附图，请检查浏览器的扩展权限。', true);
  } catch (error) {
    await readPhotoPermission();
    showStatus(error.message, true);
  } finally {
    autoPhoto.disabled = false;
  }
});

$('restore-sites').addEventListener('click', async () => {
  try {
    if (!await chrome.permissions.request({ origins: missingSites })) {
      showStatus('未恢复网站权限。批注仍保存在本机。');
      return;
    }
    await readPhotoPermission();
    await send({ type: 'restore-site-scripts' });
    showStatus('已恢复网站权限，重新打开原型即可显示批注工具栏。');
  } catch (error) {
    showStatus(error.message, true);
  }
});

const agent = $('agent');
const feedback = $('agent-feedback');
const fullSwitch = $('agent-full');
const fullReview = $('agent-full-review');
let fullAccess = false;
function agentConnection(connected) {
  $('agent-state').textContent = (fullAccess ? '全量授权 · ' : '') + (connected ? '已连接' : '待连接');
  $('agent-state').classList.toggle('online', connected);
  if (connected) $('agent-install').open = false;
  $('agent-retry').hidden = connected;
}
chrome.runtime.onMessage.addListener(message => {
  if (message.type === 'agent-link-state' && !$('agent-connected').hidden) agentConnection(message.connected);
});
async function agentAction(type, options = {}) {
  feedback.textContent = '';
  $('agent-error').textContent = '';
  try {
    const grant = await send({ type, ...options });
    const active = grant && !grant.needsConfirmation;
    fullAccess = grant?.all === true;
    fullSwitch.checked = fullAccess;
    fullReview.hidden = true;
    $('agent-full-help').textContent = !fullAccess ? '对所有分组和今后新增的页面开放全部权限。' :
      grant.restoresPrevious ? '关闭后恢复之前的授权范围和权限。' : '关闭后，所有 Agent 将断开连接。';
    agentConnection(Boolean(grant?.connected));
    if (!active) $('agent-state').textContent = grant ? '需重新授权' : '未开启';
    $('agent-connected').hidden = !active;
    $('agent-empty').hidden = Boolean(active || trackedPageId);
    $('agent-form').hidden = Boolean(active) || !trackedPageId;
    $('agent-adjust').hidden = fullAccess || !trackedPageId;
    $('agent-adjust').setAttribute('aria-expanded', 'false');
    $('agent-install').open = Boolean(active && !grant.connected && type !== 'agent-reconnect');
    if (fullAccess) {
      $('agent-access').textContent = '所有分组及新增页面 · 全部读写权限，含后台查看和删除备忘录';
      return;
    }
    $('agent-save').textContent = active ? '更新授权范围' : '开启本机协作';
    const group = [...project.options].find(option => option.value === trackedProjectId);
    $('agent-scope').options[1].textContent = '整个分组 · ' + (group?.textContent ?? '');
    const sameGroup = grant?.projectId && grant.projectId === trackedProjectId;
    $('agent-scope').value = sameGroup ? 'project' : 'page';
    $('agent-memos').value = grant?.memos ?? 'off';
    for (const permission of ['write', 'live', 'images', 'photos']) {
      $('agent-' + permission).checked = !grant || grant[permission] === true;
    }
    if (!active) return;
    $('agent-access').textContent = (grant.pageId ? '页面：' : '分组：') + grant.label +
      (grant.write ? ' · 读写' : ' · 只读') + (grant.live ? (grant.background ? ' · 含后台页面' : ' · 仅看前台') : '') +
      (grant.photos ? ' · 含附图' : '') + (grant.images ? ' · 含消息图片' : '') +
      (grant.memos && grant.memos !== 'off' ? ' · 备忘录：' + $('agent-memos').selectedOptions[0].text : '');
  } catch (error) {
    fullSwitch.checked = fullAccess;
    fullReview.hidden = true;
    $('agent-error').textContent = error.message;
  }
}
async function setFullAccess(enabled) {
  fullSwitch.disabled = $('agent-full-save').disabled = $('agent-full-cancel').disabled = true;
  await agentAction('agent-full', { enabled });
  fullSwitch.disabled = $('agent-full-save').disabled = $('agent-full-cancel').disabled = false;
  agent.scrollIntoView({ block: 'nearest' });
}
fullSwitch.addEventListener('change', () => {
  if (fullAccess) return setFullAccess(false);
  fullReview.hidden = !fullSwitch.checked;
  agent.scrollIntoView({ block: 'nearest' });
});
$('agent-full-cancel').addEventListener('click', () => {
  fullSwitch.checked = false;
  fullReview.hidden = true;
  fullSwitch.focus();
});
$('agent-full-save').addEventListener('click', () => setFullAccess(true));
$('agent-adjust').addEventListener('click', () => {
  $('agent-install').open = false;
  const form = $('agent-form');
  form.hidden = !form.hidden;
  $('agent-adjust').setAttribute('aria-expanded', String(!form.hidden));
  if (!form.hidden) form.scrollIntoView({ block: 'nearest' });
});
agent.addEventListener('toggle', () => {
  if (agent.open) {
    agentAction('agent-status').then(() => agent.scrollIntoView({ block: 'nearest' }));
  }
});
$('agent-form').addEventListener('submit', async event => {
  event.preventDefault();
  await agentAction('agent-enable', { pageId: trackedPageId, projectId: trackedProjectId, scope: $('agent-scope').value,
    memos: $('agent-memos').value, live: $('agent-live').checked, write: $('agent-write').checked, photos: $('agent-photos').checked, images: $('agent-images').checked });
  agent.scrollIntoView({ block: 'nearest' });
});
$('agent-retry').addEventListener('click', () => agentAction('agent-reconnect'));
$('agent-disable').addEventListener('click', () => agentAction('agent-disable'));
const agentClient = $('agent-client');
const destinations = {
  codex: '添加到 ~/.codex/config.toml，再重启 Codex。已有 DraftPins 时替换原配置。',
  magpie: '在资源库 → MCP 服务器中，将命令粘贴到 draftpins。保存后关闭再开启这一项。',
  cursor: '保存到 ~/.cursor/mcp.json，再在 Cursor 的 MCP 设置里启用 DraftPins。',
  claude: '退出 Claude Code 后保存到 ~/.claude.json。重启后输入 /mcp 查看状态。',
  copilot: '保存到 ~/.copilot/mcp-config.json。在命令面板运行 MCP: List Servers 启动。',
  json: '适用于使用 mcpServers 的客户端。保存到客户端的个人 MCP 设置后重启。'
};
function showAgentClient() {
  feedback.textContent = '';
  $('agent-destination').textContent = destinations[agentClient.value];
  $('agent-config').textContent = agentClient.value === 'magpie' ? '复制命令' :
    agentClient.value === 'codex' ? '复制配置' : '复制新配置';
  $('agent-merge').hidden = ['codex', 'magpie'].includes(agentClient.value);
  $('agent-merge').open = false;
}
// Switching to the editor to copy an existing file closes the browser popup.
const lastClient = localStorage.getItem('agentClient');
if (Object.hasOwn(destinations, lastClient)) agentClient.value = lastClient;
agentClient.addEventListener('change', () => {
  localStorage.setItem('agentClient', agentClient.value);
  showAgentClient();
});
showAgentClient();

function agentConfig(client, original) {
  const command = 'npx';
  const args = ['-y', '--prefer-online', 'draftpins-mcp@latest'];
  if (client === 'magpie') return [command, ...args].join(' ');
  if (client === 'codex') return `[mcp_servers.draftpins]
command = "${command}"
args = ${JSON.stringify(args)}`;

  let config = {};
  if (original !== undefined) {
    // Never echo parse errors: they may include a fragment of another server's key.
    try {
      config = JSON.parse(original, (_, value) => {
        if (typeof value === 'number' && (!Number.isFinite(value) ||
            (Number.isInteger(value) && !Number.isSafeInteger(value)))) {
          throw new RangeError();
        }
        return value;
      });
    } catch (error) {
      if (error instanceof RangeError) throw new Error('配置包含无法安全保留的数字或层级过深，请手动合并。');
      throw new Error('无法合并。请粘贴完整的标准 JSON，不含注释或尾逗号。');
    }
    const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
    if (!isObject(config) || ('mcpServers' in config && !isObject(config.mcpServers))) {
      throw new Error('无法合并。配置和 mcpServers 都应是 JSON 对象。');
    }
  }
  config.mcpServers ??= {};
  config.mcpServers.draftpins = client === 'copilot'
    ? { type: 'stdio', command, args, tools: ['*'] }
    : { command, args };
  return JSON.stringify(config, null, 2);
}

async function copyAgentConfig(original) {
  const client = agentClient.value;
  feedback.textContent = '';
  feedback.classList.remove('error');
  try {
    const config = agentConfig(client, original);
    await navigator.clipboard.writeText(config);
    if (original !== undefined) feedback.textContent = '已合并并复制，粘贴回原文件后保存。';
    else if (client === 'codex') feedback.textContent = '已复制 Codex 配置。';
    else if (client === 'magpie') feedback.textContent = '已复制 Magpie 启动命令。';
    else feedback.textContent = '已复制。仅新文件可直接粘贴，已有配置请先合并。';
  } catch (error) {
    feedback.classList.add('error');
    feedback.textContent = error.message;
  }
}
$('agent-config').addEventListener('click', () => copyAgentConfig());
$('agent-paste').addEventListener('paste', event => {
  event.preventDefault();
  void copyAgentConfig(event.clipboardData.getData('text/plain'));
});

$('import').addEventListener('click', async () => {
  if ((await send({ type: 'tracked-sites' })).length) {
    showStatus('为避免覆盖已有批注，请在未启用任何页面的浏览器配置中导入。');
    return;
  }
  $('backup-file').click();
});
$('backup-file').addEventListener('change', async event => {
  const [file] = event.target.files;
  if (!file) return;
  event.target.value = '';
  const resource = URL.createObjectURL(file);
  $('import').disabled = true;
  try {
    const count = await send({ type: 'import', resource });
    await readPhotoPermission();
    showStatus('已导入 ' + count + ' 个页面。请重新打开插件，并刷新原型页。');
  } catch (error) {
    showStatus('无法导入：' + error.message, true);
  } finally {
    URL.revokeObjectURL(resource);
    $('import').disabled = false;
  }
});

$('export').addEventListener('click', async () => {
  $('export').disabled = true;
  showStatus();
  try {
    // Keep the full archive out of runtime messages when it contains many images.
    const backup = exportBackup(await chrome.storage.local.get(null));
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const resource = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = resource;
    link.download = `draftpins-${backup.exportedAt.slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(resource), 20000);
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    $('export').disabled = false;
  }
});

try {
  await readPhotoPermission();
  autoPhoto.disabled = false;
  if (!url) {
    showStatus('请先打开要批注的网页。');
  } else {
    const state = await send({ type: 'setup' });
    isTracked = Boolean(state.route || state.prototype);
    trackedPageId = state.route?.id;
    trackedProjectId = state.route?.projectId;
    $('page').hidden = false;
    $('tracked').hidden = !isTracked;
    $('open').hidden = !isTracked;
    if (isTracked) $('track').type = 'button';
    $('save').hidden = !state.route;
    setting.hidden = isTracked && !state.route;
    form.hidden = false;
    $('title').value = state.route?.title ?? defaultTitle;
    project.add(new Option(personalProject.name, personalProject.id));
    for (const item of state.projects) {
      if (item.id !== personalProject.id) project.add(new Option(item.name, item.id));
    }
    project.add(new Option('新建分组…', ''));
    prototypeSettings.hidden = false;
    scopeInput.value = state.prototype?.scope ?? suggestScope(url);
    describeScope();
    if (state.prototype) {
      $('scope-summary').textContent = '哪些页面已开启批注？';
      $('adjust-scope').hidden = $('track-prototype').hidden = true;
    }
    if (state.route) {
      project.value = state.route.projectId;
      showPage(state.route.title);
    } else if (state.prototype) {
      showPage(defaultTitle);
    } else {
      for (const item of state.routes) {
        const owner = state.projects.find(entry => entry.id === item.projectId);
        $('previous').add(new Option(`${owner.name} / ${item.title}`, item.id));
      }
      replacement.hidden = state.routes.length === 0;
    }
    updatePageSettings();
    showStatus();
  }
  await agentAction('agent-status');
} catch (error) {
  showStatus(error.message, true);
}
