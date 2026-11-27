export const MessageTypes = {
  // Handshake
  HELLO: 'hello',

  // UI -> Backend
  START_AGENT: 'start_agent',
  STOP_AGENT: 'stop_agent',
  APPROVE_ACTION: 'approve_action',
  DENY_ACTION: 'deny_action',

  // Backend -> UI (State Broadcast)
  STATE_UPDATE: 'state_update',
};

// Standardized state object broadcasted from backend to UI
export const createInitialState = () => ({
  status: 'IDLE', // IDLE | RUNNING | PAUSED | KILLED | ERROR
  phase: 'IDLE',  // IDLE | PLAN | ACT | CHECK | DONE
  step: 0,
  maxSteps: 40,
  activeUrl: null,
  screenshot: null,
  currentAction: 'Awaiting command...',
  messages: [],
  trace: [],
  thoughts: [],
  pendingApproval: null,
  telemetry: { tokens: '0', cost: '$0.00', model: '-' },
});
