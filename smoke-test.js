const http = require('http');
const port = Number(process.argv[2] || process.env.PORT || 4173);

function call(method, route, payload) {
  return new Promise((resolve, reject) => {
    const data = payload ? JSON.stringify(payload) : '';
    const options = { host: '127.0.0.1', port, path: route, method, headers: {} };
    if (data) {
      options.headers['Content-Type'] = 'application/json';
      options.headers['Content-Length'] = Buffer.byteLength(data);
    }
    const request = http.request(options, response => {
      let body = '';
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => {
        if (response.statusCode >= 400) return reject(new Error(`${route}: ${response.statusCode}`));
        try { resolve(JSON.parse(body)); } catch { resolve(body); }
      });
    });
    request.setTimeout(3000, () => request.destroy(new Error(`${route}: timeout`)));
    request.on('error', reject);
    if (data) request.write(data);
    request.end();
  });
}

(async () => {
  const health = await call('GET', '/api/health');
  if (!health.ok) throw new Error('health check failed');
  const generated = await call('POST', '/api/generate', {stage: '测试', project: 'Smoke Test', context: {idea: '验证'}});
  if (!generated.content) throw new Error('generate check failed');
  const project = await call('POST', '/api/project', {project: {name: 'Smoke Test'}, stages: {测试: generated.content}});
  if (!project.updatedAt) throw new Error('project save failed');
  const asset = await call('POST', '/api/assets', {type: 'image', path: 'assets/smoke.png'});
  const timeline = await call('POST', '/api/timeline', {assetId: asset.id, start: 0, duration: 1, track: 'video'});
  if (!timeline.id) throw new Error('timeline insert failed');
  await call('GET', '/api/export/markdown');
  await call('GET', '/api/export/timeline');
  console.log('PASS: health, generate, project, assets, timeline, exports');
})().catch(error => { console.error(`FAIL: ${error.message}`); process.exitCode = 1; });
