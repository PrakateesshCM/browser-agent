import 'dotenv/config';
import { allowedHosts, hostAllowed, validatePublicUrl } from './solari.js';

const BASE = (process.env.KEENABLE_API_URL || 'https://api.keenable.ai').replace(/\/+$/, '');
const TIMEOUT_MS = 20000;
const APP_TITLE = 'sentinel-browser';

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function buildSignal(signal) {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

// With KEENABLE_API_KEY: keyed endpoints. Without: free keyless /public endpoints (rate limited per IP).
async function call(path, body, signal) {
  if (signal?.aborted) throw new Error('Request aborted by kill switch');

  const key = process.env.KEENABLE_API_KEY;
  const url = BASE + (key ? path : path + '/public');
  const headers = {
    'Content-Type': 'application/json',
    'X-Keenable-Title': APP_TITLE,
  };
  if (key) headers['X-API-Key'] = key;

  for (const attempt of [0, 1]) {
    if (signal?.aborted) throw new Error('Request aborted by kill switch');

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: buildSignal(signal),
    });

    const raw = await res.text();
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch {}

    // Retry transient 429 once (skip hourly keyless quota limits that won't clear in seconds).
    if (res.status === 429 && attempt === 0 && data?.code !== 'public_rate_limit_hourly') {
      const wait = Math.min(
        Number(data?.retry_after_seconds || res.headers.get('retry-after')) || 2,
        10
      );
      await sleep(wait * 1000, signal);
      continue;
    }

    if (!res.ok) {
      const code = data && data.code ? ` ${data.code}` : '';
      const msg = (data && (data.message || data.error)) || raw.slice(0, 200);
      const err = new Error(`Keenable ${res.status}${code}: ${msg}`);
      // 402 (no credits) and 401 (bad key): retrying will not help. Stop and ask a human.
      err.fatal = res.status === 402 || res.status === 401;
      throw err;
    }

    return data;
  }

  throw new Error('Keenable rate limited. Try again later.');
}

const clamp = (s, n) => (typeof s === 'string' && s.length > n ? s.slice(0, n) + '…' : s || '');

export function createKeenable({ signal } = {}) {
  const isMock = () => process.env.MOCK_LLM === 'true';

  return {
    async search(query, { site, maxResults } = {}) {
      if (signal?.aborted) return { error: 'Aborted by kill switch.' };
      if (typeof query !== 'string' || !query.trim()) return { error: 'query is required' };

      const allowlist = allowedHosts();
      const body = { query: query.trim().slice(0, 400) };

      if (typeof site === 'string' && site.trim()) {
        const cleanSite = site.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
        if (allowlist.length > 0 && !hostAllowed(`https://${cleanSite}`)) {
          return { error: `Search site not allowed. Allowed: ${allowlist.join(', ')}` };
        }
        body.site = site.trim();
      } else if (allowlist.length === 1) {
        body.site = allowlist[0];
      }

      body.max_results = Math.max(1, Math.min(10, Math.round(Number(maxResults) || 5)));

      if (isMock()) {
        return {
          ok: true,
          text: '1. Mock Broadband Plans\n   https://example.com/plans\n   Fiber 100 (₹699/mo), Fiber 300 (₹999/mo).',
        };
      }

      const data = await call('/v1/search', body, signal);
      let results = Array.isArray(data && data.results) ? data.results : [];

      // Filter search results to ALLOWED_DOMAINS when configured.
      if (allowlist.length > 0) {
        results = results.filter((r) => r?.url && hostAllowed(r.url));
      }

      if (results.length === 0) return { ok: true, text: 'No results.' };

      const text = results
        .map(
          (r, i) =>
            `${i + 1}. ${clamp(r.title, 120)}\n   ${r.url}\n   ${clamp(r.snippet || r.description, 220)}`
        )
        .join('\n');
      return { ok: true, text };
    },

    async readPage(url, prompt) {
      if (signal?.aborted) return { error: 'Aborted by kill switch.' };

      const check = validatePublicUrl(url);
      if (!check.ok) return { error: check.error };

      if (isMock()) {
        return {
          ok: true,
          text: `Title: Mock Page\nURL: ${check.url.href}\n\nFiber 100: ₹699/mo. Fiber 300: ₹999/mo.`,
        };
      }

      const content = { max_chars: 5000 };
      if (typeof prompt === 'string' && prompt.trim()) content.prompt = prompt.trim().slice(0, 2000);

      const data = await call('/v1/fetch', { urls: [check.url.href], content }, signal);
      const page = data && Array.isArray(data.results) ? data.results[0] : null;
      if (!page) return { error: 'Keenable returned no result.' };
      if (page.error) {
        return { error: `Could not read page: ${page.error.code || page.error.message || 'unknown error'}` };
      }

      // Guard against redirects to disallowed or private hosts.
      if (page.url) {
        const finalCheck = validatePublicUrl(page.url);
        if (!finalCheck.ok) {
          return { error: `Blocked redirected page (${page.url}): ${finalCheck.error}` };
        }
      }

      const text = `Title: ${clamp(page.title, 150)}\nURL: ${page.url || check.url.href}\n\n${page.content || ''}`;
      return { ok: true, text };
    },
  };
}
