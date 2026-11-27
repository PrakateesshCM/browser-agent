# your-agent

Tab-scoped browser agent with visible guardrails and a hard kill switch.

- Track: Browser Agent (T4)
- Demo task: TODO
- Autonomy: runs observe-decide-act loop; human approves irreversible actions.

## Run

    npm install
    cp .env.example .env
    npm run dev

Load src/extension/ in chrome://extensions (Developer mode).
Open a page, click the extension, then click Arm this tab.

## Honest limits

- Only armed tabs; agent cannot self-arm.
- Requires logged-in session (no login automation by design).
- Chrome only; canvas/iframe not handled yet.
- Free-tier rate limits apply.

See AGENT.md, SAFETY.md, traces/, tests/.
