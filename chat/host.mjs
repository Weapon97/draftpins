import { execFile } from 'node:child_process';
import { access, constants, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { endianness } from 'node:os';
import { pageResult } from './page.mjs';
import { permissions } from './permissions.mjs';
import { startGrok, cleanGrokSessions, proxyAddress } from './grok.mjs';
import { startCodex } from './codex.mjs';
import { cleanAbandoned, createTemporary, isTemporary } from './temporary.mjs';

const { origin, projects: registered, codex, grok } = JSON.parse(await readFile(new URL('config.json', import.meta.url), 'utf8'));
if (process.argv[2] !== origin) process.exit(1);
cleanAbandoned(registered);

async function available(executable) {
  return executable && access(executable, constants.X_OK).then(() => true, () => false);
}

const providers = new Map();
if (await available(codex)) providers.set('codex', {
  name: 'Codex', executable: codex, start: startCodex, permissions: [...permissions.keys()]
});
if (await available(grok)) providers.set('grok', {
  name: 'Grok Build', executable: grok, start: startGrok, permissions: ['read-only', 'ask', 'auto'], fixedPermission: true,
  proxyAddress
});

if (!providers.size) process.exit(1);
if (providers.has('grok')) cleanGrokSessions(grok);

async function directory(path) {
  if (await realpath(path) !== path || isTemporary(path)) throw new Error('Untrusted directory');
  const info = await stat(path, { bigint: true });
  if (!info.isDirectory()) throw new Error('Not a directory');
  await access(path, constants.R_OK | constants.X_OK);
  return `${info.dev}:${info.ino}:${info.birthtimeNs}`;
}

const projects = (await Promise.all(registered.map(path => directory(path).then(() => path, () => null)))).filter(Boolean);
const grants = new Map();
const receipt = grant => new URL('.project-' + grant, import.meta.url);

// Only the system picker can issue a receipt. A page preference is never
// interpreted as a local path, even if browser storage has been edited.
async function restoreProject(id, grant) {
  try {
    if (typeof grant !== 'string' || !/^[a-f0-9-]{36}$/.test(grant)) throw new Error('Invalid receipt');
    const saved = JSON.parse(await readFile(receipt(grant), 'utf8'));
    if (saved.origin !== origin || await directory(saved.path) !== saved.identity) throw new Error('Project changed');
    if (!projects.includes(saved.path)) projects.push(saved.path);
    const project = projects.indexOf(saved.path);
    grants.set(project, grant);
    send({ type: 'project-restored', id, projects, project, grant });
  } catch {
    send({ type: 'project-restored', id, error: '上次的工作目录不可用，请重新选择项目。' });
  }
}

const agents = new Map();
const catalogs = new Map();
let temporary, picker;
const little = endianness() === 'LE';
let length, closed = false;

function shutdown() {
  if (closed) return;
  closed = true;
  picker?.kill();
  for (const agent of agents.values()) agent.shutdown();
  process.stdin.destroy();
}

function pickProject(id) {
  if (picker) return;
  const title = '为当前网页选择可信项目，DraftPins 将记住此目录';
  const mac = process.platform === 'darwin';
  const args = mac ? ['-e', `POSIX path of (choose folder with prompt "${title}")`]
    : ['--file-selection', '--directory', '--title=' + title];
  picker = execFile(mac ? '/usr/bin/osascript' : '/usr/bin/zenity', args, async (error, stdout, stderr) => {
    picker = null;
    if (closed) return;
    if (error && (mac ? stderr.includes('(-128)') : error.code === 1)) {
      return send({ type: 'project-picked', id });
    }
    try {
      if (error) throw error;
      const path = await realpath(stdout.replace(/\n$/, ''));
      if (isTemporary(path)) return send({ type: 'project-picked', id, error: '请选择临时工作目录以外的项目。' });
      const identity = await directory(path);
      if (!projects.includes(path)) {
        const grant = crypto.randomUUID();
        await writeFile(receipt(grant), JSON.stringify({ origin, path, identity }), { flag: 'wx', mode: 0o600 });
        grants.set(projects.length, grant);
        projects.push(path);
      }
      const project = projects.indexOf(path);
      send({ type: 'project-picked', id, projects, project, grant: grants.get(project) });
    } catch {
      send({ type: 'project-picked', id, error: '无法选择目录。可在本机安装命令末尾加上项目路径，重新注册。' });
    }
  });
}

function send(message) {
  if (closed) return;
  // Chrome accepts at most 1 MiB per host message, measured in UTF-8 bytes.
  if (message.type === 'text' && message.text.length > 64000) {
    for (let i = 0; i < message.text.length; i += 64000) {
      send({ ...message, text: message.text.slice(i, i + 64000), replace: !i && message.replace });
    }
    return;
  }
  const body = Buffer.from(JSON.stringify(message));
  if (body.length > 1024 * 1024) return shutdown();
  const header = Buffer.alloc(4);
  if (little) header.writeUInt32LE(body.length);
  else header.writeUInt32BE(body.length);
  process.stdout.write(Buffer.concat([header, body]));
}

function agentFor(provider, project, preview = false) {
  const metadataOnly = preview && project === -1 && !temporary;
  const key = provider + ':' + (metadataOnly ? 'preview' : project);
  if (!agents.has(key)) {
    if (project === -1 && !metadataOnly && !temporary) temporary = createTemporary(projects);
    const cwd = project === -1 ? temporary : projects[project];
    const { start, executable } = providers.get(provider);
    const agent = start(executable, cwd, send, () => agents.delete(key), { temporary: project === -1 });
    agents.set(key, agent);
  }
  return agents.get(key);
}

async function listModels(provider, project, preview, proxy) {
  const key = provider + ':' + project;
  const response = { type: 'models', provider, project };
  if (provider === 'grok') response.grokProxy = proxy;
  const previous = catalogs.get(key);
  if (previous?.proxy === proxy) {
    if (!previous.loading) send({ ...response, ...previous.catalog });
    return;
  }
  // Existing conversations still validate their model against the last
  // successful list while a new connection is being tried.
  const entry = { proxy, loading: true, catalog: previous?.catalog };
  catalogs.set(key, entry);
  try {
    const catalog = await agentFor(provider, project, preview).listModels(proxy);
    if (catalogs.get(key) !== entry) return;
    if (!catalog.models.length) throw new Error('No visible models');
    entry.catalog = catalog;
    entry.loading = false;
    send({ ...response, ...catalog });
  } catch {
    if (catalogs.get(key) !== entry) return;
    if (entry.catalog) catalogs.set(key, { catalog: entry.catalog });
    else catalogs.delete(key);
    const error = proxy ? '无法读取模型列表，请检查本机代理和 Grok 登录状态。' :
      '无法读取模型列表，请检查 ' + providers.get(provider).name + ' 的版本和登录状态后重试。';
    send({ ...response, error });
  }
}

// Only inline, bounded raster images may reach either provider. In
// particular, a browser message cannot name a local file or a remote URL.
function validImage(url) {
  if (typeof url !== 'string' || url.length > 24 + 4 * Math.ceil(1024 * 1024 / 3)) return false;
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url);
  if (!match) return false;
  const bytes = Buffer.from(match[2], 'base64');
  return bytes.length <= 1024 * 1024 && bytes.toString('base64') === match[2] &&
    (match[1] === 'png' ? bytes.toString('hex', 0, 8) === '89504e470d0a1a0a' : bytes.toString('hex', 0, 3) === 'ffd8ff');
}

