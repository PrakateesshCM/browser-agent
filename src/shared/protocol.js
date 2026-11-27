export const MessageTypes = {
  HELLO: 'hello',
  START_AGENT: 'start_agent',
  STOP_AGENT: 'stop_agent',
  APPROVE_ACTION: 'approve_action',
  DENY_ACTION: 'deny_action',
  EXT_ARM_TAB: 'ext_arm_tab',
  EXT_SNAPSHOT: 'ext_snapshot',
  EXT_CLICK: 'ext_click',
  EXT_TYPE: 'ext_type',
  EXT_DISARM: 'ext_disarm',
  STATE_UPDATE: 'state_update',
  ACTION_RESULT: 'action_result'
}

export const createInitialState = () => ({
  status: 'IDLE',
  phase: 'IDLE',
  step: 0,
  maxSteps: 40,
  armedTab: null,
  currentAction: 'Awaiting command...',
  messages: [],
  trace: [],
  thoughts: [], // <-- Crucial fix
  pendingApproval: null,
  telemetry: { tokens: '0', cost: '$0.00', model: 'gemini-3.8-flash' }
})
