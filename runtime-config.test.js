const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const rc = require('./runtime-config');

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-test-'));
  const orig = path.join(__dirname, '.runtime-config.json');
  rc.setPath(path.join(dir, '.runtime-config.json'));
  try { fn(path.join(dir, '.runtime-config.json')); } finally { rc.setPath(orig); }
}

test('publicSnapshot masks api key', () => {
  withTempDir(() => {
    process.env.OPENAI_API_KEY = 'fixture-key-for-mask-check-1234567890';
    process.env.OPENAI_BASE_URL = 'https://example.com';
    const pub = rc.publicSnapshot();
    assert.equal(pub.openaiApiKey, '<\u5df2\u4fdd\u5b58>');
    assert.ok(pub.openaiApiKeyMasked.includes('***'));
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_BASE_URL;
  });
});

test('publicSnapshot exposes _hasKey and _apiKeyTail', () => {
  withTempDir(() => {
    rc.clear();
    delete process.env.OPENAI_API_KEY;
    let pub = rc.publicSnapshot();
    assert.equal(pub._hasKey, false);
    assert.equal(pub._apiKeyTail, '');
    rc.write({ openaiApiKey: 'sk-1234abcd' });
    pub = rc.publicSnapshot();
    assert.equal(pub._hasKey, true);
    assert.equal(pub._apiKeyTail, 'abcd');
  });
});

test('write persists openaiBaseUrl/openaiApiKey/openaiModel (not baseUrl/apiKey/model)', () => {
  withTempDir((temp) => {
    rc.write({
      provider: 'minimax',
      openaiBaseUrl: 'https://api.minimaxi.com/v1',
      openaiApiKey: 'sk-test-12345',
      openaiModel: 'MiniMax-Text-01'
    });
    const reread = JSON.parse(fs.readFileSync(temp, 'utf8'));
    assert.equal(reread.provider, 'minimax');
    assert.equal(reread.openaiBaseUrl, 'https://api.minimaxi.com/v1');
    assert.equal(reread.openaiApiKey, 'sk-test-12345');
    assert.equal(reread.openaiModel, 'MiniMax-Text-01');
  });
});

test('write drops values not in KEY_MAP', () => {
  withTempDir((temp) => {
    rc.write({ foo: 'bar', openaiModel: 'gpt-4' });
    const reread = JSON.parse(fs.readFileSync(temp, 'utf8'));
    assert.equal(reread.foo, undefined);
    assert.equal(reread.openaiModel, 'gpt-4');
  });
});

test('write drops empty values', () => {
  withTempDir((temp) => {
    rc.write({ openaiBaseUrl: 'https://x.com/v1', openaiApiKey: 'k-123', openaiModel: 'm' });
    const reread = JSON.parse(fs.readFileSync(temp, 'utf8'));
    assert.equal(reread.openaiBaseUrl, 'https://x.com/v1');
    rc.write({ openaiBaseUrl: '', openaiApiKey: 'k-456', openaiModel: 'm' });
    const reread2 = JSON.parse(fs.readFileSync(temp, 'utf8'));
    assert.equal(reread2.openaiBaseUrl, undefined);
    assert.equal(reread2.openaiApiKey, 'k-456');
  });
});

test('effective falls back to env when no stored value', () => {
  withTempDir(() => {
    process.env.OPENAI_API_KEY = 'sk-env-1234';
    delete process.env.OPENAI_BASE_URL;
    const val = rc.effective('openaiApiKey');
    assert.equal(val, 'sk-env-1234');
    delete process.env.OPENAI_API_KEY;
  });
});

test('effectiveProvider infers from base url', () => {
  withTempDir(() => {
    delete process.env.OPENAI_BASE_URL;
    delete process.env.PROVIDER;
    process.env.OPENAI_BASE_URL = 'https://api.minimaxi.com/v1';
    let prov = rc.effectiveProvider();
    assert.equal(prov, 'minimax');
    process.env.OPENAI_BASE_URL = 'https://api.openai.com/v1';
    prov = rc.effectiveProvider();
    assert.equal(prov, 'openai');
    process.env.OPENAI_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1';
    prov = rc.effectiveProvider();
    assert.equal(prov, 'qwen');
    delete process.env.OPENAI_BASE_URL;
  });
});

test('PROVIDERS includes minimax', () => {
  const list = rc.listProviders();
  const m = list.find(function (p) { return p.id === 'minimax'; });
  assert.ok(m);
  assert.equal(m.baseUrl, 'https://api.minimaxi.com/v1');
  assert.ok(Array.isArray(m.models));
  assert.ok(m.models.includes('MiniMax-Text-01'));
});
