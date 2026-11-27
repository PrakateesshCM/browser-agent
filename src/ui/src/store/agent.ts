import { create } from 'zustand';
import { MessageTypes, createInitialState } from '../../../shared/protocol';

const ws = new WebSocket('ws://localhost:5173/ws');

interface AgentState {
  status: string;
  phase: string;
  step: number;
  maxSteps: number;
  armedTab: string | null;
  currentAction: string;
  messages: { role: 'user' | 'agent'; text: string }[];
  trace: { n: number; t: string; text: string; kind: 'ok' | 'warn' | 'err' | 'info' }[];
  thoughts: { n: number; text: string }[];
  pendingApproval: { title: string; detail: string } | null;
  telemetry: { tokens: string; cost: string; model: string };
  settings: { geminiKey: string; keenableKey: string; maxSteps: number };
  
  startAgent: (goal: string) => void;
  kill: () => void;
  approve: () => void;
  deny: () => void;
  updateSettings: (s: Partial<AgentState['settings']>) => void;
}

export const useAgent = create<AgentState>((set) => {
  ws.onopen = () => ws.send(JSON.stringify({ type: MessageTypes.HELLO, role: 'ui' }));
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === MessageTypes.STATE_UPDATE) set({ ...msg.state });
  };

  return {
    ...createInitialState(),
    thoughts: [], // Initialize thoughts
    settings: { geminiKey: '', keenableKey: '', maxSteps: 40 },

    startAgent: (goal) => ws.send(JSON.stringify({ type: MessageTypes.START_AGENT, goal })),
    kill: () => ws.send(JSON.stringify({ type: MessageTypes.STOP_AGENT })),
    approve: () => ws.send(JSON.stringify({ type: MessageTypes.APPROVE_ACTION })),
    deny: () => ws.send(JSON.stringify({ type: MessageTypes.DENY_ACTION })),
    updateSettings: (s) => set((state) => ({ settings: { ...state.settings, ...s } })),
  };
});
