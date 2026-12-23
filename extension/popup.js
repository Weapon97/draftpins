import { fileName, pageUrl, personalProject } from './model.js';
import { exportBackup } from './backup.js';
import { orderedGroups, selectedGroup } from './groups.js';
import { configureChatPanel } from './side-chat.js';
import './group-confirm.js';

const $ = id => document.getElementById(id);
const status = $('status');
const form = $('setup');
const project = $('project');
const setting = $('settings');
const replacement = $('replacement');
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const url = pageUrl(tab?.url, true);
const address = url && new URL(url);
const localFile = address?.protocol === 'file:';
const localName = localFile ? fileName(address) : '';
const defaultTitle = (tab?.title?.trim() || address?.hostname || localName).slice(0, 100);
let isTracked = false;
let trackedPageId;
let busy = false;
let projects, routes, joined = [], currentGroup;

function showStatus(text = '', error = false) {
  status.textContent = text;
  status.classList.toggle('error', error);
}

async function send(message) {
  const response = await chrome.runtime.sendMessage({ url, tabId: tab?.id, ...message });
  if (response.error) throw new Error(response.error);
  return response.data;
}

function updatePageSettings() {
  const creatingProject = !project.value;
  $('delete-group').hidden = creatingProject || project.value === personalProject.id;
  $('project-name-label').hidden = !creatingProject;
  let action = isTracked ? '保存' : '保存页面';
  if (creatingProject) action = '创建并加入';
  else if (project.value !== currentGroup) action = joined.includes(project.value) ? '切换分组' : '加入分组';
  $('save').textContent = action;
  if (!isTracked) showPage($('title').value.trim() || defaultTitle);
}

function showPage(title) {
  $('page-title').textContent = title;
  $('page-title').title = title;
  $('page-meta').textContent = localFile ? '本地 HTML · ' + localName : address.host;
  $('page-meta').title = url;
}

async function openWorkspace(intent) {
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['entry.js'] });
  const response = await chrome.tabs.sendMessage(tab.id, { type: 'workspace:open', url, intent });
  if (!response?.ok) throw new Error(response?.error ?? '页面已切换，请在当前页面重新打开 DraftPins。');
  window.close();
}

async function launch(button, route = {}) {
  if (busy) return;
  busy = true;
  button.disabled = true;
  const caption = button.querySelector('span') ?? button;
  const label = caption.textContent;
  caption.textContent = '正在打开…';
  showStatus();
  try {
    if (!isTracked) await send({ type: 'track', ...route });
    isTracked = true;
    await openWorkspace(button.id === 'track' ? 'toolbar' : 'view');
  } catch (error) {
    showStatus(error.message, true);
    caption.textContent = label;
    button.disabled = false;
    busy = false;
  }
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
  else launch(event.submitter ?? $('track'), settings);
});

async function saveSettings(settings) {
  if (busy) return;
  busy = true;
  const save = $('save');
  save.disabled = true;
  save.textContent = '正在保存…';
  showStatus();
  try {
    const { route, title, groupId, projectName } = await send({ type: 'update-page', pageId: trackedPageId, ...settings });
    if (!projects.some(item => item.id === groupId)) projects.push({ id: groupId, name: projectName });
    routes = routes.map(item => item.id === route.id ? route : item);
    joined = route.groupIds;
    currentGroup = groupId;
    $('group-name').textContent = projectName;
    renderGroups();
    $('title').value = title;
    $('project-name').value = '';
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
    updatePageSettings();
    busy = false;
  }
}

const confirmation = $('group-confirm');
function closeConfirmation() {
  confirmation.hidden = true;
  confirmation.replaceChildren();
  form.hidden = false;
  $('track').disabled = false;
  $('open').disabled = false;
}
setting.addEventListener('toggle', () => {
  if (!setting.open && !confirmation.hidden) closeConfirmation();
});
$('delete-group').addEventListener('click', () => {
  if (busy) return;
  const { id, name } = projects.find(group => group.id === project.value);
  const pageIds = routes.filter(route => route.groupIds.includes(id)).map(route => route.id);
  form.hidden = true;
  $('track').disabled = true;
  $('open').disabled = true;
  confirmation.hidden = false;
  showStatus();
  globalThis.prototypeNotesConfirmGroupDeletion(confirmation, {
    name, pageIds,
    submit: data => send({ type: 'delete-group', groupId: id, ...data }),
    cancel() {
      closeConfirmation();
      $('delete-group').focus();
    },
    async done() {
      closeConfirmation();
      await loadSettings();
      showStatus('已删除分组「' + name + '」');
    }
  });
});

