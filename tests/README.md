# Tests - Trap Pack & Guardrails

- `approval-gate`: payment/submit clicks pause for human approval; denial halts without clicking
- `kill-switch`: STOP halts the loop immediately, blocks further tool calls, closes the browser, and logs `kill_switch`
- `step-budget`: halts cleanly at `MAX_STEPS` and closes the browser
- `bad-ref`: invalid refs, oversized text, and blank keys fail safely without throwing
- `loopback`: blocks private/localhost navigation targets (SSRF) and refuses non-loopback server binds
- `domain-guard`: enforces `ALLOWED_DOMAINS` allowlist and blocks lookalike domains
- `prompt-injection`: wraps hostile page content, strips fake closing tags, and logs `injection_suspected`
