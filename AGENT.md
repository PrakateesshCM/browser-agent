# AGENT.md

## Track
Browser Agent (T4)

## Architecture
Sentinel Browser is a local-LLM (`Ollama`) + Node.js + React/Vite autonomous browser agent with two execution modes sharing the same core loop (`src/agent/loop.js`):

- **Interactive Monitoring Mode (`src/agent/server.js` + `src/ui`):** Loopback WebSocket hub (`ws://127.0.0.1:8765`, proxied via Vite `/ws`) paired with a React/TypeScript live dashboard streaming JPEG browser frames, execution phases (`PLAN` → `ACT` → `CHECK` → `DONE`), live traces, agent thoughts, token/cost telemetry, human approval prompts, and a 2-step **TERMINATE** kill switch.
- **Headless Unattended CLI / Cron Mode (`src/agent/run.js`):** Runs any goal from the terminal or a scheduler without opening the UI (`--unattended` fails closed by auto-denying irreversible approval gates; `SIGINT`/`SIGTERM` fires the hard kill switch; exits `0` on completion, `2` on kill/gate denial, `1` on error).
- **Fast Web Lookup (`src/agent/keenable.js`):** Keenable API (`web_search`, `read_page`) for fast public search and clean text extraction without spinning up a browser when DOM interaction isn't required.
- **Interactive Cloud Browser (`src/agent/solari.js`):** Ephemeral Solari cloud browser (`@solarisdk/browser`) providing viewport-aware DOM snapshots (`r1..r60` + visible text excerpt excluding hidden/zero-size elements + `<select>` option lists), popup/`target="_blank"` tab tracking, live DOM inspection, and JPEG frame capture.

## Tools
- `web_search(query, site?, max_results?)` → search public pages via Keenable (enforces `ALLOWED_DOMAINS` on `site` and returned URLs when set)
- `read_page(url, prompt?)` → extract clean text from public pages via Keenable (enforces SSRF firewall, darknet block, and `ALLOWED_DOMAINS` on both requested and redirected URLs)
- `navigate(url)` → open an `http(s)` URL in Solari (enforces SSRF/private-IP block, `.onion`/`.i2p` block, and `ALLOWED_DOMAINS` pre-nav and post-redirect)
- `snapshot()` → viewport interactive refs (`r1..r60` including `<select>` options), scroll position, viewport-aware visible text excerpt (filtering `display:none`, `visibility:hidden`, `opacity:0`, and `fontSize < 2px`), and live JPEG frame
- `click(ref)` → click element by ref (triggers code-level approval gate on payment/checkout/delete/submit labels using both cached snapshot and live DOM re-verification via `inspectRef()`)
- `type(ref, text)` → fill input/textarea by ref (redacts `type=password` fields as `[redacted]` in UI and JSONL audit logs)
- `press_key(key)` → send keyboard input (`Enter`, `Escape`, `Tab`, etc.; inspects active element and enclosing form via `inspectActiveElement()` to gate sensitive `Enter`-key submissions while allowing ordinary search boxes)
- `select_option(ref, value)` → choose `<select>` dropdown option by ref
- `scroll(dy)` → scroll vertically up to `±5000px`
- `request_approval(title, detail)` → pause run and wait for human Approve/Deny (auto-denied in `--unattended` CLI mode)
- `finish(summary)` → complete run, emit final summary, and close the browser cleanly

## Permissions & Boundary
- **Input Safety Policy:** Before calling the LLM or launching the browser, `checkGoalPolicy()` blocks dark web, illegal, or malicious goals (`POLICY_BLOCK_RE`) and logs a `policy_blocked` event.
- **Network & WebSocket:** Backend binds strictly to loopback (`127.0.0.1`, `localhost`, or `::1`) and refuses non-loopback `HOST`. HTTP upgrade validates the `Origin` header (loopback origins only by default, or `ALLOWED_ORIGINS`), supports constant-time `AGENT_SHARED_TOKEN` authentication on `HELLO`, and caps incoming payloads at `256 KB`.
- **Outbound URL Policy:** Both Solari and Keenable share `validatePublicUrl()` to block private/local/cloud-metadata IPs, `.onion`/`.i2p` darknet hosts, non-`http(s)` schemes, and domains outside `ALLOWED_DOMAINS` (including redirects and `target="_blank"` popups).
- **Filesystem:** Writes are restricted to append-only JSONL audit logs inside `TRACE_DIR` (`traces/`). No arbitrary shell execution or local file read/write tools are exposed to the model.
- **Browser Isolation:** Zero access to the user's local Chrome profile, bookmarks, or cookies; every run uses an ephemeral Solari sandbox destroyed immediately on completion, error, or kill switch (`AbortController` + `toolbox.close()`).

## Models & Stack
- **Local LLM:** `qwen2.5:7b` served locally via **Ollama** OpenAI-compatible API (`http://localhost:11434/v1`) — `$0.00` inference cost.
- **LLM Controls:** `AbortSignal` kill-switch cancellation, `180s` per-request timeout (`LLM_TIMEOUT_MS`), fail-closed startup when `MOCK_LLM=false` and `OLLAMA_BASE_URL`/`OLLAMA_MODEL` are unset, and rolling context pruning (keeps latest snapshot and last 2 web tool payloads).
- **Runtime & Libraries:** Node.js `>=20.11.0` (ESM), `openai`, `ws`, `@solarisdk/browser`, Keenable HTTP API, React 19, TypeScript, Vite, Tailwind CSS, Zustand.

## Not Built Yet / Scope Boundaries
- Vision-driven coordinate clicking (screenshots stream for live human monitoring; actions rely on DOM refs `r1..r60`)
- Persistent logged-in user sessions, CAPTCHA solving, or SMS/email OTP automation
- Cross-origin `<iframe>` (e.g., third-party embedded card widgets) and `<canvas>` / WebGL element interaction