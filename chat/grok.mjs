import { execFile } from 'node:child_process';
import { readdirSync, unlink, writeFileSync } from 'node:fs';
import { commandLabel } from './permissions.mjs';
import { pageDenied, pageTool, readPage } from './page.mjs';
import { pageServer } from './page-server.mjs';
import { cliEnv, instructions, stdioRpc } from './stdio.mjs';

// The browser can opt in, but cannot supply an arbitrary proxy destination.
export const proxyAddress = '127.0.0.1:7890';

function grokEnv(executable, enabled) {
  const env = cliEnv(executable);
  if (!enabled) return env;
  env.HTTP_PROXY = env.http_proxy = env.HTTPS_PROXY = env.https_proxy = 'http://' + proxyAddress;
  env.NO_PROXY = env.no_proxy = [env.NO_PROXY, env.no_proxy, 'localhost,127.0.0.1,::1'].filter(Boolean).join(',');
  return env;
}

// ACP session/close releases a session, but Grok also saves it locally. Only
// accept IDs from session/new, never a target supplied by the browser.
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const receipt = (pid, id) => new URL(`.grok-${pid}-${id}`, import.meta.url);

function forget(executable, pid, sessionId, proxy) {
  execFile(executable, ['sessions', 'delete', sessionId], {
    cwd: import.meta.dirname, env: grokEnv(executable, proxy), timeout: 30000
  }, error => {
    if (error) return console.error('Grok 会话清理失败，下次启动时重试。');
    unlink(receipt(pid, sessionId), () => {});
  });
}

export function cleanGrokSessions(executable) {
  for (const file of readdirSync(import.meta.dirname)) {
    const match = /^\.grok-([1-9]\d*)-(.+)$/.exec(file);
    if (!match || !uuid.test(match[2])) continue;
    const pid = Number(match[1]);
    try { process.kill(pid, 0); }
    catch (error) { if (error.code === 'ESRCH') forget(executable, pid, match[2]); }
  }
}

function catalog({ availableModels, currentModelId }, supportsImages) {
  const models = availableModels.map(({ modelId, name, _meta: meta }) => {
    const levels = meta?.reasoningEfforts ?? [];
    const efforts = levels.map(level => level.id);
    const preferred = meta?.reasoningEffort ?? levels.find(level => level.default)?.id;
    return {
      model: modelId, displayName: name || modelId, isDefault: modelId === currentModelId, supportsImages,
      efforts, defaultEffort: efforts.includes(preferred) ? preferred : undefined
    };
  });
  return { models, configuredModel: currentModelId, configuredEffort: models.find(item => item.isDefault)?.defaultEffort };
}

function toolAction(tool) {
  const raw = tool?.rawInput;
  if (raw?.command) return commandLabel(raw.command);
  if (raw?.variant === 'MCPTool' && raw.tool_name) return '调用 ' + raw.tool_name.slice(0, 100);
  return tool?.title ? '调用工具「' + tool.title.slice(0, 100) + '」' : '调用工具';
}

