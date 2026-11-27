import { WebSocketServer } from 'ws';
import { MessageTypes, createInitialState } from '../shared/protocol.js';
import { runAgentLoop } from './loop.js';
import { createBrowserSession } from './solari.js';
import { createKeenable } from './keenable.js';
import 'dotenv/config';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const PORT = Number(process.env.PORT ?? 8765);
const HOST = process.env.HOST ?? '127.0.0.1';

if (!LOOPBACK_HOSTS.has(HOST)) {
  throw new Error(`Refusing to bind to non-loopback host "${HOST}". Use 127.0.0.1, localhost, or ::1.`);
}

const wss = new WebSocketServer({ host: HOST, port: PORT });

let uiClient = null;
let state = createInitialState();
let approvalResolver = null; // Holds the resolve function for the loop
let runId = 0;               // Identifies the current run; older loops become stale
let activeToolbox = null;    // The current run's browser + web tools, so STOP can close it

function broadcastState() {
  if (uiClient && uiClient.readyState === 1) {
    uiClient.send(JSON.stringify({ type: MessageTypes.STATE_UPDATE, state }));
  }
}

export function updateState(updates) {
  state = { ...state, ...updates };
  broadcastState();
}

// One Solari cloud browser + Keenable client per run.
function createToolbox() {
  const browser = createBrowserSession();
  const keenable = createKeenable();
  return {
    async execute(name, args) {
      try {
        switch (name) {
          case 'snapshot':      return await browser.snapshot();
          case 'click':         return await browser.click(args.ref);
          case 'type':          return await browser.type(args.ref, args.text);
          case 'press_key':     return await browser.pressKey(args.key);
          case 'select_option': return await browser.selectOption(args.ref, args.value);
          case 'navigate':      return await browser.navigate(args.url);
          case 'scroll':        return await browser.scroll(args.dy);
          case 'web_search':    return await keenable.search(args.query, { site: args.site, maxResults: args.max_results });
          case 'read_page':     return await keenable.readPage(args.url, args.prompt);
          default:              return { error: `Unknown tool: ${name}` };
        }
      } catch (e) {
        return { error: e.message, fatal: Boolean(e.fatal) };
      }
    },
    close: () => browser.close(),
  };
}

function rejectPendingApproval() {
  if (approvalResolver) { approvalResolver(false); approvalResolver = null; }
}

function startRun(goal, maxSteps) {
  const myRun = ++runId;

  // Reset state for the new run
  state = {
    ...createInitialState(),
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

  const toolbox = createToolbox();
  activeToolbox = toolbox;

  runAgentLoop(goal, scopedUpdate, toolbox, getApprovalPromise, isKilled, { maxSteps })
    .catch((e) => scopedUpdate({ status: 'ERROR', currentAction: e.message }))
    .finally(() => { if (activeToolbox === toolbox) activeToolbox = null; });
}

wss.on('connection', (ws) => {
  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return; // ignore malformed JSON
    }

    if (msg.type === MessageTypes.HELLO) {
      if (msg.role === 'ui') { uiClient = ws; broadcastState(); }
      return;
    }

    // ── Messages from the UI ──
    if (ws === uiClient) {
      if (msg.type === MessageTypes.START_AGENT) {
        // Block parallel loops
        if (state.status === 'RUNNING' || state.status === 'PAUSED') return;
        if (typeof msg.goal !== 'string' || !msg.goal.trim()) return;

        // Real runs need a Solari key. MOCK_LLM=true allows a UI-only demo with a fake browser.
        if (!process.env.SOLARI_API_KEY && process.env.MOCK_LLM !== 'true') {
          updateState({ currentAction: 'SOLARI_API_KEY is not set in .env. Set it, or use MOCK_LLM=true for a UI-only demo.' });
          return;
        }

        const maxSteps = Math.min(Math.max(Number(msg.maxSteps) || 0, 1), 100) || undefined;
        startRun(msg.goal.trim(), maxSteps);
      }

      if (msg.type === MessageTypes.STOP_AGENT) {
        updateState({ status: 'KILLED', phase: 'DONE', currentAction: 'Killed by user', pendingApproval: null });
        // Hard stop: close the cloud browser right now, even if the loop is mid-call.
        if (activeToolbox) activeToolbox.close().catch(() => {});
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
  });
});

console.log(`[Backend] Hub running on ws://${HOST}:${PORT}`);
