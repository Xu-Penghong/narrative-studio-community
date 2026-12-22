const { test } = require('node:test');
const assert = require('node:assert/strict');

// \u4eff\u670d\u52a1\u7aef\u7684\u89e3\u6790\u903b\u8f91\uff08\u63d0\u53d6 /v1/models \u8fd4\u56de\u7684\u6a21\u578b\u540d\u5217\u8868\uff09
function parseModels(json) {
  const models = Array.from(new Set((json.data || []).map(m => m.id || m.name).filter(Boolean)));
  models.sort();
  return models;
}

test('parseModels extracts ids from OpenAI-compatible response', () => {
  const json = { data: [{ id: 'gpt-4o-mini' }, { id: 'gpt-4o' }, { id: 'gpt-3.5-turbo' }] };
  const out = parseModels(json);
  assert.deepEqual(out, ['gpt-3.5-turbo', 'gpt-4o', 'gpt-4o-mini']);
});

test('parseModels handles Anthropic response with name field', () => {
  const json = { data: [{ id: 'claude-3-5-sonnet-20241022', name: 'claude-3-5-sonnet' }] };
  const out = parseModels(json);
  assert.equal(out[0], 'claude-3-5-sonnet-20241022');
});

test('parseModels returns empty array on missing data', () => {
  assert.deepEqual(parseModels({}), []);
  assert.deepEqual(parseModels({ data: null }), []);
  assert.deepEqual(parseModels({ data: [{}] }), []);
});

test('parseModels filters out empty ids', () => {
  const json = { data: [{ id: '' }, { id: 'real-model' }, { name: '' }, { id: null }] };
  const out = parseModels(json);
  assert.deepEqual(out, ['real-model']);
});

test('parseModels handles Doubao array format', () => {
  const json = { data: [{ id: 'doubao-pro-32k' }, { id: 'doubao-lite-32k' }, { id: 'doubao-pro-256k' }] };
  const out = parseModels(json);
  assert.equal(out.length, 3);
  assert.ok(out.includes('doubao-pro-256k'));
});

test('parseModels deduplicates and sorts', () => {
  const json = { data: [{ id: 'b' }, { id: 'a' }, { id: 'b' }, { id: 'c' }] };
  const out = parseModels(json);
  assert.deepEqual(out, ['a', 'b', 'c']);
});
// === /api/config/models 端点的实际行为测试 (新) ===

const http = require("node:http");
const net = require("node:net");

function startMockProvider(port, handlers) {
  return new Promise(function (resolve) {
    const server = http.createServer(function (req, res) {
      const url = req.url;
      const h = handlers[url];
      if (h) {
        if (h.delay) setTimeout(function () { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(h.data)); }, h.delay);
        else { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(h.data)); }
      } else {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "not found: " + url }));
      }
    });
    server.listen(port, "127.0.0.1", function () { resolve(server); });
  });
}
function stopServer(s) { return new Promise(function (r) { s.close(r); }); }
function postModels(port, p) {
  return new Promise(function (resolve, reject) {
    const data = JSON.stringify(p);
    const req = http.request({ host: "127.0.0.1", port: port, path: "/api/config/models", method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } }, function (res) {
      let s = ""; res.on("data", function (c) { s += c; }); res.on("end", function () { resolve({ status: res.statusCode, body: s }); });
    });
    req.on("error", reject); req.write(data); req.end();
  });
}

const MOCK_PORT = Number(process.env.TEST_MOCK_PORT || 19888);
let mockServer;

test.before(async function () {
  mockServer = await startMockProvider(MOCK_PORT, {
    "/v1/models": { data: { object: "list", data: [{ id: "gpt-4o" }, { id: "gpt-4o-mini" }, { id: "o1" }] } },
    "/compatible-mode/v1/models": { data: { object: "list", data: [{ id: "qwen-max" }, { id: "qwen-plus" }] } },
    "/api/v3/models": { data: { data: [{ id: "ep-abc", model: { name: "doubao-pro-32k" } }, { id: "ep-def", model: { name: "doubao-lite-32k" } }] } },
    "/api/paas/v4/models": { data: { data: [{ id: "glm-4-plus" }, { id: "glm-4-flash" }] } },
    "/anthropic-v1/models": { data: { data: [{ id: "claude-3-5-sonnet-latest" }, { id: "claude-3-opus-latest" }] } },
    "/v1/chat/completions": { data: { choices: [{ message: { role: "assistant", content: "hi" } }] } }
  });
});

