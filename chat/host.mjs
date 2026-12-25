import { execFile } from 'node:child_process';
import { readFile, realpath, stat } from 'node:fs/promises';
import { endianness } from 'node:os';
import { permissions } from './permissions.mjs';
import { startCodex } from './codex.mjs';
import { cleanAbandoned, createTemporary, isTemporary } from './temporary.mjs';

const { origin, projects, codex } = JSON.parse(await readFile(new URL('config.json', import.meta.url), 'utf8'));
if (process.argv[2] !== origin) process.exit(1);
cleanAbandoned(projects);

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

// Only a native user choice can add a path. Never accept one from a web page
// or extension message, and keep the extra grant local to this tab.
function pickProject(id) {
  if (picker) return;
  const title = '为当前 DraftPins 标签页选择可信项目';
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
      if (!(await stat(path)).isDirectory()) throw new Error('Not a directory');
      if (!projects.includes(path)) projects.push(path);
      send({ type: 'project-picked', id, projects, project: projects.indexOf(path) });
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

function agentFor(project) {
  if (!agents.has(project)) {
    if (project === -1 && !temporary) temporary = createTemporary(projects);
    const cwd = project === -1 ? temporary : projects[project];
    agents.set(project, startCodex(codex, cwd, send, () => agents.delete(project), { temporary: project === -1 }));
  }
  return agents.get(project);
}

async function listModels(project) {
  if (catalogs.has(project)) {
    const models = catalogs.get(project);
    if (models) send({ type: 'models', project, models });
    return;
  }
  catalogs.set(project, null);
  try {
    const models = await agentFor(project).listModels();
    if (!models.length) throw new Error('No visible models');
    catalogs.set(project, models);
    send({ type: 'models', project, models });
  } catch {
    catalogs.delete(project);
    send({ type: 'models', project, error: '无法读取模型列表，请检查 Codex 登录状态后重试。' });
  }
}

function receive(message) {
  const { type, id, project, text, model, effort } = message;
  if (typeof id !== 'string' || !id || id.length > 64 || !Number.isInteger(project) ||
      (project !== -1 && !projects[project])) return shutdown();
  if (type === 'pick-project') return pickProject(id);
  if (type === 'models') return void listModels(project);
  if (type === 'ask') {
    if (typeof text !== 'string' || !text.trim() || text.length > 128000) return shutdown();
    if (!permissions.has(message.permission ?? 'read-only')) {
      return send({ type: 'done', id, status: 'failed', error: '请重新选择对话权限。' });
    }
    const selected = catalogs.get(project)?.find(item => model === undefined ? item.isDefault : item.model === model);
    if (model !== undefined && !selected) {
      return send({ type: 'done', id, status: 'failed', error: '请重新选择当前项目可用的模型。' });
    }
    if (effort !== undefined && !selected?.efforts.includes(effort)) {
      return send({ type: 'done', id, status: 'failed', error: '请重新选择当前模型支持的思考级别。' });
    }
    let agent;
    try { agent = agentFor(project); }
    catch {
      return send({ type: 'done', id, status: 'failed', error: '无法准备工作目录，请检查目录权限和可用空间。' });
    }
    return agent.handle(message, selected);
  }
  agents.get(project)?.handle(message);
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
      if (!length || length > 512 * 1024) return shutdown();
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
send({ type: 'ready', projects, supportsModels: true, supportsTemporary: true, supportsPermissions: true });
