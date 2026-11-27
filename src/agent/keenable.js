import 'dotenv/config';

const BASE = process.env.KEENABLE_API_URL || 'https://api.keenable.ai';
const TIMEOUT_MS = 20000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// With KEENABLE_API_KEY: keyed endpoints. Without: free keyless /public endpoints (rate limited per IP).
async function call(path, body) {
  const key = process.env.KEENABLE_API_KEY;
  const url = BASE + (key ? path : path + '/public');
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers['X-API-Key'] = key;
  else headers['X-Keenable-Title'] = 'your-agent';

  for (const attempt of [0, 1]) {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    // 429: wait for Retry-After (max 10 s), then retry once.
    if (res.status === 429 && attempt === 0) {
      const wait = Math.min(Number(res.headers.get('retry-after')) || 2, 10);
      await sleep(wait * 1000);
      continue;
    }

    const raw = await res.text();
    let data = null;
    try { data = JSON.parse(raw); } catch {}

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

export function createKeenable() {
  return {
    async search(query, { site, maxResults } = {}) {
      if (typeof query !== 'string' || !query.trim()) return { error: 'query is required' };
      const body = { query: query.trim().slice(0, 400) };
      if (typeof site === 'string' && site.trim()) body.site = site.trim();
      body.max_results = Math.max(1, Math.min(10, Math.round(Number(maxResults) || 5)));

      const data = await call('/v1/search', body);
      const results = Array.isArray(data && data.results) ? data.results : [];
      if (results.length === 0) return { ok: true, text: 'No results.' };

      const text = results
        .map((r, i) => `${i + 1}. ${clamp(r.title, 120)}\n   ${r.url}\n   ${clamp(r.snippet || r.description, 220)}`)
        .join('\n');
      return { ok: true, text };
    },

    async readPage(url, prompt) {
      let u;
      try {
        u = new URL(String(url));
      } catch {
        return { error: 'Invalid URL.' };
      }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: 'Only http(s) URLs are allowed.' };

      const content = { max_chars: 5000 };
      if (typeof prompt === 'string' && prompt.trim()) content.prompt = prompt.trim().slice(0, 2000);

      const data = await call('/v1/fetch', { urls: [u.href], content });
      const page = data && Array.isArray(data.results) ? data.results[0] : null;
      if (!page) return { error: 'Keenable returned no result.' };
      if (page.error) return { error: `Could not read page: ${page.error.code || page.error.message || 'unknown error'}` };

      const text = `Title: ${clamp(page.title, 150)}\nURL: ${page.url}\n\n${page.content || ''}`;
      return { ok: true, text };
    },
  };
}