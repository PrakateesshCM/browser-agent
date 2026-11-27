export const MessageTypes = {
  // Handshake
  HELLO: 'hello',
  
  // UI -> Backend
  START_AGENT: 'start_agent',
  STOP_AGENT: 'stop_agent',
  APPROVE_ACTION: 'approve_action',
  DENY_ACTION: 'deny_action',
  
  // Backend -> Extension (Browser Control)
  EXT_ARM_TAB: 'ext_arm_tab',
  EXT_SNAPSHOT: 'ext_snapshot',
  EXT_CLICK: 'ext_click',
  EXT_TYPE: 'ext_type',
  EXT_DISARM: 'ext_disarm',
  
  // Backend -> UI (State Broadcast)
  STATE_UPDATE: 'state_update',
  
  // Extension -> Backend (Results)
  ACTION_RESULT: 'action_result'
};

// Standardized state object broadcasted from backend to UI
export const createInitialState = () => ({
  status: 'IDLE', // IDLE | RUNNING | PAUSED | KILLED | ERROR
  phase: 'IDLE',  // IDLE | PLAN | ACT | CHECK | REPORT
  step: 0,
  maxSteps: 40,
  armedTab: null,
  currentAction: 'Awaiting command...',
  messages: [],
  trace: [],
  thoughts: [],
  pendingApproval: null,
  telemetry: { tokens: '0', cost: '$0.00', model: 'gemini-3.8-flash' }
});