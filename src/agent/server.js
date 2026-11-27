import { WebSocketServer } from 'ws';
import { MessageTypes, createInitialState } from '../shared/protocol.js';
import { runAgentLoop } from './loop.js';
import 'dotenv/config';

const PORT = Number(process.env.PORT ?? 8765);
const HOST = process.env.HOST ?? '127.0.0.1';
const wss = new WebSocketServer({ host: HOST, port: PORT });

let uiClient = null;
let extClient = null;
let state = createInitialState();
let approvalResolver = null; // Holds the resolve function for the loop
let runId = 0;               // Identifies the current run; older loops become stale
let armedTab = null;         // Survives run resets; set by the extension

function broadcastState() {
  if (uiClient && uiClient.readyState === 1) {
    uiClient.send(JSON.stringify({ type: MessageTypes.STATE_UPDATE, state }));
  }
}

export function updateState(updates) {
  state = { ...state, ...updates };
  broadcastState();
}

export function sendToExtension(msg) {
  return new Promise((resolve, reject) => {
    if (!extClient || extClient.readyState !== 1) {
      return reject(new Error('Extension not connected'));
    }
    const client = extClient;
    const id = Date.now().toString() + Math.random().toString(36).slice(2, 8);
    const payload = { ...msg, id };

    let timer = null;
    const handler = (data) => {
      try {
        const reply = JSON.parse(data);
        if (reply.id === id) {
          clearTimeout(timer);
          client.off('message', handler);
          resolve(reply);
        }
      } catch (e) {}
    };

    client.on('message', handler);
    client.send(JSON.stringify(payload));

    timer = setTimeout(() => {
      client.off('message', handler);
      reject(new Error('Extension timeout'));
    }, 10000);
  });
}

function rejectPendingApproval() {
  if (approvalResolver) { approvalResolver(false); approvalResolver = null; }
}

function startRun(goal, maxSteps) {
  const myRun = ++runId;

  // Reset state for the new run, but keep the armed tab
  state = {
    ...createInitialState(),
    armedTab,
    status: 'RUNNING',
    messages: [{ role: 'user', text: goal }]
  };
  broadcastState();

  // A stale loop (from an earlier run) can no longer change state
  const scopedUpdate = (updates) => {
    if (myRun === runId) updateState(updates);
  };
  const isKilled = () => myRun !== runId || state.status === 'KILLED';
  const getApprovalPromise = () => new Promise((resolve) => { approvalResolver = resolve; });

  runAgentLoop(goal, scopedUpdate, sendToExtension, getApprovalPromise, isKilled, { maxSteps })
    .catch((e) => scopedUpdate({ status: 'ERROR', currentAction: e.message }));
}

wss.on('connection', (ws) => {
  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch (e) {
      return; // ignore malformed JSON
    }

    if (msg.type === MessageTypes.HELLO) {
      if (msg.role === 'ui') { uiClient = ws; broadcastState(); }
      if (msg.role === 'extension') { extClient = ws; }
      return;
    }

    // ── Messages from the extension ──
    if (ws === extClient) {
      if (msg.type === 'tab_armed') {
        armedTab = msg.url || String(msg.tabId);
        updateState({ armedTab });
        return;
      }
      if (msg.type === 'tab_disarmed') {
        armedTab = null;
        updateState({ armedTab: null });
        // If the tab was lost mid-run (closed, debugger detached, replaced), stop the run.
        if (msg.reason !== 'backend_kill' && (state.status === 'RUNNING' || state.status === 'PAUSED')) {
          updateState({
            status: 'KILLED',
            phase: 'DONE',
            currentAction: `Tab disarmed (${msg.reason}). Run stopped.`,
            pendingApproval: null
          });
          rejectPendingApproval();
        }
        return;
      }
      return; // replies and pings are handled elsewhere or ignored
    }

    // ── Messages from the UI ──
    if (ws === uiClient) {
      if (msg.type === MessageTypes.START_AGENT) {
        // Block parallel loops
        if (state.status === 'RUNNING' || state.status === 'PAUSED') return;
        if (typeof msg.goal !== 'string' || !msg.goal.trim()) return;

        // Agent acts only on an armed tab (mock mode may run without one)
        if (!armedTab && process.env.MOCK_LLM !== 'true') {
          updateState({ currentAction: 'No armed tab. Open the extension popup and click "Arm this tab".' });
          return;
        }

        const maxSteps = Math.min(Math.max(Number(msg.maxSteps) || 0, 1), 100) || undefined;
        startRun(msg.goal.trim(), maxSteps);
      }

      if (msg.type === MessageTypes.STOP_AGENT) {
        updateState({ status: 'KILLED', phase: 'DONE', currentAction: 'Killed by user', pendingApproval: null });
        if (extClient && extClient.readyState === 1) {
          extClient.send(JSON.stringify({ type: MessageTypes.EXT_DISARM }));
        }
        rejectPendingApproval();
      }

      if (msg.type === MessageTypes.APPROVE_ACTION) {
        if (approvalResolver) { approvalResolver(true); approvalResolver = null; }
      }

      if (msg.type === MessageTypes.DENY_ACTION) {
        if (approvalResolver) { approvalResolver(false); approvalResolver = null; }
      }
    }
  });

  ws.on('close', () => {
    if (ws === uiClient) uiClient = null;
    if (ws === extClient) {
      extClient = null;
      armedTab = null;
      updateState({ armedTab: null });
    }
  });
});

console.log(`[Backend] Hub running on ws://${HOST}:${PORT}`);