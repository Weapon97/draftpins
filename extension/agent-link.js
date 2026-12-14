import { pageUrl } from './model.js';

// The extension dials out only after the user grants access. Both endpoints
// prove possession of the key without putting it in a URL or sending it.
const alarm = 'draftpins-mcp';
const ports = [39127, 39128];
const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');

export function agentLink(enqueue, run) {
  const links = new Map();
  let connected = false;
  const settings = async () => (await chrome.storage.local.get('agentGrant')).agentGrant;

  function updateState() {
    const value = [...links.values()].some(link => link.ready);
    if (connected === value) return;
    connected = value;
    void chrome.runtime.sendMessage({ type: 'agent-link-state', connected }).catch(() => {});
  }

  function disconnect(keepReady = false) {
    for (const [port, link] of links) {
      if (keepReady && link.ready) continue;
      links.delete(port);
      link.ws.close();
    }
    updateState();
  }

  async function connect() {
    const grant = await settings();
    if (!grant) return;
    open(grant, ports[0]);
    if (links.get(ports[0]).legacy) open(grant, ports[1]);
  }

  function open(grant, port) {
    if (links.has(port)) return;
    const ws = new WebSocket('ws://127.0.0.1:' + port + '/draftpins');
    const link = { ws, ready: false };
    links.set(port, link);
    const current = () => links.get(port) === link;
    const timeout = setTimeout(() => ws.close(), 5000);
    let heartbeat, expected;
    ws.onclose = () => {
      clearTimeout(timeout);
      clearInterval(heartbeat);
      if (!current()) return;
      links.delete(port);
      updateState();
      if (link.ready) {
        // Allow another running MCP instance to take over before the next alarm.
        setTimeout(() => void enqueue(connect), 250);
      } else if (port === ports[0]) open(grant, ports[1]);
    };
    ws.onmessage = async event => {
      if (!current()) return;
      try {
        const packet = JSON.parse(event.data);
        if (!link.ready) {
          if (!expected) {
            if (typeof packet.challenge !== 'string' || !/^[a-f0-9-]{36}$/.test(packet.challenge)) return ws.close();
            const key = await crypto.subtle.importKey('raw', encoder.encode(grant.key),
              { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
            const nonce = crypto.randomUUID();
            const pair = packet.challenge + ':' + nonce;
            const sign = async role => hex(await crypto.subtle.sign('HMAC', key, encoder.encode(role + ':' + pair)));
            expected = await sign('server');
            ws.send(JSON.stringify({ nonce, proof: await sign('extension') }));
            return;
          }
          if (packet.proof !== expected) return ws.close();
          link.ready = true;
          link.legacy = !packet.shared;
          updateState();
          if (port === ports[0] && link.legacy) open(grant, ports[1]);
          clearTimeout(timeout);
          heartbeat = setInterval(() => ws.send('{}'), 20000);
          return;
        }
        const { id, name, args } = packet;
        if (typeof id !== 'string') return;
        const reply = await enqueue(async () => {
          if (!current() || ws.readyState !== WebSocket.OPEN) return;
          try { return { id, result: await run(grant, name, args) }; }
          catch (error) { return { id, error: error.message }; }
        });
        if (current() && reply) ws.send(JSON.stringify(reply));
      } catch {
        ws.close();
      }
    };
  }

  async function resume() {
    if (!await settings()) return;
    if (!await chrome.alarms.get(alarm)) await chrome.alarms.create(alarm, { periodInMinutes: 0.5 });
    await connect();
  }
  chrome.alarms.onAlarm.addListener(item => { if (item.name === alarm) void enqueue(connect); });
  chrome.runtime.onStartup.addListener(() => enqueue(resume));
  void enqueue(resume);

  // Called only by the extension popup, in the same queue as data operations.
  return async function manage(message, index) {
    let grant = await settings();
    if (message.type === 'agent-disable') {
      disconnect();
      await chrome.storage.local.remove('agentGrant');
      await chrome.alarms.clear(alarm);
      return null;
    }
    if (message.type === 'agent-enable') {
      const route = index.routes.find(item => item.id === message.pageId);
      if (!route) throw new Error('请先在原型页开启批注。');
      const group = message.scope === 'project';
      if ((route.url !== message.url && pageUrl(message.url) !== route.url) ||
          (group && message.projectId !== route.projectId)) throw new Error('页面或分组已变化，请重新打开插件。');
      grant = {
        key: grant?.key ?? hex(crypto.getRandomValues(new Uint8Array(32))),
        agentId: grant?.agentId ?? crypto.randomUUID(),
        ...(group ? { projectId: route.projectId } : { pageId: route.id, url: route.url }),
        memos: ['read', 'write', 'delete'].includes(message.memos) ? message.memos : 'off',
        write: message.write === true, photos: message.photos === true, images: message.images === true, live: message.live === true
      };
      disconnect();
      await chrome.storage.local.set({ agentGrant: grant });
      await resume();
    }
    if (!grant) return null;
    if (message.type === 'agent-reconnect') {
      disconnect(true);
      await connect();
    }
    const label = grant.pageId
      ? index.routes.find(item => item.id === grant.pageId && item.url === grant.url)?.title
      : index.projects.find(item => item.id === grant.projectId)?.name;
    return { connected, label: label ?? '原授权范围已失效', pageId: grant.pageId, projectId: grant.projectId,
      memos: grant.memos ?? 'off', write: grant.write, photos: grant.photos, images: grant.images === true, live: grant.live === true };
  };
}
