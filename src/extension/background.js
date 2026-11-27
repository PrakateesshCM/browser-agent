// WebSocket hub + CDP router.
// TODO: arm, disarm, snapshot, click, type, navigate, scroll.
const WS_URL = "ws://127.0.0.1:8765";
let ws = null;
let armedTabId = null;

function connect() {
  ws = new WebSocket(WS_URL);
  ws.onopen = () => ws.send(JSON.stringify({type: "hello", role: "extension"}));
  ws.onmessage = async (ev) => {
    const msg = JSON.parse(ev.data);
    const reply = await handleCommand(msg);
    if (reply) ws.send(JSON.stringify({id: msg.id, ...reply}));
  };
  ws.onclose = () => setTimeout(connect, 2000);
}
connect();

async function handleCommand(msg) {
  return {error: "not implemented"};
}