function receive(message) {
  const { type, id, project, text, model, effort, provider = 'codex' } = message;
  if (typeof id !== 'string' || !id || id.length > 64 || !Number.isInteger(project) ||
      (project !== -1 && !projects[project])) return shutdown();
  if (type === 'page-result') return pageResult(message);
  if (type === 'pick-project') return pickProject(id);
  if (type === 'restore-project') return void restoreProject(id, message.grant);
  if (!providers.has(provider)) {
    const error = '未安装所选 CLI，请重新注册本地连接。';
    if (type === 'models') return send({ type, provider, project, error });
    return send({ type: 'done', id, status: 'failed', error });
  }
  if (type === 'models') return void listModels(provider, project, message.preview, provider === 'grok' && message.grokProxy === true);
  const key = provider + ':' + project;
  if (type === 'ask') {
    const { images = [] } = message;
    if (!Array.isArray(images) || images.length > 4 || !images.every(validImage)) {
      return send({ type: 'done', id, status: 'failed', error: '图片格式或大小不符合要求，请重新添加。' });
    }
    if (typeof text !== 'string' || (!text.trim() && !images.length) || text.length > 128000) return shutdown();
    if (!providers.get(provider).permissions.includes(message.permission ?? 'read-only')) {
      return send({ type: 'done', id, status: 'failed', error: '请重新选择对话权限。' });
    }
    const selected = catalogs.get(key)?.catalog?.models.find(item => model === undefined ? item.isDefault : item.model === model);
    if (images.length && selected?.supportsImages === false) {
      return send({ type: 'done', id, status: 'failed', error: '当前模型不支持图片，请换一个模型。' });
    }
    if (model !== undefined && !selected) {
      return send({ type: 'done', id, status: 'failed', error: '请重新选择当前项目可用的模型。' });
    }
    if (effort !== undefined && !selected?.efforts.includes(effort)) {
      return send({ type: 'done', id, status: 'failed', error: '请重新选择当前模型支持的思考级别。' });
    }
    let agent;
    try { agent = agentFor(provider, project); }
    catch {
      return send({ type: 'done', id, status: 'failed', error: '无法准备工作目录，请检查目录权限和可用空间。' });
    }
    return agent.handle(message, selected);
  }
  agents.get(key)?.handle(message);
}

// read(n) waits for exactly n bytes. Headers, UTF-8 characters and multiple
// frames may straddle arbitrary pipe chunks.
process.stdin.on('readable', () => {
  while (!closed) {
    if (!length) {
      const header = process.stdin.read(4);
      if (!header) return;
      if (header.length !== 4) return shutdown();
      length = little ? header.readUInt32LE() : header.readUInt32BE();
      // Four 1 MiB images as base64 plus the existing text and references.
      if (!length || length > 6 * 1024 * 1024) return shutdown();
    }
    const body = process.stdin.read(length);
    if (!body) return;
    if (body.length !== length) return shutdown();
    length = 0;
    try { receive(JSON.parse(body.toString('utf8'))); } catch { return shutdown(); }
  }
});
process.stdin.on('error', shutdown);
process.stdin.on('end', shutdown);
process.stdout.on('error', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGHUP', shutdown);
send({ type: 'ready', projects, supportsModels: true, supportsTemporary: true, supportsPermissions: true,
  supportsProjectRecall: true, supportsPage: true, supportsGroupPages: true, supportsImages: true,
  providers: [...providers].map(([id, { name, permissions, fixedPermission, proxyAddress }]) =>
    ({ id, name, permissions, fixedPermission, proxyAddress }))
});
