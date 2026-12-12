import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';

const address = '127.0.0.1';
const port = 39127;

export async function openBridge(key) {
  if (!/^[a-f0-9]{64}$/.test(key ?? '')) throw new Error('请在 DraftPins → Agent 协作中复制配置，设置 DRAFTPINS_KEY。');
  const proof = value => createHmac('sha256', key).update(value).digest();
  const server = new WebSocketServer({
    host: address, port, path: '/draftpins', maxPayload: 4 * 1024 * 1024,
    verifyClient: ({ origin, req }) => /^chrome-extension:\/\/[a-p]{32}$/.test(origin) &&
      req.headers.host === address + ':' + port
  });
  let peer;
  const pending = new Map();
  server.on('connection', socket => {
    const challenge = randomUUID();
    const expiry = setTimeout(() => socket.terminate(), 5000);
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      clearTimeout(expiry);
      if (peer !== socket) return;
      peer = null;
      for (const request of pending.values()) request.reject(new Error('插件已断开。请先查询批注，确认上次操作是否已保存。'));
      pending.clear();
    });
    socket.send(JSON.stringify({ challenge }));
    socket.on('message', raw => {
      let message;
      try { message = JSON.parse(raw); } catch { return socket.terminate(); }
      if (peer !== socket) {
        if (peer || typeof message?.nonce !== 'string' || !/^[0-9a-f-]{36}$/.test(message.nonce) ||
            !/^[0-9a-f]{64}$/.test(message.proof)) return socket.terminate();
        const pair = challenge + ':' + message.nonce;
        if (!timingSafeEqual(proof('extension:' + pair), Buffer.from(message.proof, 'hex'))) return socket.terminate();
        clearTimeout(expiry);
        peer = socket;
        socket.send(JSON.stringify({ proof: proof('server:' + pair).toString('hex') }));
        return;
      }
      const request = pending.get(message?.id);
      if (!request) return;
      pending.delete(message.id);
      if (message.error) request.reject(new Error(message.error));
      else request.resolve(message.result);
    });
  });
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  return {
    async call(name, args) {
      if (peer?.readyState !== WebSocket.OPEN) throw new Error('DraftPins 未连接。请打开浏览器，在插件的「Agent 协作」检查授权与连接密钥，点「重新连接」。');
      const id = randomUUID();
      let timer;
      try {
        return await new Promise((resolve, reject) => {
          pending.set(id, { resolve, reject });
          timer = setTimeout(() => reject(new Error('插件响应超时，请查询批注后再决定是否重试。')), 12000);
          peer.send(JSON.stringify({ id, name, args }));
        });
      } finally {
        clearTimeout(timer);
        pending.delete(id);
      }
    },
    close() {
      for (const socket of server.clients) socket.terminate();
      server.close();
    }
  };
}
