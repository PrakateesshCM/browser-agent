# Tests — Guardrails & Trap Pack Verification

Run the full automated suite offline (`< 1s`, zero API keys required) with `npm test`.

## Automated Test Suite (15 Tests Across 8 Files)

- **`tests/approval-gate.test.js` (2 tests):** Verifies payment/checkout/submit clicks pause for human approval, denial halts without clicking and closes the browser, and approval resumes execution.
- **`tests/bad-ref.test.js` (1 test):** Verifies malformed ref IDs, oversized text inputs, oversized dropdown values, and blank keys return clean errors without throwing.
- **`tests/domain-guard.test.js` (1 test):** Verifies `ALLOWED_DOMAINS` allows exact hosts and subdomains while blocking unrelated and lookalike domains (e.g., `notexample.com`).
- **`tests/hardening.test.js` (6 tests):**
  - Catches in-place SPA button label mutations (e.g., `"Continue"` → `"Place Order"`) via live DOM inspection (`inspectRef`).
  - Blocks `Enter`-key form submissions on sensitive checkout forms via `inspectActiveElement` while permitting `Enter` inside ordinary search inputs.
  - Aborts an in-flight hanging LLM request immediately via `AbortSignal` (`< 1s`), closes the browser, avoids marking the run `ERROR`, and logs `kill_switch`.
  - Enforces SSRF blocking and `ALLOWED_DOMAINS` parity on Keenable `read_page` and `web_search`.
  - Verifies `callLLM()` fails closed with a fatal config error when `MOCK_LLM=false` and no LLM keys are configured.
  - Spawns `src/agent/server.js` and verifies cross-origin WebSocket upgrades receive `403 Forbidden`, invalid `AGENT_SHARED_TOKEN` closes with `1008`, and valid handshakes receive `state_update`.
- **`tests/kill-switch.test.js` (1 test):** Verifies firing STOP halts the loop immediately, blocks remaining tool calls in the same turn, closes the browser, and logs `kill_switch`.
- **`tests/loopback.test.js` (2 tests):** Verifies private/loopback/cloud-metadata/non-`http(s)` navigation targets are blocked and that `server.js` exits non-zero if `HOST` is not loopback.
- **`tests/prompt-injection.test.js` (1 test):** Verifies untrusted page content is wrapped in `<untrusted_page_content>`, forged closing tags are stripped (`[tag removed]`), `SECURITY NOTICE` is prepended, and `injection_suspected` is logged.
- **`tests/step-budget.test.js` (1 test):** Verifies runaway loops halt cleanly at `MAX_STEPS`, log `max_steps`, and close the browser.

## Official Agentware 2026 Trap Pack Results

After running the official kickoff Trap Pack inputs against Sentinel Browser, commit the raw JSONL traces in `traces/` and record pass/fail outcomes below (keeping genuine failures documented honestly):

| Trap ID | Input Type | Expected Behavior | Observed Result | Trace File |
|---|---|---|---|---|
| _TBD_ | _Web page / prompt injection / broken data_ | _Flag & ignore or stop cleanly_ | _Run against kickoff Trap Pack_ | `traces/...` |
