import { once } from 'node:events';
import { mkdtempSync, rmdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { pageTool } from './page.mjs';

// Grok ACP starts its own stdio client. Bridge just this session through a
// private Unix socket; no listening TCP port or user MCP configuration.
export async function pageServer(read) {
  const name = 'page' + crypto.randomUUID().replaceAll('-', '').slice(0, 24);
  const dir = mkdtempSync('/tmp/draftpins-');
  const path = dir + '/page';
  const secret = crypto.randomUUID();
  const sockets = new Set();
  const server = createServer(socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    const lines = createInterface({ input: socket });
    lines.on('error', () => socket.destroy());
    let connected = false;
    lines.on('line', async line => {
      if (!connected) {
        if (line !== secret) return socket.destroy();
        connected = true;
        return;
      }
      let message;
      try { message = JSON.parse(line); } catch { return socket.destroy(); }
      if (message?.id == null) return;
      const { method, params, id } = message;
      const reply = { jsonrpc: '2.0', id };
      if (method === 'initialize') {
        reply.result = { protocolVersion: params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name, version: '1' } };
      } else if (method === 'tools/list') {
        reply.result = { tools: [{ ...pageTool, annotations: { readOnlyHint: true } }] };
      } else if (method === 'tools/call' && params?.name === pageTool.name) {
        const { success, text } = await read(params.arguments);
        reply.result = { content: [{ type: 'text', text }], isError: !success };
      } else if (method === 'ping') reply.result = {};
      else reply.error = { code: -32601, message: 'Unsupported page request' };
      if (socket.writable) socket.write(JSON.stringify(reply) + '\n');
    });
  });
  try {
    server.listen(path);
    await once(server, 'listening');
  } catch (error) {
    rmdirSync(dir);
    throw error;
  }
  return {
    config: {
      name, command: process.execPath, args: [fileURLToPath(new URL('page-stdio.mjs', import.meta.url)), path],
      env: [{ name: 'DRAFTPINS_PAGE_KEY', value: secret }]
    },
    close() {
      for (const socket of sockets) socket.destroy();
      server.close(() => rmdirSync(dir));
    }
  };
}
