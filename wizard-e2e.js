const http = require('http');

function call(method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const opts = { host: '127.0.0.1', port: process.env.PORT || 4273, path, method, headers: {} };
    if (data) { opts.headers['Content-Type'] = 'application/json'; opts.headers['Content-Length'] = Buffer.byteLength(data); }
    const req = http.request(opts, res => {
      let raw = '';
      res.on('data', c => raw += c);
      res.on('end', () => {
        if (res.statusCode >= 400) return reject(new Error(path + ': ' + res.statusCode + ' ' + raw));
        try { resolve(JSON.parse(raw)); } catch { resolve(raw); }
      });
    });
    req.setTimeout(5000, () => req.destroy(new Error(path + ': timeout')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function main() {
  console.log('--- resetting project ---');
  await call('POST', '/api/wizard/reset');

  console.log('--- setting idea ---');
  let state = await call('POST', '/api/wizard/idea', { name: '潮汐之城', idea: '一座会记忆的城市，和一个忘记自己的人。' });
  console.log('  step after idea:', state.currentStep);

  const flow = [
    { step: 'world', label: '世界观' },
    { step: 'character', label: '人物' },
    { step: 'outline', label: '大纲' },
    { step: 'chapter', label: '章节' },
    { step: 'polish', label: '精修' },
    { step: 'screenplay', label: '剧本' },
    { step: 'storyboard', label: '分镜' },
    { step: 'visual', label: '视觉资产' },
    { step: 'audio', label: '配音' }
  ];

  for (const f of flow) {
    console.log('--- ' + f.label + ' ---');
    const drafts = await call('POST', '/api/wizard/generate', { step: f.step });
    if (!Array.isArray(drafts) || drafts.length < 2) throw new Error(f.label + ': expected drafts, got ' + JSON.stringify(drafts));
    console.log('  generated', drafts.length, 'options:', drafts.map(d => d.label).join(' / '));
    const asset = await call('POST', '/api/wizard/accept', { step: f.step, draft: drafts[0].fields });
    console.log('  saved asset', asset.type, asset.id ? '(' + asset.id.slice(0,8) + ')' : '(no id)');
  }

  state = await call('GET', '/api/wizard/state');
  console.log('--- final state ---');
  console.log('  currentStep:', state.currentStep);
  console.log('  assets:', state.assets.length);
  state.assets.forEach(a => console.log('   -', a.type, '·', (a.summary || '').slice(0, 40)));

  const md = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: process.env.PORT || 4273, path: '/api/export/markdown', method: 'GET' }, res => {
      let raw = '';
      res.on('data', c => raw += c);
      res.on('end', () => resolve(raw));
    });
    req.on('error', reject);
    req.end();
  });
  console.log('--- novel export ---');
  console.log('  length:', md.length, 'chars');
  console.log('  contains 潮汐之城:', md.includes('潮汐之城'));
  console.log('  contains 世界观:', md.includes('世界观'));
  console.log('  contains 人物:', md.includes('人物'));
  console.log('  contains 章节:', md.includes('章节'));

  console.log('\nALL 9 ASSET STEPS PASSED');
}

main().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
