const fs = require('fs');
const path = require('path');

let RUNTIME_CONFIG_PATH = path.join(__dirname, '.runtime-config.json');

const PROVIDERS = {
  openai: { label: 'OpenAI 官方', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4o-2024-11-20', 'gpt-4-turbo', 'gpt-4-turbo-preview', 'gpt-4', 'gpt-3.5-turbo', 'o1', 'o1-mini', 'o1-preview', 'o3-mini', 'o3', 'o4-mini', 'chatgpt-4o-latest', 'gpt-4-vision-preview', 'gpt-4o-realtime-preview', 'gpt-4o-mini-realtime-preview'],
    listEndpoint: '/models', listAuth: 'bearer', listResponse: 'openai',
    hint: '需在 platform.openai.com 控制台生成 Key，默认可用 gpt-4o-mini。' },
  anthropic: { label: 'Anthropic Claude', baseUrl: 'https://api.anthropic.com', model: 'claude-3-5-sonnet-latest',
    models: ['claude-opus-4-20250514', 'claude-sonnet-4-20250514', 'claude-3-7-sonnet-20250219', 'claude-3-5-sonnet-latest', 'claude-3-5-sonnet-20241022', 'claude-3-5-haiku-latest', 'claude-3-5-haiku-20241022', 'claude-3-opus-latest', 'claude-3-opus-20240229', 'claude-3-sonnet-20240229', 'claude-3-haiku-20240307'],
    listEndpoint: '/models', listAuth: 'anthropic', listResponse: 'openai',
    hint: '需在 console.anthropic.com 生成 Key；请求会发到 /v1/messages，身份认证用 x-api-key 头。' },
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner', 'deepseek-coder', 'deepseek-v3', 'deepseek-v3-241226', 'deepseek-r1', 'deepseek-r1-250120', 'deepseek-vl2', 'deepseek-v2.5'],
    listEndpoint: '/models', listAuth: 'bearer', listResponse: 'openai',
    hint: '需在 platform.deepseek.com 开通 API，OpenAI 兼容协议。' },
  qwen: { label: '阿里云百炼 Qwen', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus',
    models: ['qwen-max', 'qwen-max-latest', 'qwen-plus', 'qwen-plus-latest', 'qwen-turbo', 'qwen-turbo-latest', 'qwen-long', 'qwen-vl-max', 'qwen-vl-plus', 'qwen-vl-ocr', 'qwen-coder-plus', 'qwen-math-plus', 'qwen2.5-72b-instruct', 'qwen2.5-32b-instruct', 'qwen2.5-14b-instruct', 'qwen2.5-7b-instruct', 'qwen2.5-3b-instruct', 'qwq-32b-preview', 'qwq-plus', 'qwen3-235b-a22b', 'qwen3-32b', 'qwen3-30b-a3b'],
    listEndpoint: '/models', listAuth: 'bearer', listResponse: 'openai',
    hint: '需在 dashscope.console.aliyun.com 创建 API-KEY，选完全兼容 OpenAI 的进入点。' },
  glm: { label: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash',
    models: ['glm-4-plus', 'glm-4-air', 'glm-4-air-250414', 'glm-4-airx', 'glm-4-flash', 'glm-4-flash-250414', 'glm-4-flashx', 'glm-4-long', 'glm-4v-plus', 'glm-4v-flash', 'glm-4v-flash-250414', 'glm-z1-air', 'glm-z1-airx', 'glm-z1-flash', 'glm-zero-preview', 'glm-3-turbo'],
    listEndpoint: '/models', listAuth: 'bearer', listResponse: 'openai',
    hint: '需在 open.bigmodel.cn 控制台创建 Key，GLM-4-Flash 免费。' },
  kimi: { label: '月之暗面 Kimi', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k',
    models: ['kimi-k2-0905-preview', 'kimi-k2-0711-preview', 'kimi-k2', 'kimi-latest', 'kimi-thinking-preview', 'moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k', 'moonshot-v1-auto', 'moonshot-v1-8k-vision-preview', 'moonshot-v1-32k-vision-preview', 'moonshot-v1-128k-vision-preview'],
    listEndpoint: '/models', listAuth: 'bearer', listResponse: 'openai',
    hint: '需在 platform.moonshot.cn 控制台生成 Key，context 越长越贵。' },
  doubao: { label: '字节豆包 Doubao', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-pro-32k',
    models: ['doubao-seed-1-6-250615', 'doubao-seed-1-6-lite-250615', 'doubao-seed-1-6-thinking-250615', 'doubao-seed-1-6-flash-250615', 'doubao-1-5-pro-256k-250115', 'doubao-1-5-pro-32k-250115', 'doubao-1-5-lite-32k-250115', 'doubao-pro-32k', 'doubao-pro-256k', 'doubao-lite-32k', 'doubao-lite-128k', 'doubao-1-5-vision-pro-250328', 'doubao-1-5-vision-lite-250315'],
    listEndpoint: '/models', listAuth: 'bearer', listResponse: 'volces',
    hint: '需在 volcengine.com 控制台创建接入点，先在推理服务创建 model id。实时拉取返回会是接入点 ep-xxx，需要预先在控制台创建。' },
  siliconflow: { label: '硅基流动 SiliconFlow', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-72B-Instruct',
    models: ['Qwen/Qwen2.5-72B-Instruct', 'Qwen/Qwen2.5-32B-Instruct', 'Qwen/Qwen2.5-14B-Instruct', 'Qwen/Qwen2.5-7B-Instruct', 'Qwen/QwQ-32B-Preview', 'Qwen/QwQ-Plus', 'Qwen/Qwen2-VL-72B-Instruct', 'Qwen/Qwen2-VL-7B-Instruct', 'Qwen/Qwen3-235B-A22B', 'Qwen/Qwen3-32B', 'deepseek-ai/DeepSeek-V3', 'deepseek-ai/DeepSeek-V3-241226', 'deepseek-ai/DeepSeek-R1', 'deepseek-ai/DeepSeek-V2.5', 'THUDM/glm-4-9b-chat', 'THUDM/glm-4-9b', 'meta-llama/Llama-3.3-70B-Instruct', 'meta-llama/Llama-3.1-405B-Instruct', 'meta-llama/Llama-3.1-70B-Instruct', 'BAAI/bge-m3', 'BAAI/bge-large-zh-v1.5'],
    listEndpoint: '/models', listAuth: 'bearer', listResponse: 'openai',
    hint: '需在 cloud.siliconflow.cn 充值后生成 Key，可用 Qwen/DeepSeek 等多款开源模型。' },
  minimax: { label: 'MiniMax', baseUrl: 'https://api.minimaxi.com/v1', model: 'MiniMax-Text-01',
    models: ['MiniMax-M3', 'MiniMax-M2.7', 'MiniMax-M2.5-highspeed', 'MiniMax-M2.5', 'MiniMax-M2.1', 'MiniMax-M2', 'MiniMax-VL-01', 'MiniMax-Text-01', 'abab6.5s-chat', 'abab6.5g-chat', 'abab6.5t-chat', 'abab5.5-chat', 'abab5.5s-chat', 'abab5.5s'],
    listEndpoint: '/models', listAuth: 'bearer', listResponse: 'openai',
    hint: '需在 platform.minimaxi.com 控制台生成 API Key，OpenAI 兼容协议。支持 /v1/models 端点可实时拉取；预设覆盖 MiniMax 全系列与 abab 系列。' },
  custom: { label: '自定义', baseUrl: '', model: '',
    listEndpoint: '/models', listAuth: 'bearer', listResponse: 'openai',
    hint: '手动填入任意 OpenAI 兼容服务的 BASE_URL 与模型名。' }
};

