import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { endianness, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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

test('Side Chat 工作目录：只恢复系统选择器授权的原目录，卸载清除授权', options, async t => {
  const fixture = await setup(t);
  const { host, projects, install, simulatePicker } = fixture;
  install(extension, []);
  await simulatePicker(projects[0]);
  const first = launch(t, fixture);
  await first.next('ready');
  first.send({ type: 'pick-project', id: 'add', project: -1 });
  const { grant } = await first.next('project-picked');
  assert.ok(grant);
  first.child.stdin.end();
  await first.exit;
  const other = launch(t, fixture);
  assert.deepEqual((await other.next('ready')).projects, []);
  async function restore(grant) {
    other.send({ type: 'restore-project', id: 'restore', project: -1, grant });
    return other.next('project-restored');
  }
  assert.ok((await restore(projects[1])).error);
  assert.ok((await restore(crypto.randomUUID())).error);
  await rename(projects[0], projects[0] + '-old');
  await mkdir(projects[0]);
  assert.ok((await restore(grant)).error, '同名替代目录不能沿用旧授权');
  other.child.stdin.end();
  await other.exit;
  install(extension, ['--remove']);
  await assert.rejects(readFile(join(dirname(host.path), '.project-' + grant)), { code: 'ENOENT' });
});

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

test('Side Chat 权限：核对实际沙箱，只允许当次操作和本轮额外权限', options, async t => {
  const fixture = await setup(t);
  const { child, exit, send, next } = launch(t, fixture);
  assert.equal((await next('ready')).supportsPermissions, true);
  const ask = (permission, text) => send({ id: 'one', type: 'ask', permission, text });
  ask('unknown', '不应发送');
  assert.match((await next('done')).error, /权限/);
  assert.deepEqual(await fixture.calls(), []);
  for (const text of ['修改文件', '执行命令', '额外权限']) {
    ask('read-only', text);
    const denial = await next('notice');
    assert.equal(denial.denied, true);
    assert.match(denial.text, /只读模式已拒绝.*请求批准/);
    assert.ok(denial.text.includes(({ '修改文件': '修改文件', '执行命令': '运行 npm', '额外权限': '网络权限' })[text]));
    assert.equal((await next('text')).text, '操作已拒绝。');
    await next('done');
  }

  ask('ask', '修改文件');
  const patch = await next('approval');
  assert.equal(patch.kind, 'file');
  assert.match(patch.details, /demo\.txt\n-old\n\+new/);
  send({ id: 'one', type: 'decide', requestId: patch.requestId, allow: false });
  await next('done');
  ask('ask', '额外权限');
  const grant = await next('approval');
  assert.equal(grant.kind, 'permissions');
  assert.match(grant.details, /"network"/);
  send({ id: 'one', type: 'decide', requestId: patch.requestId, allow: false },
    { id: 'one', type: 'decide', requestId: grant.requestId, allow: true });
  assert.equal((await next('text')).text, '操作已批准。');
  await next('done');

  ask('auto', '拒绝写批注');
  assert.match((await next('notice')).text, /Codex 未批准.*create_text_comment.*未获得写入授权/s);
  await next('done');
  ask('full', '写批注');
  const mcp = await next('approval');
  assert.equal(mcp.kind, 'mcp');
  send({ id: 'one', type: 'decide', requestId: mcp.requestId, allow: false });
  await next('done');
  ask('read-only', '执行命令');
  assert.equal((await next('text')).text, '操作已拒绝。');
  await next('done');
  child.stdin.end();
  await exit;
  const calls = await fixture.calls();
  assert.deepEqual(calls.filter(c => c.result?.permissions).map(c => c.result), [
    { permissions: {}, scope: 'turn' }, { permissions: { network: { enabled: true } }, scope: 'turn' }
  ]);
  assert.deepEqual(calls.filter(c => c.method === 'thread/settings/update').map(c => [
    c.params.sandboxPolicy.type, c.params.approvalPolicy, c.params.approvalsReviewer
  ]), [
    ['workspaceWrite', 'on-request', 'user'], ['workspaceWrite', 'on-request', 'auto_review'],
    ['dangerFullAccess', 'on-request', 'user'], ['readOnly', 'on-request', 'user']
  ]);
  assert.equal(new Set(calls.filter(c => c.method === 'turn/start').map(c => c.params.threadId)).size, 1);
});

test('Side Chat 权限：Codex 未确认降权时不发送下一轮问题', options, async t => {
  const fixture = await setup(t);
  const { send, next } = launch(t, fixture);
  const ask = permission => send({ id: 'one', project: 1, type: 'ask', permission, text: '你好' });
  ask('full');
  assert.equal((await next('done')).status, 'completed');
  ask('read-only');
  assert.match((await next('done')).error, /未确认权限切换/);
  assert.match((await next('lost')).error, /断开/);
  assert.equal((await fixture.calls(1)).filter(c => c.method === 'turn/start').length, 1);
});

test('Side Chat 图片：本机程序拒绝路径、远程链接和伪造格式，仍可继续提问', options, async t => {
  const fixture = await setup(t);
  const { send, next } = launch(t, fixture);
  assert.equal((await next('ready')).supportsImages, true);
  for (const image of ['file:///tmp/image.png', 'https://example.org/picture.jpg', 'data:image/png;base64,YmFk']) {
    send({ id: 'chat', type: 'ask', text: '看图', images: [image] });
    assert.match((await next('done')).error, /图片格式/);
  }
  send({ id: 'chat', type: 'ask', text: '普通问题' });
  assert.equal((await next('done')).status, 'completed');
  assert.equal((await fixture.calls()).filter(call => call.method === 'turn/start').length, 1);
});

test('Side Chat 思考级别：按项目和模型校验，追问时恢复线程原有级别', options, async t => {
  const fixture = await setup(t);
  const { send, next } = launch(t, fixture);
  const ask = (model, effort) => {
    send({ type: 'ask', id: 'chat', text: '分析规则', model, effort });
    return next('done');
  };
  assert.match((await ask(undefined, 'low')).error, /思考级别/);
  send({ type: 'models', id: 'picker' });
  const { models } = await next('models');
  assert.deepEqual(models.find(m => m.isDefault), {
    model: 'other/large', displayName: 'Large · Other CLI', isDefault: true, efforts: ['low', 'high'], defaultEffort: 'high'
  });
  assert.match((await ask('other/large', 'xhigh')).error, /思考级别/);
  assert.match((await ask(undefined, 'ultra')).error, /思考级别/);
  assert.ok(!(await fixture.calls()).some(call => call.method === 'thread/start'));
  for (const [model, effort] of [[undefined, 'low'], [], ['fast', 'xhigh'], ['fast'], ['other/large'], []]) {
    assert.equal((await ask(model, effort)).status, 'completed');
  }
  const turns = (await fixture.calls()).filter(call => call.method === 'turn/start').map(call => call.params);
  assert.deepEqual(turns.map(t => t.effort), ['low', 'high', 'xhigh', 'medium', 'high', 'high']);
  assert.equal(new Set(turns.map(t => t.threadId)).size, 1);
});

test('Side Chat Grok 单独安装：ACP 多轮、权限隔离、取消和会话清理', options, async t => {
  const fixture = await setup(t);
  await fixture.addGrok({ only: true });
  fixture.install(extension);
  const { next, send, child, exit } = launch(t, fixture);
  assert.deepEqual((await next('ready')).providers.map(p => p.id), ['grok']);
  const base = { provider: 'grok', id: 'a' };
  const ask = (text, permission = 'ask', id = 'a') => send({ ...base, type: 'ask', text, permission, id });
  send({ ...base, type: 'models' });
  const list = await next('models');
  assert.equal(list.configuredModel, 'grok');
  assert.equal(list.configuredEffort, 'high');
  ask('不能使用完全访问', 'full');
  assert.match((await next('done')).error, /权限/);
  ask('执行');
  const approval = await next('approval');
  assert.match(approval.details, /npm test/);
  send({ ...base, type: 'decide', requestId: approval.requestId, allow: true });
  assert.equal((await next('text')).text, 'Grok：');
  assert.equal((await next('text')).text, '已允许');
  assert.equal((await next('done')).status, 'completed');
  ask('不应切换权限', 'auto');
  assert.match((await next('done')).error, /新建对话/);
  ask('等待');
  send({ ...base, type: 'stop' });
  assert.equal((await next('done')).status, 'interrupted');
  ask('执行', 'read-only', 'b');
  assert.equal((await next('text')).text, 'Grok：');
  assert.equal((await next('text')).text, '未允许');
  await next('done');
  ask('新问题', 'auto', 'c');
  assert.equal((await next('done')).status, 'completed');
  child.stdin.end();
  await exit;
  const calls = await fixture.grokCalls();
  const sessions = calls.filter(c => c.method === 'session/new');
  assert.deepEqual(sessions.map(c => c.args[1]), ['workspace', 'read-only', 'workspace']);
  assert.deepEqual(sessions.map(c => c.params._meta.autoMode), [false, false, true]);
  assert.ok(sessions.every(c => c.params._meta.yoloMode === false && c.args.includes('--no-memory')));
  assert.deepEqual(calls.filter(c => c.method === 'delete').map(c => c.sessionId).sort(),
    sessions.map(c => c.sessionId).sort());
  assert.equal(calls.filter(c => c.method === 'session/prompt').length, 4);
  assert.ok(calls.some(c => c.method === 'session/cancel'));
});
