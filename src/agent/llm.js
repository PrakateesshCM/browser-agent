import OpenAI from 'openai';
import 'dotenv/config';

const DEFAULT_TIMEOUT_MS = 180000;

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
  const timeoutMs = Number(process.env.LLM_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS;
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function getOllamaConfig() {
  const baseURL = (process.env.OLLAMA_BASE_URL || '').trim();
  const model = (process.env.OLLAMA_MODEL || '').trim();
  const apiKey = (process.env.OLLAMA_API_KEY || 'ollama').trim();
  if (!baseURL || !model) return null;
  return { baseURL, model, apiKey };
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

  const cfg = getOllamaConfig();
  if (!cfg) {
    const err = new Error(
      'Ollama is not configured. Set OLLAMA_BASE_URL and OLLAMA_MODEL in .env, or set MOCK_LLM=true for mock mode.'
    );
    err.fatal = true;
    throw err;
  }

  const client = new OpenAI({
    apiKey: cfg.apiKey,
    baseURL: cfg.baseURL,
    maxRetries: 0,
  });

  try {
    const response = await client.chat.completions.create(
      {
        model: cfg.model,
        messages,
        tools,
        tool_choice: 'auto',
      },
      { signal: buildSignal(signal) }
    );

    const message = response?.choices?.[0]?.message;
    if (!message) {
      throw new Error(`Ollama (${cfg.model}) returned an empty response (no choices).`);
    }

    return {
      message,
      usage: response.usage || null,
      model: cfg.model,
    };
  } catch (err) {
    if (signal?.aborted) {
      const abortErr = new Error('Aborted by kill switch');
      abortErr.aborted = true;
      throw abortErr;
    }
    if (err.status === 401 || err.status === 403 || err.status === 404) {
      err.fatal = true;
    }
    throw err;
  }
}