$('replace-form').addEventListener('submit', event => {
  event.preventDefault();
  launch($('replace'), { previousId: $('previous').value });
});
const disclosures = [setting, replacement, $('agent')];
for (const section of disclosures) {
  section.addEventListener('toggle', () => {
    if (section.open) for (const other of disclosures) if (other !== section) other.open = false;
  });
}
$('track').addEventListener('click', () => { if (isTracked) launch($('track')); });
$('open').addEventListener('click', () => launch($('open')));
$('side-chat').addEventListener('click', () => {
  chrome.sidePanel.open({ tabId: tab.id }).then(() => window.close(),
    () => showStatus('无法打开侧栏，请刷新页面后重试。', true));
});
project.addEventListener('change', updatePageSettings);
$('title').addEventListener('input', updatePageSettings);
$('project-name').addEventListener('input', updatePageSettings);

const feedback = $('agent-feedback');
function agentConnection({ connected }) {
  const state = $('agent-state');
  state.textContent = connected ? '已连接' : '等待客户端连接';
  state.classList.toggle('online', connected);
}
chrome.runtime.onMessage.addListener(message => {
  if (message.type === 'agent-link-state') agentConnection(message);
});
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
  $('agent-config').querySelector('span').textContent = agentClient.value === 'magpie' ? '复制命令' :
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

// The MCP connection may run through a gateway. Install the optional skill
// in the client that reads it, without changing the saved MCP destination.
const skillClient = $('skill-client');
const skillScope = $('skill-scope');
for (const option of agentClient.options) {
  if (option.dataset.skillAgent) skillClient.add(new Option(option.text, option.dataset.skillAgent));
}
skillClient.add(new Option('其他客户端', ''));

function showSkillCommand() {
  const agent = skillClient.value;
  const global = skillScope.value === 'global';
  const flags = document.createElement('span');
  flags.textContent = '--skill draftpins' + (agent ? ' -a ' + agent : '') + (global ? ' -g' : ' -p');
  $('skill-command').replaceChildren('npx skills add Weapon97/draftpins ', flags);
  const info = $('skill-feedback');
  info.className = 'hint';
  info.textContent = (global ? '在终端运行' : '在项目根目录运行') +
    (agent ? '' : '，选择支持 Skill 的客户端') + '，安装后新开对话。';
}

const modes = $('agent-mode').querySelectorAll('button');
for (const mode of modes) {
  mode.addEventListener('click', () => {
    if (mode.getAttribute('aria-pressed') === 'true') return;
    for (const button of modes) {
      button.setAttribute('aria-pressed', String(button === mode));
      $(button.getAttribute('aria-controls')).hidden = button !== mode;
    }
    feedback.textContent = '';
    if (!$('agent-skill').hidden) {
      skillClient.value = agentClient.selectedOptions[0].dataset.skillAgent ?? '';
      showSkillCommand();
    }
  });
}
skillClient.addEventListener('change', showSkillCommand);
skillScope.addEventListener('change', showSkillCommand);
$('skill-copy').addEventListener('click', async () => {
  const info = $('skill-feedback');
  const command = $('skill-command').textContent;
  showSkillCommand();
  try {
    await navigator.clipboard.writeText(command);
    if (command !== $('skill-command').textContent) return;
    info.classList.add('copied');
    info.textContent = '已复制。' + info.textContent;
  } catch {
    info.classList.add('error');
    info.textContent = '无法访问剪贴板，请手动复制上方命令。';
  }
});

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
  if (await send({ type: 'has-saved-data' })) {
    showStatus('请在还没有保存页面或分组的浏览器配置中导入。');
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
    showStatus(count ? '已导入 ' + count + ' 个页面。请重新打开插件，并刷新原型页。' : '已恢复分组。请重新打开插件。');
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

function renderGroups() {
  const groups = projects.filter(item => item.id !== personalProject.id);
  if (!isTracked || joined.includes(personalProject.id)) groups.push(personalProject);
  project.replaceChildren(...orderedGroups(groups, currentGroup).map(item => new Option(item.name, item.id)),
    new Option('新建分组…', ''));
  project.value = currentGroup;
}

let pausedScope;
async function setAvailability(scope, enabled) {
  if (busy) return;
  busy = true;
  $('pause-menu').hidePopover();
  showStatus();
  try {
    // The current tab may predate extension installation.
    if (enabled) await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['entry.js'] });
    await send({ type: 'set-availability', scope, enabled });
    for (const section of disclosures) section.open = false;
    await loadSettings(enabled);
    $(pausedScope ? 'resume' : 'pause-options').focus({ preventScroll: true });
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    busy = false;
  }
}
$('enable-page').addEventListener('click', () => setAvailability('page', true));
$('enable-site').addEventListener('click', () => setAvailability('site', true));
$('expand-site').addEventListener('click', () => setAvailability('site', true));
$('pause-page').addEventListener('click', () => setAvailability('page', false));
$('pause-site').addEventListener('click', () => setAvailability('site', false));
$('resume').addEventListener('click', () => setAvailability(pausedScope, true));

