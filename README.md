# Sentinel Browser

**An unattended browser agent you can actually walk away from.**

Sentinel Browser is a hybrid **Solari + Keenable** agent built for the **Agentware Hackathon (Track T4: Browser Agent)**. It completes multi-step web tasks on sites with no API—combining fast public page lookup with an ephemeral cloud browser—while enforcing every safety boundary **in Node.js code before execution**, never relying on system prompts alone.

- **Track:** Browser Agent (T4)
- **Execution Modes:** Live visual monitoring UI (`npm run dev`) or headless unattended CLI / cron (`npm run run`)
- **Safety Posture:** Code-enforced guardrails, instant `AbortController` kill switch, live JPEG monitoring, and append-only JSONL audit trails (verified by 15 automated tests)

---

## Code-Enforced Guardrails (Safety First)

Every safety control below runs deterministically in Node.js before an action executes. Prompt instructions are treated as defense-in-depth only, never as a guardrail.

| Guardrail | Attack / Failure Prevented | Enforced In Code | Automated Test |
|---|---|---|---|
| **Irreversible Action Gate (Click + Live DOM)** | Clicking payment, checkout, purchase, delete, donate, or final submit buttons—including SPA nodes that mutate label in place after snapshot | `src/agent/loop.js` (`GATE_RE`) + `src/agent/solari.js` (`inspectRef`) | `tests/approval-gate.test.js`, `tests/hardening.test.js` |
| **Enter-Key Form Submit Gate** | Bypassing click gates by pressing `Enter` inside a checkout/application form (while still permitting `Enter` on ordinary search inputs) | `src/agent/loop.js` + `src/agent/solari.js` (`inspectActiveElement`) | `tests/hardening.test.js` |
| **Hard Kill Switch (Mid-Flight Abort)** | Runaway loops or slow/hanging LLM & HTTP calls continuing after STOP; immediately cancels in-flight requests, rejects approvals, and destroys the cloud browser | `src/agent/server.js`, `src/agent/run.js`, `src/agent/loop.js`, `src/agent/llm.js`, `src/agent/keenable.js` (`AbortController`) | `tests/kill-switch.test.js`, `tests/hardening.test.js` |
| **SSRF & Private Network Firewall** | Navigating or fetching `localhost`, `127.*`, RFC-1918 LAN IPs, AWS/cloud metadata (`169.254.169.254`), IPv6 loopback/ULA, or `file://` / `javascript:` schemes (pre-nav and post-redirect) | `src/agent/solari.js` (`validatePublicUrl`, `guardUrl`) + `src/agent/keenable.js` | `tests/loopback.test.js`, `tests/hardening.test.js` |
| **Domain Allowlist Parity** | Drifting off-scope or exfiltrating page data via `read_page` / redirects / `target="_blank"` popups when `ALLOWED_DOMAINS` is configured (blocks lookalikes like `notexample.com`) | `src/agent/solari.js` (`hostAllowed`, popup guard) + `src/agent/keenable.js` | `tests/domain-guard.test.js`, `tests/hardening.test.js` |
| **Prompt-Injection Isolation** | Indirect prompt injections hidden in web pages hijacking tool calls; wraps external content in `<untrusted_*>` tags, strips forged closing tags, and flags `INJECTION_RE` matches | `src/agent/loop.js` (`untrusted`, `INJECTION_RE`) | `tests/prompt-injection.test.js` |
| **Local Host & WebSocket Hardening** | Network exposure and Cross-Site WebSocket Hijacking (CSWSH); refuses non-loopback `HOST`, enforces loopback `Origin` on HTTP upgrade, supports constant-time `AGENT_SHARED_TOKEN`, caps payload at 256 KB | `src/agent/server.js` (`LOOPBACK_HOSTS`, `isAllowedOrigin`, `timingSafeEqual`) | `tests/loopback.test.js`, `tests/hardening.test.js` |
| **Sandbox & Secret Redaction** | Cookie/profile theft and credential leakage; runs in an ephemeral Solari sandbox with zero local profile access, masks `type=password` values as `[redacted]` in UI and JSONL logs, and fails closed if API keys are missing | `src/agent/solari.js`, `src/agent/loop.js`, `src/agent/llm.js` | `tests/hardening.test.js` |
| **Step Budget & Input Validation** | Infinite loops, malformed refs, oversized inputs, and unbounded context growth; enforces `MAX_STEPS` (capped at 100), strict ref/text/scroll bounds, 45s LLM timeouts, and context pruning | `src/agent/loop.js`, `src/agent/solari.js`, `src/agent/llm.js` | `tests/step-budget.test.js`, `tests/bad-ref.test.js` |

### The 4 Safety Bonus Pillars

1. **Guardrails in Code:** Approval gates (`click` + live DOM + `Enter`), fail-closed unattended CLI mode (`--unattended` auto-denies irreversible gates instead of hanging or guessing), unified SSRF + `ALLOWED_DOMAINS` validation across Solari and Keenable, and prompt-injection isolation.
2. **Hard Kill Switch:** A 2-step **TERMINATE** switch in the UI and `SIGINT`/`SIGTERM` handler in the CLI trigger an `AbortController` that cancels active LLM/HTTP fetches in milliseconds, closes the ephemeral Solari browser mid-call, and writes a `kill_switch` audit event.
3. **Live Visual Monitoring:** The React dashboard streams live JPEG frames from Solari after every browser action alongside active URL, phase (`PLAN` → `ACT` → `CHECK` → `DONE`), step counter, live action trace, agent reasoning, model name, token usage, and estimated cost.
4. **Append-Only Audit Trail:** Every run writes one JSON event per line to `traces/run-<timestamp>.jsonl` (`run_start`, `llm_response`, `llm_error`, `tool_call`, `tool_result`, `tool_error`, `gate_triggered`, `approval_requested`, `approval_granted`, `approval_denied`, `injection_suspected`, `kill_switch`, `max_steps`, `finish`, `error`, `run_end`). Base64 screenshots and passwords are stripped before logging.

See [`SAFETY.md`](./SAFETY.md) for the full threat model and enforcement details.

---

## Quickstart (< 5 Minutes)

### Prerequisites
- **Node.js `>= 20.11.0`** (uses native `node:test`, `fetch`, and `AbortSignal.any`)
