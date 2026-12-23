import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { endianness, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { chatFixture, nativeSupported } from './fixtures/chat.js';

const extension = 'a'.repeat(32);
const origin = `chrome-extension://${extension}/`;
const options = { skip: !nativeSupported, timeout: 10000 };

async function setup(t) {
  const temp = await mkdtemp(join(tmpdir(), 'draftpins-native-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const fixture = await chatFixture(temp);
  fixture.install(extension);
  const manifest = join(fixture.profile, 'NativeMessagingHosts', 'com.draftpins.chat.json');
  const host = JSON.parse(await readFile(manifest, 'utf8'));
  return { ...fixture, host, manifest };
}

test('Side Chat 安装：只允许指定扩展，不能从其他 ID 移除注册', options, async t => {
  const { install, host, manifest } = await setup(t);
  assert.deepEqual(host.allowed_origins, [origin]);
  assert.throws(() => execFileSync(host.path, ['chrome-extension://' + 'b'.repeat(32) + '/']),
    error => error.status === 1 && !error.stdout.length);
  assert.throws(() => install('b'.repeat(32), ['--remove']), /另一个扩展/);
  install(extension, ['--remove']);
  await assert.rejects(readFile(manifest), { code: 'ENOENT' });
});

function frame(message) {
  const body = Buffer.from(JSON.stringify({ project: 0, ...message }));
  return Buffer.concat([Buffer.from(Uint32Array.of(body.length).buffer), body]);
}

async function* events(stream) {
  let data = Buffer.alloc(0);
  for await (const part of stream) {
    data = Buffer.concat([data, part]);
    while (data.length >= 4) {
      const size = endianness() === 'LE' ? data.readUInt32LE() : data.readUInt32BE();
      if (data.length < size + 4) break;
      yield JSON.parse(data.subarray(4, 4 + size));
      data = data.subarray(4 + size);
    }
  }
  assert.equal(data.length, 0);
}

test('Side Chat 协议：拒绝持久会话和越权请求，结束启动中的对话不打断另一个', options, async t => {
  const { host, calls } = await setup(t);
  const child = spawn(host.path, [origin]);
  const exit = once(child, 'close');
  t.after(() => { if (child.exitCode === null) child.kill(); });
  const output = events(child.stdout);
  const send = (...messages) => child.stdin.write(Buffer.concat(messages.map(frame)));
  async function next(type) {
    while (true) {
      const { value, done } = await output.next();
      assert.ok(!done, '未收到 ' + type);
      if (value.type === type) return value;
    }
  }
  const first = frame({ type: 'ask', project: 2, id: 'persistent', text: '不应发送的问题' });
  child.stdin.write(first.subarray(0, 2));
  assert.equal((await next('ready')).projects.length, 3);
  child.stdin.write(first.subarray(2));
  assert.match((await next('done')).error, /问题未发送/);
  assert.ok(!(await calls(2)).some(message => message.method === 'turn/start'));

  send({ type: 'ask', id: 'one', text: '写批注' });
  const { requestId } = await next('approval');
  send({ type: 'ask', id: 'two', text: '延迟启动' });
  assert.match((await next('status')).text, /已拒绝/);
  send({ type: 'decide', id: 'two', requestId, allow: true },
    { type: 'close', id: 'two' }, { type: 'decide', id: 'one', requestId, allow: false });
  assert.equal((await next('done')).status, 'completed');
  send({ type: 'ask', id: 'one', text: '再次写批注' });
  const second = await next('approval');
  send({ type: 'decide', id: 'one', requestId, allow: true },
    { type: 'decide', id: 'one', requestId: second.requestId, allow: false });
  assert.equal((await next('done')).status, 'completed');
  child.stdin.end();
  assert.ok((await output.next()).done);
  assert.equal((await exit)[0], 0);
  const log = await calls();
  assert.deepEqual(log.filter(item => item.result?.action).map(item => item.result.action), ['decline', 'decline']);
  assert.equal(log.find(item => item.id === 'command').result.decision, 'decline');
  const late = log.find(item => item.params?.input?.[0].text === '延迟启动').params.threadId;
  assert.deepEqual(log.filter(item => item.params?.threadId === late).map(item => item.method),
    ['turn/start', 'turn/interrupt', 'thread/unsubscribe']);
});