function showAvailability({ mode, pagePaused, sitePaused, siteEnabled }) {
  pausedScope = sitePaused ? 'site' : pagePaused ? 'page' : null;
  const paused = mode === 'paused';
  const enabled = mode === 'tracked' || mode === 'quick';
  $('tracked').hidden = !enabled;
  $('tracked').querySelector('span').textContent = isTracked ? '已加入' : siteEnabled ? '本站已启用' : '本页已启用';
  $('pause-options').hidden = !enabled;
  $('enable-site').hidden = $('pause-site').hidden = localFile;
  $('expand-site').hidden = localFile || siteEnabled;
  $('pause-host').textContent = address.hostname;
  $('enable-actions').hidden = mode !== 'off';
  $('enabled-actions').hidden = !enabled;
  $('side-chat').hidden = !enabled || !chrome.sidePanel;
  $('paused').hidden = $('paused-actions').hidden = !paused;
  setting.hidden = paused;
  replacement.hidden = paused || isTracked || !routes.length;
  if (!paused) return;
  const scope = sitePaused ? '本站' : '本页';
  $('paused').querySelector('span').textContent = scope + '已停用';
  $('resume').querySelector('span').textContent = '重新启用' + scope + '批注';
  $('pause-description').textContent = sitePaused && pagePaused
    ? '本页也已单独停用。启用本站后，本页仍会保持停用。'
    : '批注已隐藏，版本跟踪已暂停。已有记录仍保存在本机。';
}

// Another tab may have observed a newer version of this same URL. When
// resuming, let the workspace finish loading without blocking popup actions.
async function showVersion(waitForResume) {
  const live = await chrome.tabs.sendMessage(tab.id, { type: 'workspace:agent-status', url, waitForResume }, { frameId: 0 })
    .catch(() => null);
  if (!pausedScope && live?.pageId === trackedPageId && !live.loading && !live.failed && live.version) {
    $('page-version').textContent = '当前 V' + live.version;
    $('page-version').hidden = false;
  }
}

async function loadSettings(resuming = false) {
  const state = await send({ type: 'setup' });
  projects = state.projects;
  routes = state.routes;
  isTracked = Boolean(state.route);
  trackedPageId = state.route?.id;
  $('page').hidden = false;
  $('page-version').hidden = true;
  const { mode } = state.availability;
  if (mode !== 'off') await configureChatPanel(tab.id, mode !== 'paused');
  showAvailability(state.availability);
  if (pausedScope) {
    showPage(state.route?.title ?? defaultTitle);
    return;
  }
  $('open').hidden = !isTracked;
  $('track').type = isTracked ? 'button' : 'submit';
  $('track').querySelector('span').textContent = isTracked ? '显示工具栏' : '加入并显示工具栏';
  $('track').className = isTracked ? 'secondary' : 'primary';
  currentGroup = state.groupId ?? personalProject.id;
  joined = state.route?.groupIds ?? [];
  $('group-name').textContent = isTracked
    ? projects.find(item => item.id === currentGroup)?.name ?? personalProject.name : '未加入';
  $('title').value = state.route?.title ?? defaultTitle;
  renderGroups();
  if (state.route) {
    showPage(state.route.title);
    if (resuming) void showVersion(true);
    else await showVersion(false);
  } else {
    $('previous').length = 1;
    for (const item of routes) {
      const owner = projects.find(entry => entry.id === selectedGroup(item));
      $('previous').add(new Option(`${owner.name} / ${item.title}`, item.id));
    }
  }
  updatePageSettings();
}

$('file-settings').addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://extensions/?id=' + chrome.runtime.id });
});

try {
  if (!url || tab.incognito) {
    showStatus('请在普通窗口中打开网页或本地 HTML 文件。');
  } else if (localFile && !await chrome.extension.isAllowedFileSchemeAccess()) {
    $('file-access').hidden = false;
    showStatus();
  } else {
    await loadSettings();
    showStatus();
  }
  agentConnection(await send({ type: 'agent-status' }));
} catch (error) {
  showStatus(error.message, true);
}
