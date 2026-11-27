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
    const id = Date.now().toString();
    const payload = { ...msg, id };
    
    const handler = (data) => {
      try {
        const reply = JSON.parse(data);
        if (reply.id === id) {
          extClient.off('message', handler);
          resolve(reply);
        }
      } catch (e) {}
    };
    extClient.on('message', handler);
    extClient.send(JSON.stringify(payload));
    
    setTimeout(() => {
      extClient.off('message', handler);
      reject(new Error('Extension timeout'));
    }, 10000);
  });
}

wss.on('connection', (ws) => {
  ws.on('message', async (raw) => {
    const msg = JSON.parse(raw.toString());

    if (msg.type === MessageTypes.HELLO) {
      if (msg.role === 'ui') { uiClient = ws; broadcastState(); }
      if (msg.role === 'extension') { extClient = ws; }
      return;
    }

    if (ws === uiClient) {
      if (msg.type === MessageTypes.START_AGENT) {
        // Reset state
        state = { ...createInitialState(), status: 'RUNNING', messages: [{ role: 'user', text: msg.goal }] };
        broadcastState();
        
        // Start loop
        const getApprovalPromise = () => new Promise((resolve) => { approvalResolver = resolve; });
        runAgentLoop(msg.goal, updateState, sendToExtension, getApprovalPromise);
      }
      
      if (msg.type === MessageTypes.STOP_AGENT) {
        updateState({ status: 'KILLED', phase: 'DONE', currentAction: 'Killed by user' });
        if (extClient) extClient.send(JSON.stringify({ type: MessageTypes.EXT_DISARM }));
        if (approvalResolver) { approvalResolver(false); approvalResolver = null; } // Reject pending approval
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
    if (ws === extClient) extClient = null;
  });
});

console.log(`[Backend] Hub running on ws://${HOST}:${PORT}`);
