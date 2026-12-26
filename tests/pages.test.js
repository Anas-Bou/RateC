import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../server.js';
import { onRequest } from '../functions/api/[[path]].js';

test('Pages forwards same-origin votes, session cookies and searches to the fixed API', async t => {
  const app = createApp().listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  const local = 'http://127.0.0.1:' + app.address().port;
  const original = globalThis.fetch;
  const origin = 'https://ratec.pages.dev';
  const proxy = t.mock.method(globalThis, 'fetch', (target, options) => {
    const url = new URL(target);
    assert.equal(url.origin, 'https://ratec-i7uw.onrender.com');
    if (options.method !== 'GET') {
      assert.equal(options.headers.get('origin'), url.origin);
      options.headers.set('origin', local);
    }
    assert.doesNotMatch(options.headers.get('cookie') || '', /other=/);
    return original(local + url.pathname + url.search, { ...options, duplex: 'half' });
  });
  let cookie = 'other=private';
  function call(path, method = 'GET', body, from = origin) {
    return onRequest({ request: new Request(origin + '/api/' + path, {
      method, body: JSON.stringify(body),
      headers: { origin: from, cookie, 'X-RateC': '1', 'Content-Type': 'application/json' },
    }) });
  }
  assert.equal((await call('ratings/JP', 'DELETE', undefined, 'https://other.example')).status, 403);
  assert.equal(proxy.mock.callCount(), 0);
  const check = await call('verify/JP', 'POST', { source: 'photo', latitude: 35.012, longitude: 135.768 });
  assert.equal(check.status, 200);
  cookie += '; ' + check.headers.get('set-cookie').split(';')[0];
  const saved = await call('ratings/JP', 'PUT', { role: 'visitor', score: 4 });
  assert.equal((await saved.json()).countries.find(c => c.code === 'JP').mine.score, 4);
  assert.equal((await (await call('cities/JP?q=Kyoto')).json()).items[0].name, 'Kyoto');
  assert.equal((await call('ratings/JP', 'DELETE')).status, 200);
});
