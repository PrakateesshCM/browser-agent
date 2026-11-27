# AGENT.md

## Track
Browser Agent (T4)

## Architecture
Node.js backend (`src/agent/server.js`, `src/agent/loop.js`) + React/Vite monitoring UI (`src/ui`) communicating over loopback WebSocket (`ws://127.0.0.1:8765`).

- **Fast web lookup:** Keenable API (`web_search`, `read_page`) for public search and clean text extraction.
- **Interactive browser:** Solari cloud browser (`@solarisdk/browser`) for DOM navigation, form interaction, and live JPEG screenshot streaming to the UI.

## Tools
- `web_search(query, site?, max_results?)` -> search public pages via Keenable
- `read_page(url, prompt?)` -> extract clean text from public pages via Keenable
- `navigate(url)` -> open an http(s) URL in Solari (blocks private/local IPs and enforces `ALLOWED_DOMAINS`)
- `snapshot()` -> viewport interactive refs (`r1..r60`), scroll position, visible text excerpt, and live JPEG frame
- `click(ref)` -> click element by ref (triggers code-level approval gate on payment/delete/submit labels)
- `type(ref, text)` -> fill input/textarea by ref (redacts password fields in logs/UI)
- `press_key(key)` -> send keyboard input (e.g., `Enter`, `Escape`, `Tab`)
- `select_option(ref, value)` -> choose `<select>` dropdown option by ref
- `scroll(dy)` -> scroll vertically up to ±5000px
- `request_approval(title, detail)` -> pause run and wait for human Approve/Deny
- `finish(summary)` -> complete run and report final summary to UI

## Permissions & Boundary
- Backend listens on loopback only (`127.0.0.1`, `localhost`, or `::1`); refuses non-loopback `HOST`.
- Local filesystem writes are restricted to JSONL audit logs in `TRACE_DIR` (`traces/`).
- No access to the user's local Chrome profile or cookies; runs in an ephemeral Solari sandbox destroyed at run end or on kill switch.

## Models
- Primary: `deepseek/deepseek-v4-flash:free` (OpenRouter)
- Fallback: `gemini-2.5-flash` (Google AI Studio OpenAI-compatible endpoint)

## Not built yet
- Vision-driven clicking (screenshots are streamed for live human monitoring; actions use DOM refs)
- Authenticated/logged-in user sessions
- Multi-tab orchestration and cross-origin iframe/canvas interaction