const KEY_MAP = {
  provider: 'PROVIDER',
  openaiBaseUrl: 'OPENAI_BASE_URL',
  openaiApiKey: 'OPENAI_API_KEY',
  openaiModel: 'OPENAI_MODEL',
  imageApiUrl: 'IMAGE_API_URL',
  imageModel: 'IMAGE_MODEL',
  videoApiUrl: 'VIDEO_API_URL',
  audioApiUrl: 'AUDIO_API_URL',
  audioModel: 'AUDIO_MODEL',
  temperature: 'TEMPERATURE',
  maxTokens: 'MAX_TOKENS',
  topP: 'TOP_P',
  frequencyPenalty: 'FREQUENCY_PENALTY',
  presencePenalty: 'PRESENCE_PENALTY',
  timeoutMs: 'TIMEOUT_MS'
};

const NUMERIC_PARAM_KEYS = new Set(['temperature','maxTokens','topP','frequencyPenalty','presencePenalty','timeoutMs']);

const PARAM_DEFAULTS = {
  temperature: 0.8,
  maxTokens: 4096,
  topP: 1.0,
  frequencyPenalty: 0,
  presencePenalty: 0,
  timeoutMs: 120
};

function load() {
  try { return JSON.parse(fs.readFileSync(RUNTIME_CONFIG_PATH, 'utf8')); }
  catch { return {}; }
}

let cache = load();

function envName(configKey) { return KEY_MAP[configKey] || configKey.toUpperCase(); }

function effective(configKey) {
  const v = cache[configKey];
  if (v != null && String(v).length > 0) {
    if (NUMERIC_PARAM_KEYS.has(configKey)) {
      const n = Number(v);
      return Number.isFinite(n) ? n : v;
    }
    return String(v);
  }
  const env = process.env[envName(configKey)];
  if (env && NUMERIC_PARAM_KEYS.has(configKey)) {
    const n = Number(env);
    return Number.isFinite(n) ? n : env;
  }
  return env || '';
}

