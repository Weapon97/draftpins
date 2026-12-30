#!/usr/bin/env node
// Disposable ACP agent. Log only inside the fixture installation.
const { appendFileSync, existsSync } = require('node:fs');
const { spawn } = require('node:child_process');
const { join } = require('node:path');
const { createInterface } = require('node:readline');
const args = process.argv.slice(2);
const proxy = ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy'].every(key =>
  process.env[key] === 'http://127.0.0.1:7890') && process.env.NO_PROXY?.includes('127.0.0.1');
const log = data => appendFileSync(join(__dirname, 'grok.jsonl'), JSON.stringify(data) + '\n');
if (args[0] === 'sessions' && args[1] === 'delete') {
  log({ method: 'delete', sessionId: args[2] });
  process.exit(0);
}
if (args.slice(-3).join(' ') !== 'agent --no-leader stdio') process.exit(1);
const sessionId = crypto.randomUUID();
const models = {
  currentModelId: 'grok',
  availableModels: [
    { modelId: 'grok', name: 'Grok 4.7', _meta: { reasoningEfforts: [{ id: 'low' }, { id: 'high', default: true }] } },
    { modelId: 'fast', name: 'Grok Fast', _meta: { reasoningEfforts: [{ id: 'low' }, { id: 'medium', default: true }] } }
  ]
};
let model = 'grok', effort = 'high', prompt, page, pageArgs;
const options = () => [{ id: 'model', currentValue: model }, { id: 'reasoning_effort', currentValue: effort }];
const send = data => console.log(JSON.stringify({ jsonrpc: '2.0', ...data }));
function chunk(text, sessionUpdate = 'agent_message_chunk') {
  send({ method: 'session/update', params: { sessionId, update: { sessionUpdate, content: { type: 'text', text } } } });
}
function finish(text) {
  chunk('Grok：');
  chunk(text);
  send({ id: prompt, result: { stopReason: 'end_turn' } });
}
createInterface({ input: process.stdin }).on('line', line => {
  const message = JSON.parse(line);
  const { id, method, params, result } = message;
  if (message.jsonrpc !== '2.0') process.exit(1);
  log({ ...message, sessionId, args, cwd: process.cwd(), proxy });
  if (method === 'initialize' && !proxy && existsSync(join(__dirname, 'require-proxy'))) return;
  const reply = result => send({ id, result });
  if (method === 'initialize') reply({ protocolVersion: 1, agentCapabilities: { promptCapabilities: { image: true } }, _meta: { modelState: models } });
  else if (method === 'session/new') {
    page = params.mcpServers[0];
    reply({ sessionId, models, configOptions: options(), _meta: { currentWorkingDirectory: process.cwd() } });
  } else if (method === 'session/set_config_option') {
    if (params.configId === 'model') model = params.value;
    else if (params.configId === 'reasoning_effort') effort = params.value;
    reply({ configOptions: options() });
  } else if (method === 'session/prompt') {
    prompt = id;
    const text = (params.prompt[0].text ?? '').replace(/^本轮网页范围：.*\n\n/, '');
    chunk('internal', 'agent_thought_chunk');
    if (text === '等待') return;
    if (text === '查询项目') {
      chunk('我先查一下这个表在项目中的定义和用法。');
      return send({ id: 'restricted', method: 'session/request_permission', params: {
        sessionId, toolCall: { title: 'Execute Python', rawInput: { variant: 'Bash', command: 'python3 lookup.py private-arg' } },
        options: [{ kind: 'allow_once', optionId: 'once' }, { kind: 'reject_once', optionId: 'no' }]
      } });
    }
    if (text.startsWith('读取当前页面')) {
      pageArgs = text.length > 6 ? JSON.parse(text.slice(6)) : { outline: true };
      return send({ id: 'page', method: 'session/request_permission', params: {
        sessionId, toolCall: { title: 'Read', rawInput: { variant: 'MCPTool', tool_name: page.name + '__read_current_page' } },
        options: [{ kind: 'allow_once', optionId: 'once' }]
      } });
    }
    if (text === '执行') return send({ id: 'approval', method: 'session/request_permission', params: {
      sessionId, toolCall: { title: 'Shell', rawInput: { command: 'npm test' } },
      options: [{ kind: 'allow_always', optionId: 'always' }, { kind: 'allow_once', optionId: 'once' },
        { kind: 'reject_once', optionId: 'no' }]
    } });
    finish(model + ' · ' + effort);
  } else if (method === 'session/cancel') send({ id: prompt, result: { stopReason: 'cancelled' } });
  else if (id === 'restricted') {
    if (result.outcome.optionId === 'once') return finish('已允许');
    send({ id: prompt, result: { stopReason: 'cancelled' } });
  } else if (id === 'page') {
    if (result.outcome.optionId !== 'once') return finish('未授权');
    const env = Object.fromEntries(page.env.map(({ name, value }) => [name, value]));
    const child = spawn(page.command, page.args, { env });
    const rpc = (id, method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    createInterface({ input: child.stdout }).on('line', line => {
      const { id, result } = JSON.parse(line);
      if (id === 1) rpc(2, 'tools/list', {});
      if (id === 2) rpc(3, 'tools/call', { name: result.tools[0].name, arguments: pageArgs });
      if (id === 3) {
        child.stdin.end();
        finish(result.content[0].text);
      }
    });
    rpc(1, 'initialize', { protocolVersion: '2025-06-18' });
  } else if (id === 'approval') finish(result.outcome.optionId === 'once' ? '已允许' : '未允许');
});
