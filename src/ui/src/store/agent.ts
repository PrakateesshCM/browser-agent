import { create } from 'zustand';
// @ts-expect-error The shared protocol is implemented as JavaScript without declarations.
import { MessageTypes, createInitialState } from '../../../shared/protocol';

let ws: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

// Only sends if the socket is open. Returns false otherwise.
function send(obj: unknown): boolean {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
    return true;
  }
  return false;
}

interface AgentState {
  connected: boolean;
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
  const token = (import.meta.env.VITE_AGENT_SHARED_TOKEN as string | undefined)?.trim() || undefined;

  function scheduleReconnect() {
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, 2000);
  }

  function connect() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${proto}//${location.host}/ws`);
    ws = socket;

    socket.onopen = () => {
      set({ connected: true });
      send({ type: MessageTypes.HELLO, role: 'ui', ...(token ? { token } : {}) });
    };

    socket.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === MessageTypes.STATE_UPDATE) {
          set({ ...msg.state, connected: true });
        }
      } catch {
        // Ignore malformed payloads
      }
    };

    socket.onclose = (event) => {
      if (ws === socket) ws = null;
      if (event.code === 1008) {
        set({
          connected: false,
          currentAction: 'WebSocket auth rejected. Match VITE_AGENT_SHARED_TOKEN in src/ui/.env with AGENT_SHARED_TOKEN.',
        });
        return;
      }
      set({ connected: false, currentAction: 'Backend disconnected. Retrying...' });
      scheduleReconnect();
    };

    socket.onerror = () => {
      socket.close();
    };
  }

  connect();

  return {
    ...createInitialState(),
    connected: false,
    settings: { maxSteps: 40 },

    startAgent: (goal) => {
      const ok = send({ type: MessageTypes.START_AGENT, goal, maxSteps: get().settings.maxSteps });
      if (!ok) set({ currentAction: 'Backend not connected' });
    },
    kill: () => {
      send({ type: MessageTypes.STOP_AGENT });
    },
    approve: () => {
      send({ type: MessageTypes.APPROVE_ACTION });
    },
    deny: () => {
      send({ type: MessageTypes.DENY_ACTION });
    },
    updateSettings: (s) => set((state) => ({ settings: { ...state.settings, ...s } })),
  };
});
