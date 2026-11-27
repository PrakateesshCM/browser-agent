# SAFETY.md

## Principle
Safety controls are enforced in Node.js code before actions execute—never left solely to system-prompt instructions. Every run executes inside an ephemeral Solari cloud sandbox with no access to the user's local browser profile or cookies.

## 1. Guardrails (Code-Enforced)
- **Human approval gates (`src/agent/loop.js`):** Clicking any element whose label matches `GATE_RE` (`pay`, `payment`, `purchase`, `buy now`, `place order`, `checkout`, `delete`, `submit`, `send application`, `donate`) pauses execution and requires explicit Approve/Deny in the UI. Denial halts the run and closes the browser.
- **Domain allowlist (`src/agent/solari.js`):** When `ALLOWED_DOMAINS` is set in `.env`, `navigate()` blocks unlisted domains and `guardUrl()` resets the page to `about:blank` if a click or redirect leaves allowed hosts.
- **SSRF / private-network block (`src/agent/solari.js`):** `PRIVATE_HOST_RE` blocks navigation to `localhost`, `127.*`, `10.*`, `172.16-31.*`, `192.168.*`, `169.254.*`, `0.0.0.0`, and `[::1]`, as well as non-`http(s)` schemes (`file://`, `javascript:`).
- **Loopback-only backend (`src/agent/server.js`):** Server refuses to start if `HOST` is not `127.0.0.1`, `localhost`, or `::1`.
- **Prompt-injection isolation (`src/agent/loop.js`):** All page and web tool outputs are wrapped in `<untrusted_page_content>` / `<untrusted_web_content>`, fake closing tags are stripped (`[tag removed]`), and `INJECTION_RE` flags suspicious payloads with a `SECURITY NOTICE` and `injection_suspected` audit event.
- **Step budget (`src/agent/loop.js`):** Every run enforces `MAX_STEPS` (default 40, capped at 100 from UI) and terminates cleanly when exhausted.
- **Password redaction (`src/agent/loop.js`):** Text typed into `type=password` fields is replaced with `[redacted]` in UI traces and JSONL logs.

## 2. Hard Kill Switch
- Clicking **TERMINATE** (with 2-step confirmation) in the UI sends `stop_agent` to `src/agent/server.js`.
- The backend immediately marks the run `KILLED`, calls `activeToolbox.close()` to tear down the Solari cloud browser even mid-call, rejects any pending approval promise, and stops the loop from issuing any further LLM or tool calls.
- Verified in `tests/kill-switch.test.js`.

## 3. Live Monitoring
- The React UI (`src/ui/src/App.tsx`) streams live JPEG screenshots from Solari after every browser action (`snapshot`, `click`, `type`, `press_key`, `select_option`, `navigate`, `scroll`) alongside the active URL, step counter, live action trace, agent thoughts, token count, and estimated cost.

## 4. Audit Trail
- Every run writes an append-only JSONL log to `traces/run-<timestamp>.jsonl` (one JSON event per line).
- Logged events: `run_start`, `llm_response`, `llm_error`, `tool_call`, `tool_result`, `tool_error`, `gate_triggered`, `approval_requested`, `approval_granted`, `approval_denied`, `injection_suspected`, `kill_switch`, `max_steps`, `finish`, `error`, `run_end`.
- Base64 screenshots are stripped from audit logs to keep trace files compact and inspectable.

## Not Guardrails
- System-prompt instructions alone.
- UI warnings that do not block execution.

## Automated Verification
Run `npm test` to execute all 9 guardrail and trap-pack tests in `tests/`.
