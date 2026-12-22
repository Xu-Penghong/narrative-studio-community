// Backend text I/O shared by the workbench and explicit live evaluations.
// Importing this module starts no HTTP server and writes no story data.
const runtimeConfig=require('./runtime-config');
function apiBase() { let b = (runtimeConfig.effective('openaiBaseUrl') || '').trim().replace(/\/$/, ''); if (!b) return ''; if (!/\/(v\d+|compatible-mode|paas\/v\d+|api\/v\d+|messages)$/.test(b)) b = b + '/v1'; return b; }
function apiKey() { return runtimeConfig.effective('openaiApiKey'); }
function model() { return runtimeConfig.effective('openaiModel') || 'gpt-4o-mini'; }
function provider() { return runtimeConfig.effectiveProvider(); }

async function chatCompletion({ signal, onUsage, onDiagnostics, system, user, base: __base, key: __key, model: __model, provider: __provider, requireComplete = false, jsonObject = false, jsonSchema, thinking, reasoningEffort, temperature = runtimeConfig.param('temperature'), maxTokens = runtimeConfig.param('maxTokens'), topP = runtimeConfig.param('topP'), frequencyPenalty = runtimeConfig.param('frequencyPenalty'), presencePenalty = runtimeConfig.param('presencePenalty'), timeoutMs = runtimeConfig.param('timeoutMs') * 1000 }) {
  if(thinking!==undefined&&(!thinking||Object.keys(thinking).join(',')!=='type'||!['enabled','disabled'].includes(thinking.type)))throw new Error('thinking 须明确为 enabled 或 disabled');
  if(reasoningEffort!==undefined&&(!['low','high','max'].includes(reasoningEffort)||thinking?.type!=='enabled'))throw new Error('reasoningEffort 须在明确启用thinking时选择 low/high/max');
  const key = __key || apiKey();
  const m = __model || model();
  const prov = __provider || provider();
  let base = (__base || apiBase()).replace(/\/+$/, '');
  // Anthropic: 剥除尾部 /v\d+ 避免 /v1/v1/messages；接下来会拼 /v1/messages
  if (prov === 'anthropic') {
    base = base.replace(/\/(v\d+)$/, '');
  } else {
    // 其他供应商（OpenAI 风格）：如果 BASE_URL 没有 /v1 /v3 /v4 后缀，自动补 /v1
    // 例如用户输入 https://api.openai.com 会自动变为 https://api.openai.com/v1
    if (!/\/(v\d+|compatible-mode|paas\/v\d+|api\/v\d+|messages)$/.test(base)) {
      base = base + '/v1';
    }
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let diagnostics;
  const observe=(response,data,isJson)=>{
    // Allowlisted metadata only: never capture IDs, content, reasoning, errors,
    // request headers, URLs, or credentials in a response diagnostic.
    const choice=data?.choices?.[0],message=choice?.message;
    const content=prov==='anthropic'?data?.content:message?.content;
    const finish=prov==='anthropic'?data?.stop_reason:choice?.finish_reason;
    const allowed=['stop','length','tool_calls','function_call','content_filter','end_turn','max_tokens','tool_use','stop_sequence'];
    const u=data?.usage,n=v=>Number.isFinite(v)&&v>=0?v:null;
    diagnostics={httpStatus:response.status,responseIsJson:isJson,choiceCount:Array.isArray(data?.choices)?data.choices.length:null,
      finishReason:finish==null?null:allowed.includes(finish)?finish:'other',
      contentPresent:prov==='anthropic'?!!data&&Object.hasOwn(data,'content'):!!message&&Object.hasOwn(message,'content'),
      contentType:content===null?'null':Array.isArray(content)?'array':typeof content,
      contentLength:typeof content==='string'?content.length:null,nonWhitespaceLength:typeof content==='string'?content.replace(/\s/gu,'').length:null,
      toolCallCount:Array.isArray(message?.tool_calls)?message.tool_calls.length:0,refusalPresent:typeof message?.refusal==='string'&&message.refusal.length>0,
      usage:{input:n(u?.prompt_tokens??u?.input_tokens),output:n(u?.completion_tokens??u?.output_tokens),reasoning:n(u?.completion_tokens_details?.reasoning_tokens)}};
    try{onDiagnostics?.(structuredClone(diagnostics));}catch{/* Observers cannot change completion behavior. */}
  };
  try {
    let r;
    if (prov === 'anthropic') {
      r = await fetch(base + '/v1/messages', {
        method: 'POST',
        signal: signal ? AbortSignal.any([ctrl.signal,signal]) : ctrl.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify({
          model: m,
          system: system || '',
          messages: [{ role: 'user', content: user || '' }],
          max_tokens: maxTokens,
          temperature,
          top_p: (typeof topP === 'number' && topP < 1) ? topP : undefined
        })
      });
    } else {
      r = await fetch(base + '/chat/completions', {
        method: 'POST',
        signal: signal ? AbortSignal.any([ctrl.signal,signal]) : ctrl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({
          model: m,
          temperature,
          max_tokens: maxTokens,
          top_p: topP,
          frequency_penalty: frequencyPenalty,
          presence_penalty: presencePenalty,
          ...(thinking?{thinking}:{}),
          ...(reasoningEffort?{reasoning_effort:reasoningEffort}:{}),
          response_format: jsonSchema ? { type: 'json_schema', json_schema: jsonSchema } : jsonObject ? { type: 'json_object' } : undefined,
          messages: [
            ...(system ? [{ role: 'system', content: system }] : []),
            { role: 'user', content: user || '' }
          ]
        })
      });
    }
    let data;
    try { data = await r.json(); }
    catch { observe(r,null,false);const error = new Error('供应商返回非JSON响应（HTTP ' + r.status + '）'); error.retryable = r.status === 429 || r.status >= 500; throw error; }
    observe(r,data,true);
    // 部分 OpenAI 兼容供应商在模型不存在 / 余额不足时会用 200 OK 返回 { error: {...} }, 需主动捕获
    if (!r.ok || (data && data.error)) {
      const errBody = data && data.error;
      const msg = (errBody && (errBody.message || errBody.type || errBody.code)) || ('HTTP ' + r.status) || '供应商返回错误';
      const error = new Error(msg);
      error.retryable = [408, 429, 502, 503, 504].includes(r.status) || r.status >= 500;
      error.unsupportedFormat = Boolean(jsonSchema && [400, 422].includes(r.status) && /json_schema|response_format|structured.output/i.test(msg) && /not.support|unsupported|unknown|不支持/i.test(msg));
      throw error;
    }
    if(onUsage){const u=data.usage;const input=u?.prompt_tokens??u?.input_tokens,output=u?.completion_tokens??u?.output_tokens,reasoning=u?.completion_tokens_details?.reasoning_tokens;if(Number.isFinite(input)&&Number.isFinite(output))onUsage({input,output,...(Number.isFinite(reasoning)?{reasoning}:{} )});}
    if (prov === 'anthropic') {
      if (Array.isArray(data.content)) {
        return data.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
      }
      return '';
    }
    if (requireComplete && data.choices?.[0]?.finish_reason === 'length') throw new Error('模型输出达到token上限，返回未完整结束；请精简候选或正文以完整返回JSON。');
    const content = data.choices?.[0]?.message?.content || '';
    if (requireComplete && !content.trim()) throw new Error('模型返回空文本，无法作为小说候选。');
    return content;
  } catch (error) {
    if(diagnostics)error.responseDiagnostics=diagnostics;
    if (error.name === 'AbortError' || (error instanceof TypeError && /fetch failed/i.test(error.message))) error.retryable = true;
    throw error;
  } finally { clearTimeout(timer); }
}
function profile(){runtimeConfig.reload();return {provider:provider(),model:model(),configured:Boolean(apiBase()&&apiKey()),signature:require('node:crypto').createHash('sha256').update(JSON.stringify({base:apiBase(),model:model(),provider:provider(),params:['temperature','maxTokens','topP','frequencyPenalty','presencePenalty','timeoutMs'].map(k=>[k,runtimeConfig.param(k)])})).digest('hex')};}
function parameters(){return Object.fromEntries(['temperature','maxTokens','topP','frequencyPenalty','presencePenalty','timeoutMs'].map(key=>[key,key==='timeoutMs'?runtimeConfig.param(key)*1000:runtimeConfig.param(key)]));}
module.exports={chatCompletion,profile,parameters};