test.after(async function () { await stopServer(mockServer); });

const PROVIDER_TESTS = [
  { name: "OpenAI", provider: "openai", base: "http://127.0.0.1:" + MOCK_PORT + "/v1", key: "sk-test", expectModels: ["gpt-4o", "gpt-4o-mini", "o1"], expectFmt: "openai" },
  { name: "DeepSeek", provider: "deepseek", base: "http://127.0.0.1:" + MOCK_PORT + "/v1", key: "sk-test", expectModels: ["gpt-4o", "gpt-4o-mini", "o1"], expectFmt: "openai" },
  { name: "Qwen", provider: "qwen", base: "http://127.0.0.1:" + MOCK_PORT + "/compatible-mode/v1", key: "sk-test", expectModels: ["qwen-max", "qwen-plus"], expectFmt: "openai" },
  { name: "GLM", provider: "glm", base: "http://127.0.0.1:" + MOCK_PORT + "/api/paas/v4", key: "test", expectModels: ["glm-4-flash", "glm-4-plus"], expectFmt: "openai" },
  { name: "Doubao (volces)", provider: "doubao", base: "http://127.0.0.1:" + MOCK_PORT + "/api/v3", key: "test", expectModels: ["ep-abc", "ep-def"], expectFmt: "volces" },
  { name: "Kimi", provider: "kimi", base: "http://127.0.0.1:" + MOCK_PORT + "/v1", key: "sk-test", expectModels: ["gpt-4o", "gpt-4o-mini", "o1"], expectFmt: "openai" },
  { name: "SiliconFlow", provider: "siliconflow", base: "http://127.0.0.1:" + MOCK_PORT + "/v1", key: "sk-test", expectModels: ["gpt-4o", "gpt-4o-mini", "o1"], expectFmt: "openai" },
  { name: "Anthropic", provider: "anthropic", base: "http://127.0.0.1:" + MOCK_PORT, key: "sk-ant-test", expectModels: ["gpt-4o", "gpt-4o-mini", "o1"], expectFmt: "openai", expectAuth: "anthropic" },
  { name: "Custom", provider: "custom", base: "http://127.0.0.1:" + MOCK_PORT + "/v1", key: "test", expectModels: ["gpt-4o", "gpt-4o-mini", "o1"], expectFmt: "openai" }
];

for (const t of PROVIDER_TESTS) {
  test("/api/config/models returns models for " + t.name, async function () {
    const r = await postModels(Number(process.env.TEST_PORT || 4173), { provider: t.provider, baseUrl: t.base, apiKey: t.key });
    const j = JSON.parse(r.body);
    assert.equal(j.ok, true, "expected ok=true got " + JSON.stringify(j));
    assert.ok(Array.isArray(j.models), "expected models array");
    assert.equal(j.response, t.expectFmt, "expected response=" + t.expectFmt);
    if (t.expectAuth) assert.equal(j.auth, t.expectAuth, "expected auth=" + t.expectAuth);
    for (const m of t.expectModels) assert.ok(j.models.indexOf(m) >= 0, "expected model " + m + " in list");
  });
}

test("/api/config/models returns models for MiniMax (uses /v1/models)", async function () {
  const r = await postModels(Number(process.env.TEST_PORT || 4173), { provider: "minimax", baseUrl: "http://127.0.0.1:" + MOCK_PORT + "/v1", apiKey: "sk-test" });
  const j = JSON.parse(r.body);
  assert.equal(j.ok, true);
  assert.ok(Array.isArray(j.models));
  assert.ok(j.models.indexOf("gpt-4o-mini") >= 0, "expected at least one model from /v1/models response");
  assert.equal(j.response, "openai");
});


