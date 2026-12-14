import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { lstatSync, mkdirSync, unlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect as connectPipe } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocketServer, WebSocket } from 'ws';

const address = '127.0.0.1';
// Try the second endpoint when a legacy client or another service owns the first.
const ports = [39127, 39128];
const relayPath = '/draftpins/local/relay';
const protocol = 'draftpins-local-v2';
const connectTimeout = 8000;
const requestTimeout = 12000;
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
    if (raw.length === 2 && raw.toString() === '{}') {
      socket.send('{"pong":true}');
      return;
    }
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
    try { reply.result = await call(message.name, message.args, socket); }
    catch (error) { reply.error = error.message; }
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(reply));
  });
}

// Never accept tool calls on the browser-facing TCP port. Other stdio
// processes join through a named pipe or a socket in a private directory.
function relayAddress(port) {
  if (process.platform === 'win32') return '\\\\.\\pipe\\draftpins-' + port;
  const dir = '/tmp/draftpins-' + process.getuid();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const info = lstatSync(dir);
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077)) {
    throw new Error('DraftPins 无法使用本机通信目录，请检查目录权限：' + dir);
  }
  return dir + '/' + port + '.sock';
}

async function listen(port) {
  const path = relayAddress(port);
  const server = createServer((_req, res) => res.writeHead(426).end());
  server.listen(port, address);
  await once(server, 'listening');

  const relay = createServer((_req, res) => res.writeHead(426).end());
  try {
    // Only the TCP owner may reclaim a socket left behind by a crashed owner.
    if (process.platform !== 'win32' && lstatSync(path, { throwIfNoEntry: false })?.isSocket()) unlinkSync(path);
    relay.listen(path);
    await once(relay, 'listening');
  } catch (error) {
    server.close();
    throw error;
  }

  const browser = new WebSocketServer({ noServer: true, maxPayload: maxReply });
  // A write can carry nine 5 MiB images encoded as data URLs.
  const clients = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 * 1024 });
  const waiting = new Set();
  let extension;
  async function call(name, args, caller) {
    // Wait only before dispatch. Each call gets its own deadline, including
    // calls made long after startup or during a browser restart.
    if (!extension) {
      const { promise, resolve } = Promise.withResolvers();
      waiting.add(resolve);
      const timeout = setTimeout(resolve, connectTimeout);
      caller?.once('close', resolve);
      await promise;
      caller?.off('close', resolve);
      clearTimeout(timeout);
      waiting.delete(resolve);
    }
    if (caller && caller.readyState !== WebSocket.OPEN) throw new Error(disconnected);
    if (!extension) throw new Error('DraftPins 暂时不可用，请打开安装了 DraftPins 的浏览器。');
    return extension(name, args);
  }

  server.on('upgrade', (req, stream, head) => {
    const legacy = req.url === '/draftpins/local';
    if (stream.remoteAddress !== address || req.headers.host !== address + ':' + port ||
        (!legacy && req.url !== '/draftpins/local/auto') || extension ||
        !/^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.origin)) return stream.destroy();
    browser.handleUpgrade(req, stream, head, socket => {
      socket.on('error', () => socket.terminate());
      socket.send(JSON.stringify({ ready: legacy ? 'draftpins-local-v1' : protocol }));
      extension = requests(socket, requestTimeout);
      for (const wake of waiting) wake();
      socket.once('close', () => { extension = null; });
    });
  });
  relay.on('upgrade', (req, stream, head) => {
    if (req.url !== relayPath || req.headers.origin !== undefined) return stream.destroy();
    clients.handleUpgrade(req, stream, head, socket => {
      socket.on('error', () => socket.terminate());
      socket.send(JSON.stringify({ ready: protocol }));
      forward(socket, call);
    });
  });
  return {
    call,
    close() {
      relay.close();
      relay.closeAllConnections();
      server.close();
      server.closeAllConnections();
      extension = null;
      for (const wake of waiting) wake();
      for (const endpoint of [browser, clients]) {
        for (const socket of endpoint.clients) socket.terminate();
        endpoint.close();
      }
    }
  };
}

function join(port) {
  const path = relayAddress(port);
  return new Promise(resolve => {
    const socket = new WebSocket('ws://localhost' + relayPath, {
      createConnection: () => connectPipe(path),
      maxPayload: maxReply, perMessageDeflate: false, handshakeTimeout: 1500
    });
    const expiry = setTimeout(() => socket.terminate(), 2500);
    socket.on('error', () => socket.terminate());
    function failed() {
      clearTimeout(expiry);
      resolve(null);
    }
    socket.once('close', failed);
    socket.once('message', raw => {
      if (packet(socket, raw)?.ready !== protocol) return socket.terminate();
      clearTimeout(expiry);
      socket.off('close', failed);
      const call = requests(socket, connectTimeout + requestTimeout + 2000);
      resolve({ socket, call, close: () => socket.terminate() });
    });
  });
}

export async function openBridge(endpoints = ports) {
  let current, connecting, closed = false;

  async function acquire() {
    // Discover before binding: an older installation may have released the
    // primary port while a shared bridge is still running on the second one.
    for (const port of endpoints) {
      if (closed) throw new Error(disconnected);
      const relay = await join(port);
      if (relay) return relay;
    }
    for (const port of endpoints) {
      if (closed) throw new Error(disconnected);
      try {
        return await listen(port);
      } catch (error) {
        if (error.code !== 'EADDRINUSE') throw error;
      }
      // Another client may still be opening its pipe after winning the port.
      await delay(100);
      const relay = await join(port);
      if (relay) return relay;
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
