import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserSession } from '../src/agent/solari.js';

test('bad-ref rejects invalid refs and malformed inputs safely', async () => {
  const prevKey = process.env.SOLARI_API_KEY;
  delete process.env.SOLARI_API_KEY;

  try {
    const browser = createBrowserSession();

    for (const badRef of ['invalid', '', 'r', 'r1a', '123', null, undefined]) {
      const clickRes = await browser.click(badRef);
      assert.match(clickRes.error || '', /Invalid ref/i, `Expected click(${String(badRef)}) to fail`);

      const typeRes = await browser.type(badRef, 'hello');
      assert.match(typeRes.error || '', /Invalid ref/i, `Expected type(${String(badRef)}) to fail`);

      const selectRes = await browser.selectOption(badRef, 'opt1');
      assert.match(selectRes.error || '', /Invalid ref/i, `Expected selectOption(${String(badRef)}) to fail`);
    }

    const longTextRes = await browser.type('r1', 'a'.repeat(2001));
    assert.match(longTextRes.error || '', /Invalid text/i);

    const longOptRes = await browser.selectOption('r1', 'a'.repeat(201));
    assert.match(longOptRes.error || '', /Invalid option value/i);

    const badKeyRes = await browser.pressKey('   ');
    assert.match(badKeyRes.error || '', /Invalid key/i);

    await browser.close();
  } finally {
    if (prevKey !== undefined) process.env.SOLARI_API_KEY = prevKey;
  }
});
