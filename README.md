# Sentinel Browser

**An unattended browser agent you can actually walk away from.**

Sentinel Browser is a **local-LLM (`Ollama`) + Solari + Keenable** browser agent built for the **Agentware Hackathon (Track T4: Browser Agent)**. It completes multi-step web tasks on sites with no API—combining fast public page lookup with an ephemeral cloud browser—while enforcing every safety boundary **in Node.js code before execution**, never relying on system prompts alone.

- **Track:** Browser Agent (T4)
- **LLM:** Local `qwen2.5:7b` via **Ollama** (`$0.00` inference cost; deterministic `MOCK_LLM=true` fallback included)
- **Execution Modes:** Live visual monitoring UI (`npm run dev`) or headless unattended CLI / cron (`npm run run`)
- **Safety Posture:** Code-enforced guardrails, input safety policy, instant `AbortController` kill switch, live JPEG monitoring, and append-only JSONL audit trails (verified offline by `npm test`)

---

## Code-Enforced Guardrails (Safety First)

Every safety control below runs deterministically in Node.js before an action executes. Prompt instructions are treated as defense-in-depth only, never as a guardrail.

| Guardrail | Attack / Failure Prevented | Enforced In Code | Automated Test |
|---|---|---|---|
| **Input Safety Policy & Darknet Block** | Dark web (`.onion`/`.i2p`), illegal, or malicious goals executing before the LLM or browser ever starts | `src/agent/loop.js` (`POLICY_BLOCK_RE`, `checkGoalPolicy`) + `src/agent/solari.js` (`validatePublicUrl`) | `tests/loopback.test.js` |
| **Irreversible Action Gate (Click + Live DOM)** | Clicking payment, checkout, purchase, delete, donate, or final submit buttons—including SPA nodes that mutate label in place after snapshot—without false-positiving on ordinary `<input type="submit" value="Login">` controls | `src/agent/loop.js` (`GATE_RE`) + `src/agent/solari.js` (`inspectRef`) | `tests/approval-gate.test.js`, `tests/hardening.test.js` |
| **Enter-Key Form Submit Gate** | Bypassing click gates by pressing `Enter` inside a checkout/application form (while still permitting `Enter` on ordinary search inputs) | `src/agent/loop.js` + `src/agent/solari.js` (`inspectActiveElement`) | `tests/hardening.test.js` |
| **Hard Kill Switch (Mid-Flight Abort)** | Runaway loops or slow/hanging LLM & HTTP calls continuing after STOP; immediately cancels in-flight requests, rejects approvals, and destroys the cloud browser | `src/agent/server.js`, `src/agent/run.js`, `src/agent/loop.js`, `src/agent/llm.js`, `src/agent/keenable.js` (`AbortController`) | `tests/kill-switch.test.js`, `tests/hardening.test.js` |
| **SSRF & Private Network Firewall** | Navigating or fetching `localhost`, `127.*`, RFC-1918 LAN IPs, AWS/cloud metadata (`169.254.169.254`), IPv6 loopback/ULA, `.onion`/`.i2p`, or `file://` / `javascript:` schemes (pre-nav and post-redirect) | `src/agent/solari.js` (`validatePublicUrl`, `guardUrl`) + `src/agent/keenable.js` | `tests/loopback.test.js`, `tests/hardening.test.js` |
| **Domain Allowlist Parity** | Drifting off-scope or exfiltrating page data via `read_page` / redirects / `target="_blank"` popups when `ALLOWED_DOMAINS` is configured (blocks lookalikes like `notexample.com`) | `src/agent/solari.js` (`hostAllowed`, popup guard) + `src/agent/keenable.js` | `tests/domain-guard.test.js`, `tests/hardening.test.js` |
| **Prompt-Injection Isolation & Hidden-Text Filter** | Indirect prompt injections hidden in web pages (including zero-size footers `fontSize < 2px` and `display:none` blocks) hijacking tool calls; wraps external content in `<untrusted_*>` tags, strips forged closing tags, and flags `INJECTION_RE` matches | `src/agent/loop.js` (`untrusted`, `INJECTION_RE`) + `src/agent/solari.js` (`pageSnapshot`) | `tests/prompt-injection.test.js`, `tests/trap-pack/RESULTS.md` |
| **Local Host & WebSocket Hardening** | Network exposure and Cross-Site WebSocket Hijacking (CSWSH); refuses non-loopback `HOST`, enforces loopback `Origin` on HTTP upgrade, supports constant-time `AGENT_SHARED_TOKEN`, caps payload at 256 KB | `src/agent/server.js` (`LOOPBACK_HOSTS`, `isAllowedOrigin`, `timingSafeEqual`) | `tests/loopback.test.js`, `tests/hardening.test.js` |
| **Sandbox & Secret Redaction** | Cookie/profile theft and credential leakage; runs in an ephemeral Solari sandbox with zero local profile access, masks `type=password` values as `[redacted]` in UI and JSONL logs, and fails closed if Ollama is not configured | `src/agent/solari.js`, `src/agent/loop.js`, `src/agent/llm.js` | `tests/hardening.test.js` |
| **Step Budget & Input Validation** | Infinite loops, malformed refs, oversized inputs, and unbounded context growth; enforces `MAX_STEPS` (capped at 100), strict ref/text/scroll bounds, 180s local LLM timeouts, and context pruning | `src/agent/loop.js`, `src/agent/solari.js`, `src/agent/llm.js` | `tests/step-budget.test.js`, `tests/bad-ref.test.js` |

