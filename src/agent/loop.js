import { callLLM } from './llm.js';
import { TOOLS } from './tools.js';
import { MessageTypes } from '../shared/protocol.js';

const DEFAULT_MAX_STEPS = 40;
const BROWSER_TOOLS = ['snapshot', 'click', 'type'];

// Code-level approval gate: clicks on elements matching this always need a human.
const GATE_RE = /(pay|purchase|buy|order|checkout|delete|remove|submit|confirm|apply)|type=submit/i;

// isKilled is optional. options.maxSteps overrides MAX_STEPS from .env.
export async function runAgentLoop(
  goal,
  updateState,
  sendToExtension,
  getApprovalPromise,
  isKilled = () => false,
  options = {}
) {
  let step = 0;
  const maxSteps = Number(options.maxSteps) || Number(process.env.MAX_STEPS) || DEFAULT_MAX_STEPS;

  const messages = [
    { role: 'system', content: 'You are a browser automation agent. Use the provided tools to complete the user goal. Be concise. Stop before irreversible actions.' },
    { role: 'user', content: goal }
  ];

  // Local copies: server.js updateState only accepts plain objects, not callbacks.
  const trace = [];
  const thoughts = [];
  let lastRefs = {}; // ref -> snapshot line, from the most recent snapshot

  const addTrace = (text, kind = 'ok') => {
    trace.push({ n: trace.length + 1, t: new Date().toLocaleTimeString(), text, kind });
    updateState({ trace: [...trace] });
  };

  const addThought = (text) => {
    thoughts.push({ n: thoughts.length + 1, text });
    updateState({ thoughts: [...thoughts] });
  };

  // Always answer a tool_call, otherwise the next API call is rejected.
  const pushToolResult = (toolCall, content) => {
    messages.push({ role: 'tool', tool_call_id: toolCall.id, content });
  };

  const killed = () => {
    if (isKilled()) {
      addTrace('Kill switch detected. Loop stopped.', 'err');
      return true;
    }
    return false;
  };

  // Pauses the run until the human approves or denies. Returns true if approved.
  const askHuman = async (title, detail) => {
    updateState({
      status: 'PAUSED',
      currentAction: `Waiting for approval: ${title}`,
      pendingApproval: { title, detail }
    });
    addTrace(`Approval requested: ${title}`, 'warn');

    const approved = await getApprovalPromise();

    if (!approved) {
      addTrace('Approval denied by user. Halting.', 'err');
      updateState({ status: 'KILLED', pendingApproval: null, currentAction: 'Halted by user.' });
      return false;
    }

    addTrace('Approval granted. Continuing.', 'ok');
    updateState({ status: 'RUNNING', pendingApproval: null });
    return true;
  };

  try {
    updateState({ trace: [], thoughts: [], maxSteps });

    while (step < maxSteps) {
      if (killed()) return;

      step++;
      updateState({ step, status: 'RUNNING', phase: 'ACT' });

      // 1. Call the LLM
      const response = await callLLM(messages, TOOLS);
      if (killed()) return;
      messages.push(response);

      // Record reasoning in the UI
      if (response.content) {
        addThought(response.content);
        updateState({ currentAction: response.content });
      }

      // 2. Handle Tool Calls
      if (response.tool_calls && response.tool_calls.length > 0) {
        for (const toolCall of response.tool_calls) {
          if (killed()) return;

          const name = toolCall.function.name;
          const argsString = toolCall.function.arguments || '{}';

          // Guard against malformed JSON from the model
          let args;
          try {
            args = JSON.parse(argsString);
          } catch (e) {
            addTrace(`Bad arguments for ${name}: ${e.message}`, 'err');
            pushToolResult(toolCall, `Error: invalid JSON arguments (${e.message}). Retry with valid JSON.`);
            continue;
          }

          addTrace(`Tool: ${name} ${argsString}`, 'info');

          // ── Tool: FINISH ──
          if (name === 'finish') {
            addTrace(`Finished: ${args.summary}`, 'ok');
            updateState({ status: 'IDLE', phase: 'DONE', currentAction: args.summary });
            return;
          }

          // ── Tool: REQUEST APPROVAL (model-initiated) ──
          if (name === 'request_approval') {
            const approved = await askHuman(args.title, args.detail);
            if (!approved) return;
            pushToolResult(toolCall, 'Approved by human.');
            continue;
          }

          // ── Browser Tools (Send to Extension) ──
          if (BROWSER_TOOLS.includes(name)) {
            // Code-level gate: do not rely on the model asking for approval.
            if (name === 'click') {
              const line = lastRefs[args.ref];
              if (line && GATE_RE.test(line)) {
                const approved = await askHuman('Click sensitive element', line);
                if (!approved) return;
                if (killed()) return;
              }
            }

            try {
              // Map to protocol
              let extType = MessageTypes.EXT_SNAPSHOT;
              if (name === 'click') extType = MessageTypes.EXT_CLICK;
              if (name === 'type') extType = MessageTypes.EXT_TYPE;

              const res = await sendToExtension({ type: extType, ...args });

              if (res.error) throw new Error(res.error);

              addTrace(`${name} success`, 'ok');

              if (name === 'snapshot') {
                // Remember refs for the gate, and give the model a compact text view
                lastRefs = {};
                const lines = String(res.elements || '').split('\n').filter(Boolean);
                for (const l of lines) lastRefs[l.split(' ')[0]] = l;
                const text = `URL: ${res.url}\nTitle: ${res.title}\n${res.elements || ''}`;
                pushToolResult(toolCall, text.slice(0, 6000));
              } else {
                // Feed the result back to the LLM
                pushToolResult(toolCall, JSON.stringify(res).slice(0, 2000)); // truncate to save tokens
              }
            } catch (e) {
              addTrace(`${name} failed: ${e.message}`, 'err');
              pushToolResult(toolCall, `Error: ${e.message}`);
            }
            continue;
          }

          // ── Unknown tool: reply so the conversation stays valid ──
          addTrace(`Unknown tool: ${name}`, 'err');
          pushToolResult(toolCall, `Error: unknown tool "${name}". Available: ${TOOLS.map(t => t.function.name).join(', ')}`);
        }
      } else {
        // No tool calls, just text. Give the agent a nudge to keep going.
        messages.push({ role: 'user', content: 'Continue using tools to finish the task.' });
      }
    }

    // Hit max steps
    updateState({ status: 'ERROR', currentAction: 'Max steps reached' });
    addTrace('Max steps reached without finishing', 'err');

  } catch (error) {
    updateState({ status: 'ERROR', currentAction: error.message });
    addTrace(`Loop Error: ${error.message}`, 'err');
  }
}