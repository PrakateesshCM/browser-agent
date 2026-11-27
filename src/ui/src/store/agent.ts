import { create } from 'zustand';
// @ts-expect-error The shared protocol is implemented as JavaScript without declarations.
import { MessageTypes, createInitialState } from '../../../shared/protocol';

let ws: WebSocket | null = null;

// Only sends if the socket is open. Returns false otherwise.
function send(obj: unknown): boolean {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
    return true;
  }
  return false;
}

interface AgentState {
  status: string;
  phase: string;
  step: number;
  maxSteps: number;
  activeUrl: string | null;
  screenshot: string | null;
  currentAction: string;
  messages: { role: 'user' | 'agent'; text: string }[];
  trace: { n: number; t: string; text: string; kind: 'ok' | 'warn' | 'err' | 'info' }[];
  thoughts: { n: number; text: string }[];
  pendingApproval: { title: string; detail: string } | null;
  telemetry: { tokens: string; cost: string; model: string };
  settings: { maxSteps: number };

  startAgent: (goal: string) => void;
  kill: () => void;
  approve: () => void;
  deny: () => void;
  updateSettings: (s: Partial<AgentState['settings']>) => void;
}

export const useAgent = create<AgentState>((set, get) => {
  function connect() {
    ws = new WebSocket(`ws://${location.host}/ws`);
    ws.onopen = () => send({ type: MessageTypes.HELLO, role: 'ui' });
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === MessageTypes.STATE_UPDATE) set({ ...msg.state });
      } catch {
        // Ignore malformed payloads
      }
    };
    ws.onclose = () => {
      set({ currentAction: 'Backend disconnected. Retrying...' });
      setTimeout(connect, 2000);
    };
    ws.onerror = () => ws?.close();
  }
  connect();

  return {
    ...createInitialState(),
    settings: { maxSteps: 40 },

    startAgent: (goal) => {
      const ok = send({ type: MessageTypes.START_AGENT, goal, maxSteps: get().settings.maxSteps });
      if (!ok) set({ currentAction: 'Backend not connected' });
    },
    kill: () => { send({ type: MessageTypes.STOP_AGENT }); },
    approve: () => { send({ type: MessageTypes.APPROVE_ACTION }); },
    deny: () => { send({ type: MessageTypes.DENY_ACTION }); },
    updateSettings: (s) => set((state) => ({ settings: { ...state.settings, ...s } })),
  };
});