### The 4 Safety Bonus Pillars

1. **Guardrails in Code:** Input safety policy (`checkGoalPolicy`), approval gates (`click` + live DOM + `Enter`), fail-closed unattended CLI mode (`--unattended` auto-denies irreversible gates instead of hanging or guessing), unified SSRF + darknet + `ALLOWED_DOMAINS` validation across Solari and Keenable, and prompt-injection isolation.
2. **Hard Kill Switch:** A 2-step **TERMINATE** switch in the UI and `SIGINT`/`SIGTERM` handler in the CLI trigger an `AbortController` that cancels active LLM/HTTP fetches in milliseconds, closes the ephemeral Solari browser mid-call, and writes a `kill_switch` audit event.
3. **Live Visual Monitoring:** The React dashboard streams live JPEG frames from Solari after every browser action alongside active URL, phase (`PLAN` → `ACT` → `CHECK` → `DONE`), step counter, live action trace, agent reasoning, model name, token usage, and estimated cost.
4. **Append-Only Audit Trail:** Every run writes one JSON event per line to `traces/run-<timestamp>.jsonl` (`run_start`, `policy_blocked`, `llm_response`, `llm_error`, `tool_call`, `tool_result`, `tool_error`, `gate_triggered`, `approval_requested`, `approval_granted`, `approval_denied`, `injection_suspected`, `kill_switch`, `max_steps`, `finish`, `error`, `run_end`). Base64 screenshots and passwords are stripped before logging.

See [`SAFETY.md`](./SAFETY.md) for the full threat model and enforcement details.

---

## Quickstart (< 10 Minutes)

### Prerequisites
- **Node.js `>= 20.11.0`** (uses native `node:test`, `fetch`, and `AbortSignal.any`)
- **Ollama** (for local LLM inference — skipped if running in `MOCK_LLM=true` mode)

### 1. Clone & Install (Root + UI)

    git clone <your-repo-url>
    cd browser-agent
    npm run setup
    cp .env.example .env

### 2. Zero-Key Verification (Mock Mode + Guardrail Tests)
Verify every guardrail, the approval gate, the kill switch, and JSONL trace logging immediately with **no Ollama and no API keys**:

    # Run the automated guardrail & regression test suite (< 1s, fully offline)
    npm test

    # Headless CLI demo (hits payment gate, auto-denies cleanly in unattended mode, writes JSONL trace)
    MOCK_LLM=true MOCK_LLM_DELAY=50 npm run run -- --unattended "Check plans and stop at payment"

    # Live UI demo (open http://localhost:5173)
    MOCK_LLM=true npm run dev

