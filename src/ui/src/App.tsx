import { useState, useRef, useEffect, type FormEvent } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Shield,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Info,
  MoreHorizontal,
  Lock,
  Send,
  Monitor,
  Settings,
  Sparkles,
  BrainCircuit,
  Activity,
  WifiOff,
  X,
} from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { useAgent } from './store/agent';

export default function App() {
  const [leftWidth, setLeftWidth] = useState(35);
  const isDragging = useRef(false);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging.current) return;
      const newWidth = (e.clientX / window.innerWidth) * 100;
      if (newWidth > 20 && newWidth < 60) setLeftWidth(newWidth);
    };
    const handleMouseUp = () => {
      isDragging.current = false;
      document.body.style.cursor = 'default';
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  return (
    <div className="min-h-screen bg-[var(--color-surface)] flex flex-col font-body text-[var(--color-ink)]">
      <TopBar onOpenSettings={() => setShowSettings(true)} />

      <main className="flex-1 w-full px-4 py-4 overflow-hidden flex gap-1">
        <div style={{ width: `${leftWidth}%` }} className="h-[calc(100vh-90px)]">
          <LeftColumn />
        </div>

        {/* Drag Handle */}
        <div
          className="w-2 cursor-col-resize flex items-center justify-center hover:bg-[var(--color-rule)] transition-colors rounded"
          onMouseDown={() => {
            isDragging.current = true;
            document.body.style.cursor = 'col-resize';
          }}
        >
          <div className="w-0.5 h-8 bg-[var(--color-ink-4)] rounded-full" />
        </div>

        <div className="flex-1 h-[calc(100vh-90px)] min-w-0">
          <CenterColumn />
        </div>
      </main>

      <SettingsModal isOpen={showSettings} onClose={() => setShowSettings(false)} />
      <Toaster theme="light" position="bottom-right" richColors />
    </div>
  );
}

