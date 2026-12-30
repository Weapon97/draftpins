#!/usr/bin/env node
// Local app-server stand-in. Only used in a disposable project and browser profile.
const { appendFileSync } = require('node:fs');
const { createInterface } = require('node:readline');
const { basename } = require('node:path');
if (process.argv.slice(2).join(' ') !== 'app-server --stdio') process.exit(1);

const calls = data => appendFileSync('calls.jsonl', JSON.stringify(data) + '\n');
const send = data => console.log(JSON.stringify(data));
const pending = new Map();
const settings = new Map();
const configuredModel = basename(process.cwd()) === 'billing' ? 'configured' : 'other/large';
const efforts = (...values) => values.map(reasoningEffort => ({ reasoningEffort }));
let serial = 0, delayed;
function finish(threadId, turnId, text) {
  const item = { type: 'agentMessage', id: turnId, text };
  send({ method: 'item/completed', params: { threadId, turnId, item } });
  send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed' } } });
}

const lines = createInterface({ input: process.stdin });
lines.on('close', () => calls({ method: 'exit' }));
lines.on('line', line => {
  const message = JSON.parse(line);
  calls(message);
  const { id, method, params, result } = message;
  const reply = result => send({ id, result });
  if (pending.has(id)) {
    const { threadId, turnId } = pending.get(id);
    pending.delete(id);
    if (result.contentItems) return finish(threadId, turnId, result.contentItems[0].text);
    const approved = result.decision === 'accept' || Object.keys(result.permissions ?? {}).length;
    finish(threadId, turnId, result.action ? (result.action === 'accept' ? '已创建批注。' : '没有写入。') :
      (approved ? '操作已批准。' : '操作已拒绝。'));
  } else if (method === 'config/read') {
    reply({ config: { model: configuredModel, model_reasoning_effort: 'high', mcp_servers: { draftpins: {
      default_tools_approval_mode: 'approve', tools: { create_text_comment: { approval_mode: 'approve' } }
    } } } });
  } else if (method === 'model/list') {
    if (basename(process.cwd()) === 'persistent') return send({ id, error: { message: 'offline' } });
    reply(params.cursor === 'next' ? {
      data: [{
        model: 'other/large', displayName: 'Large · Other CLI', defaultReasoningEffort: 'low',
        supportedReasoningEfforts: efforts('low', 'high')
      }], nextCursor: null
    } : {
      data: [{
        model: 'fast', displayName: 'Fast', inputModalities: ['text'], isDefault: true, defaultReasoningEffort: 'medium',
        supportedReasoningEfforts: efforts('low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent')
      }, { model: 'internal', hidden: true }],
      nextCursor: 'next'
    });
  } else if (method === 'thread/start') {
    const threadId = 'thread-' + ++serial;
    const sandbox = {
      'read-only': { type: 'readOnly', networkAccess: false },
      'workspace-write': {
        type: 'workspaceWrite', writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: true, excludeSlashTmp: true
      },
      'danger-full-access': { type: 'dangerFullAccess' }
    }[params.sandbox];
    settings.set(threadId, { approvalsReviewer: params.approvalsReviewer });
    reply({
      cwd: params.cwd,
      // The thread can resolve a different level from config/read.
      model: configuredModel, reasoningEffort: configuredModel === 'configured' ? 'medium' : 'high',
      thread: { id: threadId, ephemeral: params.ephemeral && basename(process.cwd()) !== 'persistent' },
      sandbox,
      approvalPolicy: params.approvalPolicy, approvalsReviewer: params.approvalsReviewer
    });
  } else if (method === 'thread/settings/update') {
    const { threadId, ...threadSettings } = params;
    threadSettings.cwd = process.cwd();
    if (basename(process.cwd()) === 'billing') threadSettings.sandboxPolicy = { type: 'dangerFullAccess' };
    settings.set(threadId, threadSettings);
    const notify = () => send({ method: 'thread/settings/updated', params: { threadId, threadSettings } });
    if (params.approvalsReviewer === 'user') notify();
    reply({});
    if (params.approvalsReviewer !== 'user') setImmediate(notify);
  } else if (method === 'turn/start') {
    const { threadId, input } = params;
    const turnId = 'turn-' + ++serial;
    const text = (input[0].text ?? '').replace(/^本轮网页范围：.*\n\n/, '');
    const turn = { id: turnId, status: 'inProgress' };
    if (text === '延迟启动') {
      // Hold the start response until the next chat sends a turn.
      delayed = () => reply({ turn });
      return send({ id: 'command', method: 'item/commandExecution/requestApproval', params: { threadId, turnId } });
    }
    delayed?.();
    delayed = null;
    reply({ turn });
    send({ method: 'turn/started', params: { threadId, turn } });
    const itemId = 'item-' + serial;
    if (text.startsWith('读取当前页面')) {
      const id = 'page-' + serial;
      pending.set(id, { threadId, turnId });
      return send({ id, method: 'item/tool/call', params: {
        threadId, turnId, callId: id, tool: 'read_current_page', arguments: JSON.parse(text.slice(6) || '{}')
      } });
    }
    if (text === '展示迁移流程') {
      const flow = ['订单系统 V1（旧系统）', 'DTS（采集数据库变更）', 'CKafka（暂存、传递数据）',
        '迁移服务（清洗、转换数据）', '订单系统 V2（新系统）'].join('\n    ↓\n');
      const partial = '数据迁移流程：\n\n```text\n' + flow;
      send({ method: 'item/agentMessage/delta', params: { threadId, turnId, itemId: turnId, delta: partial } });
      return finish(threadId, turnId, partial + '\n```\n\n**核对**新旧系统的数据。');
    }
    function requestApproval(kind, data) {
      const id = 'request-' + serial;
      pending.set(id, { threadId, turnId });
      send({ id, method: 'item/' + kind + '/requestApproval', params: { threadId, turnId, itemId, ...data } });
    }
    if (text === '执行命令') return requestApproval('commandExecution', {
      command: 'npm run check', cwd: process.cwd(), reason: '检查项目', availableDecisions: ['accept', 'decline']
    });
    if (text === '额外权限') return requestApproval('permissions', {
      cwd: process.cwd(), permissions: { network: { enabled: true }, fileSystem: null }
    });
    if (text === '修改文件') {
      const changes = [{ path: '/example/demo.txt', kind: { type: 'update' }, diff: '-old\n+new' }];
      send({ method: 'item/started', params: { threadId, turnId, item: { type: 'fileChange', id: itemId, changes } } });
      return requestApproval('fileChange', {});
    }
    if (text.includes('写批注')) {
      if (settings.get(threadId).approvalsReviewer === 'auto_review') {
        const action = { type: 'mcpToolCall', server: 'draftpins', toolName: 'create_text_comment' };
        const approved = !text.includes('拒绝');
        send({ method: 'item/autoApprovalReview/started', params: { threadId, turnId, action } });
        send({ method: 'item/autoApprovalReview/completed', params: {
          threadId, turnId, action, review: approved ? { status: 'approved' } : { status: 'denied', rationale: '未获得写入授权。' }
        } });
        return finish(threadId, turnId, approved ? '已创建批注。' : '没有写入。');
      }
      const request = 'request-' + serial;
      pending.set(request, { threadId, turnId });
      send({ id: request, method: 'mcpServer/elicitation/request', params: {
        threadId, turnId, serverName: 'draftpins', mode: 'form', requestedSchema: { type: 'object', properties: {} },
        _meta: { codex_approval_kind: 'mcp_tool_call', tool_name: 'create_text_comment', tool_params: { body: '请确认结算的时间点' } }
      } });
      return;
    }
    send({ method: 'item/agentMessage/delta', params: { threadId, turnId, itemId: turnId, delta: '正在查证…' } });
    if (text !== '等一下') finish(threadId, turnId,
      '**不一定冲突。** 关键在于如何判断订单已结算。\n\n- 财务入账前，可以发起退款。\n- 财务入账后，应禁用退款按钮。\n\n建议确认：提交退款时如果刚好入账，以哪个时间点为准？');
  } else if (method === 'turn/interrupt') {
    reply({});
    send({ method: 'turn/completed', params: { threadId: params.threadId, turn: { id: params.turnId, status: 'interrupted' } } });
  } else if (method && id !== undefined) reply({});
});
