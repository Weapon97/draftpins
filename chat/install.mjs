#!/usr/bin/env node
// Run from a trusted terminal, never from a web page. Chrome launches the installed
// copy, so pulling a new branch doesn't change a previously trusted host.
import { access, chmod, constants, copyFile, mkdir, readdir, readFile, realpath, stat, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { isTemporary } from './temporary.mjs';

const host = 'com.draftpins.chat';
const args = process.argv.slice(2);
const installing = args[0] === 'install';
if (installing) args.shift();
const chromium = args[0] === '--chromium';
if (chromium) args.shift();
if (installing && !args.length && process.stdin.isTTY) {
  const { createInterface } = await import('node:readline/promises');
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  args.push((await prompt.question('请粘贴 chrome://extensions 中的 DraftPins 扩展 ID：')).trim());
  prompt.close();
}
const [id, ...paths] = args;
const remove = paths.length === 1 && paths[0] === '--remove';

function destination() {
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library/Application Support', chromium ? 'Chromium' : 'Google/Chrome', 'NativeMessagingHosts');
  }
  if (process.platform === 'linux') {
    return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'),
      chromium ? 'chromium' : 'google-chrome', 'NativeMessagingHosts');
  }
  throw new Error('目前仅支持 macOS 和 Linux 上的 Chrome 或 Chromium。');
}

async function findCli(name) {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(dir)) continue;
    const file = join(dir, name);
    try {
      await access(file, constants.X_OK);
      if ((await stat(file)).isFile()) return file;
    } catch { /* Not installed in this directory. */ }
  }
}

async function main() {
  if (!/^[a-p]{32}$/.test(id) || (!remove && paths.some(path => path.startsWith('--')))) {
    throw new Error('用法：node chat/install.mjs [--chromium] <扩展 ID> [项目目录…] 或 <扩展 ID> --remove');
  }
  const origin = `chrome-extension://${id}/`;
  const root = destination();
  const manifest = join(root, host + '.json');
  const dir = join(root, host);
  const launcher = join(dir, 'run');
  const files = ['host.mjs', 'stdio.mjs', 'codex.mjs', 'grok.mjs', 'permissions.mjs', 'temporary.mjs',
    'page.mjs', 'page-server.mjs', 'page-stdio.mjs'];
  if (remove) {
    const installed = JSON.parse(await readFile(manifest, 'utf8'));
    if (installed.path !== launcher || !installed.allowed_origins?.includes(origin)) {
      throw new Error('此连接属于另一个扩展或安装目录，未移除。');
    }
    await unlink(manifest);
    const receipts = (await readdir(dir)).filter(file => /^\.project-[a-f0-9-]{36}$/.test(file));
    for (const file of ['run', 'config.json', ...files, ...receipts]) {
      try { await unlink(join(dir, file)); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    console.log('已移除 DraftPins Side Chat 连接。');
    return;
  }
  const [codex, grok] = await Promise.all(['codex', 'grok'].map(findCli));
  if (!codex && !grok) throw new Error('请先安装并登录 Codex CLI 或 Grok Build CLI，再运行此命令。');
  const projects = [...new Set(await Promise.all(paths.map(path => realpath(path))))];
  for (const project of projects) {
    if (!(await stat(project)).isDirectory()) throw new Error('不是项目目录：' + project);
    if (isTemporary(project, dir)) throw new Error('不能把 Side Chat 的临时目录注册为项目。');
  }
  await mkdir(dir, { recursive: true, mode: 0o700 });
  for (const file of files) await copyFile(new URL(file, import.meta.url), join(dir, file));
  await writeFile(join(dir, 'config.json'), JSON.stringify({ origin, codex, grok, projects }), { mode: 0o600 });
  // GUI-launched Chrome may not inherit the terminal's PATH.
  const quote = path => "'" + path.replaceAll("'", "'\\''") + "'";
  await writeFile(launcher, `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(join(dir, 'host.mjs'))} "$@"\n`);
  await chmod(launcher, 0o700);
  await writeFile(manifest, JSON.stringify({
    name: host, description: 'DraftPins Side Chat', path: launcher, type: 'stdio', allowed_origins: [origin]
  }, null, 2), { mode: 0o600 });
  console.log('已为扩展 %s 注册 Side Chat。回到聊天浮窗，若未自动连接，请点「重新连接」。', id);
  console.log('已检测到：' + [codex && 'Codex', grok && 'Grok Build'].filter(Boolean).join('、'));
  console.log('默认使用「无项目」，关闭标签页后清理临时目录。');
  if (projects.length) console.log('可选项目：\n' + projects.join('\n'));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