function TopBar({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { connected, status, phase, step, maxSteps, activeUrl, telemetry, kill } = useAgent();
  const [confirmKill, setConfirmKill] = useState(false);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canKill = connected && (status === 'RUNNING' || status === 'PAUSED');

  useEffect(() => {
    if (!canKill && confirmKill) {
      setConfirmKill(false);
      if (confirmTimerRef.current) {
        clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = null;
      }
    }
  }, [canKill, confirmKill]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    };
  }, []);

  const handleKill = () => {
    if (!canKill) return;
    if (confirmKill) {
      if (confirmTimerRef.current) {
        clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = null;
      }
      kill();
      toast.error('Kill switch fired');
      setConfirmKill(false);
    } else {
      setConfirmKill(true);
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = setTimeout(() => {
        setConfirmKill(false);
        confirmTimerRef.current = null;
      }, 3000);
    }
  };

  return (
    <header className="border-b border-[var(--color-rule)] px-6 py-3 flex items-center justify-between bg-[var(--color-card)] shrink-0">
      <div className="flex items-center gap-6 min-w-0">
        <h1 className="text-2xl font-semibold font-display tracking-tight shrink-0">
          Sentinel Browser
        </h1>
        <div className="h-4 w-px bg-[var(--color-rule)] shrink-0" />
        <span className="label mt-1 shrink-0">
          {phase} · Step {step} of {maxSteps}
        </span>

        {activeUrl && (
          <div className="flex items-center gap-2 px-3 py-1 bg-[var(--color-surface-low)] rounded-md border border-[var(--color-rule)] max-w-[260px]">
            <Lock size={12} className="text-[var(--color-ink-3)] shrink-0" />
            <span className="label num mt-0.5 truncate">{activeUrl}</span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-6 shrink-0">
        <div className="flex items-center gap-4 num text-xs text-[var(--color-ink-3)] border-r border-[var(--color-rule)] pr-6">
          <span className="max-w-[160px] truncate" title={telemetry.model}>
            Model: <b className="text-[var(--color-ink)]">{telemetry.model}</b>
          </span>
          <span>
            Tokens: <b className="text-[var(--color-ink)]">{telemetry.tokens}</b>
          </span>
          <span>
            Cost: <b className="text-[var(--color-ink)]">{telemetry.cost}</b>
          </span>
        </div>

        <button
          onClick={onOpenSettings}
          className="text-[var(--color-ink-3)] hover:text-[var(--color-accent)] transition-colors"
          aria-label="Settings"
        >
          <Settings size={18} />
        </button>

        <div className="flex items-center gap-2">
          {!connected ? (
            <>
              <WifiOff size={14} className="text-[var(--color-danger)]" />
              <span className="label label-danger w-16">OFFLINE</span>
            </>
          ) : (
            <>
              <span
                className={`h-2 w-2 rounded-full ${
                  status === 'RUNNING'
                    ? 'bg-[var(--color-success)] animate-pulse-dot'
                    : status === 'KILLED' || status === 'ERROR'
                    ? 'bg-[var(--color-danger)]'
                    : 'bg-[var(--color-warn)]'
                }`}
              />
              <span className="label w-16">{status}</span>
            </>
          )}
        </div>

        <button
          onClick={handleKill}
          disabled={!canKill}
          className={`btn px-4 py-2 text-xs whitespace-nowrap transition-all ${
            confirmKill
              ? 'bg-[#7f1d1d] text-white border-transparent animate-pulse'
              : 'btn-danger'
          }`}
        >
          <Shield size={14} className="mr-2 shrink-0" />
          {confirmKill ? 'CONFIRM TERMINATE?' : 'TERMINATE'}
        </button>
      </div>
    </header>
  );
}

function LeftColumn() {
  const { connected, messages, trace, thoughts, startAgent, status } = useAgent();
  const [input, setInput] = useState('');
  const [activeTab, setActiveTab] = useState<'actions' | 'thoughts'>('actions');
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  const isBusy = status === 'RUNNING' || status === 'PAUSED';

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [trace.length, thoughts.length, activeTab]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isBusy || !connected) return;
    startAgent(input);
    setInput('');
  };

  const templates = [
    'Open https://www.saucedemo.com, log in with standard_user / secret_sauce, add the cheapest item to the cart, proceed to checkout, and pause for approval before finishing',
    'Open https://books.toscrape.com, navigate to the Travel category, and list the top 5 books with prices and stock status',
    'Search Hacker News for top AI agent posts today and summarize the top 5 with links',
  ];

  return (
    <div className="flex flex-col gap-4 h-full overflow-hidden">
      {/* Command Log */}
      <div className="card flex flex-col shrink-0 hover:border-[var(--color-ink-4)] transition-colors">
        <div className="px-5 py-3 border-b border-[var(--color-rule)] flex items-center justify-between bg-[var(--color-surface-low)] rounded-t-[8px]">
          <div className="flex items-center gap-3">
            <span className="section-rule" />
            <span className="label">Command</span>
          </div>
        </div>

        <div className="p-5 space-y-4 max-h-[180px] overflow-y-auto scrollbar-thin">
          {messages.length === 0 ? (
            <div>
              <p className="text-sm text-[var(--color-ink-4)] italic mb-3">
                Enter a goal or try a reproducible sandbox task.
              </p>
              <div className="flex flex-col gap-2">
                {templates.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setInput(t)}
                    className="text-left text-xs num text-[var(--color-accent)] hover:text-[var(--color-accent-hover)] hover:underline flex items-start gap-2"
                  >
                    <Sparkles size={12} className="shrink-0 mt-0.5" /> <span>{t}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m, i) => (
              <div key={i} className="text-sm leading-relaxed">
                <span
                  className={`label mr-3 ${
                    m.role === 'user' ? 'label-accent' : 'text-[var(--color-ink)]'
                  }`}
                >
                  {m.role === 'user' ? 'You' : 'Agent'}
                </span>
                <span className="text-[var(--color-ink-2)] whitespace-pre-wrap">{m.text}</span>
              </div>
            ))
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-3 border-t border-[var(--color-rule)] bg-[var(--color-surface-low)] rounded-b-[8px] flex gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={connected ? 'Type a goal...' : 'Waiting for backend connection...'}
            className="flex-1 bg-[var(--color-card)] border border-[var(--color-rule)] rounded-md px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)] transition-colors disabled:opacity-60"
            disabled={isBusy || !connected}
          />
          <button
            type="submit"
            disabled={!input.trim() || isBusy || !connected}
            className="btn btn-accent px-4 py-2 shrink-0 hover:scale-105 transition-transform disabled:opacity-50 disabled:hover:scale-100"
          >
            <Send size={16} />
          </button>
        </form>
      </div>

      {/* Trace / Thoughts */}
      <div className="card flex flex-col flex-1 overflow-hidden hover:border-[var(--color-ink-4)] transition-colors">
        <div className="px-5 py-3 border-b border-[var(--color-rule)] flex items-center justify-between shrink-0 bg-[var(--color-surface-low)] rounded-t-[8px]">
          <div className="flex gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('actions')}
              className={`label flex items-center gap-1 transition-colors ${
                activeTab === 'actions'
                  ? 'text-[var(--color-accent)]'
                  : 'hover:text-[var(--color-ink)]'
              }`}
            >
              <Activity size={12} /> Actions
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('thoughts')}
              className={`label flex items-center gap-1 transition-colors ${
                activeTab === 'thoughts'
                  ? 'text-[var(--color-accent)]'
                  : 'hover:text-[var(--color-ink)]'
              }`}
            >
              <BrainCircuit size={12} /> Thoughts
            </button>
          </div>
          <span className="label num">
            {activeTab === 'actions' ? trace.length : thoughts.length}
          </span>
        </div>

        <div className="overflow-y-auto scrollbar-thin flex-1 p-2">
          <AnimatePresence mode="wait">
            {activeTab === 'actions' ? (
              <motion.div
                key="actions"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                {trace.map((row) => (
                  <div
                    key={row.n}
                    className="grid grid-cols-12 gap-3 px-3 py-2.5 rounded-md hover:bg-[var(--color-surface-low)] transition-colors group"
                  >
                    <span className="col-span-2 num text-xs text-[var(--color-ink-4)] mt-0.5 group-hover:text-[var(--color-ink-3)]">
                      {String(row.n).padStart(2, '0')}
                    </span>
                    <span className="col-span-8 num text-xs text-[var(--color-ink-2)] leading-relaxed break-words">
                      {row.text}
                    </span>
                    <div className="col-span-2 flex justify-end">
                      {row.kind === 'ok' && (
                        <CheckCircle2 size={16} className="text-[var(--color-success)]" />
                      )}
                      {row.kind === 'warn' && (
                        <AlertTriangle size={16} className="text-[var(--color-warn)]" />
                      )}
                      {row.kind === 'err' && (
                        <XCircle size={16} className="text-[var(--color-danger)]" />
                      )}
                      {row.kind === 'info' && (
                        <Info size={16} className="text-[var(--color-ink-4)]" />
                      )}
                    </div>
                  </div>
                ))}
              </motion.div>
            ) : (
              <motion.div
                key="thoughts"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                {thoughts.map((th) => (
                  <div
                    key={th.n}
                    className="px-4 py-3 border-b border-[var(--color-rule)] last:border-0 hover:bg-[var(--color-surface-low)] transition-colors"
                  >
                    <p className="text-xs text-[var(--color-ink-2)] italic leading-relaxed">
                      &ldquo;{th.text}&rdquo;
                    </p>
                  </div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
          <div ref={feedEndRef} />
        </div>
      </div>
    </div>
  );
}

function CenterColumn() {
  const { currentAction, status, activeUrl, screenshot, pendingApproval, approve, deny } =
    useAgent();
  const handleApprove = () => {
    approve();
    toast.success('Approved — resuming');
  };
  const handleDeny = () => {
    deny();
    toast.error('Denied — agent halted');
  };

  return (
    <div className="h-full flex flex-col gap-4">
      <AnimatePresence>
        {pendingApproval && (
          <motion.div
            initial={{ opacity: 0, y: -20, height: 0 }}
            animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="bg-[var(--color-accent-soft)] border border-[var(--color-accent-line)] rounded-lg p-4 flex items-center justify-between gap-4 shrink-0 shadow-sm"
          >
            <div className="flex items-start gap-4 min-w-0">
              <div className="w-10 h-10 rounded-full bg-[var(--color-accent)] flex items-center justify-center shrink-0 mt-0.5">
                <AlertTriangle size={20} className="text-white" />
              </div>
              <div className="min-w-0">
                <p className="label label-accent mb-1">Human Authorization Required</p>
                <p className="text-base font-medium font-display">{pendingApproval.title}</p>
                <p className="num text-xs text-[var(--color-ink-3)] break-words">
                  {pendingApproval.detail}
                </p>
              </div>
            </div>
            <div className="flex gap-3 shrink-0">
              <button
                onClick={handleApprove}
                className="btn btn-accent hover:scale-105 transition-transform"
              >
                Approve
              </button>
              <button
                onClick={handleDeny}
                className="btn btn-outline bg-white hover:scale-105 transition-transform"
              >
                Deny
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="card flex flex-col flex-1 overflow-hidden hover:border-[var(--color-ink-4)] transition-colors">
        <div className="px-5 py-3 border-b border-[var(--color-rule)] bg-[var(--color-surface-low)] flex items-center gap-4 rounded-t-[8px]">
          <div className="flex gap-2 shrink-0">
            <div className="w-3 h-3 rounded-full bg-[var(--color-rule)]" />
            <div className="w-3 h-3 rounded-full bg-[var(--color-rule)]" />
            <div className="w-3 h-3 rounded-full bg-[var(--color-rule)]" />
          </div>
          <div className="flex-1 min-w-0 bg-[var(--color-card)] border border-[var(--color-rule)] rounded-md px-4 py-2 flex items-center justify-center">
            <span className="label num text-xs text-[var(--color-ink-3)] tracking-wider truncate">
              {activeUrl || 'about:blank'}
            </span>
          </div>
          <MoreHorizontal size={20} className="text-[var(--color-ink-3)] shrink-0" />
        </div>

        <div className="flex-1 bg-[var(--color-surface-low)] relative flex items-center justify-center p-4 overflow-hidden">
          {screenshot ? (
            <img
              src={screenshot}
              alt="Live Solari cloud browser frame"
              className="w-full h-full object-contain rounded border border-[var(--color-rule)] bg-white shadow-sm"
            />
          ) : (
            <>
              <div
                className="absolute inset-0 opacity-[0.03]"
                style={{
                  backgroundImage: 'radial-gradient(circle at 1px 1px, #000 1px, transparent 0)',
                  backgroundSize: '24px 24px',
                }}
              />
              <div className="text-center relative z-10">
                <div className="w-32 h-32 rounded-full bg-[var(--color-card)] border border-[var(--color-rule)] flex items-center justify-center mx-auto mb-6 shadow-sm hover:shadow-md transition-shadow">
                  <Monitor size={56} className="text-[var(--color-ink-4)] animate-pulse" />
                </div>
                <h3 className="font-display text-3xl font-semibold mb-3">
                  {status === 'RUNNING' ? 'Cloud Browser Active' : 'Sandbox Idle'}
                </h3>
                <p className="label">
                  {activeUrl ? 'Awaiting next screenshot frame' : 'Enter a goal to launch Solari'}
                </p>
              </div>
            </>
          )}
        </div>

        <div className="px-5 py-5 border-t border-[var(--color-rule)] bg-[var(--color-card)]">
          <div className="flex items-center justify-between mb-3">
            <span className="label text-sm">Current Execution Node</span>
            <span
              className={`label ${
                status === 'RUNNING'
                  ? 'text-[var(--color-success)]'
                  : status === 'KILLED' || status === 'ERROR'
                  ? 'text-[var(--color-danger)]'
                  : 'text-[var(--color-ink-3)]'
              }`}
            >
              {status}
            </span>
          </div>
          <p className="num text-lg text-[var(--color-ink)] leading-relaxed bg-[var(--color-surface-low)] p-4 rounded-md border border-[var(--color-rule)] shadow-inner">
            {currentAction}
          </p>
        </div>
      </div>
    </div>
  );
}

function SettingsModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { settings, updateSettings } = useAgent();
  const [draftSteps, setDraftSteps] = useState(String(settings.maxSteps));

  useEffect(() => {
    if (isOpen) setDraftSteps(String(settings.maxSteps));
  }, [isOpen, settings.maxSteps]);

  if (!isOpen) return null;

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    const parsed = Number(draftSteps);
    const clamped = Number.isFinite(parsed)
      ? Math.min(100, Math.max(1, Math.floor(parsed)))
      : settings.maxSteps;
    updateSettings({ maxSteps: clamped });
    setDraftSteps(String(clamped));
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.form
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        onSubmit={handleSave}
        onClick={(e) => e.stopPropagation()}
        className="bg-[var(--color-card)] border border-[var(--color-rule)] rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-[var(--color-rule)] flex justify-between items-center bg-[var(--color-surface-low)]">
          <h2 className="font-display font-semibold text-lg">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--color-ink-3)] hover:text-[var(--color-ink)]"
            aria-label="Close settings"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-6 space-y-4">
          <div>
            <label className="label block mb-1" htmlFor="max-steps-input">
              Max Steps (1–100)
            </label>
            <input
              id="max-steps-input"
              type="number"
              min={1}
              max={100}
              value={draftSteps}
              onChange={(e) => setDraftSteps(e.target.value)}
              className="input"
            />
          </div>
          <p className="text-xs text-[var(--color-ink-3)]">
            API keys, <code>ALLOWED_DOMAINS</code>, and optional <code>AGENT_SHARED_TOKEN</code>{' '}
            are configured in the backend <code>.env</code> file (match{' '}
            <code>VITE_AGENT_SHARED_TOKEN</code> in <code>src/ui/.env</code> if enabled).
          </p>
        </div>
        <div className="px-6 py-4 border-t border-[var(--color-rule)] bg-[var(--color-surface-low)] flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn btn-outline">
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Save &amp; Close
          </button>
        </div>
      </motion.form>
    </div>
  );
}
