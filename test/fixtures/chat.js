import { execFileSync } from 'node:child_process';
import { chmod, copyFile, mkdir, readFile, readdir, realpath, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const nativeSupported = ['darwin', 'linux'].includes(process.platform);

// Neither Chromium nor the installer should ever see a user's native host or CLI.
export async function chatFixture(temp) {
  const home = join(await realpath(temp), "DraftPins user's home");
  const profile = process.platform === 'darwin' ? join(home, 'Library/Application Support/Chromium') : join(home, 'chromium');
  const env = { HOME: home, XDG_CONFIG_HOME: home, PATH: home };
  const projects = ['订单服务', 'billing', 'persistent'].map(name => join(home, name));
  await mkdir(profile, { recursive: true });
  const scratch = join(home, 'temp');
  await mkdir(scratch);
  for (const dir of projects) {
    await mkdir(dir);
    await writeFile(join(dir, 'calls.jsonl'), '');
  }
  const codex = join(home, 'codex');
  await copyFile(new URL('codex.cjs', import.meta.url), codex);
  await chmod(codex, 0o700);
  return {
    home, profile, projects, scratch,
    async workspaces() {
      return (await readdir(scratch)).filter(name => name.startsWith('draftpins-chat-')).map(name => join(scratch, name));
    },
    install(id, paths = projects) {
      const install = fileURLToPath(new URL('../../chat/install.mjs', import.meta.url));
      execFileSync(process.execPath, [install, '--chromium', id, ...paths], { env, stdio: 'pipe' });
    },
    async addGrok({ only = false } = {}) {
      const grok = join(home, 'grok');
      await copyFile(new URL('grok.cjs', import.meta.url), grok);
      await chmod(grok, 0o700);
      if (only) await unlink(codex);
    },
    async grokCalls() {
      const log = await readFile(join(home, 'grok.jsonl'), 'utf8');
      return log.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    },
    async simulatePicker(folder) {
      // Replace only the OS dialog executable in the disposable installation.
      const picker = join(folder, 'choose-folder');
      await writeFile(picker, '#!/bin/sh\n/usr/bin/dirname "$0"\n', { mode: 0o700 });
      const file = join(profile, 'NativeMessagingHosts', 'com.draftpins.chat', 'host.mjs');
      const source = await readFile(file, 'utf8');
      const systemDialog = "mac ? '/usr/bin/osascript' : '/usr/bin/zenity'";
      if (!source.includes(systemDialog)) throw new Error('未找到系统目录选择器');
      await writeFile(file, source.replace(systemDialog, JSON.stringify(picker)));
    },
    async calls(project = 0) {
      const log = await readFile(join(projects[project], 'calls.jsonl'), 'utf8');
      return log.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    }
  };
}
