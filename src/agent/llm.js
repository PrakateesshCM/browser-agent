import OpenAI from 'openai';
import 'dotenv/config';

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/';
const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
const LLM_TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS) || 45000;

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('Aborted by kill switch');
      err.aborted = true;
      reject(err);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      const err = new Error('Aborted by kill switch');
      err.aborted = true;
      reject(err);
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function buildSignal(signal) {
  const timeout = AbortSignal.timeout(LLM_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function buildProviders() {
  const providers = [];
  if (process.env.OPENROUTER_API_KEY) {
    providers.push({
      name: 'openrouter',
      model: process.env.OPENROUTER_MODEL || 'deepseek/deepseek-v4-flash:free',
      client: new OpenAI({
        apiKey: process.env.OPENROUTER_API_KEY,
        baseURL: process.env.OPENROUTER_BASE_URL || OPENROUTER_BASE_URL,
        maxRetries: 0,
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
        maxRetries: 0,
      }),
    });
  }
  return providers;
}

export async function callLLM(messages, tools, { signal } = {}) {
  if (signal?.aborted) {
    const err = new Error('Aborted by kill switch');
    err.aborted = true;
    throw err;
  }

  const isMock = process.env.MOCK_LLM === 'true';

  if (isMock) {
    const delay = Number(process.env.MOCK_LLM_DELAY ?? 1500);
    if (delay > 0) await sleep(delay, signal);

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
          tool_calls: [
            {
              id: 'call_2',
              type: 'function',
              function: { name: 'click', arguments: JSON.stringify({ ref: 'r2' }) },
            },
          ],
        },
      };
    } else {
      return {
        model: 'mock',
        usage,
        message: {
          role: 'assistant',
          content: 'Task complete.',
          tool_calls: [
            {
              id: 'call_3',
              type: 'function',
              function: {
                name: 'finish',
                arguments: JSON.stringify({ summary: 'Broadband switched successfully.' }),
              },
            },
          ],
        },
      };
    }
  }

  const providers = buildProviders();
  if (providers.length === 0) {
    const err = new Error(
      'No LLM API key configured. Set OPENROUTER_API_KEY or GEMINI_API_KEY in .env, or set MOCK_LLM=true for mock mode.'
    );
    err.fatal = true;
    throw err;
  }

  let lastError = null;
  for (let i = 0; i < providers.length; i++) {
    if (signal?.aborted) {
      const err = new Error('Aborted by kill switch');
      err.aborted = true;
      throw err;
    }

    const p = providers[i];
    try {
      const response = await p.client.chat.completions.create(
        {
          model: p.model,
          messages,
          tools,
          tool_choice: 'auto',
        },
        { signal: buildSignal(signal) }
      );

      const message = response?.choices?.[0]?.message;
      if (!message) {
        throw new Error(`${p.name} returned an empty response (no choices).`);
      }

      return {
        message,
        usage: response.usage || null,
        model: p.model,
      };
    } catch (err) {
      if (signal?.aborted) {
        const abortErr = new Error('Aborted by kill switch');
        abortErr.aborted = true;
        throw abortErr;
      }
      lastError = err;
      if (i < providers.length - 1) {
        console.warn(
          `[llm] ${p.name} (${p.model}) failed: ${err.message}. Falling back to ${providers[i + 1].name}...`
        );
      }
    }
  }

  if (lastError && (lastError.status === 401 || lastError.status === 403)) {
    lastError.fatal = true;
  }
  throw lastError;
}
