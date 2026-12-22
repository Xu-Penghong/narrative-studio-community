const test = require('node:test');
const assert = require('node:assert');
const { buildPrompt, parseOptions, generateWithAI } = require('./wizard-ai');

test('buildPrompt for world includes project and assets', () => {
  const ctx = { project: { name: '潮汐之城', idea: '一个失忆的侦探' }, assets: [
    { type: 'world', fields: { era: '2087', tone: '潮湿' } }
  ] };
  const p = buildPrompt('character', ctx);
  assert.ok(p.sys.includes('AI 协作伙伴'));
  assert.ok(p.user.includes('潮汐之城'));
  assert.ok(p.user.includes('潮湿'));
});

test('parseOptions accepts strict JSON array', () => {
  const raw = '[{"label":"A","fields":{"era":"2087","geography":"x","rules":"y","conflict":"z","tone":"w"}}]';
  const arr = parseOptions(raw, 'world');
  assert.equal(arr.length, 1);
  assert.equal(arr[0].fields.era, '2087');
});

test('parseOptions extracts array from mixed prose', () => {
  const raw = '以下是选项：\n[{"label":"A","fields":{"name":"林栖","role":"侦探","arc":"x","goal":"y","tone":"z"}}]\n请挑选';
  const arr = parseOptions(raw, 'character');
  assert.equal(arr.length, 1);
  assert.equal(arr[0].fields.name, '林栖');
});

test('parseOptions fills missing fields from object root', () => {
  const raw = '[{"label":"A","name":"林栖","role":"侦探","goal":"找回过去","arc":"逃避","relationships":"x"}]';
  const arr = parseOptions(raw, 'character');
  assert.equal(arr.length, 1);
  assert.equal(arr[0].fields.name, '林栖');
});

test('parseOptions returns empty on garbage', () => {
  assert.equal(parseOptions('not json', 'world').length, 0);
  assert.equal(parseOptions('', 'world').length, 0);
});

test('generateWithAI throws without config', async () => {
  await assert.rejects(generateWithAI('world', {}, null), /AI 未配置/);
});


test('generateWithAI routes to /v1/messages for anthropic', async () => {
  const calls = [];
  const realFetch = global.fetch;
  global.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts });
    return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: '[]' }] }) };
  };
  try {
    try { await generateWithAI('world', { project: { name: 'X', idea: 'Y' }, assets: [] }, {
      apiBase: 'https://api.anthropic.com', apiKey: 'sk-test',
      model: 'claude-3-5-sonnet-latest', provider: 'anthropic'
    }); } catch (_) {}
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/v1/messages'));
    assert.equal(calls[0].opts.headers['x-api-key'], 'sk-test');
    assert.equal(calls[0].opts.headers['anthropic-version'], '2023-06-01');
    const body = JSON.parse(calls[0].opts.body);
    assert.equal(body.model, 'claude-3-5-sonnet-latest');
    assert.ok(typeof body.system === 'string');
    assert.ok(Array.isArray(body.messages));
  } finally { global.fetch = realFetch; }
});

test('generateWithAI routes to /chat/completions for openai', async () => {
  const calls = [];
  const realFetch = global.fetch;
  global.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts });
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '[]' } }] }) };
  };
  try {
    try { await generateWithAI('world', { project: { name: 'X', idea: 'Y' }, assets: [] }, {
      apiBase: 'https://api.openai.com/v1', apiKey: 'sk-test',
      model: 'gpt-4o-mini', provider: 'openai'
    }); } catch (_) {}
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/chat/completions'));
    assert.equal(calls[0].opts.headers.Authorization, 'Bearer sk-test');
  } finally { global.fetch = realFetch; }
});
