import { isDeepStrictEqual } from 'node:util';

// Keep MCP prompts enabled even without a local sandbox. A global "never"
// policy would bypass the separate write approvals in full access mode.
const workspace = {
  sandbox: 'workspace-write',
  sandboxPolicy: {
    type: 'workspaceWrite', writableRoots: [], networkAccess: false,
    excludeTmpdirEnvVar: true, excludeSlashTmp: true
  }
};
export const permissions = new Map([
  ['read-only', { sandbox: 'read-only', sandboxPolicy: { type: 'readOnly', networkAccess: false }, approvalsReviewer: 'user' }],
  ['ask', { ...workspace, approvalsReviewer: 'user' }],
  ['auto', { ...workspace, approvalsReviewer: 'auto_review' }],
  ['full', { sandbox: 'danger-full-access', sandboxPolicy: { type: 'dangerFullAccess' }, approvalsReviewer: 'user' }]
]);

export function matchesPermission(settings, policy, cwd) {
  return settings?.cwd === cwd && settings.approvalPolicy === 'on-request' &&
    settings.approvalsReviewer === policy.approvalsReviewer &&
    isDeepStrictEqual(settings.sandboxPolicy ?? settings.sandbox, policy.sandboxPolicy);
}

// Keep arguments (which may contain secrets) out of the conversation log.
export function commandLabel(command) {
  const name = typeof command === 'string' && command.trim().split(/\s+/, 1)[0].split('/').at(-1);
  return name && /^[a-zA-Z0-9_.+-]{1,48}$/.test(name) ? '运行 ' + name : '执行命令';
}

const pretty = value => JSON.stringify(value, null, 2);
const decision = allow => ({ decision: allow ? 'accept' : 'decline' });
const mcpDecision = allow => ({ action: allow ? 'accept' : 'decline', content: allow ? {} : null, _meta: null });

// Return the exact RPC response factory alongside the preview. The panel
// only gets a one-use token and cannot change the operation or grant scope.
export function approvalRequest(method, params, run) {
  const current = run?.turnId && !run.stopping && params.turnId === run.turnId;
  const local = current && run.permission !== 'read-only';
  let respond = decision, preview, action, denial;
  const { reason, cwd, itemId } = params;
  if (method === 'mcpServer/elicitation/request') {
    respond = mcpDecision;
    const meta = params._meta;
    denial = '已拒绝 MCP 请求：只能确认单次工具调用，不能代填表单或处理其他授权。';
    if (run?.turnId && !run.stopping && (!params.turnId || current) &&
        params.mode === 'form' && !Object.keys(params.requestedSchema?.properties ?? {}).length &&
        meta?.codex_approval_kind === 'mcp_tool_call' && meta.tool_name) {
      preview = { kind: 'mcp', server: params.serverName, tool: meta.tool_name, details: pretty(meta.tool_params ?? {}) };
    }
  } else if (method === 'item/commandExecution/requestApproval') {
    const { command, networkApprovalContext, additionalPermissions, availableDecisions } = params;
    const tool = networkApprovalContext ? '网络访问' : params.kind === 'writeStdin' ? '向终端输入' : '执行命令';
    action = tool === '执行命令' ? commandLabel(command) : tool;
    const canApproveOnce = !availableDecisions || availableDecisions.includes('accept');
    if (!canApproveOnce) denial = '已拒绝' + action + '：Codex 没有提供「允许本次」选项。';
    if (local && canApproveOnce && (command || networkApprovalContext?.host)) {
      const details = [
        command, cwd && '工作目录：\n' + cwd, networkApprovalContext && '网络：' + pretty(networkApprovalContext),
        additionalPermissions && '额外权限：' + pretty(additionalPermissions), reason && '原因：' + reason
      ].filter(Boolean).join('\n\n');
      preview = { kind: 'command', tool, action, details };
    }
  } else if (method === 'item/fileChange/requestApproval') {
    action = '修改文件';
    if (params.grantRoot) denial = '已拒绝修改文件：请求需要授予整个目录的写入权限，无法只批准本次修改。';
    const changes = run?.patches.get(itemId);
    if (local && !params.grantRoot && changes?.length &&
        changes.every(change => change.path && change.kind && typeof change.diff === 'string')) {
      const files = changes.map(({ path, kind, diff }) => {
        const action = { add: '新增', update: '修改', delete: '删除' }[kind.type];
        return (action || kind.type) + ' ' + path + (kind.move_path ? ' → ' + kind.move_path : '') + '\n' + diff;
      });
      preview = { kind: 'file', tool: '修改文件', details: [...files, reason].filter(Boolean).join('\n\n') };
    }
  } else if (method === 'item/permissions/requestApproval') {
    const { network, fileSystem } = params.permissions ?? {};
    action = network && !fileSystem ? '申请网络权限' : fileSystem && !network ? '申请文件访问权限' : '申请额外权限';
    const grant = {};
    if (network) grant.network = network;
    if (fileSystem) grant.fileSystem = fileSystem;
    respond = allow => ({ permissions: allow ? grant : {}, scope: 'turn' });
    if (local && (network || fileSystem)) {
      const details = [pretty(grant), cwd && '工作目录：\n' + cwd, reason && '原因：' + reason].filter(Boolean).join('\n\n');
      preview = { kind: 'permissions', tool: '额外权限 · 仅限本轮回答', details };
    }
  } else return null;
  if (preview) {
    if (JSON.stringify(preview).length <= 64000) return { respond, preview };
    denial = '已拒绝' + preview.tool + '：请求过长，无法完整展示供你确认。';
  } else if (action && current && !local) {
    denial = '只读模式已拒绝：' + action + '。如需授权，请切换到「请求批准」后重试。';
  }
  return { respond, denial: denial ?? '已拒绝' + action + '：Codex 提供的操作详情不完整。' };
}
