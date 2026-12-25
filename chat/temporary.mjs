import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync,
  rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// A private receipt beside the installed host records the directory we created.
// Never discover cleanup targets by scanning the shared system temp directory.
const host = fileURLToPath(new URL('.', import.meta.url));
const receipt = name => join(host, '.' + name);
const pattern = /^\.draftpins-chat-([1-9]\d*)-[a-zA-Z0-9]{6}$/;

// A second tab or a reinstallation must not adopt a live tab's disposable cwd.
export function isTemporary(path, installation = host) {
  return path.split(sep).some(name => pattern.test('.' + name) && existsSync(join(installation, '.' + name)));
}

function identity(path) {
  const stat = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  if (!stat?.isDirectory()) return null;
  return `${stat.dev}:${stat.ino}:${stat.birthtimeNs}`;
}

function cleanup(name, projects) {
  const record = receipt(name);
  try {
    const path = join(realpathSync(tmpdir()), name);
    const original = readFileSync(record, 'utf8');
    if (identity(path) === original && !projects.some(dir => dir === path || dir.startsWith(path + sep))) {
      rmSync(path, { recursive: true, force: true });
    }
    unlinkSync(record);
  } catch (error) {
    // Concurrent launches may both see a dead owner. Keep other failures for retry.
    if (error.code !== 'ENOENT') console.error('DraftPins 清理临时目录失败：', error.message);
  }
}

export function cleanAbandoned(projects) {
  for (const file of readdirSync(host)) {
    const match = pattern.exec(file);
    if (!match) continue;
    try {
      process.kill(Number(match[1]), 0);
    } catch (error) {
      // Only ESRCH proves the owning native host is no longer running.
      if (error.code === 'ESRCH') cleanup(file.slice(1), projects);
    }
  }
}

// Each tab owns one native host. Wait for its Codex children to exit before
// removing their cwd, even when the panel closes or switches projects earlier.
export function createTemporary(projects) {
  const path = mkdtempSync(join(realpathSync(tmpdir()), `draftpins-chat-${process.pid}-`));
  try {
    writeFileSync(receipt(basename(path)), identity(path), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    rmdirSync(path);
    throw error;
  }
  process.once('exit', () => cleanup(basename(path), projects));
  return path;
}
