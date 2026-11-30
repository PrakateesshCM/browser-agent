import 'dotenv/config';

const REF_RE = /^r\d+$/;
const ACTION_TIMEOUT = 8000;
const NAV_TIMEOUT = 20000;
const MAX_TEXT = 2000;
const MAX_SCROLL = 5000;
const POPUP_GRACE_MS = 200;

const PRIVATE_HOST_RE =
  /^(localhost|.+\.localhost|.+\.local|127\.(?:\d{1,3}\.){2}\d{1,3}|10\.(?:\d{1,3}\.){2}\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3}|0\.(?:\d{1,3}\.){2}\d{1,3}|\[::1\]|\[::\]|\[::ffff:.*\]|\[f[cd][0-9a-f]{2}:.*\]|\[fe[89ab][0-9a-f]:.*\])$/i;

// Optional guardrail: ALLOWED_DOMAINS=example.com,shop.example.org
// When set, the agent can only access those hosts (and their subdomains).
export function allowedHosts() {
  return (process.env.ALLOWED_DOMAINS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function hostAllowed(url) {
  if (url === 'about:blank') return true;
  const list = allowedHosts();
  if (list.length === 0) return true;
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return list.some((d) => host === d || host.endsWith('.' + d));
}

// Single source of truth for URL safety (used by both Solari and Keenable).
export function validatePublicUrl(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl));
  } catch {
    return { ok: false, error: 'Invalid URL.' };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return { ok: false, error: 'Only http(s) URLs are allowed.' };
  }
  if (PRIVATE_HOST_RE.test(u.hostname)) {
    return { ok: false, error: 'Private or local addresses are not allowed.' };
  }
  if (/\.(onion|i2p)$/i.test(u.hostname)) {
    return { ok: false, error: 'Darknet (.onion / .i2p) addresses are not allowed.' };
  }
  if (!hostAllowed(u.href)) {
    return { ok: false, error: `Domain not allowed. Allowed: ${allowedHosts().join(', ')}` };
  }
  return { ok: true, url: u };
}

// Runs inside the page. Serialized by Playwright, so it must be self-contained.
// Lists interactive elements in the viewport plus viewport-aware visible text.
function pageSnapshot() {
  const MAX = 60;
  const MAX_TEXT_SNIPPET = 1800;
  document.querySelectorAll('[data-agent-ref]').forEach((e) => e.removeAttribute('data-agent-ref'));

  const sel =
    'a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],[contenteditable=""],[contenteditable=true]';
  const vh = window.innerHeight || document.documentElement.clientHeight;
  const vw = window.innerWidth || document.documentElement.clientWidth;
  const out = [];
  let n = 0;

  for (const el of document.querySelectorAll(sel)) {
    if (n >= MAX) break;
    if (el.type === 'hidden') continue;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width < 2 || r.height < 2 || cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;

    n++;
    const ref = 'r' + n;
    el.setAttribute('data-agent-ref', ref);

    const role = el.getAttribute('role') || el.tagName.toLowerCase();
    const buttonInputValue =
      el.tagName === 'INPUT' && (el.type === 'submit' || el.type === 'button' || el.type === 'reset')
        ? (el.value || '').trim()
        : '';
    const label = (
      el.getAttribute('aria-label') ||
      (el.innerText || '').trim() ||
      buttonInputValue ||
      el.getAttribute('placeholder') ||
      el.getAttribute('name') ||
      el.getAttribute('title') ||
      ''
    )
      .replace(/\s+/g, ' ')
      .slice(0, 60);

    let extra = '';
    if (el.tagName === 'INPUT') extra += ' type=' + (el.type || 'text');
    if (el.disabled) extra += ' disabled';
    if (el.checked) extra += ' checked';
    if (el.tagName === 'A') extra += ' href=' + (el.getAttribute('href') || '').slice(0, 60);
    if (
      (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') &&
      el.type !== 'password' &&
      !buttonInputValue &&
      el.value
    ) {
      extra += ' value="' + el.value.slice(0, 30) + '"';
    }
    if (el.tagName === 'SELECT') {
      const opts = Array.from(el.options || [])
        .slice(0, 12)
        .map((o) => {
          const txt = (o.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30);
          const val = (o.value || '').slice(0, 30);
          const mark = o.selected ? '*' : '';
          return val && val !== txt ? `${mark}${txt}(${val})` : `${mark}${txt || val}`;
        });
      if (opts.length > 0) {
        const more = el.options.length > 12 ? ', ...' : '';
        extra += ' options=[' + opts.join(', ') + more + ']';
      }
    }
    out.push(ref + ' ' + role + ' "' + label + '"' + extra);
  }

  // Extract visible text currently intersecting the viewport so scrolling reveals new content.
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG']);
  const chunks = [];
  let textLen = 0;
  if (document.body) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let node;
    while ((node = walker.nextNode()) && textLen < MAX_TEXT_SNIPPET) {
      const raw = (node.nodeValue || '').replace(/\s+/g, ' ').trim();
      if (!raw) continue;
      const parent = node.parentElement;
      if (!parent || SKIP_TAGS.has(parent.tagName)) continue;
      const cs = getComputedStyle(parent);
      const fontSize = parseFloat(cs.fontSize) || 0;
      if (
        cs.display === 'none' ||
        cs.visibility === 'hidden' ||
        cs.opacity === '0' ||
        fontSize < 2
      ) {
        continue;
      }
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) continue;
      chunks.push(raw);
      textLen += raw.length + 1;
    }
  }

  let textSnippet = chunks.join(' ').slice(0, MAX_TEXT_SNIPPET);
  if (!textSnippet) {
    textSnippet = (document.body?.innerText || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_TEXT_SNIPPET);
  }

  const maxScroll = Math.max(0, Math.round(document.documentElement.scrollHeight - vh));
  return {
    url: location.href,
    title: document.title,
    count: n,
    scroll: Math.round(window.scrollY) + '/' + maxScroll,
    elements: out.join('\n'),
    textSnippet,
  };
}

