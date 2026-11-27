# SAFETY.md

## Principle
Agent acts only on a tab the user explicitly armed. Enforced in code.

## Guardrails
- Tab arming: popup-only; backend cannot trigger arm.
- Kill switch: STOP button -> chrome.debugger.detach.
- Approval gates: payment, delete, submit patterns pause for human.
- Command allowlist: unknown types rejected.
- Single armed tab: arming a second auto-disarms the first.
- Loopback only WS.
- Shared token handshake.
- Step budget: MAX_STEPS per run.

## Audit trail
traces/*.jsonl, one event per line.
Events: arm, tool_call, approval_requested, approval_granted, kill_switch, finish, error.

## Not guardrails
- System-prompt instructions.
- UI warnings that do not change execution.
