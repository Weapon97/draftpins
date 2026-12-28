import assert from 'node:assert/strict';
import { test } from 'node:test';
import { messageContent, readable } from '../extension/message-images.js';

const { blocks } = globalThis.prototypeNotesMarkdown;

test('围栏代码块保留缩进、空行和字面内容，不把代码当作正文或表格', () => {
  const code = '订单系统 V1（旧系统）\n    ↓\nDTS（采集数据库变更）\n\n# 标题\n- **原样**\nA | B\n-- | --\n`x` <img src=x>';
  const body = ['**流程**', '```text', code, '```', '1. 核对结果'].join('\n').replaceAll('\n', '\r\n');
  assert.deepEqual(blocks(body), [
    { tag: 'p', text: '**流程**' }, { tag: 'pre', text: code }, { tag: 'ol', items: ['核对结果'], start: 1 }
  ]);
  assert.equal(readable({ body, format: 'markdown' }), '流程\n' + code + '\n核对结果');
  assert.equal(readable({ body }), body);
});

test('流式回答未闭合时先显示代码，闭合标记要同类且不短于开头', () => {
  const partial = '  ````js\n  const n = 1;\n    ```\n  ~~~';
  const pre = { tag: 'pre', text: 'const n = 1;\n  ```\n~~~' };
  assert.deepEqual(blocks(partial), [pre]);
  assert.deepEqual(blocks(partial + '\n `````  \n~~~\n> 示例\n~~~\n后文'), [
    pre, { tag: 'pre', text: '> 示例' }, { tag: 'p', text: '后文' }
  ]);
  assert.equal(blocks('```行内```')[0].tag, 'p');
});

test('旧正文逐字保留；仅变更格式不丢原文和附图', async () => {
  const body = '# 余额 **10 元** | 预扣 35 元';
  const plain = { body, imageIds: ['original'] };
  assert.equal(readable(plain), body);
  const formatted = await messageContent({ format: 'markdown' }, plain);
  assert.equal(readable(formatted), '余额 10 元 | 预扣 35 元');
  assert.deepEqual(await messageContent({ format: 'plain' }, formatted), plain);
  await assert.rejects(messageContent({ body, format: 'html' }), /不支持该正文格式/);
});

test('#128 触发条件与停表问题保留在同一段', () => {
  const body = '关闭「超支是否自动停表」后，若可用余额降至 **0 元**，是否仍直接停表并推送停表通知？';
  assert.deepEqual(blocks(body), [{ tag: 'p', text: body }]);
  assert.equal(readable({ body, format: 'markdown' }), body.replaceAll('**', ''));
});

test('#129 时间对比与备选方案不混排，表格内转义的竖线不拆列', () => {
  const body = [
    '> N=0 为当天，M 为指定整点。',
    '设置 | 时间', '--- | ---:', '指定时间 | 10:00', '触发时间 | 11:30',
    '', '**已过当天指定时间**，如何处理？',
    '1. 立即停表。', '2. 顺延至次日 10:00。'
  ].join('\r\n');
  const result = blocks(body);
  assert.deepEqual(result.map(block => block.tag), ['blockquote', 'table', 'p', 'ol']);
  assert.deepEqual(result[1].align, ['left', 'right']);
  assert.deepEqual(result[1].rows.at(-1), ['触发时间', '11:30']);
  assert.equal(result[3].items.length, 2);
  assert.equal(blocks('| A\\|B | C |\n| --- | --- |\n| x | **−25.00 元** |')[0].rows[0][0], 'A|B');
});

test('#130 搜索摘要保留推送时段、次日发送和充值后取消条件', () => {
  const body = [
    '每晚 **22:00** 预扣时，已超出默认推送时段 **08:00–20:00**。',
    '', '- 余额达到预警值或降至 0 元时，不发送还是顺延至次日 **08:00**？',
    '- 若顺延，期间业主已充值且余额恢复至不满足通知条件，是否取消发送？'
  ].join('\n');
  assert.equal(blocks(body)[1].items.length, 2);
  assert.equal(readable({ body, format: 'markdown' }), body.replaceAll('**', '').replaceAll('\n- ', '\n').replace('\n\n', '\n'));
});
