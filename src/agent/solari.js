import 'dotenv/config';

const REF_RE = /^r\d+$/;
const ACTION_TIMEOUT = 8000;
const NAV_TIMEOUT = 20000;
const MAX_TEXT = 2000;
const MAX_SCROLL = 5000;

// Optional guardrail: ALLOWED_DOMAINS=example.com,shop.example.org
// When set, the agent can only be on those hosts (and their subdomains).
function allowedHosts() {
  return (process.env.ALLOWED_DOMAINS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function hostAllowed(url) {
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

const PRIVATE_HOST_RE = /^(localhost|127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\])/i;

// Runs inside the page. Serialized by Playwright, so it must be self-contained.
// Lists interactive elements in the viewport plus a compressed visible-text excerpt.
function pageSnapshot() {
  const MAX = 60;
  document.querySelectorAll('[data-agent-ref]').forEach((e) => e.removeAttribute('data-agent-ref'));
  const sel =
    'a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],[contenteditable=""],[contenteditable=true]';
  const vh = window.innerHeight || document.documentElement.clientHeight;
  const out = [];
  let n = 0;
  for (const el of document.querySelectorAll(sel)) {
    if (n >= MAX) break;
    if (el.type === 'hidden') continue;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width < 2 || r.height < 2 || cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (r.bottom < 0 || r.top > vh) continue;
    n++;
    const ref = 'r' + n;
    el.setAttribute('data-agent-ref', ref);
    const role = el.getAttribute('role') || el.tagName.toLowerCase();
    const label = (
      el.getAttribute('aria-label') ||
      (el.innerText || '').trim() ||
      el.getAttribute('placeholder') ||
      el.getAttribute('name') ||
      el.getAttribute('title') ||
      ''
    ).replace(/\s+/g, ' ').slice(0, 60);
    let extra = '';
    if (el.tagName === 'INPUT') extra += ' type=' + (el.type || 'text');
    if (el.disabled) extra += ' disabled';
    if (el.checked) extra += ' checked';
    if (el.tagName === 'A') extra += ' href=' + (el.getAttribute('href') || '').slice(0, 60);
    if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.type !== 'password' && el.value) {
      extra += ' value="' + el.value.slice(0, 30) + '"';
    }
    out.push(ref + ' ' + role + ' "' + label + '"' + extra);
  }
  const maxScroll = Math.max(0, Math.round(document.documentElement.scrollHeight - vh));
  const textSnippet = (document.body?.innerText || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1500);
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
export function createBrowserSession() {
  const mock = !process.env.SOLARI_API_KEY;
  let browser = null;
  let page = null;
  let starting = null;
  let closed = false;

  if (mock) console.warn('[solari] SOLARI_API_KEY not set: using the MOCK browser (no real browsing).');

  async function ensurePage() {
    if (closed) throw new Error('Browser session is closed');
    if (page) return page;
    if (!starting) {
      starting = (async () => {
        const { Solari } = await import('@solarisdk/browser');
        const solari = new Solari({ apiKey: process.env.SOLARI_API_KEY });
        browser = await solari.launch();
        if (closed) {
          await browser.close().catch(() => {});
          throw new Error('Browser session was closed while starting');
        }
        page = await browser.newPage();
        return page;
      })();
    }
    return starting;
  }

  // If a click or redirect left the allowed domains, go blank and report it.
  async function guardUrl(p) {
    const url = p.url();
    if (hostAllowed(url)) return;
    await p.goto('about:blank').catch(() => {});
    let host = url;
    try { host = new URL(url).hostname; } catch {}
    throw new Error(`Page left the allowed domains (${host}). Returned to a blank page.`);
  }

  async function settle(p) {
    await p.waitForLoadState('domcontentloaded', { timeout: 5000 }).catch(() => {});
  }

  async function takeShot(p) {
    try {
      const buf = await p.screenshot({ type: 'jpeg', quality: 55 });
      return `data:image/jpeg;base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  }

  return {
    async snapshot() {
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

    async click(ref) {
      if (typeof ref !== 'string' || !REF_RE.test(ref)) return { error: 'Invalid ref. Take a new snapshot.' };
      if (mock) return { ok: true, clicked: ref, url: 'mock://page', screenshot: null };
      const p = await ensurePage();
      const loc = p.locator(`[data-agent-ref="${ref}"]`);
      if ((await loc.count()) === 0) return { error: 'Ref not found. Take a new snapshot.' };
      await loc.first().click({ timeout: ACTION_TIMEOUT });
      await settle(p);
      await guardUrl(p);
      return { ok: true, clicked: ref, url: p.url(), screenshot: await takeShot(p) };
    },

    async type(ref, text) {
      if (typeof ref !== 'string' || !REF_RE.test(ref)) return { error: 'Invalid ref. Take a new snapshot.' };
      if (typeof text !== 'string' || text.length > MAX_TEXT) return { error: 'Invalid text.' };
      if (mock) return { ok: true, typed: ref, url: 'mock://page', screenshot: null };
      const p = await ensurePage();
      const loc = p.locator(`[data-agent-ref="${ref}"]`);
      if ((await loc.count()) === 0) return { error: 'Ref not found. Take a new snapshot.' };
      await loc.first().fill(text, { timeout: ACTION_TIMEOUT });
      return { ok: true, typed: ref, url: p.url(), screenshot: await takeShot(p) };
    },

    async pressKey(key) {
      if (typeof key !== 'string' || !key.trim() || key.length > 32) return { error: 'Invalid key.' };
      if (mock) return { ok: true, pressed: key, url: 'mock://page', screenshot: null };
      const p = await ensurePage();
      await p.keyboard.press(key.trim());
      await settle(p);
      await guardUrl(p);
      return { ok: true, pressed: key.trim(), url: p.url(), screenshot: await takeShot(p) };
    },

    async selectOption(ref, value) {
      if (typeof ref !== 'string' || !REF_RE.test(ref)) return { error: 'Invalid ref. Take a new snapshot.' };
      if (typeof value !== 'string' || value.length > 200) return { error: 'Invalid option value.' };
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
      let u;
      try {
        u = new URL(String(url));
      } catch {
        return { error: 'Invalid URL.' };
      }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: 'Only http(s) URLs are allowed.' };
      if (PRIVATE_HOST_RE.test(u.hostname)) return { error: 'Private or local addresses are not allowed.' };
      if (!hostAllowed(u.href)) return { error: `Domain not allowed. Allowed: ${allowedHosts().join(', ')}` };
      if (mock) return { ok: true, url: u.href, title: 'Mock page', screenshot: null };
      const p = await ensurePage();
      await p.goto(u.href, { waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT });
      await guardUrl(p);
      return { ok: true, url: p.url(), title: await p.title(), screenshot: await takeShot(p) };
    },

    async scroll(dy) {
      const n = Math.max(-MAX_SCROLL, Math.min(MAX_SCROLL, Math.round(Number(dy) || 0)));
      if (mock) return { ok: true, scrolled: n, url: 'mock://page', screenshot: null };
      const p = await ensurePage();
      await p.evaluate((d) => window.scrollBy(0, d), n);
      return { ok: true, scrolled: n, url: p.url(), screenshot: await takeShot(p) };
    },

    // Idempotent. Used by the kill switch and at the end of every run.
    async close() {
      closed = true;
      const b = browser;
      browser = null;
      page = null;
      if (b) await b.close().catch(() => {});
    },
  };
}
