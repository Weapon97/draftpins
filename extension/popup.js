import { pageUrl, personalProject, sitePattern, suggestScope, webAddress, workspaceFiles } from './model.js';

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
const siteLabel = address ? address.host + (address.pathname === '/' ? '' : address.pathname) + address.search + address.hash : '';
const defaultTitle = (tab?.title?.trim() || address?.hostname || '').slice(0, 100);
let isTracked = false;
let trackedPageId;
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
  const name = creatingProject ? $('project-name').value.trim() : project.selectedOptions[0]?.text;
  if (!isTracked) {
    $('destination').textContent = name || '新建项目';
    showPage($('title').value.trim() || defaultTitle);
  }
}

function showPage(title, projectName) {
  $('page-title').textContent = title;
  $('page-title').title = title;
  $('page-meta').textContent = projectName ? `${projectName} · ${siteLabel}` : siteLabel;
  $('page-meta').title = url;
  if (projectName) $('destination').textContent = projectName;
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
  const scope = webAddress(scopeInput.value);
  const directory = scope && scope.pathname !== '/' && scope.pathname.endsWith('/');
  const boundary = directory ? '包括这个目录下的页面。' : '只包括这个网址路径。';
  $('scope-hint').textContent = boundary + (scope?.search ? '其他页面的网址也必须含有这些参数。' : '')
    + '打开范围内的页面就能写批注，批注按页分开。';
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const projectName = $('project-name').value.trim();
  if (!project.value && !projectName) {
    setting.open = true;
    showStatus('请输入新项目的名称。', true);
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
    $('title').value = title;
    $('project-name').value = '';
    updatePageSettings();
    showPage(title, projectName);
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
    save.textContent = '保存设置';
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
    showStatus('请输入新项目的名称。', true);
    $('project-name').focus();
    return;
  }
  launch($('track-prototype'), {
    scope: scopeInput.value, title: $('title').value.trim() || defaultTitle,
    projectId: project.value, projectName
  }, 'track-prototype');
});
const disclosures = [setting, prototypeSettings, replacement];
for (const section of disclosures) {
  section.addEventListener('toggle', () => {
    if (section.open) for (const other of disclosures) if (other !== section) other.open = false;
  });
}
scopeInput.addEventListener('input', describeScope);
$('open').addEventListener('click', () => launch($('open')));
project.addEventListener('change', updatePageSettings);
$('title').addEventListener('input', updatePageSettings);
$('project-name').addEventListener('input', updatePageSettings);

$('export').addEventListener('click', async () => {
  $('export').disabled = true;
  showStatus();
  try {
    const backup = await send({ type: 'export' });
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
  if (!url) {
    showStatus('请先打开要批注的网页。');
  } else {
    const state = await send({ type: 'setup' });
    isTracked = Boolean(state.route || state.prototype);
    trackedPageId = state.route?.id;
    const currentProject = state.projects.find(item => item.id === state.route?.projectId);
    $('page').hidden = false;
    $('tracked').hidden = !isTracked;
    $('open').hidden = !isTracked;
    $('track').hidden = isTracked;
    $('save').hidden = !state.route;
    setting.hidden = isTracked && !state.route;
    form.hidden = false;
    $('title').value = state.route?.title ?? defaultTitle;
    project.add(new Option(personalProject.name, personalProject.id));
    for (const item of state.projects) {
      if (item.id !== personalProject.id) project.add(new Option(item.name, item.id));
    }
    project.add(new Option('新建项目…', ''));
    prototypeSettings.hidden = Boolean(state.prototype);
    if (state.prototype) {
      $('tracked').textContent = '原型内';
      $('active-scope').hidden = false;
      const scope = new URL(state.prototype.scope);
      $('active-scope-url').textContent = scope.pathname + scope.search;
      $('active-scope-url').title = scope.href;
    } else {
      scopeInput.value = suggestScope(url);
      describeScope();
    }
    if (state.route) {
      project.value = state.route.projectId;
      showPage(state.route.title, currentProject.name);
    } else if (state.prototype) {
      const owner = state.projects.find(item => item.id === state.prototype.projectId);
      showPage(defaultTitle, owner.name);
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
} catch (error) {
  showStatus(error.message, true);
}
