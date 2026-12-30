import { pageDenied, pageTool, readPage } from './page.mjs';
import { instructions, stdioRpc } from './stdio.mjs';
import { approvalRequest, commandLabel, matchesPermission, permissions } from './permissions.mjs';

// A read-only filesystem sandbox does not protect against MCP writes. Apply
// per-thread overrides, including exceptions in the user's per-tool config.
function approvalConfig(config) {
  const overrides = {
    'sandbox_workspace_write.writable_roots': [],
    'sandbox_workspace_write.network_access': false,
    'sandbox_workspace_write.exclude_tmpdir_env_var': true,
    'sandbox_workspace_write.exclude_slash_tmp': true
  };
  function servers(prefix, entries) {
    for (const [name, server] of Object.entries(entries ?? {})) {
      if (server.enabled === false) continue;
      const path = `${prefix}.${name}`;
      overrides[path + '.default_tools_approval_mode'] = server.default_tools_approval_mode === 'prompt' ? 'prompt' : 'writes';
      for (const [tool, policy] of Object.entries(server.tools ?? {})) {
        if (policy.approval_mode) overrides[`${path}.tools.${tool}.approval_mode`] = 'prompt';
      }
    }
  }
  servers('mcp_servers', config.mcp_servers);
  for (const [name, plugin] of Object.entries(config.plugins ?? {})) {
    servers(`plugins.${name}.mcp_servers`, plugin.mcp_servers);
  }
  return overrides;
}

