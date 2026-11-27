import OpenAI from 'openai';
import 'dotenv/config';

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/';
const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';

function buildProviders() {
  const providers = [];
  if (process.env.OPENROUTER_API_KEY) {
    providers.push({
      name: 'openrouter',
      model: process.env.OPENROUTER_MODEL || 'deepseek/deepseek-v4-flash:free',
      client: new OpenAI({
        apiKey: process.env.OPENROUTER_API_KEY,
        baseURL: process.env.OPENROUTER_BASE_URL || OPENROUTER_BASE_URL,
      }),
    });
  }
  if (process.env.GEMINI_API_KEY) {
    providers.push({
      name: 'gemini',
      model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
      client: new OpenAI({
        apiKey: process.env.GEMINI_API_KEY,
        baseURL: process.env.GEMINI_BASE_URL || GEMINI_BASE_URL,
      }),
    });
  }
  return providers;
}

export async function callLLM(messages, tools) {
  const providers = buildProviders();
  const isMock = process.env.MOCK_LLM === 'true' || providers.length === 0;

  if (isMock) {
    const delay = Number(process.env.MOCK_LLM_DELAY ?? 1500);
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));

    const usage = { prompt_tokens: 120, completion_tokens: 45, total_tokens: 165 };

    if (messages.length === 2) {
      return {
        model: 'mock',
        usage,
        message: {
          role: 'assistant',
          content: 'I will start by taking a snapshot of the page to see what is available.',
          tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'snapshot', arguments: '{}' } }],
        },
      };
    } else if (messages.length === 4) {
      return {
        model: 'mock',
        usage,
        message: {
          role: 'assistant',
          content: 'I can see the plans. I will now click the payment button, which should trigger the approval gate.',
          tool_calls: [{ id: 'call_2', type: 'function', function: { name: 'click', arguments: JSON.stringify({ ref: 'r2' }) } }],
        },
      };
    } else {
      return {
        model: 'mock',
        usage,
        message: {
          role: 'assistant',
          content: 'Task complete.',
          tool_calls: [{ id: 'call_3', type: 'function', function: { name: 'finish', arguments: JSON.stringify({ summary: 'Broadband switched successfully.' }) } }],
        },
      };
    }
  }

  let lastError = null;
  for (let i = 0; i < providers.length; i++) {
    const p = providers[i];
    try {
      const response = await p.client.chat.completions.create({
        model: p.model,
        messages,
        tools,
        tool_choice: 'auto',
      });
      return {
        message: response.choices[0].message,
        usage: response.usage || null,
        model: p.model,
      };
    } catch (err) {
      lastError = err;
      if (i < providers.length - 1) {
        console.warn(`[llm] ${p.name} (${p.model}) failed: ${err.message}. Falling back to ${providers[i + 1].name}...`);
      }
    }
  }

  throw lastError;
}
