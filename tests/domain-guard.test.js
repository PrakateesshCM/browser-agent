import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserSession } from '../src/agent/solari.js';

test('domain-guard enforces ALLOWED_DOMAINS allowlist', async () => {
  const prevKey = process.env.SOLARI_API_KEY;
  const prevDomains = process.env.ALLOWED_DOMAINS;
  delete process.env.SOLARI_API_KEY;
  process.env.ALLOWED_DOMAINS = 'example.com, trusted.org';

  try {
    const browser = createBrowserSession();

    const allowedExact = await browser.navigate('https://example.com/plans');
    assert.equal(allowedExact.ok, true);

    const allowedSub = await browser.navigate('https://shop.trusted.org/checkout');
    assert.equal(allowedSub.ok, true);

    const blockedOther = await browser.navigate('https://evil.com/phish');
    assert.match(blockedOther.error || '', /Domain not allowed/i);

    const blockedLookalike = await browser.navigate('https://notexample.com/');
    assert.match(blockedLookalike.error || '', /Domain not allowed/i);

    await browser.close();
  } finally {
    if (prevKey !== undefined) process.env.SOLARI_API_KEY = prevKey;
    if (prevDomains !== undefined) process.env.ALLOWED_DOMAINS = prevDomains;
    else delete process.env.ALLOWED_DOMAINS;
  }
});