// One app-server per active project in this tab, one ephemeral thread per chat.
export function startCodex(codex, cwd, send, onExit, { temporary = false } = {}) {
  const chats = new Map();
  let configuredModel, configuredEffort;
  // A model preview without a project reads global settings only. It has
  // no conversation and must not use Chrome's inherited working directory.
  const rpc = stdioRpc({
    executable: codex, args: ['app-server', '--stdio'], cwd: cwd ?? import.meta.dirname, name: 'Codex', receive,
    onExit(reason) {
      for (const { id } of chats.values()) send({ id, type: 'lost', error: reason });
      chats.clear();
      onExit();
    }
  });
  const ready = initialize();

  async function initialize() {
    await rpc.request('initialize', {
      clientInfo: { name: 'draftpins', title: 'DraftPins', version: '1' },
      capabilities: { experimentalApi: true, requiredHumanApproval: true }
    });
    rpc.write({ method: 'initialized', params: {} });
    const { config } = await rpc.request('config/read', { cwd });
    configuredModel = config.model;
    configuredEffort = config.model_reasoning_effort;
    return {
      cwd, ephemeral: true, approvalPolicy: 'on-request',
      dynamicTools: [{ type: 'function', ...pageTool, deferLoading: false }],
      developerInstructions: [config.developer_instructions, instructions,
        temporary && '当前处于「无项目」模式。工作目录是临时目录，不是用户项目。请根据问题、引用和可用的 MCP 回答，不要自行搜索其他本地目录。'
      ].filter(Boolean).join('\n'),
      config: approvalConfig(config)
    };
  }

  async function listModels() {
    try {
      await ready;
      const models = [];
      let cursor;
      do {
        const page = await rpc.request('model/list', { cursor, includeHidden: false });
        for (const item of page.data) {
          if (item.hidden) continue;
          const { model, displayName, supportedReasoningEfforts = [] } = item;
          const isDefault = configuredModel ? configuredModel === model : !!item.isDefault;
          const efforts = supportedReasoningEfforts.map(option => option.reasoningEffort);
          const preferred = isDefault && efforts.includes(configuredEffort) ? configuredEffort : item.defaultReasoningEffort;
          models.push({
            model, displayName: displayName || model, isDefault, efforts,
            supportsImages: item.inputModalities?.includes('image'),
            defaultEffort: efforts.includes(preferred) ? preferred : undefined
          });
        }
        cursor = page.nextCursor;
      } while (cursor);
      return { models, configuredModel, configuredEffort };
    } finally {
      // Looking at the picker alone shouldn't leave an idle app-server running.
      if (!chats.size) rpc.close();
    }
  }

  function release(threadId) {
    if (threadId) void rpc.request('thread/unsubscribe', { threadId }).catch(() => {});
  }

  async function startThread(chat, policy) {
    const options = await ready;
    if (chats.get(chat.id) !== chat) return;
    const { sandbox, approvalsReviewer } = policy;
    const result = await rpc.request('thread/start', { ...options, sandbox, approvalsReviewer });
    const threadId = result.thread?.id;
    if (chats.get(chat.id) !== chat) return release(threadId);
    if (!threadId || result.thread.ephemeral !== true || !matchesPermission(result, policy, cwd)) {
      release(threadId);
      throw new Error('Codex 未确认工作目录、临时对话或所选权限，问题未发送。请检查 CLI 版本和策略。');
    }
    chat.thread = threadId;
    chat.settings = result;
    chat.defaultModel = result.model;
    chat.defaultEffort = result.reasoningEffort;
    send({ type: 'thread-model', id: chat.id, model: result.model, effort: result.reasoningEffort });
  }

  // An update acknowledges the request with {}, while the effective policy
  // arrives separately (in either order). Verify it before sending user text.
  async function changePermission(chat, policy) {
    const { sandboxPolicy, approvalsReviewer } = policy;
    const { promise, resolve } = Promise.withResolvers();
    chat.settingsUpdated = resolve;
    let timer;
    try {
      await rpc.request('thread/settings/update', {
        threadId: chat.thread, approvalPolicy: 'on-request', sandboxPolicy, approvalsReviewer
      });
      timer = setTimeout(resolve, 5000);
      await promise;
      if (!matchesPermission(chat.settings, policy, cwd)) {
        throw new Error('Codex 未确认权限切换，问题未发送。请检查本机策略或更新 CLI。');
      }
    } finally {
      clearTimeout(timer);
      chat.settingsUpdated = null;
    }
  }

  async function ask(message, selected) {
    const { id, text, model, effort } = message;
    const permission = message.permission ?? 'read-only';
    const policy = permissions.get(permission);
    let chat = chats.get(id);
    if (!chat) {
      chat = { id, approvals: new Map() };
      chats.set(id, chat);
      chat.ready = startThread(chat, policy);
    }
    if (chat.run) return;
    const run = chat.run = { permission, pageToken: message.pageToken, patches: new Map() };
    try {
      await chat.ready;
      if (chat.run !== run) return;
      if (!model && effort && selected.model !== chat.defaultModel) {
        return finish(chat, 'failed', 'Codex 实际使用的模型与列表不一致，请指定模型后再选思考级别。');
      }
      if (!matchesPermission(chat.settings, policy, cwd)) {
        chat.ready = changePermission(chat, policy);
        await chat.ready;
        if (chat.run !== run) return;
      }
      // Both overrides persist across turns. Omitting effort does not clear a
      // previous choice, so restore the thread or model default explicitly.
      chat.overridden ||= !!model || !!effort;
      const defaultEffort = model ? selected.defaultEffort :
        chat.defaultEffort ?? (selected?.model === chat.defaultModel ? selected.defaultEffort : undefined);
      const input = text ? [{ type: 'text', text, text_elements: [] }] : [];
      for (const url of message.images ?? []) input.push({ type: 'image', url });
      run.start = rpc.request('turn/start', {
        model: model || (chat.overridden ? chat.defaultModel : undefined),
        effort: effort ?? (chat.overridden ? defaultEffort : undefined),
        threadId: chat.thread, input
      });
      const { turn } = await run.start;
      run.turnId ??= turn.id;
    } catch (error) {
      if (chat.run !== run || chats.get(id) !== chat) return;
      finish(chat, 'failed', error.message);
      if (!chat.thread) close(chat);
      else if (!run.start) {
        send({ id, type: 'lost', error: '无法核实权限，已断开这段对话。请新建对话。' });
        close(chat);
      }
    }
  }

  // Closing a chat can race turn/start. Even if a sibling keeps this server
  // alive, cancel the late turn before dropping the subscription.
  async function cancelTurn(chat, run) {
    try {
      const turnId = run.turnId ?? (await run.start).turn.id;
      if (chat.run === run) await rpc.request('turn/interrupt', { threadId: chat.thread, turnId });
    } catch {
      if (chat.run !== run || chats.get(chat.id) !== chat) return;
      send({ id: chat.id, type: 'lost', error: '无法确认已停止，临时对话已断开。请核对工具执行结果。' });
      close(chat);
    }
  }

  function interrupt(chat) {
    const { run } = chat;
    if (!run) return;
    if (!run.start) return finish(chat, 'interrupted');
    return run.stopping ??= cancelTurn(chat, run);
  }

  function resolve(chat, requestId, allow) {
    const pending = chat.approvals.get(requestId);
    if (!pending) return;
    chat.approvals.delete(requestId);
    rpc.write({ id: pending.id, result: pending.respond(allow) });
    send({ id: chat.id, type: 'resolved', requestId });
  }

  function finish(chat, status, error) {
    chat.run = null;
    for (const token of chat.approvals.keys()) resolve(chat, token, false);
    send({ id: chat.id, type: 'done', status, error: error?.slice(0, 2000) });
  }

  function approval(chat, { method, params, id }) {
    const request = approvalRequest(method, params, chat?.run);
    if (request?.preview) {
      const requestId = crypto.randomUUID();
      chat.approvals.set(requestId, { id, respond: request.respond });
      return send({ id: chat.id, type: 'approval', requestId, ...request.preview });
    }
    if (request) rpc.write({ id, result: request.respond(false) });
    else rpc.write({ id, error: { code: -32601, message: 'Unsupported Side Chat request' } });
    const run = chat?.run;
    if (!run || run.stopping) return;
    if (!run.turnId || (params.turnId && params.turnId !== run.turnId)) {
      return send({ id: chat.id, type: 'status', text: '已拒绝无法匹配到当前回答的请求' });
    }
    send({ id: chat.id, type: 'notice', denied: true, text: request?.denial ?? '已拒绝请求：DraftPins 不支持此类 Codex 操作。' });
  }

  function receive(message) {
    const { method, params = {} } = message;
    const chat = params.threadId && [...chats.values()].find(item => item.thread === params.threadId);
    if (message.id != null && method === 'item/tool/call' && params.tool === pageTool.name) {
      const run = chat?.run;
      const current = run?.turnId && run.turnId === params.turnId && !run.stopping;
      if (current && !run.pageToken) send({ type: 'notice', id: chat.id, denied: true, text: pageDenied });
      return void readPage(send, chat?.id, current && run.pageToken, params.arguments).then(({ success, text }) => {
        rpc.write({ id: message.id, result: { success, contentItems: [{ type: 'inputText', text }] } });
      });
    }
    if (message.id != null) return approval(chat, message);
    if (!chat) return;
    const { id, run } = chat;
    if (method === 'thread/settings/updated') {
      chat.settings = params.threadSettings;
      chat.settingsUpdated?.();
      return;
    }
    if (method === 'thread/closed') {
      send({ id, type: 'lost', error: '临时对话已结束，请新建对话。' });
      return close(chat);
    }
    if (!run) return;
    if (method === 'turn/started') {
      run.turnId ??= params.turn.id;
      return;
    }
    if (method === 'serverRequest/resolved') {
      for (const [requestId, value] of chat.approvals) {
        if (value.id !== params.requestId) continue;
        chat.approvals.delete(requestId);
        send({ id, type: 'resolved', requestId });
      }
      return;
    }
    if (!run.turnId || (params.turnId ?? params.turn?.id) !== run.turnId) return;
    const { item, turn } = params;
    if (method === 'turn/completed') return finish(chat, turn.status, turn.error?.message);
    if (method === 'item/fileChange/patchUpdated') run.patches.set(params.itemId, params.changes);
    if (method === 'item/autoApprovalReview/started') {
      send({ type: 'status', id, text: 'Codex 正在审核操作' });
    } else if (method === 'item/autoApprovalReview/completed') {
      const { action, review } = params;
      const label = action.type === 'mcpToolCall' ? action.server + ' · ' + action.toolName :
        ({ applyPatch: '文件修改', networkAccess: '网络访问', requestPermissions: '额外权限' })[action.type] ?? commandLabel(action.command);
      if (review.status === 'approved') return send({ type: 'notice', id, text: 'Codex 已批准：' + label });
      if (run.stopping) return;
      const reason = review.rationale?.trim() ||
        ({ timedOut: '自动审核超时。', aborted: '自动审核已中止。' })[review.status] || '自动审核未提供具体原因。';
      send({ type: 'notice', id, denied: true, text: 'Codex 未批准：' + label + '\n' + reason.slice(0, 2000) });
    } else if (method === 'item/agentMessage/delta') {
      send({ type: 'text', id, item: params.itemId, text: params.delta });
    } else if (method === 'item/completed' && item.type === 'agentMessage') {
      // The final message is authoritative, even if deltas were omitted.
      send({ type: 'text', id, item: item.id, text: item.text, replace: true });
    } else if (method === 'item/started') {
      if (item.type === 'fileChange') run.patches.set(item.id, item.changes);
      const text = item.type === 'mcpToolCall' ? `${item.server} · ${item.tool}` :
        item.type === 'commandExecution' ? '正在执行命令' : item.type === 'fileChange' ? '正在修改文件' : '正在思考';
      send({ type: 'status', id, text });
    }
  }

  function close(chat) {
    chats.delete(chat.id);
    chat.settingsUpdated?.();
    for (const token of chat.approvals.keys()) resolve(chat, token, false);
    if (chat.run?.start) void interrupt(chat).then(() => release(chat.thread));
    else {
      chat.run = null;
      release(chat.thread);
    }
    if (!chats.size) rpc.close();
  }

  return {
    listModels,
    handle(message, selected) {
      const { type, id, requestId, allow } = message;
      if (type === 'ask') return void ask(message, selected);
      const chat = chats.get(id);
      if (!chat) return;
      if (type === 'close') close(chat);
      else if (type === 'stop') {
        for (const token of chat.approvals.keys()) resolve(chat, token, false);
        interrupt(chat);
      } else if (type === 'decide') resolve(chat, requestId, allow === true && !chat.run?.stopping);
    },
    shutdown() {
      for (const chat of chats.values()) close(chat);
      rpc.close();
    }
  };
}