// A Grok sandbox is process-scoped. Each conversation has its own agent,
// independent of other sessions in the same project, including while stopping.
export function startGrok(executable, cwd, send, onExit, { temporary } = {}) {
  const chats = new Map();
  const processes = new Set();
  let preview;

  function connect(proxy, chat) {
    const profile = !chat || chat.permission === 'read-only' ? 'read-only' : 'workspace';
    const rpc = stdioRpc({
      executable, name: 'Grok Build', jsonrpc: '2.0', cwd: cwd ?? import.meta.dirname, env: grokEnv(executable, proxy),
      args: ['--sandbox', profile, '--no-memory', '--no-subagents', 'agent', '--no-leader', 'stdio'],
      receive: message => receive(chat, rpc, message),
      onExit(reason) {
        processes.delete(rpc);
        chat?.page?.close();
        if (chat && chats.get(chat.id) === chat) {
          chats.delete(chat.id);
          clearTimeout(chat.run?.timer);
          send({ type: 'lost', id: chat.id, error: reason });
        }
        if (!processes.size) onExit();
      },
      afterClose() {
        if (chat?.sessionId) forget(executable, process.pid, chat.sessionId, proxy);
      }
    });
    processes.add(rpc);
    return rpc;
  }

  async function initialize(rpc) {
    const result = await rpc.request('initialize', {
      protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'draftpins', version: '1' }
    });
    if (result.protocolVersion !== 1) throw new Error('请更新 Grok Build CLI。');
    return { models: result._meta?.modelState, supportsImages: result.agentCapabilities?.promptCapabilities?.image === true };
  }

  async function listModels(proxy) {
    const rpc = connect(proxy);
    // Changing the route replaces only the pending preview, not live ACP sessions.
    preview?.close();
    preview = rpc;
    try {
      const { models, supportsImages } = await initialize(rpc);
      return catalog(models, supportsImages);
    } finally {
      if (preview === rpc) preview = null;
      rpc.close();
    }
  }

  async function start(chat) {
    const { rpc, permission } = chat;
    const { supportsImages } = await initialize(rpc);
    if (chats.get(chat.id) !== chat) return;
    const page = await pageServer(args => {
      const run = chat.run;
      return readPage(send, chat.id, run?.prompt && !run.stopping && run.pageToken, args);
    });
    if (chats.get(chat.id) !== chat) return page.close();
    chat.page = page;
    const rules = temporary ? instructions + '\n当前没有关联项目。请根据问题与引用回答，不要搜索其他本地目录。' : instructions;
    const session = await rpc.request('session/new', {
      cwd, mcpServers: [page.config],
      _meta: { rules: rules + '\n页面读取工具由 ' + page.config.name + ' 提供。', yoloMode: false, autoMode: permission === 'auto' }
    });
    if (!uuid.test(session.sessionId)) throw new Error('Grok 未返回有效的会话 ID。');
    chat.sessionId = session.sessionId;
    writeFileSync(receipt(process.pid, chat.sessionId), '', { flag: 'wx', mode: 0o600 });
    if (session._meta?.currentWorkingDirectory && session._meta.currentWorkingDirectory !== cwd) {
      throw new Error('Grok 工作目录与所选项目不一致，问题未发送。');
    }
    chat.options = session.configOptions;
    chat.defaults = catalog(session.models, supportsImages);
    send({ id: chat.id, type: 'thread-model', model: chat.defaults.configuredModel, effort: chat.defaults.configuredEffort });
  }

  async function configure(chat, configId, value) {
    const current = () => chat.options.find(option => option.id === configId)?.currentValue;
    if (current() === value) return;
    const result = await chat.rpc.request('session/set_config_option', { sessionId: chat.sessionId, configId, value });
    chat.options = result.configOptions;
    if (current() !== value) throw new Error('Grok 未确认模型或思考级别，问题未发送。');
  }

  function decide(chat, requestId, allow) {
    const request = chat.pending.get(requestId);
    if (!request) return;
    chat.pending.delete(requestId);
    const optionId = allow && !chat.run?.stopping ? request.optionId : request.rejectId;
    const outcome = optionId ? { outcome: 'selected', optionId } : { outcome: 'cancelled' };
    chat.rpc.write({ id: request.id, result: { outcome } });
    send({ type: 'resolved', id: chat.id, requestId });
  }

  function receive(chat, rpc, { id, method, params }) {
    const run = chat?.run;
    const active = run?.prompt && !run.stopping && chat.sessionId === params?.sessionId;
    if (id != null) {
      if (method !== 'session/request_permission') {
        return rpc.write({ id, error: { code: -32601, message: 'Unsupported Side Chat request' } });
      }
      function deny(text) {
        rpc.write({ id, result: { outcome: { outcome: 'cancelled' } } });
        if (active) send({ id: chat.id, type: 'notice', denied: true, text });
      }
      if (!active) return deny();
      const once = params.options?.find(option => option.kind === 'allow_once');
      const tool = params.toolCall;
      const raw = tool?.rawInput;
      // Only this session's built-in page reader is covered by the page switch.
      const page = raw?.variant === 'MCPTool' && raw.tool_name === chat.page.config.name + '__' + pageTool.name;
      if (page && !run.pageToken) return deny(pageDenied);
      if (page && once?.optionId) {
        return rpc.write({ id, result: { outcome: { outcome: 'selected', optionId: once.optionId } } });
      }
      const action = page ? '读取授权页面' : toolAction(tool);
      if (!page && chat.permission === 'read-only') {
        return deny('只读模式已拒绝：' + action + '（需要额外授权）。\n点「＋」新建对话，选「请求批准」后重试。');
      }
      if (!once?.optionId) return deny('已拒绝' + action + '：Grok 没有提供「允许本次」选项。');
      const details = JSON.stringify(raw ?? tool?.content, null, 2);
      if (!tool?.title || !details) return deny('已拒绝' + action + '：Grok 提供的操作详情不完整。');
      if (details.length > 16000) return deny('已拒绝' + action + '：请求过长，无法完整展示供你确认。');
      const requestId = crypto.randomUUID();
      const rejectId = params.options.find(option => option.kind === 'reject_once')?.optionId;
      chat.pending.set(requestId, { id, optionId: once.optionId, rejectId });
      return send({ type: 'approval', id: chat.id, requestId, tool: tool.title, action, details });
    }
    if (!active || method !== 'session/update') return;
    const update = params.update;
    if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
      send({ type: 'text', id: chat.id, item: run.item, text: update.content.text });
    } else if (update.sessionUpdate === 'tool_call') {
      run.item = crypto.randomUUID();
      send({ type: 'status', id: chat.id, text: update.title || '正在调用工具' });
    }
  }

  function close(chat) {
    chats.delete(chat.id);
    clearTimeout(chat.run?.timer);
    for (const token of chat.pending.keys()) decide(chat, token, false);
    if (chat.run?.prompt) chat.rpc.write({ method: 'session/cancel', params: { sessionId: chat.sessionId } });
    chat.rpc.close();
  }

  async function ask(message) {
    const { id, text, model, effort, permission = 'read-only' } = message;
    let chat = chats.get(id);
    if (!chat) {
      chat = { id, permission, pending: new Map() };
      chats.set(id, chat);
      chat.rpc = connect(message.grokProxy === true, chat);
    }
    if (chat.run) return;
    const run = chat.run = { item: crypto.randomUUID(), pageToken: message.pageToken };
    try {
      if (chat.permission !== permission) throw new Error('请新建对话以更改 Grok 权限。');
      if (!chat.sessionId) await start(chat);
      if (run.stopping || chats.get(id) !== chat) return;
      const selected = chat.defaults.models.find(item => model ? item.model === model : item.isDefault);
      if (!selected || (effort && !selected.efforts.includes(effort))) throw new Error('请重新选择 Grok 模型和思考级别。');
      if (message.images?.length && !selected.supportsImages) throw new Error('当前 Grok Build CLI 不支持图片，请更新后重试。');
      await configure(chat, 'model', selected.model);
      const level = effort ?? selected.defaultEffort;
      if (level) await configure(chat, 'reasoning_effort', level);
      if (run.stopping || chats.get(id) !== chat) return;
      run.prompt = true;
      const prompt = text ? [{ type: 'text', text }] : [];
      for (const url of message.images ?? []) {
        const mimeType = url.slice(5, url.indexOf(';'));
        prompt.push({ type: 'image', mimeType, data: url.slice(url.indexOf(',') + 1) });
      }
      const result = await chat.rpc.request('session/prompt', { sessionId: chat.sessionId, prompt }, 0);
      run.stopping ||= result.stopReason === 'cancelled';
      if (!run.stopping && result.stopReason !== 'end_turn') throw new Error('Grok 未完成回答：' + result.stopReason);
    } catch (error) {
      run.error = /authentication required/i.test(error.message) ? '请先在终端运行 grok login 登录。' : error.message.slice(0, 1000);
    } finally {
      clearTimeout(run.timer);
      if (chats.get(id) === chat) {
        for (const token of chat.pending.keys()) decide(chat, token, false);
        chat.run = null;
        send({ type: 'done', id, status: run.stopping ? 'interrupted' : run.error ? 'failed' : 'completed', error: run.error });
        if (!chat.defaults) close(chat);
      }
    }
  }

  return {
    listModels,
    handle(message) {
      const { type, id, requestId, allow } = message;
      if (type === 'ask') return void ask(message);
      const chat = chats.get(id);
      if (!chat) return;
      if (type === 'close') return close(chat);
      if (type === 'decide') return decide(chat, requestId, allow === true);
      const { run } = chat;
      if (type !== 'stop' || !run || run.stopping) return;
      run.stopping = true;
      for (const token of chat.pending.keys()) decide(chat, token, false);
      if (run.prompt) {
        chat.rpc.write({ method: 'session/cancel', params: { sessionId: chat.sessionId } });
        run.timer = setTimeout(() => chat.rpc.close('Grok 未确认停止，已断开这段对话。'), 5000);
      }
    },
    shutdown() {
      for (const chat of chats.values()) close(chat);
      for (const rpc of processes) rpc.close();
    }
  };
}
