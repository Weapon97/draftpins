import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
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

function launch(t, { host, scratch }) {
  const child = spawn(host.path, [origin], { env: { ...process.env, TMPDIR: scratch } });
  const exit = once(child, 'close');
  t.after(() => { if (child.exitCode === null && !child.signalCode) child.kill(); });
  const output = events(child.stdout);
  const send = (...messages) => child.stdin.write(Buffer.concat(messages.map(frame)));
  async function next(type) {
    while (true) {
      const { value, done } = await output.next();
      assert.ok(!done, '未收到 ' + type);
      if (value.type === type) return value;
    }
  }
  return { child, exit, output, send, next };
}

test('Side Chat 临时目录：按需分配、标签页隔离、异常退出后只清理自己遗留的目录', options, async t => {
  const fixture = await setup(t);
  const { projects, scratch, workspaces } = fixture;
  async function open() {
    const tab = launch(t, fixture);
    const ready = await tab.next('ready');
    assert.equal(ready.supportsTemporary, true);
    assert.deepEqual(ready.projects, projects);
    return tab;
  }
  async function use(tab) {
    const before = await workspaces();
    tab.send({ type: 'models', project: -1, id: 'picker' });
    assert.equal((await tab.next('models')).models.length, 2);
    const added = (await workspaces()).filter(path => !before.includes(path));
    assert.equal(added.length, 1);
    return added[0];
  }
  const first = await open();
  assert.deepEqual(await workspaces(), []);
  const live = await use(first);
  assert.throws(() => fixture.install(extension, [live]), /临时目录/);
  first.send({ type: 'ask', project: -1, id: 'chat', text: '只解释原文', model: 'fast' });
  assert.equal((await first.next('done')).status, 'completed');
  const log = (await readFile(join(live, 'calls.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  const start = log.find(call => call.method === 'thread/start').params;
  assert.equal(start.cwd, live);
  assert.match(start.developerInstructions, /无项目/);
  assert.equal(log.find(call => call.method === 'turn/start').params.model, 'fast');
  const second = await open();
  const abandoned = await use(second);
  const example = join(projects[0], 'keep.txt');
  await writeFile(example, 'keep');
  await symlink(projects[0], join(abandoned, 'link'));
  const unrelated = join(scratch, 'draftpins-chat-999999-abc123');
  await mkdir(unrelated);
  second.child.kill('SIGKILL');
  await second.exit;
  assert.ok((await workspaces()).includes(abandoned));
  const third = await open();
  assert.deepEqual((await workspaces()).sort(), [live, unrelated].sort());
  assert.equal(await readFile(example, 'utf8'), 'keep');

  const replaced = await use(third);
  await rename(replaced, join(scratch, 'moved'));
  await mkdir(replaced);
  third.child.stdin.end();
  await third.exit;
  first.child.stdin.end();
  await first.exit;
  assert.deepEqual((await workspaces()).sort(), [replaced, unrelated].sort(), '同名替换目录不属于连接程序');
});

test('Side Chat 协议：拒绝持久会话和越权请求，结束启动中的对话不打断另一个', options, async t => {
  const fixture = await setup(t);
  const { calls } = fixture;
  const { child, exit, output, send, next } = launch(t, fixture);
  const first = frame({ type: 'ask', project: 2, id: 'persistent', text: '不应发送的问题' });
  child.stdin.write(first.subarray(0, 2));
  assert.equal((await next('ready')).projects.length, 3);
  child.stdin.write(first.subarray(2));
  assert.match((await next('done')).error, /问题未发送/);
  assert.ok(!(await calls(2)).some(message => message.method === 'turn/start'));

  send({ type: 'models', id: 'picker', project: 2 });
  assert.match((await next('models')).error, /无法读取模型列表/);
  send({ type: 'models', id: 'picker', project: 1 });
  assert.deepEqual((await next('models')).models.map(item => item.model), ['fast', 'other/large']);
  send({ type: 'ask', project: 0, id: 'wrong-project', text: '不应发送', model: 'fast' });
  assert.match((await next('done')).error, /重新选择/);
  assert.deepEqual(await calls(), [], '未在本项目列出的模型不能启动问答');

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
