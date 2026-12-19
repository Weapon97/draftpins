import { messageText } from './message-images.js';

// Older backups used the same object for the adopted wording and the closing event.
export function readThreads(page) {
  for (const thread of page.threads) {
    if (!thread.resolution || thread.solutions) continue;
    const { at, version, body } = thread.resolution;
    thread.solutions = body ? [{ ...thread.resolution, id: at }] : [];
    thread.resolution = { at, version };
  }
  return page.threads;
}

function snapshotReply(thread, { at, revision }) {
  const matches = thread.records.filter(item => item.body && item.at === at);
  if (matches.length !== 1 || matches[0].kind === 'create' || (matches[0].edits?.length ?? 0) !== revision) {
    throw new Error('这条回复已变化，请重新选择。');
  }
  if (thread.solutions.some(item => item.reply?.at === at && item.reply.revision === revision)) {
    throw new Error('这条回复已经采纳。');
  }
  const source = matches[0].edits?.at(-1) ?? matches[0];
  return { ...messageText(source.body, source.format), reply: { at, revision, version: source.version } };
}

// Called by the workspace, never by the Agent's message tools.
export function updateSolutions(thread, { action, version, pageId, revision, body, format, reply, solutionId }) {
  if (revision !== (thread.solutionRevision ?? 0)) {
    throw new Error('其他标签页已更新解决方案，请重新查看这条批注。');
  }
  const stamp = { at: new Date().toISOString(), version, pageId };
  const solutions = thread.solutions ??= [];
  if (action === 'reopen') {
    if (!thread.resolution) throw new Error('这条批注尚未全部解决。');
    (thread.resolutionHistory ??= []).push({
      ...thread.resolution, solutionIds: solutions.map(item => item.id), reopened: stamp
    });
    delete thread.resolution;
  } else if (thread.resolution) {
    throw new Error('请先重新打开批注，再修改解决方案。');
  } else if (action === 'finish') {
    thread.resolution = stamp;
  } else if (action === 'withdraw') {
    const index = solutions.findIndex(item => item.id === solutionId);
    if (index < 0) throw new Error('这条方案已撤销。');
    const [item] = solutions.splice(index, 1);
    (thread.resolutionHistory ??= []).push({ ...item, withdrawn: stamp });
  } else if (action === 'add') {
    if (!reply && (typeof body !== 'string' || !body.trim() || body.length > 10000)) {
      throw new Error('请输入 1–10000 字的解决方案。');
    }
    const content = reply ? snapshotReply(thread, reply) : messageText(body, format);
    solutions.push({ id: crypto.randomUUID(), ...stamp, ...content });
  } else throw new Error('未知的解决方案操作。');
  thread.solutionRevision = revision + 1;
}
