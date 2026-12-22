const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const path = require('path');

async function post(port, urlPath, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method: 'POST', headers: { 'Content-Type': 'application/json' } }, res => {
      let buf = ''; res.on('data', d => buf += d); res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: buf }); }
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

test('AI route degrades to demo drafts on upstream failure', async (t) => {
  const port = await require('./scripts/test-helpers.cjs').freePort();
  const proc = require('node:child_process').spawn('node', ['server.js'], {
    env: Object.assign({}, process.env, {
      PORT: String(port),
      OPENAI_BASE_URL: 'http://127.0.0.1:1',
      OPENAI_API_KEY: 'fake'
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });

  t.after(() => proc.kill());
  // Wait until /api/health responds
  for (let i = 0; i < 50; i++) {
    try {
      const r = await new Promise((res, rej) => {
        const req = http.request({ host: '127.0.0.1', port, path: '/api/health', method: 'GET', timeout: 500 }, r => { r.resume(); r.on('end', () => res(r.statusCode === 200)); });
        req.on('error', rej); req.on('timeout', () => { req.destroy(); rej(); });
        req.end();
      }).catch(() => false);
      if (r) break;
    } catch {}
    await new Promise(r => setTimeout(r, 100));
  }

  await post(port, '/api/wizard/reset');
  await post(port, '/api/wizard/idea', { name: 'T', idea: 'I' });

  const r = await post(port, '/api/wizard/generate', { step: 'world' });
  assert.equal(r.status, 200);
  const drafts = (r.body && r.body.drafts) || r.body;
  assert.ok(Array.isArray(drafts), 'expected drafts array');
  assert.ok(drafts.length >= 2, 'expected at least 2 fallback drafts');
  assert.equal((r.body && r.body._degraded) === true, true, 'expected _degraded=true');

  try { proc.kill(); } catch {}
  await new Promise(r => setTimeout(r, 200));
});
