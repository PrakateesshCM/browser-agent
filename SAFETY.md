# SAFETY.md

## Principle
Safety controls are enforced deterministically in Node.js code before actions execute—never left solely to system-prompt instructions. Every browser run executes inside an ephemeral Solari cloud sandbox with zero access to the user's local browser profile, cookies, or filesystem outside `TRACE_DIR`.

## 1. Guardrails (Code-Enforced)

- **Irreversible action gates — click + live DOM (`src/agent/loop.js`, `src/agent/solari.js`):**
  - Before any `click`, the loop checks both the snapshot ref label and a fresh live DOM read via `inspectRef()` against `GATE_RE` (`pay`, `payment`, `pay now`, `purchase`, `buy now`, `place order`, `complete order/purchase`, `checkout`, `delete`, `submit`, `send application`, `donate`).
  - Live DOM re-verification prevents single-page-app (SPA) bypasses where an element mutates from `"Continue"` to `"Place Order"` in place after the snapshot.
  - Triggering the gate pauses execution and requires explicit Approve/Deny in the UI (or terminal prompt in interactive CLI). Denial halts the run and closes the browser immediately.
- **Enter-key form submission gate (`src/agent/loop.js`, `src/agent/solari.js`):**
  - Before `press_key("Enter")` or `NumpadEnter`, `inspectActiveElement()` inspects the focused element and any enclosing form's submit button.
  - Sensitive form submissions trigger the same human approval gate, while ordinary search inputs (`Search`) continue uninterrupted without sacrificing autonomy.
- **Fail-closed unattended CLI mode (`src/agent/run.js`):**
  - Passing `--unattended` (or running without a TTY, such as from cron) automatically denies any triggered approval gate, halts cleanly with exit code `2`, and tears down the browser instead of hanging or proceeding blindly.
- **Unified SSRF & private-network firewall (`src/agent/solari.js`, `src/agent/keenable.js`):**
  - `validatePublicUrl()` blocks non-`http(s)` schemes (`file://`, `javascript:`, `data:`) and private/local hosts (`localhost`, `*.localhost`, `*.local`, `127.*`, `10.*`, `172.16–31.*`, `192.168.*`, `169.254.*`, `0.*`, IPv6 loopback/unspecified/mapped/ULA/link-local).
  - Enforced pre-navigation in `navigate()`, post-action/post-redirect in `guardUrl()` (which resets blocked pages to `about:blank`), on `target="_blank"` popups, and on Keenable `read_page()` requests and final redirected URLs.
- **Domain allowlist parity (`src/agent/solari.js`, `src/agent/keenable.js`):**
  - When `ALLOWED_DOMAINS` is set in `.env`, both Solari (`navigate`, `guardUrl`, popups) and Keenable (`read_page`, `web_search` `site` and result filtering) restrict access strictly to listed hosts and their subdomains—blocking lookalikes (e.g., `notexample.com`) and preventing prompt-injection exfiltration via `read_page`.
- **Loopback & WebSocket hardening (`src/agent/server.js`):**
  - Server refuses to bind if `HOST` is not `127.0.0.1`, `localhost`, or `::1`.
  - HTTP `upgrade` validates the `Origin` header (loopback origins only by default, or explicit `ALLOWED_ORIGINS`), rejecting cross-site WebSocket hijacking attempts with `403 Forbidden`.
  - Optional `AGENT_SHARED_TOKEN` authentication is verified on `HELLO` using constant-time `crypto.timingSafeEqual` (closing invalid clients with code `1008`). Incoming payloads are capped at `256 KB`.
- **Prompt-injection isolation (`src/agent/loop.js`):**
  - All page and web outputs are wrapped in `<untrusted_page_content>` or `<untrusted_web_content>`, forged closing tags are stripped (`[tag removed]`), and `INJECTION_RE` prepends a `SECURITY NOTICE` while recording an `injection_suspected` audit event.
- **Fail-closed configuration, timeouts & step budget (`src/agent/llm.js`, `src/agent/loop.js`, `src/agent/solari.js`):**
  - When `MOCK_LLM=false` and no LLM keys are configured, `callLLM()` throws a fatal error instead of silently executing fake mock actions against a live browser.
  - Every run enforces `MAX_STEPS` (default `40`, capped at `100`), per-request LLM timeouts (`LLM_TIMEOUT_MS`, default `45s`), strict ref/text/scroll validation, and rolling context pruning for older snapshots and web results.
- **Password redaction (`src/agent/loop.js`):**
  - Text typed into `type=password` fields (verified against both snapshot metadata and live DOM) is replaced with `[redacted]` in UI traces and JSONL audit logs.

## 2. Hard Kill Switch
- **Web UI (`src/ui/src/App.tsx`, `src/agent/server.js`):** Clicking **TERMINATE** (2-step confirmation, active only while `RUNNING` or `PAUSED`) sends `stop_agent`.
- **Headless CLI (`src/agent/run.js`):** Sending `SIGINT` (Ctrl+C) or `SIGTERM` triggers the exact same teardown path.
- **Execution teardown:** The backend immediately marks the run `KILLED`, fires `AbortController.abort()` to cancel in-flight LLM/Keenable HTTP requests and retry sleeps in milliseconds, calls `activeToolbox.close()` to destroy the ephemeral Solari cloud browser mid-call, rejects any pending approval promise, and records a `kill_switch` event in the JSONL audit log.
- Verified in `tests/kill-switch.test.js` and `tests/hardening.test.js`.

## 3. Live Monitoring
- The React dashboard (`src/ui/src/App.tsx`) streams live JPEG screenshots from Solari after every browser action (`snapshot`, `click`, `type`, `press_key`, `select_option`, `navigate`, `scroll`) alongside connection status, active URL, execution phase (`PLAN` → `ACT` → `CHECK` → `DONE`), step counter, live action trace, agent thoughts, active model, token count, and estimated cost.

## 4. Audit Trail
- Every run writes an append-only JSONL log to `traces/run-<timestamp>.jsonl` (one JSON event per line).
- Logged events: `run_start`, `llm_response`, `llm_error`, `tool_call`, `tool_result`, `tool_error`, `gate_triggered`, `approval_requested`, `approval_granted`, `approval_denied`, `injection_suspected`, `kill_switch`, `max_steps`, `finish`, `error`, `run_end`.
- Base64 screenshots and password inputs are stripped before logging so traces stay compact and safe to inspect or commit.

## Not Guardrails
- System-prompt instructions alone.
- UI warnings that do not block backend execution.

## Automated Verification
Run `npm test` to execute all **15** automated guardrail, SSRF, kill-switch, WebSocket, and Trap Pack regression tests in `tests/`.
