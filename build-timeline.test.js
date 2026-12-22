const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

async function request(port, method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method, headers: { 'Content-Type': 'application/json' } }, res => {
      let buf = ''; res.on('data', d => buf += d); res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: buf }); }
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

test('build-timeline appends visual+audio clips in order', async (t) => {
  const port = await require('./scripts/test-helpers.cjs').freePort();
  const proc = require('node:child_process').spawn('node', ['server.js'], {
    env: Object.assign({}, process.env, { PORT: String(port) }),
    stdio: ['ignore', 'pipe', 'pipe']
  });

  t.after(() => proc.kill());
  for (let i = 0; i < 50; i++) {
    const ok = await new Promise(res => {
      const req = http.request({ host: '127.0.0.1', port, path: '/api/health', method: 'GET', timeout: 500 }, r => { r.resume(); r.on('end', () => res(r.statusCode === 200)); });
      req.on('error', () => res(false)); req.on('timeout', () => { req.destroy(); res(false); }); req.end();
    });
    if (ok) break;
    await new Promise(r => setTimeout(r, 100));
  }

  await request(port, 'POST', '/api/wizard/reset');
  await request(port, 'POST', '/api/wizard/idea', { name: 'T', idea: 'I' });

  // Add a visual and an audio asset manually
  const visual = await request(port, 'POST', '/api/wizard/accept', { step: 'visual', draft: { prompt: 'p1' } });
  const audio = await request(port, 'POST', '/api/wizard/accept', { step: 'audio', draft: { text: 'hello', duration: '5' } });
  assert.ok(visual.body.id);
  assert.ok(audio.body.id);

  const build = await request(port, 'POST', '/api/wizard/build-timeline', {clear: true});
  assert.equal(build.status, 200);
  assert.equal(build.body.added, 2);

  const tl = await request(port, 'GET', '/api/timeline');
  assert.equal(tl.body.length, 2);
  const tracks = tl.body.map(c => c.track).sort();
  assert.deepEqual(tracks, ['audio', 'video']);
  const video = tl.body.find(c => c.track === 'video');
  assert.equal(video.assetId, visual.body.id);

  const srt = await new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/export/srt', method: 'GET' }, res => {
      let buf = ''; res.on('data', d => buf += d); res.on('end', () => resolve(buf));
    });
    req.end();
  });
  assert.ok(srt.includes('hello'), 'SRT should contain the audio text');

  try { proc.kill(); } catch {}
  await new Promise(r => setTimeout(r, 200));
});
