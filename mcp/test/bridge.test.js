import assert from 'node:assert/strict';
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

// Control reply order and disconnects independently of Chrome's worker queue.
async function browser(port) {
  const socket = new WebSocket('ws://' + address + ':' + port + '/draftpins/local', { origin });
  assert.equal((await next(socket)).ready, 'draftpins-local-v1');
  return socket;
}

test('共享桥接隔离请求，允许大图，断线后不重发写入', { timeout: 10000 }, async t => {
  const reservation = createServer();
  reservation.listen(0, address);
  await once(reservation, 'listening');
  const { port } = reservation.address();
  await new Promise(resolve => reservation.close(resolve));
  const owner = await openBridge([port]);
  t.after(() => owner.close());
  const relay = await openBridge([port]);
  t.after(() => relay.close());

  const base = 'ws://' + address + ':' + port + '/draftpins/local';
  for (const [url, options] of [
    [base + '/relay', {}],
    [base + '/auto', {}],
    [base + '/auto', { origin: 'https://example.org' }],
    [base + '/relay', { origin: 'https://example.org' }],
    [base + '/relay', { origin }],
    [base, { origin: 'https://example.org' }],
    [base, {}],
    [base + '/relay', { headers: { Host: 'example.org:' + port } }]
  ]) {
    await assert.rejects(once(new WebSocket(url, options), 'open'));
  }
  const socket = await browser(port);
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

  const reading = owner.call('list_comments', {});
  const restored = new WebSocket(base + '/auto', { origin });
  const messages = [];
  const ready = Promise.withResolvers();
  restored.on('message', raw => {
    messages.push(JSON.parse(raw));
    if (messages.length === 2) ready.resolve();
  });
  await ready.promise;
  assert.equal(messages[0].ready, 'draftpins-local-v2');
  const message = messages[1];
  assert.equal(message.name, 'list_comments');
  restored.send(JSON.stringify({ id: message.id, result: [] }));
  assert.deepEqual(await reading, []);
});

test('浏览器未打开时提示打开浏览器，超时后新请求仍能等待连接', { timeout: 12000 }, async t => {
  const reservation = createServer();
  reservation.listen(0, address);
  await once(reservation, 'listening');
  const { port } = reservation.address();
  await new Promise(resolve => reservation.close(resolve));
  const owner = await openBridge([port]);
  t.after(() => owner.close());
  const relay = await openBridge([port]);
  t.after(() => relay.close());
  await assert.rejects(relay.call('reply_comment', {}), /暂时不可用，请打开安装了 DraftPins 的浏览器/);
  const reading = relay.call('list_pages', {});
  const socket = new WebSocket('ws://' + address + ':' + port + '/draftpins/local/auto', { origin });
  const received = [];
  socket.on('message', raw => {
    const message = JSON.parse(raw);
    if (!message.id) return;
    received.push(message.name);
    socket.send(JSON.stringify({ id: message.id, result: [] }));
  });
  assert.deepEqual(await reading, []);
  assert.deepEqual(received, ['list_pages']);
  socket.send('{}');
  assert.deepEqual(await next(socket), { pong: true });
});
