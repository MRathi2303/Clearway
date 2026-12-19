import test from 'node:test';
import assert from 'node:assert/strict';
import { handler } from '../src/handlers/autosuggest.mjs';

test('autosuggest config returns the current Mappls browser key without caching it', async () => {
  const previousKey = process.env.MAPPLS_STATIC_KEY;
  process.env.MAPPLS_STATIC_KEY = 'test-browser-key';

  try {
    const response = await handler({
      queryStringParameters: { config: 'mappls-browser-key' },
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body), { browserKey: 'test-browser-key' });
    assert.equal(response.headers['cache-control'], 'no-store');
  } finally {
    if (previousKey === undefined) delete process.env.MAPPLS_STATIC_KEY;
    else process.env.MAPPLS_STATIC_KEY = previousKey;
  }
});
