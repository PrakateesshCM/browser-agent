# AGENT.md

## Track
Browser Agent (T4)

## Architecture
Chrome extension (execution via chrome.debugger / CDP) + Node backend
(observe-decide-act loop) over ws://127.0.0.1:8765.

## Tools
- snapshot() -> compressed accessibility tree
- click(ref)
- type(ref, text)
- navigate(url)
- scroll(dy)
- request_approval(summary)
- finish(summary)

## Permissions
Extension: debugger, tabs, activeTab, scripting, storage, alarms.
Backend: writes traces/ only, listens on 127.0.0.1 only.

## Models
- Primary: deepseek/deepseek-v4-flash:free (OpenRouter)
- Fallback: gemini-3.8-flash (AI Studio)

## Not built yet
Vision fallback, login automation, multi-tab.
