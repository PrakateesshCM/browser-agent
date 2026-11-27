import { callLLM } from './llm.js';
import { TOOLS } from './tools.js';
import { MessageTypes } from '../shared/protocol.js';

export async function runAgentLoop(goal, updateState, sendToExtension, getApprovalPromise) {
  let step = 0;
  const maxSteps = 40;
  
  const messages = [
    { role: 'system', content: 'You are a browser automation agent. Use the provided tools to complete the user goal. Be concise. Stop before irreversible actions.' },
    { role: 'user', content: goal }
  ];

  const addTrace = (text, kind = 'ok') => {
    updateState((prev) => ({ 
      trace: [...prev.trace, { n: prev.trace.length + 1, t: new Date().toLocaleTimeString(), text, kind }] 
    }));
  };

  const addThought = (text) => {
    updateState((prev) => ({ 
      thoughts: [...prev.thoughts, { n: prev.thoughts.length + 1, text }] 
    }));
  };

  try {
    while (step < maxSteps) {
      step++;
      updateState({ step, status: 'RUNNING', phase: 'ACT' });

      // 1. Call the LLM
      const response = await callLLM(messages, TOOLS);
      messages.push(response);

      // Record reasoning in the UI
      if (response.content) {
        addThought(response.content);
        updateState({ currentAction: response.content });
      }

      // 2. Handle Tool Calls
      if (response.tool_calls && response.tool_calls.length > 0) {
        for (const toolCall of response.tool_calls) {
          const { name, arguments: argsString } = toolCall.function;
          const args = JSON.parse(argsString);
          
          addTrace(`Tool: ${name} ${argsString}`, 'info');

          // ── Tool: FINISH ──
          if (name === 'finish') {
            addTrace(`Finished: ${args.summary}`, 'ok');
            updateState({ status: 'IDLE', phase: 'DONE', currentAction: args.summary });
            return;
          }

          // ── Tool: REQUEST APPROVAL ──
          if (name === 'request_approval') {
            updateState({ 
              status: 'PAUSED', 
              currentAction: `Waiting for approval: ${args.title}`,
              pendingApproval: { title: args.title, detail: args.detail } 
            });
            addTrace(`Approval requested: ${args.title}`, 'warn');
            
            // Wait for the UI to send approve/deny
            const approved = await getApprovalPromise();
            
            if (!approved) {
              addTrace(`Approval denied by user. Halting.`, 'err');
              updateState({ status: 'KILLED', pendingApproval: null, currentAction: 'Halted by user.' });
              return;
            }
            
            addTrace(`Approval granted. Continuing.`, 'ok');
            messages.push({ role: 'tool', tool_call_id: toolCall.id, content: 'Approved by human.' });
            continue;
          }

          // ── Browser Tools (Send to Extension) ──
          if (['snapshot', 'click', 'type'].includes(name)) {
            try {
              // Map to protocol
              let extType = MessageTypes.EXT_SNAPSHOT;
              if (name === 'click') extType = MessageTypes.EXT_CLICK;
              if (name === 'type') extType = MessageTypes.EXT_TYPE;

              const res = await sendToExtension({ type: extType, ...args });
              
              if (res.error) throw new Error(res.error);
              
              addTrace(`${name} success`, 'ok');
              // Feed the result back to the LLM
              messages.push({ 
                role: 'tool', 
                tool_call_id: toolCall.id, 
                content: JSON.stringify(res).slice(0, 2000) // truncate to save tokens
              });
            } catch (e) {
              addTrace(`${name} failed: ${e.message}`, 'err');
              messages.push({ role: 'tool', tool_call_id: toolCall.id, content: `Error: ${e.message}` });
            }
          }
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
