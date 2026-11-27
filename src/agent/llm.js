import OpenAI from 'openai';
import 'dotenv/config';

const useOpenRouter = Boolean(process.env.OPENROUTER_API_KEY);
const useGemini = !useOpenRouter && Boolean(process.env.GEMINI_API_KEY);
const isMock = process.env.MOCK_LLM === 'true' || (!useOpenRouter && !useGemini);

// Gemini keys only work with Google's OpenAI-compatible endpoint, not OpenRouter.
const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/';

const client = new OpenAI({
  apiKey: process.env.OPENROUTER_API_KEY || process.env.GEMINI_API_KEY || 'mock',
  baseURL: useGemini
    ? (process.env.GEMINI_BASE_URL || GEMINI_BASE_URL)
    : (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1'),
});

export async function callLLM(messages, tools) {
  // ── MOCK MODE (For testing the UI without an API key) ──
  if (isMock) {
    await new Promise(r => setTimeout(r, 1500)); // Simulate latency
    
    // Simulate the agent thinking through steps
    if (messages.length === 2) {
      return { 
        role: 'assistant', 
        content: 'I will start by taking a snapshot of the page to see what is available.',
        tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'snapshot', arguments: '{}' } }]
      };
    } else if (messages.length === 4) {
      return { 
        role: 'assistant', 
        content: 'I can see the plans. I will now request approval to submit the form.',
        tool_calls: [{ id: 'call_2', type: 'function', function: { name: 'request_approval', arguments: JSON.stringify({ title: 'Submit payment of ₹999', detail: 'Switching to Airtel Fiber 300' }) } }]
      };
    } else {
      return { 
        role: 'assistant', 
        content: 'Task complete.',
        tool_calls: [{ id: 'call_3', type: 'function', function: { name: 'finish', arguments: JSON.stringify({ summary: 'Broadband switched successfully.' }) } }]
      };
    }
  }

  // ── REAL LLM MODE ──
  const model = useGemini
    ? (process.env.GEMINI_MODEL || 'gemini-2.5-flash')
    : (process.env.OPENROUTER_MODEL || 'google/gemini-2.5-flash');
  
  const response = await client.chat.completions.create({
    model: model,
    messages: messages,
    tools: tools,
    tool_choice: "auto",
  });

  return response.choices[0].message;
}