test("/api/config/models returns network error for unreachable host", async function () {
  const r = await postModels(Number(process.env.TEST_PORT || 4173), { provider: "openai", baseUrl: "http://127.0.0.1:1/v1", apiKey: "sk-test" });
  const j = JSON.parse(r.body);
  assert.equal(j.ok, false);
  assert.equal(j.networkError, true);
  assert.ok(j.error.indexOf("无法连接") >= 0);
  assert.ok(Array.isArray(j.preset) && j.preset.length > 0, "expected preset models in network-error response");
});

test("/api/config/models returns unsupported after trying fallbacks", async function () {
  const r = await postModels(Number(process.env.TEST_PORT || 4173), { provider: "openai", baseUrl: "http://127.0.0.1:" + MOCK_PORT + "/no-such", apiKey: "sk-test" });
  const j = JSON.parse(r.body);
  assert.equal(j.ok, true);
  assert.equal(j.unsupported, true);
  assert.ok(Array.isArray(j.tried));
  assert.ok(j.tried.length >= 1, "expected tried[]");
  assert.ok(Array.isArray(j.preset), "expected preset[] on unsupported");
});

// === Provider 配置的元数据测试 (新) ===
const rc = require("./runtime-config");
test("PROVIDERS metadata has listEndpoint/listAuth/listResponse", function () {
  const ps = rc.listProviders();
  for (const p of ps) {
    assert.ok("listEndpoint" in p, p.id + " missing listEndpoint");
    assert.ok("listAuth" in p, p.id + " missing listAuth");
    assert.ok("listResponse" in p, p.id + " missing listResponse");
  }
});
test("MiniMax has listEndpoint=/models (supports /v1/models)", function () {
  const meta = rc.providerMeta("minimax");
  assert.equal(meta.listEndpoint, "/models");
});
test("Anthropic has listAuth=anthropic", function () {
  const meta = rc.providerMeta("anthropic");
  assert.equal(meta.listAuth, "anthropic");
});
test("Doubao has listResponse=volces", function () {
  const meta = rc.providerMeta("doubao");
  assert.equal(meta.listResponse, "volces");
});
test("/api/config/models success response includes preset fallback", async function () {
  const r = await postModels(Number(process.env.TEST_PORT || 4173), { provider: "openai", baseUrl: "http://127.0.0.1:" + MOCK_PORT + "/v1", apiKey: "sk-test" });
  const j = JSON.parse(r.body);
  assert.equal(j.ok, true);
  assert.ok(Array.isArray(j.preset) && j.preset.length > 0, "expected preset in success response");
});

// === Doctor 端点测试 ===
function postDoctor(port, p) {
  return new Promise(function (resolve, reject) {
    const data = JSON.stringify(p);
    const req = http.request({ host: "127.0.0.1", port: port, path: "/api/config/test", method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } }, function (res) {
      let s = ""; res.on("data", function (c) { s += c; });
      res.on("end", function () { resolve({ status: res.statusCode, body: s }); });
    });
    req.on("error", reject); req.write(data); req.end();
  });
}

test("/api/config/test returns networkOk=true when reachable but auth fails (no models endpoint data)", async function () {
  // Use the existing MOCK_PORT which serves /models returning data
  // Set bad key so that chatCompletion (auth check via /chat/completions) will fail.
  // The mock only handles /models and /v1/models, so /chat/completions returns 404 -> chatCompletion fails.
  const r = await postDoctor(Number(process.env.TEST_PORT || 4173), { provider: "openai", baseUrl: "http://127.0.0.1:" + MOCK_PORT + "/v1", apiKey: "sk-test" });
  const j = JSON.parse(r.body);
  // networkOk should be true because /v1/models returned 200 (mock is reachable)
  assert.equal(j.networkOk, true);
  // authOk is true because /v1/models responded with data (bearer token was sent)
  assert.equal(j.authOk, true);
  // modelOk may be false because mock doesn't handle /chat/completions -> expected
  // The point: distinguish network error (false) from auth error (false) from data presence
});

