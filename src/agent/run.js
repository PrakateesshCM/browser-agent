import 'dotenv/config';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { runAgentLoop } from './loop.js';
import { createBrowserSession } from './solari.js';
import { createKeenable } from './keenable.js';

function printUsage() {
  console.log(`Usage: node src/agent/run.js [options] "<goal>"

Options:
  --goal <text>        Goal for the agent (or pass as positional argument)
  --max-steps <1-100>  Maximum loop steps (default: MAX_STEPS env or 40)
  --trace-dir <path>   Directory for JSONL audit logs (default: TRACE_DIR or ./traces)
  --unattended         Auto-deny approval gates instead of prompting (default when non-TTY)
  --json               Print final run summary as JSON to stdout
  -h, --help           Show this help message
`);
}

function parseArgs(argv) {
  const opts = {
    goal: '',
    maxSteps: undefined,
    traceDir: undefined,
    unattended: !process.stdin.isTTY,
    json: false,
    help: false,
  };
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--unattended' || arg === '--deny-approvals') {
      opts.unattended = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--goal' && i + 1 < argv.length) {
      opts.goal = argv[++i];
    } else if (arg === '--max-steps' && i + 1 < argv.length) {
      const n = Number(argv[++i]);
      if (!Number.isFinite(n) || n < 1 || n > 100) {
        throw new Error('--max-steps must be a number between 1 and 100.');
      }
      opts.maxSteps = Math.floor(n);
    } else if (arg === '--trace-dir' && i + 1 < argv.length) {
      opts.traceDir = argv[++i];
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      positional.push(arg);
    }
  }

  if (!opts.goal && positional.length > 0) {
    opts.goal = positional.join(' ');
  }
  opts.goal = opts.goal.trim();
  return opts;
}

function createToolbox(signal) {
  const browser = createBrowserSession({ signal });
  const keenable = createKeenable({ signal });
  return {
    async execute(name, args) {
      try {
        switch (name) {
          case 'snapshot':
            return await browser.snapshot();
          case 'click':
            return await browser.click(args.ref);
          case 'type':
            return await browser.type(args.ref, args.text);
          case 'press_key':
            return await browser.pressKey(args.key);
          case 'select_option':
            return await browser.selectOption(args.ref, args.value);
          case 'navigate':
            return await browser.navigate(args.url);
          case 'scroll':
            return await browser.scroll(args.dy);
          case 'web_search':
            return await keenable.search(args.query, { site: args.site, maxResults: args.max_results });
          case 'read_page':
            return await keenable.readPage(args.url, args.prompt);
          default:
            return { error: `Unknown tool: ${name}` };
        }
      } catch (e) {
        return { error: e.message, fatal: Boolean(e.fatal) };
      }
    },
    inspectRef: (ref) => browser.inspectRef(ref),
    inspectActiveElement: () => browser.inspectActiveElement(),
    close: () => browser.close(),
  };
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[CLI] ${err.message}`);
    printUsage();
    process.exit(1);
  }

  if (opts.help || !opts.goal) {
    printUsage();
    process.exit(opts.help ? 0 : 1);
  }

  if (process.env.MOCK_LLM !== 'true') {
    if (!process.env.SOLARI_API_KEY) {
      console.error('[CLI] SOLARI_API_KEY is not set in .env. Set it, or run with MOCK_LLM=true.');
      process.exit(1);
    }
    if (!process.env.OPENROUTER_API_KEY && !process.env.GEMINI_API_KEY) {
      console.error('[CLI] Set OPENROUTER_API_KEY or GEMINI_API_KEY in .env, or run with MOCK_LLM=true.');
      process.exit(1);
    }
  }

  const log = opts.json ? console.error : console.log;
  const controller = new AbortController();
  const toolbox = createToolbox(controller.signal);

  const state = {
    status: 'RUNNING',
    phase: 'PLAN',
    step: 0,
    maxSteps: opts.maxSteps || Number(process.env.MAX_STEPS) || 40,
    activeUrl: null,
    currentAction: '',
    pendingApproval: null,
    messages: [],
    trace: [],
    telemetry: { tokens: '0', cost: '$0.00', model: '-' },
  };

  let killedBySignal = false;
  let printedTrace = 0;

  const updateState = (updates) => {
    Object.assign(state, updates);
    if (Array.isArray(updates.trace) && updates.trace.length > printedTrace) {
      for (let i = printedTrace; i < updates.trace.length; i++) {
        const row = updates.trace[i];
        const tag = row.kind ? row.kind.toUpperCase().padEnd(4) : 'INFO';
        log(`[step ${state.step}] [${tag}] ${row.text}`);
      }
      printedTrace = updates.trace.length;
    }
  };

  const onSignal = (sig) => {
    if (killedBySignal) return;
    killedBySignal = true;
    log(`\n[CLI] Received ${sig} — firing hard kill switch...`);
    state.status = 'KILLED';
    state.phase = 'DONE';
    state.currentAction = `Killed by ${sig}`;
    controller.abort();
    toolbox.close().catch(() => {});
  };

  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  const getApprovalPromise = async () => {
    const req = state.pendingApproval || { title: 'Sensitive action', detail: '' };
    if (opts.unattended || controller.signal.aborted) {
      log(`[GATE] Unattended mode: auto-denying "${req.title}" (${req.detail})`);
      return false;
    }

    const rl = readline.createInterface({ input, output: opts.json ? process.stderr : output });
    try {
      const answer = await rl.question(
        `\n[APPROVAL REQUIRED] ${req.title}\n  Detail: ${req.detail}\n  Approve? [y/N]: `,
        { signal: controller.signal }
      );
      return /^y(es)?$/i.test(answer.trim());
    } catch {
      return false;
    } finally {
      rl.close();
    }
  };

  log(`[CLI] Starting Sentinel Browser${opts.unattended ? ' (unattended)' : ''}`);
  log(`[CLI] Goal: ${opts.goal}`);

  try {
    await runAgentLoop(
      opts.goal,
      updateState,
      toolbox,
      getApprovalPromise,
      () => killedBySignal || controller.signal.aborted,
      {
        maxSteps: opts.maxSteps,
        traceDir: opts.traceDir,
        signal: controller.signal,
      }
    );
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }

  const finalMessage =
    [...state.messages].reverse().find((m) => m.role === 'agent')?.text || state.currentAction;

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          status: state.status,
          phase: state.phase,
          steps: state.step,
          activeUrl: state.activeUrl,
          telemetry: state.telemetry,
          summary: finalMessage,
        },
        null,
        2
      )
    );
  } else {
    log(`\n[CLI] Status: ${state.status} | Steps: ${state.step}/${state.maxSteps} | Model: ${state.telemetry.model} | Tokens: ${state.telemetry.tokens} | Cost: ${state.telemetry.cost}`);
    log(`[CLI] Result: ${finalMessage}`);
  }

  if (state.status === 'IDLE' && state.phase === 'DONE') process.exit(0);
  if (state.status === 'KILLED' || killedBySignal) process.exit(2);
  process.exit(1);
}

main().catch((err) => {
  console.error(`[CLI] Fatal error: ${err.message}`);
  process.exit(1);
});
