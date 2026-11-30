import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { MessageTypes, createInitialState } from '../shared/protocol.js';
import { runAgentLoop } from './loop.js';
import { createBrowserSession } from './solari.js';
import { createKeenable } from './keenable.js';
import 'dotenv/config';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const LOOPBACK_ORIGIN_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const PORT = Number(process.env.PORT ?? 8765);
const HOST = process.env.HOST ?? '127.0.0.1';
const MAX_WS_PAYLOAD = 256 * 1024;

if (!LOOPBACK_HOSTS.has(HOST)) {
  throw new Error(`Refusing to bind to non-loopback host "${HOST}". Use 127.0.0.1, localhost, or ::1.`);
}

function getAllowedOrigins() {
  return (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function isAllowedOrigin(origin) {
  const explicit = getAllowedOrigins();
  if (explicit.length > 0) {
    return Boolean(origin && explicit.includes(origin));
  }
  // Non-browser local clients (CLI/tests) omit Origin; browsers always send it.
  if (!origin) return true;
  try {
    const u = new URL(origin);
    return (u.protocol === 'http:' || u.protocol === 'https:') && LOOPBACK_ORIGIN_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function safeTokenEqual(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, status: state.status }));
    return;
  }
  res.writeHead(426, { 'Content-Type': 'text/plain' });
  res.end('WebSocket upgrade required');
});

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_WS_PAYLOAD });

server.on('upgrade', (req, socket, head) => {
  const origin = req.headers.origin;
  if (!isAllowedOrigin(origin)) {
    console.warn(`[Backend] Rejected WebSocket upgrade from disallowed Origin: ${origin}`);
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

let uiClient = null;
let state = createInitialState();
let approvalResolver = null; // Holds the resolve function for the loop
let runId = 0; // Identifies the current run; older loops become stale
let activeToolbox = null; // The current run's browser + web tools, so STOP can close it
let activeController = null; // AbortController for instant cancellation of LLM/HTTP/browser calls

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
function createToolbox(signal) {
  const browser = createBrowserSession({ signal });
  const keenable = createKeenable({ signal });
  return {
    async execute(name, args) {
      try {
        switch (name) {
          case 'snapshot':
            return await browser.snapshot();
          case 'click':
            return await browser.click(args.ref);
          case 'type':
            return await browser.type(args.ref, args.text);
          case 'press_key':
            return await browser.pressKey(args.key);
          case 'select_option':
            return await browser.selectOption(args.ref, args.value);
          case 'navigate':
            return await browser.navigate(args.url);
          case 'scroll':
            return await browser.scroll(args.dy);
          case 'web_search':
            return await keenable.search(args.query, { site: args.site, maxResults: args.max_results });
          case 'read_page':
            return await keenable.readPage(args.url, args.prompt);
          default:
            return { error: `Unknown tool: ${name}` };
        }
      } catch (e) {
        return { error: e.message, fatal: Boolean(e.fatal) };
      }
    },
    inspectRef: (ref) => browser.inspectRef(ref),
    inspectActiveElement: () => browser.inspectActiveElement(),
    close: () => browser.close(),
  };
}

function rejectPendingApproval() {
  if (approvalResolver) {
    approvalResolver(false);
    approvalResolver = null;
  }
}

function startRun(goal, maxSteps) {
  const myRun = ++runId;
  const controller = new AbortController();
  activeController = controller;

  // Reset state for the new run
  state = {
    ...createInitialState(),
    status: 'RUNNING',
    phase: 'PLAN',
    messages: [{ role: 'user', text: goal }],
  };
  broadcastState();

  // A stale loop (from an earlier run) can no longer change state
  const scopedUpdate = (updates) => {
    if (myRun === runId) updateState(updates);
  };
  const isKilled = () => myRun !== runId || state.status === 'KILLED' || controller.signal.aborted;
  const getApprovalPromise = () =>
    new Promise((resolve) => {
      approvalResolver = resolve;
    });

  const toolbox = createToolbox(controller.signal);
  activeToolbox = toolbox;

  runAgentLoop(goal, scopedUpdate, toolbox, getApprovalPromise, isKilled, {
    maxSteps,
    signal: controller.signal,
  })
    .catch((e) => {
      if (!isKilled()) scopedUpdate({ status: 'ERROR', phase: 'DONE', currentAction: e.message });
    })
    .finally(() => {
      if (activeToolbox === toolbox) activeToolbox = null;
      if (activeController === controller) activeController = null;
    });
}

function killActiveRun(reason = 'Killed by user') {
  updateState({ status: 'KILLED', phase: 'DONE', currentAction: reason, pendingApproval: null });
  if (activeController) activeController.abort();
  // Hard stop: close the cloud browser right now, even if the loop is mid-call.
  if (activeToolbox) activeToolbox.close().catch(() => {});
  rejectPendingApproval();
}

wss.on('connection', (ws) => {
  ws.on('error', (err) => {
    console.warn(`[Backend] WebSocket client error: ${err.message}`);
  });

  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return; // ignore malformed JSON
    }

    if (msg.type === MessageTypes.HELLO) {
      if (msg.role !== 'ui') return;
      const requiredToken = process.env.AGENT_SHARED_TOKEN;
      if (requiredToken && !safeTokenEqual(msg.token, requiredToken)) {
        ws.close(1008, 'Invalid authentication token');
        return;
      }
      uiClient = ws;
      broadcastState();
      return;
    }

    // ── Messages from the authenticated UI ──
    if (ws === uiClient) {
      if (msg.type === MessageTypes.START_AGENT) {
        // Block parallel loops
        if (state.status === 'RUNNING' || state.status === 'PAUSED') return;
        if (typeof msg.goal !== 'string' || !msg.goal.trim()) return;

        // Real runs need Solari + local Ollama configured. MOCK_LLM=true allows a UI-only demo.
        if (process.env.MOCK_LLM !== 'true') {
          if (!process.env.SOLARI_API_KEY) {
            updateState({
              currentAction: 'SOLARI_API_KEY is not set in .env. Set it, or use MOCK_LLM=true for a UI-only demo.',
            });
            return;
          }
          if (!process.env.OLLAMA_BASE_URL || !process.env.OLLAMA_MODEL) {
            updateState({
              currentAction:
                'Ollama is not configured in .env. Set OLLAMA_BASE_URL and OLLAMA_MODEL, or use MOCK_LLM=true.',
            });
            return;
          }
        }

        const parsedSteps = Number(msg.maxSteps);
        const maxSteps =
          Number.isFinite(parsedSteps) && parsedSteps >= 1
            ? Math.min(Math.floor(parsedSteps), 100)
            : undefined;
        startRun(msg.goal.trim(), maxSteps);
      }

      if (msg.type === MessageTypes.STOP_AGENT) {
        killActiveRun('Killed by user');
      }

      if (msg.type === MessageTypes.APPROVE_ACTION) {
        if (approvalResolver) {
          approvalResolver(true);
          approvalResolver = null;
        }
      }

      if (msg.type === MessageTypes.DENY_ACTION) {
        if (approvalResolver) {
          approvalResolver(false);
          approvalResolver = null;
        }
      }
    }
  });

  ws.on('close', () => {
    if (ws === uiClient) uiClient = null;
  });
});

function shutdown() {
  if (activeController) activeController.abort();
  const cleanup = activeToolbox ? activeToolbox.close().catch(() => {}) : Promise.resolve();
  cleanup.finally(() => {
    wss.close();
    server.close(() => process.exit(0));
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  console.log(`[Backend] Hub running on ws://${HOST}:${PORT}`);
});