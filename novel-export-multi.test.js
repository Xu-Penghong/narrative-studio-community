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

test('novel export includes all chapters in order', async (t) => {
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
  await request(port, 'POST', '/api/wizard/idea', { name: '雾港', idea: '失忆者寻回过去' });
  await request(port, 'POST', '/api/wizard/accept', { step: 'world', draft: { era: '2087', geography: '港口', rules: '记忆', conflict: '垄断', tone: '潮湿' } });

  // Add 3 chapters
  for (let i = 1; i <= 3; i++) {
    await request(port, 'POST', '/api/wizard/accept', {
      step: 'chapter',
      draft: { title: '第' + i + '章', content: '这是第' + i + '章的内容。' + ('雾啊雾。').repeat(8), scenes: '港口旧城' }
    });
  }

  // Get the markdown export
  const md = await new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/export/markdown', method: 'GET' }, res => {
      let buf = ''; res.on('data', d => buf += d); res.on('end', () => resolve(buf));
    });
    req.end();
  });

  assert.ok(md.includes('## 章节'), 'should have chapters section');
  assert.ok(md.includes('第1章') && md.includes('第2章') && md.includes('第3章'), 'should contain all 3 chapter titles');
  // Verify chapters appear in order
  const idx1 = md.indexOf('第1章');
  const idx2 = md.indexOf('第2章');
  const idx3 = md.indexOf('第3章');
  assert.ok(idx1 < idx2 && idx2 < idx3, 'chapters should appear in creation order');

  try { proc.kill(); } catch {}
  await new Promise(r => setTimeout(r, 200));
});
