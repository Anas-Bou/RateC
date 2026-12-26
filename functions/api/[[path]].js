const backend = 'https://ratec-i7uw.onrender.com';

export async function onRequest({ request }) {
  const url = new URL(request.url);
  const { method } = request;
  const fail = (status, error) => Response.json({ error }, {
    status, headers: { 'Cache-Control': 'no-store' },
  });
  if (!url.pathname.startsWith('/api/')) return fail(404, 'Not found.');
  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(method)) return fail(405, 'Unsupported method.');
  const headers = new Headers();
  if (method !== 'GET') {
    // Check the browser origin before forwarding the write to Render.
    if (request.headers.get('Origin') !== url.origin || request.headers.get('X-RateC') !== '1')
      return fail(403, 'Unexpected request origin.');
    headers.set('Origin', backend);
    headers.set('X-RateC', '1');
    headers.set('Content-Type', request.headers.get('Content-Type') || '');
  }
  const cookie = request.headers.get('Cookie')?.match(/(?:^|; *)(ratec=[a-f0-9]{64})(?:;|$)/);
  if (cookie) headers.set('Cookie', cookie[1]);
  try {
    const response = await fetch(backend + url.pathname + url.search, {
      method, headers, body: request.body, redirect: 'manual',
    });
    if (response.headers.get('Content-Type')?.startsWith('application/json')) return response;
  } catch {
    // Render may be waking up. Never automatically repeat a vote.
  }
  return fail(503, 'RateC is starting up. Please try again in a minute.');
}