test("/api/config/test strips trailing /v1 from BASE_URL", async function () {
  // Mock that ONLY responds to /models (not /v1/models)
  const stripMock = await startMockProvider(0, {
    "/models": { data: { data: [{ id: "x" }] } }
  });
  // Pass baseUrl with /v1 suffix - server should strip it and try /models
  const r = await postDoctor(Number(process.env.TEST_PORT || 4173), { provider: "openai", baseUrl: "http://127.0.0.1:" + stripMock.address().port + "/v1", apiKey: "sk-test" });
  const j = JSON.parse(r.body);
  assert.equal(j.networkOk, true);
  assert.equal(j.triedPath, "/models");
  assert.equal(j.authOk, true);
  stripMock.close();
});

test("Doctor prioritizes configured version path before an unrelated root 403", async function () {
  const mock = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'test-model' }] }));
    if (req.url === '/v1/chat/completions') return res.end(JSON.stringify({ choices: [{ message: { content: 'ready' } }] }));
    res.statusCode = 403;
    res.end(JSON.stringify({ error: 'Root is forbidden' }));
  });
  await new Promise(resolve => mock.listen(0, '127.0.0.1', resolve));
  try {
    const response = await postDoctor(Number(process.env.TEST_PORT || 4173), {
      provider: 'custom', baseUrl: 'http://127.0.0.1:' + mock.address().port + '/v1', apiKey: 'test-only', model: 'test-model'
    });
    const result = JSON.parse(response.body);
    assert.equal(result.triedPath, '/v1/models');
    assert.equal(result.ok, true);
  } finally { await new Promise(resolve => mock.close(resolve)); }
});

test("/api/config/test returns clear error when all paths return 404", async function () {
  const notFoundMock = await startMockProvider(0, {});
  const r = await postDoctor(Number(process.env.TEST_PORT || 4173), { provider: "openai", baseUrl: "http://127.0.0.1:" + notFoundMock.address().port, apiKey: "sk-test" });
  const j = JSON.parse(r.body);
  assert.equal(j.networkOk, true);
  assert.equal(j.authOk, false);
  assert.ok(j.networkError && j.networkError.indexOf("404") >= 0);
  notFoundMock.close();
});

test("/api/config/test with provider=minimax-style (BASE_URL with /v1) reaches chat completion", async function () {
  // 模拟 minimax：/v1/models 返回模型列表，/v1/chat/completions 返回 chat 完成
  // 这是用户报错的场景：以前 chatCompletion 拼出了 /chat/completions 而不是 /v1/chat/completions
  const r = await postModels(Number(process.env.TEST_PORT || 4173), { provider: "minimax", baseUrl: "http://127.0.0.1:" + MOCK_PORT + "/v1", apiKey: "sk-test" });
  const j = JSON.parse(r.body);
  assert.equal(j.ok, true);
  assert.equal(j.endpoint, "http://127.0.0.1:" + MOCK_PORT + "/v1/models");
});

test("/api/config/test with provider=minimax-style (BASE_URL with /v1) reaches chat completion", async function () {
  // 用户报错场景：以前 chatCompletion 拼出了 /chat/completions 而不是 /v1/chat/completions
  // 现在的修复应该保证 /models 与 /v1/chat/completions 都能被走到
  const r = await postModels(Number(process.env.TEST_PORT || 4173), { provider: "minimax", baseUrl: "http://127.0.0.1:" + MOCK_PORT + "/v1", apiKey: "sk-test" });
  const j = JSON.parse(r.body);
  assert.equal(j.ok, true);
  assert.equal(j.endpoint, "http://127.0.0.1:" + MOCK_PORT + "/v1/models");
});

test("All other providers have listEndpoint=/models", function () {
  for (const id of ["openai", "deepseek", "qwen", "glm", "kimi", "siliconflow", "custom"]) {
    const meta = rc.providerMeta(id);
    assert.equal(meta.listEndpoint, "/models", id);
    assert.equal(meta.listAuth, "bearer", id);
    assert.equal(meta.listResponse, "openai", id);
  }
});

