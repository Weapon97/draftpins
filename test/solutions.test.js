import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readThreads, updateSolutions } from '../extension/solutions.js';

test('旧版结论只转换一次，重新打开保留原方案和版本', () => {
  const stamp = { version: 1, at: '2026-12-11T10:00:00.000Z' };
  const page = { threads: [
    { resolution: { ...stamp, body: '按入账时间判断' } },
    { resolution: { ...stamp, body: '' } }
  ] };
  const [thread, empty] = readThreads(page);
  readThreads(page);
  assert.deepEqual(empty.solutions, []);
  assert.deepEqual(empty.resolution, stamp);
  updateSolutions(thread, { action: 'reopen', revision: 0, version: 2 });
  assert.equal(thread.resolution, undefined);
  assert.deepEqual(thread.solutions, [{ ...stamp, id: stamp.at, body: '按入账时间判断' }]);
  assert.equal(thread.resolutionHistory[0].reopened.version, 2);
  assert.deepEqual(thread.resolutionHistory[0].solutionIds, [stamp.at]);
});

test('采纳保留回复快照，不重复采纳或用旧状态撤销', () => {
  const reply = { at: '2026-12-11T11:00:00.000Z', revision: 0 };
  const thread = { records: [{ at: reply.at, version: 1, body: '已入账不能退款', kind: 'reply' }] };
  const add = { action: 'add', reply, revision: 0, version: 2 };
  updateSolutions(thread, add);
  assert.throws(() => updateSolutions(thread, { ...add, revision: 1 }), /已经采纳/);
  thread.records.length = 0;
  const [solution] = thread.solutions;
  assert.equal(solution.body, '已入账不能退款');
  assert.equal(solution.reply.version, 1);
  assert.equal(solution.version, 2);
  const withdraw = { action: 'withdraw', solutionId: solution.id, version: 3 };
  assert.throws(() => updateSolutions(thread, { ...withdraw, revision: 0 }), /其他标签页/);
  updateSolutions(thread, { ...withdraw, revision: 1 });
  assert.deepEqual(thread.solutions, []);
  assert.equal(thread.resolution, undefined);
  assert.equal(thread.resolutionHistory[0].body, solution.body);
  assert.equal(thread.resolutionHistory[0].withdrawn.version, 3);
});
