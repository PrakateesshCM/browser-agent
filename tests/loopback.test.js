import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createBrowserSession } from '../src/agent/solari.js';

test('loopback blocks private and non-http(s) navigation URLs', async () => {
  const prevKey = process.env.SOLARI_API_KEY;
  delete process.env.SOLARI_API_KEY;

  try {
    const browser = createBrowserSession();

    const blockedPrivate = [
      'http://127.0.0.1:8765',
      'http://localhost:3000',
      'http://10.0.0.1/admin',
      'http://192.168.1.1/',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]:8080',
    ];

    for (const url of blockedPrivate) {
      const res = await browser.navigate(url);
      assert.match(res.error || '', /Private or local addresses are not allowed/i, `Expected ${url} to be blocked`);
    }

    const fileRes = await browser.navigate('file:///etc/passwd');
    assert.match(fileRes.error || '', /Only http\(s\) URLs are allowed/i);

    await browser.close();
  } finally {
    if (prevKey !== undefined) process.env.SOLARI_API_KEY = prevKey;
  }
});

test('server refuses to bind to non-loopback host', () => {
  const result = spawnSync(process.execPath, ['src/agent/server.js'], {
    env: { ...process.env, HOST: '0.0.0.0', PORT: '18765' },
    encoding: 'utf8',
    timeout: 5000,
  });

  assert.notEqual(result.status, 0, 'Server must exit non-zero for non-loopback HOST');
  assert.match(result.stderr || '', /Refusing to bind to non-loopback host/i);
});
