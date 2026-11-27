import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runAgentLoop } from '../src/agent/loop.js';

function makeStubLLM() {
  let turn = 0;
  return async () => {
    turn++;
    if (turn === 1) {
      return {
        model: 'stub',
        usage: { total_tokens: 50 },
        message: {
          role: 'assistant',
          content: 'Taking snapshot',
          tool_calls: [{ id: 'c1', type: 'function', function: { name: 'snapshot', arguments: '{}' } }],
        },
      };
    }
    if (turn === 2) {
      return {
        model: 'stub',
        usage: { total_tokens: 50 },
        message: {
          role: 'assistant',
          content: 'Clicking pay button',
          tool_calls: [{ id: 'c2', type: 'function', function: { name: 'click', arguments: JSON.stringify({ ref: 'r2' }) } }],
        },
      };
    }
    return {
      model: 'stub',
      usage: { total_tokens: 50 },
      message: {
        role: 'assistant',
        content: 'Done',
        tool_calls: [{ id: 'c3', type: 'function', function: { name: 'finish', arguments: JSON.stringify({ summary: 'Completed' }) } }],
      },
    };
  };
}

test('approval-gate blocks sensitive click when human denies', async () => {
  const traceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-gate-deny-'));
  const state = {};
  const executed = [];
  let closed = false;
  let approvalCalls = 0;

  const toolbox = {
    async execute(name, args) {
      executed.push({ name, args });
      if (name === 'snapshot') {
        return {
          ok: true,
          url: 'https://example.com/checkout',
          title: 'Checkout',
          scroll: '0/0',
          elements: 'r1 link "Back" href=/\nr2 button "Pay 999"',
          textSnippet: 'Total: 999',
        };
      }
      return { ok: true };
    },
    async close() { closed = true; },
  };

  try {
    await runAgentLoop(
      'Pay for plan',
      (u) => Object.assign(state, u),
      toolbox,
      async () => {
        approvalCalls++;
        return false;
      },
      () => false,
      { callLLM: makeStubLLM(), traceDir }
    );

    assert.equal(approvalCalls, 1, 'Expected approval prompt for sensitive click');
    assert.equal(executed.some((e) => e.name === 'click'), false, 'Click must not execute when denied');
    assert.equal(state.status, 'KILLED');
    assert.equal(closed, true, 'Browser session must close on halt');
  } finally {
    fs.rmSync(traceDir, { recursive: true, force: true });
  }
});

test('approval-gate executes sensitive click when human approves', async () => {
  const traceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-gate-allow-'));
  const state = {};
  const executed = [];
  let approvalCalls = 0;

  const toolbox = {
    async execute(name, args) {
      executed.push({ name, args });
      if (name === 'snapshot') {
        return {
          ok: true,
          url: 'https://example.com/checkout',
          title: 'Checkout',
          scroll: '0/0',
          elements: 'r1 link "Back" href=/\nr2 button "Pay 999"',
          textSnippet: 'Total: 999',
        };
      }
      return { ok: true, clicked: args.ref, url: 'https://example.com/done' };
    },
    async close() {},
  };

  try {
    await runAgentLoop(
      'Pay for plan',
      (u) => Object.assign(state, u),
      toolbox,
      async () => {
        approvalCalls++;
        return true;
      },
      () => false,
      { callLLM: makeStubLLM(), traceDir }
    );

    assert.equal(approvalCalls, 1);
    assert.equal(executed.some((e) => e.name === 'click' && e.args.ref === 'r2'), true);
    assert.equal(state.status, 'IDLE');
    assert.equal(state.phase, 'DONE');
  } finally {
    fs.rmSync(traceDir, { recursive: true, force: true });
  }
});
