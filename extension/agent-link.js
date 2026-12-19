const alarm = 'draftpins-mcp';
const ports = [39127, 39128];

// Keep authorship across upgrades, but never use old keys or page selections
// as connection settings. Tools resolve membership against the live registry.
async function identity() {
  const store = chrome.storage.local;
  const { agentId, agentGrant } = await store.get(['agentId', 'agentGrant']);
  const id = agentId ?? agentGrant?.agentId ?? crypto.randomUUID();
  if (!agentId) await store.set({ agentId: id });
  if (agentGrant) await store.remove('agentGrant');
  return id;
}

export function agentLink(enqueue, run) {
  let socket, retry, grant;
  let connected = false;
  let delay = 250;

  function updateState(value) {
    if (connected === value) return;
    connected = value;
    void chrome.runtime.sendMessage({ type: 'agent-link-state', connected }).catch(() => {});
  }

  function connect() {
    if (socket || !grant) return;
    clearTimeout(retry);
    open(ports[0]);
  }

  function open(port) {
    // Older bridges expose their relay over TCP. Automatic access requires
    // the new endpoint, which only shares requests over local IPC.
    const ws = new WebSocket('ws://127.0.0.1:' + port + '/draftpins/local/auto');
    socket = ws;
    let heartbeat, deadline;
    function lost() {
      if (socket !== ws) return;
      clearTimeout(deadline);
      clearInterval(heartbeat);
      socket = null;
      ws.close();
      if (!connected && port === ports[0] && ports[1]) return open(ports[1]);
      updateState(false);
      retry = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 3000);
    }
    deadline = setTimeout(lost, 1500);
    ws.onclose = lost;
    ws.onmessage = async event => {
      if (socket !== ws) return;
      try {
        const packet = JSON.parse(event.data);
        if (!connected) {
          if (packet.ready !== 'draftpins-local-v2') return lost();
          clearTimeout(deadline);
          delay = 250;
          updateState(true);
          heartbeat = setInterval(() => {
            if (ws.readyState !== WebSocket.OPEN) return lost();
            ws.send('{}');
            deadline = setTimeout(lost, 5000);
          }, 15000);
          return;
        }
        if (packet.pong) return clearTimeout(deadline);
        const { id, name, args } = packet;
        if (typeof id !== 'string') return;
        const invoke = (tool, input) => enqueue(async () => {
          if (socket !== ws || ws.readyState !== WebSocket.OPEN) return;
          try {
            return { id, result: await run(grant, tool, input) };
          } catch (error) { return { id, error: error.message }; }
        });
        const until = Date.now() + Math.min(args?.waitMs ?? 0, 8000);
        let reply = await invoke(name, args);
        // prepare/page/observe use the same queue. Let them run between probes.
        while (name === 'list_pages' && reply?.result?.tabStatus?.retryable && Date.now() < until) {
          await new Promise(resolve => setTimeout(resolve, Math.min(150, until - Date.now())));
          reply = await invoke(name, args);
        }
        if (name === 'wait_for_element' && reply?.result) {
          // Never hold the shared queue while the page is waiting for DOM
          // changes. Recheck membership and read in the exact same tab.
          const { ready, tabId } = reply.result;
          try {
            await ready;
            reply = await invoke('find_element', { ...args, tabId, offset: 0 });
          } catch (error) { reply = { id, error: error.message }; }
        }
        if (socket === ws && ws.readyState === WebSocket.OPEN && reply) ws.send(JSON.stringify(reply));
      } catch {
        ws.close();
      }
    };
  }

  // Timers handle late launches and handoffs. The alarm also wakes a
  // suspended worker; neither path depends on opening the toolbar popup.
  chrome.alarms.onAlarm.addListener(item => { if (item.name === alarm) connect(); });
  chrome.runtime.onStartup.addListener(connect);
  void enqueue(async () => {
    if (!await chrome.alarms.get(alarm)) await chrome.alarms.create(alarm, { periodInMinutes: 0.5 });
    grant = {
      agentId: await identity(), all: true, live: true, background: true,
      write: true, photos: true, images: true, memos: 'write', deleteOwnMemos: true
    };
    connect();
  });
  return () => ({ connected });
}