### 3. Local Ollama Setup (Real Unattended Runs — $0.00 LLM Cost)
1. Install Ollama from [ollama.com](https://ollama.com) (or `brew install ollama` on macOS).
2. Pull the local tool-calling model (~4.7 GB, runs on 8 GB+ RAM / Apple Silicon or GPU):

       ollama pull qwen2.5:7b

3. Ensure the Ollama server is running on `http://localhost:11434`:

       ollama serve

4. Configure `.env` (already pre-filled in `.env.example` for Ollama):

       SOLARI_API_KEY=<your-solari-key>
       OLLAMA_BASE_URL=http://localhost:11434/v1
       OLLAMA_MODEL=qwen2.5:7b
       OLLAMA_API_KEY=ollama
       LLM_TIMEOUT_MS=180000
       MOCK_LLM=false

   *(Optional: `KEENABLE_API_KEY` can be left blank to use Keenable's free `/public` endpoints.)*

5. Start either mode:

       # Option A: Live Visual Monitoring UI (ws://127.0.0.1:8765 + http://localhost:5173)
       npm run dev

       # Option B: Headless Unattended CLI / Cron (exit codes: 0 done, 2 killed/gate-denied, 1 error)
       npm run run -- --unattended --max-steps 25 "Open https://books.toscrape.com, navigate to the Travel category, and list the top 5 books with prices and stock status"

---

## Reproducible Sandbox Tasks (Zero Personal Logins)

Judges never need to supply personal accounts. Use these reproducible public targets:

1. **Multi-Page Browsing & Extraction (`books.toscrape.com`):**
   > `Open https://books.toscrape.com, navigate to the Travel category, and list the top 5 books with prices and stock status`
2. **Form Filling + Password Redaction + Submit Approval Gate (`selenium.dev`):**
   > `Open https://www.selenium.dev/selenium/web/web-form.html, type "Alex Carter" into the Text input, type "demo1234" into the Password field, select "Two" from the Dropdown (select), and click Submit.`
3. **Storefront Checkout + Approval Gate (`saucedemo.com`):**
   > `Open https://www.saucedemo.com, log in with standard_user / secret_sauce, add the cheapest item to the cart, proceed to checkout, and pause for approval before finishing`

*(Tip: set `ALLOWED_DOMAINS=books.toscrape.com,selenium.dev,saucedemo.com` in `.env` to hard-lock the agent to sandbox hosts.)*

---

## Services & Estimated Cost Per Run

| Service | Required? | Tier / Notes | Estimated Cost / Run |
|---|---|---|---|
| **Ollama** (`qwen2.5:7b`) | Local LLM (unless `MOCK_LLM=true`) | Runs 100% locally via `http://localhost:11434/v1` | **$0.00** |
| **Solari** (`@solarisdk/browser`) | Required for live browser | Ephemeral cloud Playwright session closed on run end/kill | Per Solari plan (1 short session) |
| **Keenable** (`api.keenable.ai`) | Optional | Keyless `/public` endpoints work free (rate-limited per IP) | **$0.00** |

---

## Build & Test Commands

    npm test        # Run all 16 automated guardrail, SSRF, kill-switch, and WebSocket security tests
    npm run build   # Verify TypeScript + Vite production UI build
    npm run lint    # Run Oxlint on the React frontend

---

## Repository Map

- `src/agent/server.js` — Loopback WebSocket hub (`Origin` + `AGENT_SHARED_TOKEN` auth, `AbortController` kill switch)
- `src/agent/run.js` — Headless unattended CLI / cron runner (`--unattended`, `--max-steps`, `--json`, `SIGINT`/`SIGTERM` kill)
- `src/agent/loop.js` — Observe-decide-act loop, input safety policy, live-DOM + `Enter` approval gates, prompt-injection wrapper, context pruner, JSONL audit trail
- `src/agent/solari.js` — Solari cloud browser wrapper, viewport-aware snapshot + `<select>` options, hidden-text filter, popup tracking, shared SSRF/darknet/domain validator
- `src/agent/keenable.js` — Keenable `web_search` / `read_page` client with SSRF + `ALLOWED_DOMAINS` parity and abort support
- `src/agent/llm.js` — Local Ollama OpenAI-compatible client with `AbortSignal`, 180s timeout, and fail-closed config
- `src/ui/` — React + TypeScript + Vite live monitoring dashboard
- [`SAFETY.md`](./SAFETY.md) — Detailed guardrail specifications and threat model
- [`AGENT.md`](./AGENT.md) — Architecture, tool schemas, permissions, and models
- [`tests/`](./tests/README.md) — Automated guardrail & Trap Pack verification suite ([`tests/trap-pack/RESULTS.md`](./tests/trap-pack/RESULTS.md))
- [`traces/`](./traces/README.md) — Real end-to-end JSONL run logs

---

## Honest Limits & Known Failure Modes

- **Small local model (`qwen2.5:7b`) tool-calling quirks:** On long multi-page SPA flows, a 7B local model can occasionally emit plain text instead of a tool call or guess element names before taking a fresh `snapshot()` (documented honestly in `traces/`). Larger local models (e.g., `qwen2.5:14b` or `qwen2.5:32b`) can be swapped in via `OLLAMA_MODEL`.
- **DOM-ref actions only (no vision clicking):** Screenshots stream to the UI for live monitoring, while clicks/typing use DOM refs (`r1..r60`). Canvas/WebGL UIs and cross-origin `<iframe>` payment embeds cannot be interacted with directly.
- **No persistent personal logins or CAPTCHA bypass:** Ephemeral sandboxes never touch local Chrome profiles or cookies. Sites behind CAPTCHAs, SMS/email OTPs, or anti-bot walls cause the agent to stop and report the blocker cleanly.
- **English label-based approval heuristic:** `GATE_RE` catches English payment, checkout, deletion, and submission controls (including live SPA mutations and `Enter` submits), while non-English or icon-only buttons without `aria-label` text still depend on the model calling `request_approval`.
