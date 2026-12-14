import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';

const address = '127.0.0.1';
// Try the second endpoint when a legacy client or another service owns the first.
const ports = [39127, 39128];
const relayPath = '/draftpins/local/relay';
const protocol = 'draftpins-local-v1';
const maxReply = 4 * 1024 * 1024;
const disconnected = '连接已断开，请先查询数据，确认上次操作是否已保存。';

function packet(socket, raw) {
  try { return JSON.parse(raw); }
  catch { socket.terminate(); }
}

// Each hop assigns its own IDs. Never replay a request when a socket disappears:
// the extension may already have committed the write.
function requests(socket, timeout) {
  const pending = new Map();
  socket.on('message', raw => {
    const message = packet(socket, raw);
    const request = pending.get(message?.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error));
    else request.resolve(message.result);
  });
  socket.once('close', () => {
    for (const request of pending.values()) request.reject(new Error(disconnected));
    pending.clear();
  });
  return async (name, args) => {
    if (socket.readyState !== WebSocket.OPEN) throw new Error(disconnected);
    const id = randomUUID();
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        timer = setTimeout(() => reject(new Error('插件响应超时，请先查询数据再决定是否重试。')), timeout);
        socket.send(JSON.stringify({ id, name, args }));
      });
    } finally {
      clearTimeout(timer);
      pending.delete(id);
    }
  };
}

function forward(socket, call) {
  socket.on('message', async raw => {
    const message = packet(socket, raw);
    if (typeof message?.id !== 'string' || typeof message.name !== 'string' ||
        !message.args || typeof message.args !== 'object') return socket.terminate();
    const reply = { id: message.id };
    try { reply.result = await call(message.name, message.args); }
    catch (error) { reply.error = error.message; }
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(reply));
  });
}

async function listen(port) {
  const server = createServer((_req, res) => res.writeHead(426).end());
  server.listen(port, address);
  await once(server, 'listening');

  const browser = new WebSocketServer({ noServer: true, maxPayload: maxReply });
  // A write can carry nine 5 MiB images encoded as data URLs.
  const clients = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 * 1024 });
  let extension;
  const ready = Promise.withResolvers();
  const deadline = setTimeout(ready.resolve, 3000).unref();
  async function call(name, args) {
    // A gateway may start the listener on the very first tool call, or after failover.
    if (!extension) await ready.promise;
    if (!extension) throw new Error('DraftPins 未连接。请确认扩展和 MCP 均为 0.6.0 或更新版本，在「Agent 协作」中开启本机协作或点「重新连接」。');
    return extension(name, args);
  }

  server.on('upgrade', (req, stream, head) => {
    const relay = req.url === relayPath && req.headers.origin === undefined;
    const plugin = req.url === '/draftpins/local' && /^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.origin);
    if (stream.remoteAddress !== address || req.headers.host !== address + ':' + port ||
        !(relay || plugin) || (plugin && extension)) return stream.destroy();
    const endpoint = relay ? clients : browser;
    endpoint.handleUpgrade(req, stream, head, socket => {
      socket.on('error', () => socket.terminate());
      socket.send(JSON.stringify({ ready: protocol }));
      if (relay) return forward(socket, call);
      extension = requests(socket, 12000);
      clearTimeout(deadline);
      ready.resolve();
      socket.once('close', () => { extension = null; });
    });
  });
  return {
    call,
    close() {
      server.close();
      server.closeAllConnections();
      clearTimeout(deadline);
      ready.resolve();
      for (const endpoint of [browser, clients]) {
        for (const socket of endpoint.clients) socket.terminate();
        endpoint.close();
      }
    }
  };
}

// An unrelated WebSocket listener may accept the upgrade. Wait for the
// DraftPins greeting before forwarding any tool names, arguments or images.
function join(port) {
  return new Promise(resolve => {
    const socket = new WebSocket('ws://' + address + ':' + port + relayPath, {
      maxPayload: maxReply, perMessageDeflate: false, handshakeTimeout: 1500
    });
    const expiry = setTimeout(() => socket.terminate(), 2500);
    let available = false;
    socket.on('error', error => {
      available = error.code === 'ECONNREFUSED';
      socket.terminate();
    });
    function failed() {
      clearTimeout(expiry);
      resolve({ available });
    }
    socket.once('close', failed);
    socket.once('message', raw => {
      if (packet(socket, raw)?.ready !== protocol) return socket.terminate();
      clearTimeout(expiry);
      socket.off('close', failed);
      resolve({ socket, call: requests(socket, 16000), close: () => socket.terminate() });
    });
  });
}

export async function openBridge(endpoints = ports) {
  let current, connecting, closed = false;

  async function acquire() {
    // Discover before binding: an older installation may have released the
    // primary port while a shared bridge is still running on the second one.
    const available = [];
    for (const port of endpoints) {
      if (closed) throw new Error(disconnected);
      const relay = await join(port);
      if (relay.call) return relay;
      if (relay.available) available.push(port);
    }
    for (const port of available) {
      if (closed) throw new Error(disconnected);
      try {
        return await listen(port);
      } catch (error) {
        if (error.code !== 'EADDRINUSE') throw error;
      }
      // Another client won the race between discovery and listen().
      const relay = await join(port);
      if (relay.call) return relay;
    }
    throw new Error('DraftPins 本机端口 ' + endpoints.join('、') + ' 均被不支持共享的服务占用，请检查占用进程。');
  }

  function connect() {
    connecting ??= acquire().then(bridge => {
      if (closed) {
        bridge.close();
        throw new Error(disconnected);
      }
      current = bridge;
      bridge.socket?.once('close', () => {
        if (closed) return;
        current = null;
        // The OS gives one survivor the listener. The others join that survivor.
        void connect().catch(error => console.error(error.message));
      });
      return bridge;
    }).finally(() => { connecting = null; });
    return connecting;
  }

  await connect();
  return {
    async call(name, args) {
      if (closed) throw new Error(disconnected);
      const bridge = current ?? await connect();
      return bridge.call(name, args);
    },
    close() {
      closed = true;
      current?.close();
    }
  };
}
