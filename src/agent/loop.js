import { callLLM } from './llm.js'
import { TOOLS } from './tools.js'
import { MessageTypes } from '../shared/protocol.js'

async function executeKeenable(name, args) {
  const key = process.env.KEENABLE_API_KEY
  if (!key) throw new Error("KEENABLE_API_KEY is missing from .env")

  let endpoint = "https://api.keenable.ai/v1/search"
  let method = "POST"
  let body = JSON.stringify({ query: args.query })

  if (name === "keenable_fetch") {
    endpoint = "https://api.keenable.ai/v1/fetch"
    method = "GET"
    const params = new URLSearchParams()
    params.append("url", args.url)
    if (args.prompt) params.append("prompt", args.prompt)
    endpoint += "?" + params.toString()
    body = null
  }

  const res = await fetch(endpoint, {
    method: method,
    headers: { 
      "Content-Type": "application/json",
      "X-API-Key": key
    },
    body: body
  })

  if (!res.ok) {
    const errText = await res.text()
    throw new Error("Keenable API Error: " + res.status + " - " + errText)
  }
  return await res.json()
}

export async function runAgentLoop(goal, updateState, sendToExtension, getApprovalPromise) {
  let step = 0
  const maxSteps = 40
  
  const messages = [
    { role: 'system', content: 'You are a browser automation agent. Use the provided tools to complete the user goal. Be concise. Stop before irreversible actions.' },
    { role: 'user', content: goal }
  ]

  const addTrace = (text, kind = 'ok') => {
    updateState((prev) => {
      const trace = prev.trace || []
      return { 
        trace: [...trace, { n: trace.length + 1, t: new Date().toLocaleTimeString(), text, kind }] 
      }
    })
  }

  const addThought = (text) => {
    updateState((prev) => {
      const thoughts = prev.thoughts || []
      return { 
        thoughts: [...thoughts, { n: thoughts.length + 1, text }] 
      }
    })
  }

  try {
    while (step < maxSteps) {
      step++
      updateState({ step, status: 'RUNNING', phase: 'ACT' })

      const response = await callLLM(messages, TOOLS)
      messages.push(response)

      if (response.content) {
        addThought(response.content)
        updateState({ currentAction: response.content })
      }

      if (response.tool_calls && response.tool_calls.length > 0) {
        for (const toolCall of response.tool_calls) {
          const { name, arguments: argsString } = toolCall.function
          const args = JSON.parse(argsString)
          
          addTrace(`Tool: ${name} ${argsString}`, 'info')

          if (name === 'finish') {
            addTrace(`Finished: ${args.summary}`, 'ok')
            updateState({ status: 'IDLE', phase: 'DONE', currentAction: args.summary, pendingApproval: null })
            return
          }

          if (name === 'request_approval') {
            updateState({ 
              status: 'PAUSED', 
              currentAction: `Waiting for approval: ${args.title}`,
              pendingApproval: { title: args.title, detail: args.detail } 
            })
            addTrace(`Approval requested: ${args.title}`, 'warn')
            
            const approved = await getApprovalPromise()
            if (!approved) {
              addTrace(`Approval denied by user. Halting.`, 'err')
              updateState({ status: 'KILLED', pendingApproval: null, currentAction: 'Halted by user.' })
              return
            }
            addTrace(`Approval granted. Continuing.`, 'ok')
            messages.push({ role: 'tool', tool_call_id: toolCall.id, content: 'Approved by human.' })
            continue
          }

          if (name === 'keenable_search' || name === 'keenable_fetch') {
            try {
              addTrace(`Calling Keenable ${name}...`, 'info')
              const res = await executeKeenable(name, args)
              addTrace(`Keenable ${name} success`, 'ok')
              messages.push({ role: 'tool', tool_call_id: toolCall.id, content: JSON.stringify(res).slice(0, 2000) })
            } catch (e) {
              addTrace(`${name} failed: ${e.message}`, 'err')
              messages.push({ role: 'tool', tool_call_id: toolCall.id, content: `Error: ${e.message}` })
            }
            continue
          }

          if (['snapshot', 'click', 'type'].includes(name)) {
            try {
              let extType = MessageTypes.EXT_SNAPSHOT
              if (name === 'click') extType = MessageTypes.EXT_CLICK
              if (name === 'type') extType = MessageTypes.EXT_TYPE

              const res = await sendToExtension({ type: extType, ...args })
              if (res.error) throw new Error(res.error)
              
              addTrace(`${name} success`, 'ok')
              messages.push({ role: 'tool', tool_call_id: toolCall.id, content: JSON.stringify(res).slice(0, 2000) })
            } catch (e) {
              addTrace(`${name} failed: ${e.message}`, 'err')
              messages.push({ role: 'tool', tool_call_id: toolCall.id, content: `Error: ${e.message}` })
            }
          }
        }
      } else {
        messages.push({ role: 'user', content: 'Continue using tools to finish the task.' })
      }
    }
  } catch (error) {
    updateState({ status: 'ERROR', currentAction: error.message, pendingApproval: null })
    addTrace(`Loop Error: ${error.message}`, 'err')
  }
}
