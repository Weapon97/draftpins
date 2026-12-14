import { pageUrl } from './model.js';

const alarm = 'draftpins-mcp';
const ports = [39127, 39128];

export function agentLink(enqueue, run) {
  let socket, connected = false;

  async function settings() {
    const { agentGrant } = await chrome.storage.local.get('agentGrant');
    // A grant to specific clients isn't consent to access by all local programs.
    // Keep the user's selections and Agent identity until they explicitly opt in.
    if (agentGrant && 'key' in agentGrant) {
      delete agentGrant.key;
      agentGrant.local = false;
      await chrome.storage.local.set({ agentGrant });
      await chrome.alarms.clear(alarm);
    }
    return agentGrant;
  }

  function updateState(value) {
    if (connected === value) return;
    connected = value;
    void chrome.runtime.sendMessage({ type: 'agent-link-state', connected }).catch(() => {});
  }

  function disconnect() {
    const previous = socket;
    socket = null;
    previous?.close();
    updateState(false);
  }

  async function connect() {
    if (socket) return;
    const grant = await settings();
    if (!grant?.local) return;
    if (!await chrome.alarms.get(alarm)) await chrome.alarms.create(alarm, { periodInMinutes: 0.5 });
    open(ports[0]);
  }

  function open(port) {
    const ws = new WebSocket('ws://127.0.0.1:' + port + '/draftpins/local');
    socket = ws;
    const timeout = setTimeout(() => ws.close(), 2500);
    let heartbeat;
    ws.onclose = () => {
      clearTimeout(timeout);
      clearInterval(heartbeat);
      if (socket !== ws) return;
      socket = null;
      if (connected) {
        updateState(false);
        // Give another running MCP instance time to take over.
        setTimeout(() => void enqueue(connect), 250);
      } else if (port === ports[0]) open(ports[1]);
    };
    ws.onmessage = async event => {
      if (socket !== ws) return;
      try {
        const packet = JSON.parse(event.data);
        if (!connected) {
          if (packet.ready !== 'draftpins-local-v1') return ws.close();
          clearTimeout(timeout);
          updateState(true);
          heartbeat = setInterval(() => ws.send('{}'), 20000);
          return;
        }
        const { id, name, args } = packet;
        if (typeof id !== 'string') return;
        const invoke = (tool, input) => enqueue(async () => {
          if (socket !== ws || ws.readyState !== WebSocket.OPEN) return;
          // Permission changes and requests share the same queue. Read the
          // effective grant here instead of reconnecting every client on save.
          try {
            const grant = await settings();
            if (!grant?.local) throw new Error('本机协作未开启。');
            return { id, result: await run(grant, tool, input) };
          } catch (error) { return { id, error: error.message }; }
        });
        let reply = await invoke(name, args);
        if (name === 'wait_for_element' && reply?.result) {
          // Never hold the shared queue while the page is waiting for DOM
          // changes. Recheck membership and read in the exact same tab.
          const { ready, tabId } = reply.result;
          try {
            await ready;
            reply = await invoke('find_element', { ...args, tabId, offset: 0 });
          } catch (error) { reply = { id, error: error.message }; }
        }
        if (socket === ws && reply) ws.send(JSON.stringify(reply));
      } catch {
        ws.close();
      }
    };
  }

  chrome.alarms.onAlarm.addListener(item => { if (item.name === alarm) void enqueue(connect); });
  chrome.runtime.onStartup.addListener(() => enqueue(connect));
  void enqueue(connect);

  // Called only by the extension popup, in the same queue as data operations.
  return async function manage(message, index) {
    const saved = await settings();
    let grant = saved;
    if (message.type === 'agent-disable') grant = null;
    if (message.type === 'agent-full') {
      if (message.enabled === true && !saved?.all) {
        grant = {
          local: true, agentId: saved?.agentId ?? crypto.randomUUID(), all: true,
          live: true, background: true, write: true, photos: true, images: true, memos: 'delete',
          previous: saved?.local ? saved : null
        };
      } else if (message.enabled === false && saved?.all) {
        grant = saved.previous;
      }
    }
    if (message.type === 'agent-enable') {
      const route = index.routes.find(item => item.id === message.pageId);
      if (!route) throw new Error('请先在原型页开启批注。');
      const group = message.scope === 'project';
      if ((route.url !== message.url && pageUrl(message.url) !== route.url) ||
          (group && message.projectId !== route.projectId)) throw new Error('页面或分组已变化，请重新打开插件。');
      grant = {
        local: true,
        agentId: grant?.agentId ?? crypto.randomUUID(),
        ...(group ? { projectId: route.projectId } : { pageId: route.id, url: route.url }),
        memos: ['read', 'write', 'delete'].includes(message.memos) ? message.memos : 'off',
        write: message.write === true, photos: message.photos === true, images: message.images === true,
        live: message.live === true, background: message.live === true
      };
    }
    if (grant !== saved) {
      if (grant) {
        await chrome.storage.local.set({ agentGrant: grant });
        await connect();
      } else {
        await chrome.storage.local.remove('agentGrant');
        disconnect();
        await chrome.alarms.clear(alarm);
      }
    }
    if (!grant) return null;
    if (message.type === 'agent-reconnect' && grant.local && !connected) {
      disconnect();
      await connect();
    }
    const label = grant.all ? '所有分组' : grant.pageId
      ? index.routes.find(item => item.id === grant.pageId && item.url === grant.url)?.title
      : index.projects.find(item => item.id === grant.projectId)?.name;
    return {
      connected, needsConfirmation: !grant.local, all: grant.all === true, restoresPrevious: Boolean(grant.previous),
      label: label ?? '原授权范围已失效', pageId: grant.pageId, projectId: grant.projectId,
      live: grant.live === true, background: grant.background === true, write: grant.write,
      photos: grant.photos, images: grant.images === true, memos: grant.memos ?? 'off'
    };
  };
}