function effectiveProvider() {
  const p = effective('provider');
  if (p && PROVIDERS[p]) return p;
  const base = effective('openaiBaseUrl').toLowerCase();
  if (base.includes('anthropic')) return 'anthropic';
  if (base.includes('deepseek')) return 'deepseek';
  if (base.includes('dashscope')) return 'qwen';
  if (base.includes('bigmodel')) return 'glm';
  if (base.includes('moonshot')) return 'kimi';
  if (base.includes('volces')) return 'doubao';
  if (base.includes('siliconflow')) return 'siliconflow';
  if (base.includes('minimaxi')) return 'minimax';
  if (base.includes('openai.com') || base === '') return 'openai';
  return 'custom';
}

function snapshot() {
  const out = {};
  for (const k of Object.keys(KEY_MAP)) {
    if (NUMERIC_PARAM_KEYS.has(k)) {
      const cached = cache[k];
      const envVar = process.env[envName(k)];
      const hasStored = (cached != null && String(cached).length > 0) || (envVar != null && envVar.length > 0);
      out[k] = hasStored ? effective(k) : PARAM_DEFAULTS[k];
    } else {
      out[k] = effective(k);
    }
  }
  out._provider = effectiveProvider();
  return out;
}

function param(name) {
  if (NUMERIC_PARAM_KEYS.has(name)) {
    const cached = cache[name];
    const envVar = process.env[envName(name)];
    const hasStored = (cached != null && String(cached).length > 0) || (envVar != null && envVar.length > 0);
    if (!hasStored) return PARAM_DEFAULTS[name];
    const n = Number(effective(name));
    return Number.isFinite(n) ? n : PARAM_DEFAULTS[name];
  }
  return effective(name) || '';
}

function paramDefaults() {
  const out = {};
  for (const k of NUMERIC_PARAM_KEYS) out[k] = PARAM_DEFAULTS[k];
  return out;
}

function maskApiKey(value) {
  if (!value) return '';
  if (value.length <= 8) return '***';
  return value.slice(0, 4) + '***' + value.slice(-4);
}

function publicSnapshot() {
  const cfg = snapshot();
  // _hasKey: 是否已保存有效密钥
  cfg._hasKey = Boolean(cfg.openaiApiKey && cfg.openaiApiKey.length > 0);
  // _apiKeyTail: 密钥末 4 位，用于 UI 显示「已保存 ·· xxxx」
  cfg._apiKeyTail = cfg.openaiApiKey ? cfg.openaiApiKey.slice(-4) : '';
  if (cfg.openaiApiKey) cfg.openaiApiKeyMasked = maskApiKey(cfg.openaiApiKey);
  cfg.openaiApiKey = cfg.openaiApiKey ? '<\u5df2\u4fdd\u5b58>' : '';
  cfg._providers = Object.entries(PROVIDERS).map(([id, v]) => ({ id, label: v.label, baseUrl: v.baseUrl, model: v.model, hint: v.hint, models: v.models || [], listEndpoint: v.listEndpoint, listAuth: v.listAuth, listResponse: v.listResponse }));
  return cfg;
}

function write(updates) {
  if (!updates || typeof updates !== 'object') throw new Error('updates must be an object');
  const next = { ...cache };
  for (const k of Object.keys(KEY_MAP)) {
    if (!(k in updates)) continue;
    const v = updates[k];
    if (NUMERIC_PARAM_KEYS.has(k)) {
      const n = Number(v);
      if (!Number.isFinite(n)) delete next[k];
      else if (String(v).trim() === '') delete next[k];
      else next[k] = n;
      continue;
    }
    if (v == null || String(v).trim() === '') delete next[k];
    else next[k] = String(v).trim();
  }
  cache = next;
  fs.writeFileSync(RUNTIME_CONFIG_PATH + '.tmp', JSON.stringify(next, null, 2));
  fs.renameSync(RUNTIME_CONFIG_PATH + '.tmp', RUNTIME_CONFIG_PATH);
  return next;
}

function clear() {
  cache = {};
  try { fs.unlinkSync(RUNTIME_CONFIG_PATH); } catch {}
}

function setPath(p) { RUNTIME_CONFIG_PATH = p; cache = load(); }
function reload() { cache = load(); }

function providerMeta(name) { return PROVIDERS[name] || null; }
function listProviders() { return Object.entries(PROVIDERS).map(([id, v]) => ({ id, label: v.label, baseUrl: v.baseUrl, model: v.model, hint: v.hint, models: v.models || [], listEndpoint: v.listEndpoint, listAuth: v.listAuth, listResponse: v.listResponse })); }

module.exports = { snapshot, publicSnapshot, write, clear, effective, effectiveProvider, reload, setPath, providerMeta, listProviders, param, paramDefaults, PARAM_DEFAULTS, NUMERIC_PARAM_KEYS };












