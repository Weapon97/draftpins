import { readFile } from 'node:fs/promises';
import { endianness } from 'node:os';
import { startCodex } from './codex.mjs';

const { origin, projects, codex } = JSON.parse(await readFile(new URL('config.json', import.meta.url), 'utf8'));
if (process.argv[2] !== origin) process.exit(1);

const agents = new Map();
const little = endianness() === 'LE';
let length, closed = false;

function shutdown() {
  if (closed) return;
  closed = true;
  for (const agent of agents.values()) agent.shutdown();
  process.stdin.destroy();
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

function receive(message) {
  const { type, id, project, text } = message;
  if (typeof id !== 'string' || !id || id.length > 64 || !Number.isInteger(project) || !projects[project]) return shutdown();
  if (type === 'ask') {
    if (typeof text !== 'string' || !text.trim() || text.length > 128000) return shutdown();
    if (!agents.has(project)) {
      agents.set(project, startCodex(codex, projects[project], send, () => agents.delete(project)));
    }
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
send({ type: 'ready', projects });
