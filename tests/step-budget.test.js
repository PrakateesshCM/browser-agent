import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runAgentLoop } from '../src/agent/loop.js';

test('step-budget halts at maxSteps and closes browser', async () => {
  const traceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-steps-'));
  const state = {};
  let llmCalls = 0;
  let closed = false;

  const endlessLLM = async () => {
    llmCalls++;
    return {
      model: 'stub',
      usage: { total_tokens: 30 },
      message: {
        role: 'assistant',
        content: `Still working on step ${llmCalls}`,
        tool_calls: [
          { id: `c_${llmCalls}`, type: 'function', function: { name: 'snapshot', arguments: '{}' } },
        ],
      },
    };
  };

  const toolbox = {
    async execute() {
      return {
        ok: true,
        url: 'https://example.com',
        title: 'Example',
        scroll: '0/0',
        elements: 'r1 link "More" href=/more',
        textSnippet: 'Page content',
      };
    },
    async close() {
      closed = true;
    },
  };

  try {
    await runAgentLoop(
      'Never-ending task',
      (u) => Object.assign(state, u),
      toolbox,
      async () => true,
      () => false,
      { callLLM: endlessLLM, traceDir, maxSteps: 2 }
    );

    assert.equal(llmCalls, 2, 'Loop must stop exactly at maxSteps');
    assert.equal(state.step, 2);
    assert.equal(state.status, 'ERROR');
    assert.equal(state.phase, 'DONE');
    assert.equal(state.currentAction, 'Max steps reached');
    assert.equal(closed, true, 'Browser session must close when step budget is exhausted');

    const files = fs.readdirSync(traceDir).filter((f) => f.endsWith('.jsonl'));
    assert.equal(files.length, 1);
    const events = fs
      .readFileSync(path.join(traceDir, files[0]), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.equal(events.some((e) => e.event === 'max_steps' && e.step === 2), true);
  } finally {
    fs.rmSync(traceDir, { recursive: true, force: true });
  }
});
