const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const base = 'http://127.0.0.1:' + process.env.TEST_PORT;

async function request(route, { id, method = 'GET', body } = {}) {
  const response = await fetch(base + route, { method, headers: {
    'Content-Type': 'application/json', ...(id ? { 'X-Project-Id': id } : {})
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: response.status, data };
}
async function create(name) {
  const result = await request('/api/projects', { method: 'POST', body: { name, idea: name + '灵感' } });
  assert.equal(result.status, 201);
  return result.data.project.id;
}

test('HTTP project headers isolate reloads, candidate acceptance, edits, conversations and exports', async () => {
  const a = await create('A-太空');
  const b = await create('B-海底');
  const drafts = await request('/api/wizard/generate', { id: a, method: 'POST', body: { step: 'world', note: 'A反馈' } });
  assert.equal(drafts.status, 200);
  assert.ok(drafts.data.length > 0);
  const accepted = await request('/api/wizard/accept', { id: a, method: 'POST', body: { step: 'world', draft: { fields: { tone: 'A独有世界' } } } });
  assert.equal(accepted.status, 200);
  await request('/api/wizard/asset', { id: a, method: 'POST', body: { type: 'world', assetId: accepted.data.id, fields: { tone: 'A编辑后' } } });
  await request('/api/wizard/conversation', { id: a, method: 'POST', body: { id: 'http-msg-a', role: 'user', text: 'A对话' } });
  await request('/api/assets', { id: a, method: 'POST', body: { type: 'image', path: 'local-a.png' } });
  await request('/api/timeline', { id: a, method: 'POST', body: { assetId: accepted.data.id, start: 0, track: 'video' } });
  await request('/api/projects/select', { method: 'POST', body: { projectId: b } });
  const aState = (await request('/api/wizard/state', { id: a })).data;
  const bState = (await request('/api/wizard/state', { id: b })).data;
  assert.equal(aState.assets[0].fields.tone, 'A编辑后');
  assert.equal(aState.conversations[0].text, 'A对话');
  assert.equal(aState.currentStep, 2);
  assert.equal(bState.currentStep, 1);
  assert.deepEqual(bState.assets, []);
  assert.deepEqual(bState.drafts, {});
  assert.deepEqual(bState.conversations, []);
  assert.deepEqual((await request('/api/assets', { id: b })).data, []);
  assert.deepEqual((await request('/api/timeline', { id: b })).data, []);
  const foreignEdit = await request('/api/wizard/asset', { id: b, method: 'POST', body: { type: 'world', assetId: accepted.data.id, fields: { tone: '不能编辑别的项目' } } });
  assert.equal(foreignEdit.status, 404);
  assert.match((await request('/api/export/markdown?projectId=' + a)).data, /A编辑后/);
  assert.doesNotMatch((await request('/api/export/markdown', { id: b })).data, /A编辑后/);
  assert.equal((await request('/api/wizard/state', { id: 'missing' })).status, 404);
});

test('changing inspiration while a request is pending rejects its old candidates', async t => {
  let release;
  let arrived;
  const seen = new Promise(resolve => { arrived = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const provider = http.createServer(async (req, res) => {
    req.resume(); arrived(); await gate;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify([{ label: '旧灵感候选', fields: { tone: '旧内容' } }]) } }] }));
  });
  provider.listen(0, '127.0.0.1'); await once(provider, 'listening');
  t.after(async () => { release(); await request('/api/config', { method: 'DELETE' }); provider.close(); });
  const id = await create('待修改故事');
  await request('/api/config', { method: 'POST', body: { provider: 'openai', openaiBaseUrl: 'http://127.0.0.1:' + provider.address().port + '/v1', openaiApiKey: 'test-only', openaiModel: 'mock' } });
  const pending = request('/api/wizard/generate', { id, method: 'POST', body: { step: 'world' } });
  await seen;
  await request('/api/wizard/idea', { id, method: 'POST', body: { name: '修改后', idea: '新的海底灵感' } });
  release();
  assert.equal((await pending).status, 409);
  assert.deepEqual((await request('/api/wizard/state', { id })).data.drafts, {});
});

test('delayed HTTP model response cannot write into the project selected in another request', async t => {
  let release;
  let arrived;
  const seen = new Promise(resolve => { arrived = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const provider = http.createServer(async (req, res) => {
    req.resume(); arrived(); await gate;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify([{ label: 'A延迟生成', fields: { tone: 'A返回内容' } }]) } }] }));
  });
  provider.listen(0, '127.0.0.1'); await once(provider, 'listening');
  t.after(async () => { release(); await request('/api/config', { method: 'DELETE' }); provider.close(); });
  const a = await create('A-延迟');
  const b = await create('B-接收');
  await request('/api/config', { method: 'POST', body: { provider: 'openai', openaiBaseUrl: 'http://127.0.0.1:' + provider.address().port + '/v1', openaiApiKey: 'test-only', openaiModel: 'mock' } });
  const pending = request('/api/wizard/generate', { id: a, method: 'POST', body: { step: 'world' } });
  await seen;
  await request('/api/projects/select', { method: 'POST', body: { projectId: b } });
  release();
  assert.equal((await pending).status, 200);
  assert.equal((await request('/api/wizard/state', { id: a })).data.drafts.world[0].label, 'A延迟生成');
  assert.deepEqual((await request('/api/wizard/state', { id: b })).data.drafts, {});
});
