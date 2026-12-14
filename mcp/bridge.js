import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';

const address = '127.0.0.1';
// The extension also knows the second endpoint for coexistence with pre-sharing clients.
const ports = [39127, 39128];
const relayPath = '/draftpins/relay';
const maxReply = 4 * 1024 * 1024;
const disconnected = '连接已断开，请先查询数据，确认上次操作是否已保存。';
const wrongKey = '无法验证 DraftPins 共享连接，请确认各客户端使用同一份最新授权密钥。';

function matches(proof, received) {
  return typeof received === 'string' && /^[a-f0-9]{64}$/.test(received) &&
    timingSafeEqual(proof, Buffer.from(received, 'hex'));
}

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

async function listen(port, proof, takeover) {
  const server = createServer((_req, res) => res.writeHead(426).end());
  server.listen(port, address);
  await once(server, 'listening');

  const browser = new WebSocketServer({ noServer: true, maxPayload: maxReply });
  // A write can carry nine 5 MiB images encoded as data URLs.
  const clients = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 * 1024 });
  let extension;
  const ready = Promise.withResolvers();
  const deadline = takeover ? setTimeout(ready.resolve, 3000).unref() : null;
  async function call(name, args) {
    // During election the new listener can be ready before the browser reconnects.
    if (takeover && !extension) await ready.promise;
    if (!extension) throw new Error('DraftPins 未连接。请打开浏览器，在插件的「Agent 协作」检查授权与连接密钥，点「重新连接」。');
    return extension(name, args);
  }

  server.on('upgrade', (req, stream, head) => {
    const relay = req.url === relayPath && req.headers.origin === undefined;
    const plugin = req.url === '/draftpins' && /^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.origin);
    if (req.headers.host !== address + ':' + port || !(relay || plugin)) return stream.destroy();
    const endpoint = relay ? clients : browser;
    endpoint.handleUpgrade(req, stream, head, socket => {
      socket.on('error', () => socket.terminate());
      const challenge = randomUUID();
      const expiry = setTimeout(() => socket.terminate(), 5000);
      socket.once('close', () => clearTimeout(expiry));
      socket.once('message', raw => {
        const message = packet(socket, raw);
        if (typeof message?.nonce !== 'string' || !/^[0-9a-f-]{36}$/.test(message.nonce)) return socket.terminate();
        const pair = challenge + ':' + message.nonce;
        // A proof for a local relay must never authenticate a browser, or vice versa.
        const role = relay ? 'relay-client' : 'extension';
        if (!matches(proof(role + ':' + pair), message.proof) || (plugin && extension)) return socket.terminate();
        clearTimeout(expiry);
        socket.send(JSON.stringify({ proof: proof((relay ? 'relay-host:' : 'server:') + pair).toString('hex'), shared: true }));
        if (relay) return forward(socket, call);
        extension = requests(socket, 12000);
        clearTimeout(deadline);
        ready.resolve();
        socket.once('close', () => { extension = null; });
      });
      socket.send(JSON.stringify({ challenge }));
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

// An old bridge rejects the relay path at upgrade time. A peer that accepts it
// must prove the same key before we send any tool name, arguments or images.
function join(port, proof) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket('ws://' + address + ':' + port + relayPath, {
      maxPayload: maxReply, perMessageDeflate: false, handshakeTimeout: 1500
    });
    const expiry = setTimeout(() => socket.terminate(), 2500);
    let challenged = false, available = false;
    socket.on('error', error => {
      available = error.code === 'ECONNREFUSED';
      socket.terminate();
    });
    function failed() {
      clearTimeout(expiry);
      if (challenged) reject(new Error(wrongKey));
      else resolve({ available });
    }
    socket.once('close', failed);
    socket.once('message', raw => {
      const { challenge } = packet(socket, raw) ?? {};
      if (typeof challenge !== 'string' || !/^[0-9a-f-]{36}$/.test(challenge)) return socket.terminate();
      challenged = true;
      const nonce = randomUUID();
      const pair = challenge + ':' + nonce;
      socket.once('message', raw => {
        if (!matches(proof('relay-host:' + pair), packet(socket, raw)?.proof)) return socket.terminate();
        clearTimeout(expiry);
        socket.off('close', failed);
        resolve({ socket, call: requests(socket, 16000), close: () => socket.terminate() });
      });
      socket.send(JSON.stringify({ nonce, proof: proof('relay-client:' + pair).toString('hex') }));
    });
  });
}

export async function openBridge(key, endpoints = ports) {
  if (!/^[a-f0-9]{64}$/.test(key ?? '')) throw new Error('请在 DraftPins → Agent 协作中复制配置，设置 DRAFTPINS_KEY。');
  const proof = value => createHmac('sha256', key).update(value).digest();
  let current, connecting, closed = false;

  async function acquire(takeover) {
    // Discover before binding: an older installation may have released the
    // primary port while a shared bridge is still running on the second one.
    const available = [];
    for (const port of endpoints) {
      if (closed) throw new Error(disconnected);
      const relay = await join(port, proof);
      if (relay.call) return relay;
      if (relay.available) available.push(port);
    }
    for (const port of available) {
      if (closed) throw new Error(disconnected);
      try {
        return await listen(port, proof, takeover);
      } catch (error) {
        if (error.code !== 'EADDRINUSE') throw error;
      }
      // Another client won the race between discovery and listen().
      const relay = await join(port, proof);
      if (relay.call) return relay;
    }
    throw new Error('DraftPins 本机端口 ' + endpoints.join('、') + ' 均被不支持共享的服务占用，请检查占用进程。');
  }

  function connect(takeover) {
    connecting ??= acquire(takeover).then(bridge => {
      if (closed) {
        bridge.close();
        throw new Error(disconnected);
      }
      current = bridge;
      bridge.socket?.once('close', () => {
        if (closed) return;
        current = null;
        // The OS gives one survivor the listener. The others join that survivor.
        void connect(true).catch(error => console.error(error.message));
      });
      return bridge;
    }).finally(() => { connecting = null; });
    return connecting;
  }

  await connect(false);
  return {
    async call(name, args) {
      if (closed) throw new Error(disconnected);
      const bridge = current ?? await connect(true);
      return bridge.call(name, args);
    },
    close() {
      closed = true;
      current?.close();
    }
  };
}
