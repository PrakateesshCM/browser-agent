import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runAgentLoop } from '../src/agent/loop.js';

test('kill-switch halts loop immediately, blocks further commands, and closes browser', async () => {
  const traceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-kill-'));
  const state = {};
  const executed = [];
  let llmCalls = 0;
  let killed = false;
  let closed = false;

  const stubLLM = async () => {
    llmCalls++;
    return {
      model: 'stub',
      usage: { total_tokens: 40 },
      message: {
        role: 'assistant',
        content: `Step ${llmCalls}`,
        tool_calls: [
          { id: `c_${llmCalls}_1`, type: 'function', function: { name: 'snapshot', arguments: '{}' } },
          { id: `c_${llmCalls}_2`, type: 'function', function: { name: 'click', arguments: JSON.stringify({ ref: 'r1' }) } },
        ],
      },
    };
  };

  const toolbox = {
    async execute(name, args) {
      executed.push({ name, args });
      // Simulate user hitting TERMINATE during the first tool call
      killed = true;
      return {
        ok: true,
        url: 'https://example.com',
        title: 'Example',
        scroll: '0/0',
        elements: 'r1 link "Next" href=/next',
        textSnippet: 'Example page',
      };
    },
    async close() {
      closed = true;
    },
  };

  try {
    await runAgentLoop(
      'Run until killed',
      (u) => Object.assign(state, u),
      toolbox,
      async () => true,
      () => killed,
      { callLLM: stubLLM, traceDir, maxSteps: 10 }
    );

    assert.equal(llmCalls, 1, 'LLM must not be called again after kill switch fires');
    assert.equal(executed.length, 1, 'Second tool call in the same turn must be blocked');
    assert.equal(executed[0].name, 'snapshot');
    assert.equal(closed, true, 'Browser session must be closed on kill');

    const files = fs.readdirSync(traceDir).filter((f) => f.endsWith('.jsonl'));
    assert.equal(files.length, 1);
    const events = fs
      .readFileSync(path.join(traceDir, files[0]), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.equal(events.some((e) => e.event === 'kill_switch'), true, 'Audit log must record kill_switch');
  } finally {
    fs.rmSync(traceDir, { recursive: true, force: true });
  }
});