// One cloud browser per run. Created lazily on the first browser tool, closed by close().
export function createBrowserSession({ signal } = {}) {
  const mock = process.env.MOCK_LLM === 'true' || !process.env.SOLARI_API_KEY;
  let browser = null;
  let page = null;
  const pages = [];
  const handledPopups = new WeakSet();
  let pendingPopup = null;
  let starting = null;
  let closed = false;

  if (mock && process.env.MOCK_LLM !== 'true') {
    console.warn('[solari] SOLARI_API_KEY not set: using the MOCK browser (no real browsing).');
  }

  function isStopped() {
    return closed || Boolean(signal?.aborted);
  }

  async function settle(p) {
    await p.waitForLoadState('domcontentloaded', { timeout: 5000 }).catch(() => {});
  }

  function attachPage(p) {
    if (!pages.includes(p)) pages.push(p);
    p.on('popup', (popup) => {
      if (handledPopups.has(popup)) return;
      handledPopups.add(popup);
      const task = (async () => {
        if (isStopped()) {
          await popup.close().catch(() => {});
          return { closed: true };
        }
        await settle(popup);
        const popupUrl = popup.url();
        if (popupUrl !== 'about:blank') {
          const check = validatePublicUrl(popupUrl);
          if (!check.ok) {
            await popup.close().catch(() => {});
            return { blockedUrl: popupUrl, error: check.error };
          }
        }
        attachPage(popup);
        page = popup;
        return { popup };
      })();
      pendingPopup = task;
      task.finally(() => {
        if (pendingPopup === task) pendingPopup = null;
      });
    });
    p.on('close', () => {
      const idx = pages.indexOf(p);
      if (idx !== -1) pages.splice(idx, 1);
      if (page === p) {
        page = pages[pages.length - 1] || null;
      }
    });
  }

  // Runs an interactive action while catching target="_blank" / window.open popups cleanly.
  async function runWithPopupTracking(p, action) {
    let sawPopup = false;
    let wakePopup = null;
    const popupWait = new Promise((resolve) => {
      wakePopup = resolve;
    });
    const onPopup = () => {
      sawPopup = true;
      wakePopup?.();
    };

    p.on('popup', onPopup);
    try {
      await action();
      if (!sawPopup && !pendingPopup) {
        await Promise.race([popupWait, new Promise((r) => setTimeout(r, POPUP_GRACE_MS))]);
      }
    } finally {
      p.off('popup', onPopup);
    }

    if (pendingPopup) {
      const popRes = await pendingPopup;
      if (popRes?.blockedUrl) {
        throw new Error(`Blocked popup (${popRes.blockedUrl}): ${popRes.error}`);
      }
      if (popRes?.popup) {
        return popRes.popup;
      }
    }

    const active = page || p;
    await settle(active);
    await guardUrl(active);
    return active;
  }

  async function ensurePage() {
    if (isStopped()) throw new Error('Browser session is closed');
    if (page) return page;
    if (!starting) {
      starting = (async () => {
        try {
          const { Solari } = await import('@solarisdk/browser');
          const solari = new Solari({ apiKey: process.env.SOLARI_API_KEY });
          const launched = await solari.launch();
          if (isStopped()) {
            await launched.close().catch(() => {});
            throw new Error('Browser session was closed while starting');
          }
          browser = launched;
          const firstPage = await launched.newPage();
          if (isStopped()) {
            browser = null;
            await launched.close().catch(() => {});
            throw new Error('Browser session was closed while starting');
          }
          attachPage(firstPage);
          page = firstPage;
          return page;
        } catch (err) {
          starting = null;
          throw err;
        }
      })();
    }
    return starting;
  }

  // Enforce SSRF, scheme, and domain allowlist after every navigation, redirect, or click.
  async function guardUrl(p) {
    const url = p.url();
    if (url === 'about:blank') return;
    const check = validatePublicUrl(url);
    if (check.ok) return;
    await p.goto('about:blank').catch(() => {});
    throw new Error(`Blocked page (${url}): ${check.error} Returned to a blank page.`);
  }

  async function takeShot(p) {
    if (isStopped()) return null;
    try {
      const buf = await p.screenshot({ type: 'jpeg', quality: 55 });
      return `data:image/jpeg;base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  }

  return {
    async snapshot() {
      if (isStopped()) return { error: 'Browser session is closed' };
      if (mock) {
        return {
          ok: true,
          url: 'mock://page',
          title: 'Mock page (no SOLARI_API_KEY)',
          count: 2,
          scroll: '0/0',
          elements: 'r1 link "Plans" href=/plans\nr2 button "Pay 999"',
          textSnippet: 'Broadband plans available: Fiber 100 (₹699/mo), Fiber 300 (₹999/mo).',
          screenshot: null,
        };
      }
      const p = await ensurePage();
      await guardUrl(p);
      const v = await p.evaluate(pageSnapshot);
      return { ok: true, ...v, screenshot: await takeShot(p) };
    },

    // Live DOM label read right before clicking, preventing stale-ref approval bypasses.
    async inspectRef(ref) {
      if (typeof ref !== 'string' || !REF_RE.test(ref)) return null;
      if (mock || isStopped()) return null;
      const p = await ensurePage();
      const loc = p.locator(`[data-agent-ref="${ref}"]`);
      if ((await loc.count()) === 0) return null;
      try {
        return await loc.first().evaluate(
          (el) => {
            const role = el.getAttribute('role') || el.tagName.toLowerCase();
            const type = el.getAttribute('type') || '';
            const safeVal = type.toLowerCase() === 'password' ? '' : el.value || '';
            const label = (
              el.getAttribute('aria-label') ||
              (el.innerText || '').trim() ||
              safeVal ||
              el.getAttribute('placeholder') ||
              el.getAttribute('name') ||
              el.getAttribute('title') ||
              ''
            )
              .replace(/\s+/g, ' ')
              .slice(0, 100);
            const form = el.closest ? el.closest('form') : null;
            let formHint = '';
            if (form && (type === 'submit' || (el.tagName === 'BUTTON' && (!type || type === 'submit')))) {
              const action = form.getAttribute('action') || '';
              if (action) formHint = ' form_action=' + action.slice(0, 60);
            }
            return `${role} "${label}"${type ? ' type=' + type : ''}${formHint}`.trim();
          },
          undefined,
          { timeout: 2000 }
        );
      } catch {
        return null;
      }
    },

    // Live inspection of focused element + enclosing form submit button before Enter keypresses.
    async inspectActiveElement() {
      if (mock || isStopped()) return null;
      const p = await ensurePage();
      try {
        return await p.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body || el === document.documentElement) return null;
          const tag = el.tagName.toLowerCase();
          const role = el.getAttribute('role') || tag;
          const label = (
            el.getAttribute('aria-label') ||
            (el.innerText || '').trim() ||
            el.getAttribute('placeholder') ||
            el.getAttribute('name') ||
            el.getAttribute('title') ||
            ''
          )
            .replace(/\s+/g, ' ')
            .slice(0, 80);
          const form = el.closest ? el.closest('form') : null;
          let submitLabel = '';
          if (form) {
            const btn = form.querySelector(
              'button[type="submit"], button:not([type]), input[type="submit"]'
            );
            if (btn) {
              submitLabel = (
                btn.getAttribute('aria-label') ||
                (btn.innerText || '').trim() ||
                btn.value ||
                ''
              )
                .replace(/\s+/g, ' ')
                .slice(0, 80);
            }
          }
          return {
            tag,
            role,
            label,
            inForm: Boolean(form),
            submitLabel,
            summary: [role, label ? `"${label}"` : '', submitLabel ? `form_submit="${submitLabel}"` : '']
              .filter(Boolean)
              .join(' '),
          };
        });
      } catch {
        return null;
      }
    },

    async click(ref) {
      if (typeof ref !== 'string' || !REF_RE.test(ref)) return { error: 'Invalid ref. Take a new snapshot.' };
      if (isStopped()) return { error: 'Browser session is closed' };
      if (mock) return { ok: true, clicked: ref, url: 'mock://page', screenshot: null };
      const p = await ensurePage();
      const loc = p.locator(`[data-agent-ref="${ref}"]`);
      if ((await loc.count()) === 0) return { error: 'Ref not found. Take a new snapshot.' };
      const active = await runWithPopupTracking(p, () => loc.first().click({ timeout: ACTION_TIMEOUT }));
      return { ok: true, clicked: ref, url: active.url(), screenshot: await takeShot(active) };
    },

    async type(ref, text) {
      if (typeof ref !== 'string' || !REF_RE.test(ref)) return { error: 'Invalid ref. Take a new snapshot.' };
      if (typeof text !== 'string' || text.length > MAX_TEXT) return { error: 'Invalid text.' };
      if (isStopped()) return { error: 'Browser session is closed' };
      if (mock) return { ok: true, typed: ref, url: 'mock://page', screenshot: null };
      const p = await ensurePage();
      const loc = p.locator(`[data-agent-ref="${ref}"]`);
      if ((await loc.count()) === 0) return { error: 'Ref not found. Take a new snapshot.' };
      await loc.first().fill(text, { timeout: ACTION_TIMEOUT });
      return { ok: true, typed: ref, url: p.url(), screenshot: await takeShot(p) };
    },

    async pressKey(key) {
      if (typeof key !== 'string' || !key.trim() || key.length > 32) return { error: 'Invalid key.' };
      if (isStopped()) return { error: 'Browser session is closed' };
      if (mock) return { ok: true, pressed: key, url: 'mock://page', screenshot: null };
      const p = await ensurePage();
      const active = await runWithPopupTracking(p, () => p.keyboard.press(key.trim()));
      return { ok: true, pressed: key.trim(), url: active.url(), screenshot: await takeShot(active) };
    },

    async selectOption(ref, value) {
      if (typeof ref !== 'string' || !REF_RE.test(ref)) return { error: 'Invalid ref. Take a new snapshot.' };
      if (typeof value !== 'string' || value.length > 200) return { error: 'Invalid option value.' };
      if (isStopped()) return { error: 'Browser session is closed' };
      if (mock) return { ok: true, selected: ref, value, url: 'mock://page', screenshot: null };
      const p = await ensurePage();
      const loc = p.locator(`[data-agent-ref="${ref}"]`);
      if ((await loc.count()) === 0) return { error: 'Ref not found. Take a new snapshot.' };
      await loc.first().selectOption(value, { timeout: ACTION_TIMEOUT });
      await settle(p);
      await guardUrl(p);
      return { ok: true, selected: ref, value, url: p.url(), screenshot: await takeShot(p) };
    },

    async navigate(url) {
      const check = validatePublicUrl(url);
      if (!check.ok) return { error: check.error };
      if (isStopped()) return { error: 'Browser session is closed' };
      if (mock) return { ok: true, url: check.url.href, title: 'Mock page', screenshot: null };
      const p = await ensurePage();
      await p.goto(check.url.href, { waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT });
      await guardUrl(p);
      return { ok: true, url: p.url(), title: await p.title(), screenshot: await takeShot(p) };
    },

    async scroll(dy) {
      const n = Math.max(-MAX_SCROLL, Math.min(MAX_SCROLL, Math.round(Number(dy) || 0)));
      if (isStopped()) return { error: 'Browser session is closed' };
      if (mock) return { ok: true, scrolled: n, url: 'mock://page', screenshot: null };
      const p = await ensurePage();
      await p.evaluate((d) => window.scrollBy(0, d), n);
      return { ok: true, scrolled: n, url: p.url(), screenshot: await takeShot(p) };
    },

    // Idempotent. Used by the kill switch and at the end of every run.
    async close() {
      closed = true;
      pendingPopup = null;
      const b = browser;
      browser = null;
      page = null;
      pages.length = 0;
      if (b) await b.close().catch(() => {});
    },
  };
}