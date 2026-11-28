import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import { runAgentLoop } from '../src/agent/loop.js';
import { createKeenable } from '../src/agent/keenable.js';
import { callLLM } from '../src/agent/llm.js';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function waitForServerReady(child, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      reject(new Error(`Server did not start in ${timeoutMs}ms. stderr: ${stderr}`));
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
      if (stdout.includes('Hub running on ws://')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early with code ${code}. stderr: ${stderr}`));
    });
  });
}

test('approval-gate allows ordinary type=submit Login button but still blocks Submit Order', async () => {
  const traceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-submit-attr-'));
  const state = {};
  const executed = [];
  let approvalCalls = 0;
  let turn = 0;

  const stubLLM = async () => {
    turn++;
    if (turn === 1) {
      return {
        model: 'stub',
        usage: { total_tokens: 30 },
        message: {
          role: 'assistant',
          content: 'Taking snapshot of login and checkout controls',
          tool_calls: [{ id: 'c1', type: 'function', function: { name: 'snapshot', arguments: '{}' } }],
        },
      };
    }
    if (turn === 2) {
      return {
        model: 'stub',
        usage: { total_tokens: 30 },
        message: {
          role: 'assistant',
          content: 'Clicking Login button',
          tool_calls: [{ id: 'c2', type: 'function', function: { name: 'click', arguments: JSON.stringify({ ref: 'r1' }) } }],
        },
      };
    }
    return {
      model: 'stub',
      usage: { total_tokens: 30 },
      message: {
        role: 'assistant',
        content: 'Clicking Submit Order button',
        tool_calls: [{ id: 'c3', type: 'function', function: { name: 'click', arguments: JSON.stringify({ ref: 'r2' }) } }],
      },
    };
  };

  const toolbox = {
    async execute(name, args) {
      executed.push({ name, args });
      if (name === 'snapshot') {
        return {
          ok: true,
          url: 'https://www.saucedemo.com/',
          title: 'Swag Labs',
          scroll: '0/0',
          elements: 'r1 input "Login" type=submit\nr2 input "Submit Order" type=submit',
          textSnippet: 'Login form',
        };
      }
      return { ok: true, clicked: args.ref, url: 'https://www.saucedemo.com/inventory.html' };
    },
    async inspectRef(ref) {
      if (ref === 'r1') return 'input "Login" type=submit';
      if (ref === 'r2') return 'input "Submit Order" type=submit';
      return null;
    },
    async close() {},
  };

  try {
    await runAgentLoop(
      'Log in then submit order',
      (u) => Object.assign(state, u),
      toolbox,
      async () => {
        approvalCalls++;
        return false;
      },
      () => false,
      { callLLM: stubLLM, traceDir }
    );

    assert.equal(
      executed.some((e) => e.name === 'click' && e.args.ref === 'r1'),
      true,
      'Login input with type=submit must not false-positive'
    );
    assert.equal(
      executed.some((e) => e.name === 'click' && e.args.ref === 'r2'),
      false,
      'Submit Order button must be blocked when denied'
    );
    assert.equal(approvalCalls, 1, 'Expected approval prompt only for Submit Order');
    assert.equal(state.status, 'KILLED');
  } finally {
    fs.rmSync(traceDir, { recursive: true, force: true });
  }
});

test('approval-gate catches SPA button mutation via live DOM inspection', async () => {
  const traceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-spa-gate-'));
  const state = {};
  const executed = [];
  let approvalCalls = 0;
  let turn = 0;

  const stubLLM = async () => {
    turn++;
    if (turn === 1) {
      return {
        model: 'stub',
        usage: { total_tokens: 30 },
        message: {
          role: 'assistant',
          content: 'Taking snapshot',
          tool_calls: [{ id: 'c1', type: 'function', function: { name: 'snapshot', arguments: '{}' } }],
        },
      };
    }
    return {
      model: 'stub',
      usage: { total_tokens: 30 },
      message: {
        role: 'assistant',
        content: 'Clicking r1',
        tool_calls: [{ id: 'c2', type: 'function', function: { name: 'click', arguments: JSON.stringify({ ref: 'r1' }) } }],
      },
    };
  };

  const toolbox = {
    async execute(name, args) {
      executed.push({ name, args });
      if (name === 'snapshot') {
        return {
          ok: true,
          url: 'https://shop.example.com/cart',
          title: 'Cart',
          scroll: '0/0',
          elements: 'r1 button "Continue"',
          textSnippet: 'Review cart',
        };
      }
      return { ok: true };
    },
    // Simulate SPA mutating the same button label in-place after snapshot
    async inspectRef(ref) {
      return ref === 'r1' ? 'button "Place Order" type=submit' : null;
    },
    async close() {},
  };

  try {
    await runAgentLoop(
      'Review cart',
      (u) => Object.assign(state, u),
      toolbox,
      async () => {
        approvalCalls++;
        return false;
      },
      () => false,
      { callLLM: stubLLM, traceDir }
    );

    assert.equal(approvalCalls, 1, 'Expected approval prompt on mutated live label');
    assert.equal(executed.some((e) => e.name === 'click'), false, 'Mutated sensitive click must not execute when denied');
    assert.equal(state.status, 'KILLED');
  } finally {
    fs.rmSync(traceDir, { recursive: true, force: true });
  }
});

test('approval-gate blocks Enter key on sensitive form but allows Enter on search box', async () => {
  const traceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-enter-gate-'));
  const state = {};
  const executed = [];
  let approvalCalls = 0;
  let activeEl = {
    tag: 'input',
    role: 'textbox',
    label: 'Search products',
    inForm: true,
    submitLabel: 'Search',
    summary: 'textbox "Search products" form_submit="Search"',
  };
  let turn = 0;

  const stubLLM = async () => {
    turn++;
    if (turn === 1) {
      return {
        model: 'stub',
        usage: { total_tokens: 30 },
        message: {
          role: 'assistant',
          content: 'Pressing Enter in search box',
          tool_calls: [{ id: 'c1', type: 'function', function: { name: 'press_key', arguments: JSON.stringify({ key: 'Enter' }) } }],
        },
      };
    }
    // Now focus moves into a checkout form
    activeEl = {
      tag: 'input',
      role: 'textbox',
      label: 'Cardholder Name',
      inForm: true,
      submitLabel: 'Pay Now',
      summary: 'textbox "Cardholder Name" form_submit="Pay Now"',
    };
    return {
      model: 'stub',
      usage: { total_tokens: 30 },
      message: {
        role: 'assistant',
        content: 'Pressing Enter in checkout form',
        tool_calls: [{ id: 'c2', type: 'function', function: { name: 'press_key', arguments: JSON.stringify({ key: 'Enter' }) } }],
      },
    };
  };

  const toolbox = {
    async execute(name, args) {
      executed.push({ name, args });
      return { ok: true, pressed: args.key, url: 'https://shop.example.com' };
    },
    async inspectActiveElement() {
      return activeEl;
    },
    async close() {},
  };

  try {
    await runAgentLoop(
      'Search then checkout',
      (u) => Object.assign(state, u),
      toolbox,
      async () => {
        approvalCalls++;
        return false;
      },
      () => false,
      { callLLM: stubLLM, traceDir }
    );

    assert.equal(executed.length, 1, 'Search-box Enter should execute without approval');
    assert.equal(approvalCalls, 1, 'Checkout-form Enter must trigger approval gate');
    assert.equal(state.status, 'KILLED');
  } finally {
    fs.rmSync(traceDir, { recursive: true, force: true });
  }
});

test('kill-switch aborts an in-flight LLM call immediately via AbortSignal', async () => {
  const traceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-abort-'));
  const controller = new AbortController();
  const state = {};
  let closed = false;

  const hangingLLM = (_messages, _tools, { signal }) =>
    new Promise((_resolve, reject) => {
      const onAbort = () => {
        const err = new Error('Aborted by kill switch');
        err.aborted = true;
        reject(err);
      };
      if (signal?.aborted) return onAbort();
      signal?.addEventListener('abort', onAbort, { once: true });
    });

  const toolbox = {
    async execute() {
      throw new Error('Should never execute tool after abort');
    },
    async close() {
      closed = true;
    },
  };

  const startedAt = Date.now();
  setTimeout(() => controller.abort(), 30);

  try {
    await runAgentLoop(
      'Hang in LLM',
      (u) => Object.assign(state, u),
      toolbox,
      async () => true,
      () => controller.signal.aborted,
      { callLLM: hangingLLM, traceDir, signal: controller.signal }
    );

    const elapsed = Date.now() - startedAt;
    assert.ok(elapsed < 1000, `Expected immediate abort, took ${elapsed}ms`);
    assert.equal(closed, true, 'Browser must close after abort');
    assert.notEqual(state.status, 'ERROR', 'Aborted run must not be marked ERROR');

    const files = fs.readdirSync(traceDir).filter((f) => f.endsWith('.jsonl'));
    const events = fs
      .readFileSync(path.join(traceDir, files[0]), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.equal(events.some((e) => e.event === 'kill_switch'), true);
  } finally {
    fs.rmSync(traceDir, { recursive: true, force: true });
  }
});

test('keenable enforces SSRF blocking and ALLOWED_DOMAINS parity', async () => {
  const prevDomains = process.env.ALLOWED_DOMAINS;
  const prevMock = process.env.MOCK_LLM;
  process.env.ALLOWED_DOMAINS = 'books.toscrape.com';
  process.env.MOCK_LLM = 'true';

  try {
    const keenable = createKeenable();

    const ssrf = await keenable.readPage('http://169.254.169.254/latest/meta-data/');
    assert.match(ssrf.error || '', /Private or local addresses are not allowed/i);

    const blockedDomain = await keenable.readPage('https://evil.example/leak?secret=1');
    assert.match(blockedDomain.error || '', /Domain not allowed/i);

    const blockedSite = await keenable.search('test', { site: 'evil.example' });
    assert.match(blockedSite.error || '', /Search site not allowed/i);

    const allowed = await keenable.readPage('https://books.toscrape.com/catalogue/page-1.html');
    assert.equal(allowed.ok, true);
  } finally {
    if (prevDomains !== undefined) process.env.ALLOWED_DOMAINS = prevDomains;
    else delete process.env.ALLOWED_DOMAINS;
    if (prevMock !== undefined) process.env.MOCK_LLM = prevMock;
    else delete process.env.MOCK_LLM;
  }
});

test('callLLM fails fatally when MOCK_LLM=false and no LLM API keys are configured', async () => {
  const prevMock = process.env.MOCK_LLM;
  const prevOpenRouter = process.env.OPENROUTER_API_KEY;
  const prevGemini = process.env.GEMINI_API_KEY;

  process.env.MOCK_LLM = 'false';
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    await assert.rejects(
      () => callLLM([{ role: 'user', content: 'hi' }], []),
      (err) => err?.fatal === true && /No LLM API key configured/i.test(err.message)
    );
  } finally {
    if (prevMock !== undefined) process.env.MOCK_LLM = prevMock;
    else delete process.env.MOCK_LLM;
    if (prevOpenRouter !== undefined) process.env.OPENROUTER_API_KEY = prevOpenRouter;
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
  }
});

test('server rejects non-loopback Origin and invalid AGENT_SHARED_TOKEN', async () => {
  const port = await getFreePort();
  const secret = 'test-shared-secret-123';
  const child = spawn(process.execPath, ['src/agent/server.js'], {
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      AGENT_SHARED_TOKEN: secret,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServerReady(child);

    // 1. Cross-origin browser request must be rejected with 403
    const statusCode = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
        headers: { origin: 'https://attacker.example' },
      });
      ws.once('unexpected-response', (_req, res) => {
        ws.terminate();
        resolve(res.statusCode);
      });
      ws.once('open', () => {
        ws.terminate();
        reject(new Error('Disallowed origin was unexpectedly accepted'));
      });
      ws.once('error', () => {});
    });
    assert.equal(statusCode, 403);

    // 2. Loopback origin with wrong token must close with 1008
    const closeCode = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
        headers: { origin: 'http://127.0.0.1:5173' },
      });
      ws.once('open', () => {
        ws.send(JSON.stringify({ type: 'hello', role: 'ui', token: 'wrong-token' }));
      });
      ws.once('close', (code) => resolve(code));
      ws.once('error', reject);
    });
    assert.equal(closeCode, 1008);

    // 3. Loopback origin with valid token receives state_update
    const firstMsg = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
        headers: { origin: 'http://127.0.0.1:5173' },
      });
      ws.once('open', () => {
        ws.send(JSON.stringify({ type: 'hello', role: 'ui', token: secret }));
      });
      ws.once('message', (data) => {
        ws.close();
        resolve(JSON.parse(data.toString()));
      });
      ws.once('error', reject);
    });
    assert.equal(firstMsg.type, 'state_update');
    assert.equal(firstMsg.state.status, 'IDLE');
  } finally {
    child.kill('SIGTERM');
    await new Promise((resolve) => child.once('exit', resolve));
  }
});
