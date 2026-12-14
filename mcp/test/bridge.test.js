import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createHmac } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { openBridge } from '../bridge.js';

const address = '127.0.0.1';
const origin = 'chrome-extension://' + 'a'.repeat(32);

async function next(socket) {
  const [raw] = await once(socket, 'message');
  return JSON.parse(raw);
}

// Speak the original extension protocol so replies and disconnects can be
// delivered in a controlled order, independently of Chrome's worker queue.
async function browser(port, key) {
  const socket = new WebSocket('ws://' + address + ':' + port + '/draftpins', { origin });
  const { challenge } = await next(socket);
  const nonce = randomUUID();
  const proof = role => createHmac('sha256', key).update(role + ':' + challenge + ':' + nonce).digest('hex');
  socket.send(JSON.stringify({ nonce, proof: proof('extension') }));
  assert.equal((await next(socket)).proof, proof('server'));
  return socket;
}

test('共享桥接隔离请求，允许大图，断线后不重发写入', { timeout: 10000 }, async t => {
  const reservation = createServer();
  reservation.listen(0, address);
  await once(reservation, 'listening');
  const { port } = reservation.address();
  await new Promise(resolve => reservation.close(resolve));
  const key = randomBytes(32).toString('hex');
  const owner = await openBridge(key, [port]);
  t.after(() => owner.close());
  const relay = await openBridge(key, [port]);
  t.after(() => relay.close());

  const fromPage = new WebSocket('ws://' + address + ':' + port + '/draftpins/relay', { origin: 'https://example.org' });
  await assert.rejects(once(fromPage, 'open'));
  const socket = await browser(port, key);
  const received = [];
  const pair = Promise.withResolvers();
  socket.on('message', raw => {
    received.push(JSON.parse(raw));
    if (received.length === 2) pair.resolve();
  });
  const direct = owner.call('list_pages', {});
  const forwarded = relay.call('list_projects', {});
  await pair.promise;
  assert.notEqual(received[0].id, received[1].id);
  for (const { id, name } of received.reverse()) socket.send(JSON.stringify({ id, result: name }));
  assert.deepEqual(await Promise.all([direct, forwarded]), ['list_pages', 'list_projects']);

  const large = 'x'.repeat(5 * 1024 * 1024);
  const writing = relay.call('reply_comment', { images: [large] });
  const rejected = assert.rejects(writing, /连接已断开/);
  assert.equal((await next(socket)).args.images[0].length, large.length);
  socket.terminate();
  await rejected;

  const restored = await browser(port, key);
  const reading = relay.call('list_comments', {});
  const message = await next(restored);
  assert.equal(message.name, 'list_comments');
  restored.send(JSON.stringify({ id: message.id, result: [] }));
  assert.deepEqual(await reading, []);
});
