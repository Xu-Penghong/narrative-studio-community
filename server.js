const http = require('http');
const fs = require('fs');
const path = require('path');
const {mergeProject} = require('./project-store');
const wizardStore = require('./wizard-store');
const repository = require('./project-repository');
const novel = require('./novel-domain');
const novelJobs = require('./novel-jobs');
const chapterService = require('./application/chapter-service');
const novelCapabilities = require('./application/novel-capabilities');
const wizardGen = require('./wizard-generator');
const wizardAI = require('./wizard-ai');
const runtimeConfig = require('./runtime-config');
const port = process.env.PORT || 4173;
function apiBase() { let b = (runtimeConfig.effective('openaiBaseUrl') || '').trim().replace(/\/$/, ''); if (!b) return ''; if (!/\/(v\d+|compatible-mode|paas\/v\d+|api\/v\d+|messages)$/.test(b)) b = b + '/v1'; return b; }
function apiKey() { return runtimeConfig.effective('openaiApiKey'); }
function model() { return runtimeConfig.effective('openaiModel') || 'gpt-4o-mini'; }
function provider() { return runtimeConfig.effectiveProvider(); }
function mediaUrl(kind) { return runtimeConfig.effective(kind === 'image' ? 'imageApiUrl' : kind === 'video' ? 'videoApiUrl' : 'audioApiUrl'); }
function mediaModel(kind) { return runtimeConfig.effective(kind === 'image' ? 'imageModel' : kind === 'audio' ? 'audioModel' : ''); }
function isConfigured() { return Boolean(apiBase() && apiKey()); }

const {chatCompletion}=require('./text-model');

function readTimeline() { return repository.readState().timeline || []; }
function readProject() { return repository.readState(); }
function readAssets() { return repository.readState().mediaAssets || []; }
function writeTimeline(timeline) { repository.patchState({ timeline }); }
function writeAssets(mediaAssets) { repository.patchState({ mediaAssets }); }
function send(res, code, type, body) { res.writeHead(code, {'Content-Type': type}); res.end(body); }
const server = http.createServer((req, res) => {
  req.setEncoding('utf8');
  try {
    // Resolve once at dispatch, and bind body callbacks as well as fetch continuations.
    // Switching the remembered project cannot redirect an in-flight write.
    const url = new URL(req.url, 'http://localhost');
    const selected = req.headers['x-project-id'] || url.searchParams.get('projectId');
    url.searchParams.delete('projectId');
    req.url = url.pathname + url.search;
    const projectRoute = url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/config') && url.pathname !== '/api/health';
    if (!projectRoute) return handleRequest(req, res);
    const projectId = selected || repository.currentId();
    repository.withProject(projectId, () => {
      const on = req.on.bind(req);
      req.on = (event, callback) => on(event, repository.bindCallback(projectId, callback, req));
      handleRequest(req, res);
    });
  } catch (error) { send(res, error.status || 500, 'application/json', JSON.stringify({ error: error.message })); }
});

function novelComplete(){
  const complete=require('./model-adapters/novel').createNovelModel(require('./text-model'));
  const signature=novelModelSignature();complete.guard=()=>novelModelSignature()===signature;return complete;
}
function novelModelSignature(){return novelJobs.hash({model:model(),provider:provider(),base:apiBase(),params:['temperature','maxTokens','topP','frequencyPenalty','presencePenalty','timeoutMs'].map(k=>[k,runtimeConfig.param(k)])});}
function workspaceState(state){return {...state,novelCapabilities:novel.view(state).capabilities};}
function guardGenericGeneration(step,state){if(['world','character','outline','chapter'].includes(step)&&novelCapabilities.isNovelProject(state))throw Object.assign(Error('小说项目请使用小说生成入口 /api/novel/jobs；旧向导演示生成不适用于该项目。'),{status:409});}
function handleRequest(req, res) {
  if(req.method==='GET'&&req.url==='/api/novel/jobs')return send(res,200,'application/json; charset=utf-8',JSON.stringify({jobs:novelJobs.list()}));
  if(req.method==='POST'&&['/api/novel/jobs','/api/novel/jobs/resume','/api/novel/jobs/pause','/api/novel/jobs/cancel'].includes(req.url)){
    let raw='',large=false;req.on('data',c=>{if(raw.length+c.length>2000000)large=true;else raw+=c;});req.on('end',()=>{try{
      if(large)throw new Error('请求过大。');const b=JSON.parse(raw||'{}');
      if(req.url.endsWith('/resume')&&b.writingMode!==undefined)throw Object.assign(new Error('续跑沿用原任务的写作模式。切换模式请新建任务。'),{status:400});
      if(!isConfigured()&&!req.url.endsWith('/pause')&&!req.url.endsWith('/cancel'))throw Object.assign(new Error('请先配置文本模型。'),{status:503});
      const j=req.url==='/api/novel/jobs'?(b.step==='chapter'?chapterService.start(b,novelComplete(),novelModelSignature()):novelJobs.start(b,novel,novelComplete(),novelModelSignature())):req.url.endsWith('/resume')?(novelJobs.get(b.id).step==='chapter'?chapterService.resume(b.id,b.maxCalls,novelComplete(),novelModelSignature()):novelJobs.resume(b.id,b.maxCalls,novel,novelComplete(),novelModelSignature())):novelJobs.control(b.id,req.url.endsWith('/cancel')?'cancel':'pause');
      send(res,202,'application/json; charset=utf-8',JSON.stringify({job:j}));
    }catch(e){send(res,e.status||400,'application/json; charset=utf-8',JSON.stringify({error:e.message}));}});return;
  }

  if (req.method === 'GET' && req.url === '/api/novel/state') return send(res, 200, 'application/json; charset=utf-8', JSON.stringify(novel.view(repository.readState())));
  if (req.method === 'POST' && ['/api/novel/settings', '/api/novel/engine', '/api/novel/generate', '/api/novel/draft'].includes(req.url)) {
    let raw = ''; let size = 0; let tooLarge = false;
    req.on('data', chunk => { size += chunk.length; if (size > 2000000) tooLarge = true; else raw += chunk; });
    req.on('end', async () => {
      try {
        if (tooLarge) throw new Error('请求过大，未保存。');
        const body = JSON.parse(raw || '{}');
        if (req.url === '/api/novel/generate' && !isConfigured()) { const error = new Error('小说创作需要先配置文本模型；不会使用演示模板替代正文。'); error.status = 503; throw error; }
        const complete = novelComplete();
        const result = req.url === '/api/novel/settings' ? novel.configure(body)
          : req.url==='/api/novel/engine'?novel.configureEngine(body)
          : req.url === '/api/novel/draft' ? await novel.editDraft(body)
          : body.step==='chapter'?await chapterService.run(body,complete,novelModelSignature())
          : await (async()=>{const job=novelJobs.start(body,novel,complete,novelModelSignature());const done=await novelJobs.wait(job.id);if(done.status!=='completed')throw Object.assign(new Error(done.error),{status:done.errorStatus||(done.status==='paused'?409:400)});return {source:'ai',drafts:repository.readState().drafts[body.step].filter(d=>done.result.draftIds.includes(d.id)),job:done};})();
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(result));
      } catch (error) { send(res, error.status || 400, 'application/json; charset=utf-8', JSON.stringify({ error: error.message })); }
    }); return;
  }

  if (req.method === 'GET' && req.url === '/api/projects') return send(res, 200, 'application/json; charset=utf-8', JSON.stringify(repository.listProjects()));
  if (req.method === 'POST' && ['/api/projects', '/api/projects/select', '/api/wizard/conversation'].includes(req.url)) {
    let raw = ''; req.on('data', chunk => { raw += chunk; }); req.on('end', () => {
      try {
        const body = JSON.parse(raw || '{}');
        const result = req.url === '/api/projects' ? (()=>{const created=repository.createProject(body.name, body.idea);if(body.chapterEngine==='writing')repository.withProject(created.project.id,()=>novel.configureEngine({engine:'writing'}));return repository.withProject(created.project.id,()=>repository.readState());})()
          : req.url === '/api/projects/select' ? repository.selectProject(body.projectId)
          : repository.appendConversation(body);
        send(res, req.url === '/api/projects' ? 201 : 200, 'application/json; charset=utf-8', JSON.stringify(req.url==='/api/wizard/conversation'?result:workspaceState(result)));
      } catch (error) { send(res, error.status || 400, 'application/json', JSON.stringify({ error: error.message })); }
    }); return;
  }

  if (req.method === 'GET' && req.url === '/api/wizard/state') return send(res, 200, 'application/json; charset=utf-8', JSON.stringify(workspaceState(wizardStore.readState())));
  if (req.method === 'POST' && req.url === '/api/wizard/idea') {
    let raw = ''; req.on('data', c => raw += c); req.on('end', () => {
      try {
        const body = JSON.parse(raw || '{}');
        const state = wizardStore.setIdea(body.name, body.idea);
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(workspaceState(state)));
      } catch (e) { send(res, e.status || 400, 'application/json', JSON.stringify({ error: e.message })); }
    }); return;
  }
  if (req.method === 'POST' && req.url === '/api/wizard/generate') {
    let raw = ''; req.on('data', c => raw += c); req.on('end', async () => {
      try {
        const body = JSON.parse(raw || '{}');
        const step = body.step;
        const note = body.note || '';
        const fullCtx = wizardStore.getContextForStep(step);
        const state = wizardStore.readState();
        guardGenericGeneration(step,state);
        if (!apiBase() || !apiKey()) {
          const drafts = wizardGen.generateDrafts(step, state, fullCtx.history.length, fullCtx.rejectedCount);
          wizardStore.saveDrafts(step, drafts, state.ideaRevision || 0);
          return send(res, 200, 'application/json; charset=utf-8', JSON.stringify(drafts));
        }
        let __aiRaw = "";
        try {
          const drafts = await wizardAI.generateWithAI(step, fullCtx, { apiBase: apiBase(), apiKey: apiKey(), model: model(), provider: provider() }, { note });
          wizardStore.saveDrafts(step, drafts, state.ideaRevision || 0);
          send(res, 200, 'application/json; charset=utf-8', JSON.stringify(drafts));
        } catch (aiErr) {
          const fallback = wizardGen.generateDrafts(step, state, fullCtx.history.length, fullCtx.rejectedCount);
          wizardStore.saveDrafts(step, fallback, state.ideaRevision || 0);
          let __rawMatch = String(aiErr && aiErr.message || "").match(/原始返回前 240 字符:\s*([\s\S]*)$/);
          let __raw = __rawMatch ? __rawMatch[1] : "";
          send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ _degraded: true, _reason: aiErr.message, _rawPreview: __raw.slice(0, 240), drafts: fallback }));
        }
      } catch (e) { send(res, e.status || 400, 'application/json', JSON.stringify({ error: e.message })); }
    }); return;
  }
  if (req.method === 'POST' && req.url === '/api/wizard/accept') {
    let raw = ''; req.on('data', c => raw += c); req.on('end', () => {
      try {
        const body = JSON.parse(raw || '{}');
        const payload=body.draft!==undefined?body.draft:body.fields;
        const asset = body.step==='chapter'?chapterService.accept(payload):wizardStore.acceptDraft(body.step,payload);
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(asset));
      } catch (e) { send(res, e.status || 400, 'application/json', JSON.stringify({ error: e.message })); }
    }); return;
  }
  if (req.method === 'POST' && req.url === '/api/wizard/reject') {
    let raw = ''; req.on('data', c => raw += c); req.on('end', () => {
      try {
        const body = JSON.parse(raw || '{}');
        const list = wizardStore.rejectOption(body.step, body.index ?? body.optionIndex, body.note);
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ rejected: list.length, list }));
      } catch (e) { send(res, e.status || 400, 'application/json', JSON.stringify({ error: e.message })); }
    }); return;
  }
  if (req.method === 'POST' && req.url === '/api/wizard/rollback') {
    let raw = ''; req.on('data', c => raw += c); req.on('end', () => {
      try {
        const body = JSON.parse(raw || '{}');
        const asset = wizardStore.rollbackAsset(body.assetId, body.versionIndex);
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(asset));
      } catch (e) { send(res, e.status || 400, 'application/json', JSON.stringify({ error: e.message })); }
    }); return;
  }
  if (req.method === 'POST' && req.url === '/api/wizard/regenerate') {
    let raw = ''; req.on('data', c => raw += c); req.on('end', async () => {
      try {
        const body = JSON.parse(raw || '{}');
        const step = body.step;
        const note = body.note || '';
        const fullCtx = wizardStore.getContextForStep(step);
        const state = wizardStore.readState();
        guardGenericGeneration(step,state);
        wizardStore.recordAction(step, 'regenerate', { note });
        if (!apiBase() || !apiKey()) {
          const drafts = wizardGen.generateDrafts(step, state, fullCtx.history.length + 1, fullCtx.rejectedCount);
          wizardStore.saveDrafts(step, drafts, state.ideaRevision || 0);
          return send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ regenerated: true, source: 'demo', drafts }));
        }
        try {
          const drafts = await wizardAI.generateWithAI(step, fullCtx, { apiBase: apiBase(), apiKey: apiKey(), model: model(), provider: provider() }, { note: note || ('请基于上述对话历史与拒绝列表，给出全新的方向' + (body.feedback ? '。创作者反馈：' + body.feedback : '')) });
          wizardStore.saveDrafts(step, drafts, state.ideaRevision || 0);
          send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ regenerated: true, source: 'ai', drafts }));
        } catch (aiErr) {
          const fallback = wizardGen.generateDrafts(step, state, fullCtx.history.length + 1, fullCtx.rejectedCount);
          wizardStore.saveDrafts(step, fallback, state.ideaRevision || 0);
          let __rawMatch = String(aiErr && aiErr.message || "").match(/原始返回前 240 字符:\s*([\s\S]*)$/);
          let __raw = __rawMatch ? __rawMatch[1] : "";
          send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ regenerated: true, source: 'demo-fallback', _degraded: true, _reason: aiErr.message, _rawPreview: __raw.slice(0, 240), drafts: fallback }));
        }
      } catch (e) { send(res, e.status || 400, 'application/json', JSON.stringify({ error: e.message })); }
    }); return;
  }
  if (req.method === 'GET' && req.url.startsWith('/api/wizard/history')) {
    const url = new URL(req.url, 'http://localhost');
    const step = url.searchParams.get('step') || '';
    const action = url.searchParams.get('action') || '';
    const limit = parseInt(url.searchParams.get('limit') || '100', 10);
    const filter = { limit };
    if (step) filter.step = step;
    if (action) filter.action = action;
    const entries = wizardStore.getHistory(filter);
    return send(res, 200, 'application/json; charset=utf-8', JSON.stringify(entries));
  }
  if (req.method === 'GET' && req.url.startsWith('/api/wizard/context')) {
    const url = new URL(req.url, 'http://localhost');
    const step = url.searchParams.get('step') || '';
    if (!step) return send(res, 400, 'application/json', JSON.stringify({ error: 'step is required' }));
    const ctx = wizardStore.getContextForStep(step);
    return send(res, 200, 'application/json; charset=utf-8', JSON.stringify(ctx));
  }
  if (req.method === 'GET' && req.url === '/api/wizard/dependency-chain') {
    const chain = wizardStore.buildDependencyChain();
    return send(res, 200, 'application/json; charset=utf-8', JSON.stringify(chain));
  }
  if (req.method === 'POST' && req.url === '/api/wizard/asset') {
    let raw = ''; req.on('data', c => raw += c); req.on('end', () => {
      try {
        const body = JSON.parse(raw || '{}');
        const asset = wizardStore.upsertAsset(body.type, body.fields, body.changeNote, body.assetId);
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(asset));
      } catch (e) { send(res, e.status || 400, 'application/json', JSON.stringify({ error: e.message })); }
    }); return;
  }
  if (req.method === 'DELETE' && req.url.startsWith('/api/wizard/asset/')) {
    const id = req.url.slice('/api/wizard/asset/'.length);
    try { wizardStore.removeAsset(id); send(res, 200, 'application/json', JSON.stringify({ deleted: id })); }
    catch (e) { send(res, 404, 'application/json', JSON.stringify({ error: e.message })); }
    return;
  }
  if (req.method === 'POST' && req.url === '/api/wizard/step') {
    let raw = ''; req.on('data', c => raw += c); req.on('end', () => {
      try {
        const body = JSON.parse(raw || '{}');
        const state = wizardStore.gotoStep(body.step);
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(workspaceState(state)));
      } catch (e) { send(res, e.status || 400, 'application/json', JSON.stringify({ error: e.message })); }
    }); return;
  }
  if (req.method === 'POST' && req.url === '/api/wizard/reset') {
    const fresh = wizardStore.clearState();
    send(res, 200, 'application/json; charset=utf-8', JSON.stringify(fresh));
    return;
  }
  if (req.method === 'POST' && req.url === '/api/wizard/build-timeline') {
    let raw = '';
    req.on('data', c => raw += c); req.on('end', () => {
    try {
      const input = raw ? JSON.parse(raw) : {};
      const state = wizardStore.readState();
      let all = input.clear === true ? [] : readTimeline();
      let startT = 0;
      for (const t of all) if (t.start + (t.duration || 0) > startT) startT = t.start + (t.duration || 0);
      const visualList = state.assets.filter(a => a.type === 'visual');
      const audioList = state.assets.filter(a => a.type === 'audio');
      const added = [];
      const SEQ_GAP = 4;
      const CLIP_DUR = 6;
      let cursor = Math.max(startT, 0);
      let i = 0;
      while (i < visualList.length || i < audioList.length) {
        const v = visualList[i];
        if (v) {
          const clip = { id: 'w' + Date.now() + '-v' + i, assetId: v.id, start: cursor, duration: CLIP_DUR, track: 'video', scene: (v.fields && v.fields.prompt) ? String(v.fields.prompt).slice(0, 80) : '' };
          all.push(clip); added.push(clip);
        }
        const a = audioList[i];
        if (a) {
          const dur = Number(a.fields && a.fields.duration) || CLIP_DUR;
          const clip = { id: 'w' + Date.now() + '-a' + i, assetId: a.id, start: cursor, duration: dur, track: 'audio', subtitle: (a.fields && a.fields.text) || '' };
          all.push(clip); added.push(clip);
        }
        cursor += Math.max(CLIP_DUR, Number(audioList[i] && audioList[i].fields && audioList[i].fields.duration) || CLIP_DUR) + SEQ_GAP;
        i++;
      }
      all.sort((a, b) => a.start - b.start);
      writeTimeline(all);
      send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ added: added.length, clips: added, total: all.length }));
    } catch (e) { send(res, 500, 'application/json', JSON.stringify({ error: e.message })); }
    });
    return;
  }

  if (req.method === 'GET' && req.url === '/api/config') return send(res, 200, 'application/json; charset=utf-8', JSON.stringify(runtimeConfig.publicSnapshot()));
  if (req.method === 'POST' && req.url === '/api/config') {
    let raw = ''; req.on('data', c => raw += c); req.on('end', () => {
      try {
        const body = JSON.parse(raw || {});
        runtimeConfig.write(body);
        const cfg = runtimeConfig.publicSnapshot();
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ saved: true, config: cfg }));
      } catch (e) { send(res, e.status || 400, 'application/json', JSON.stringify({ error: e.message })); }
    });
    return;
  }
  if (req.method === 'DELETE' && req.url === '/api/config') {
    runtimeConfig.clear();
    return send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ cleared: true }));
  }
  if (req.method === 'POST' && req.url === '/api/config/test') {
    let __raw = '';
    req.on('data', function (c) { __raw += c; });
    req.on('end', async function () {
      const t0 = Date.now();
      let __body = {};
      try { __body = JSON.parse(__raw || '{}'); } catch (_) {}
      const __prov = (__body.provider && runtimeConfig.providerMeta(__body.provider)) ? __body.provider : provider();
      // __baseFull: 用于 chatCompletion，保留 /v1 /v3 /v4
      // __baseList: 用于测试 /models，剥除 /v1 /v3 /v4 以便重试不同路径
      let __baseFull = (__body.baseUrl || apiBase()).replace(/\/+$/, '');
      const __baseList = __baseFull.replace(/\/(v\d+)$/, '');
      const __base = __baseList;
      const __key = __body.apiKey || apiKey();
      const __mdl = __body.model || model();
      const result = { provider: __prov, host: __base, testModel: __mdl, networkOk: false, authOk: false, modelOk: false, latencyMs: 0 };
      if (!__base || !__key) { result.error = '尚未配置 BASE_URL 或 API Key'; return send(res, 200, 'application/json', JSON.stringify(result)); }
      const __headers = __prov === 'anthropic' ? { 'x-api-key': __key, 'anthropic-version': '2023-06-01' } : { 'Authorization': 'Bearer ' + __key };
      const __configuredPath = __baseFull.slice(__baseList.length) + '/models';
      const __paths = [...new Set([__configuredPath, '/models', '/v1/models', '/v3/models', '/v4/models'])];
      let __lastResp = null, __lastErr = null;
      for (const __p of __paths) {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(function () { ctrl.abort(); }, 8000);
          const r = await fetch(__base + __p, { method: 'GET', signal: ctrl.signal, headers: __headers });
          clearTimeout(timer);
          result.networkOk = true;
          result.triedPath = __p;
          if (r.status === 401) { result.authOk = false; result.authError = 'Key 无效或被拒（401）'; __lastResp = r; break; }
          else if (r.status === 403) { result.authOk = false; result.authError = 'Key 权限不足（403）'; __lastResp = r; break; }
          else if (r.status === 404) { __lastResp = r; continue; }
          else if (r.ok) { result.authOk = true; __lastResp = r; break; }
          else { __lastResp = r; continue; }
        } catch (netErr) {
          __lastErr = netErr;
          break;
        }
      }
      if (__lastErr) {
        const cause = __lastErr.cause || {};
        result.networkError = '无法连接 ' + __base + ' · ' + (cause.code || cause.message || __lastErr.message || 'network unreachable');
        result.networkOk = false;
      } else if (!result.authOk && __lastResp && !result.authError) {
        result.networkError = '所有路径都返回 404，请检查 BASE_URL 是否正确';
      }
      if (result.authOk) {
        try {
          // maxTokens=12 (原 8). 某些模型对短 prompt 返回空, 调用未抛错即视为可用
          const __t = await chatCompletion({ system: "You are a concise assistant. Reply with exactly one short word.", user: "Reply with the word: ready", base: __baseFull, key: __key, model: __mdl, provider: __prov, maxTokens: 32, timeoutMs: 15000 });
          result.modelOk = true;
          // 软警告: 返回空内容提示用户可能的原因
          if (!__t || (typeof __t === "string" && __t.trim() === "")) {
            result.modelEmpty = true;
            result.modelWarn = "模型返回为空, 可能是模型名拼错 / 余额限流 / 短 prompt 不响应。可换列表中其它模型再试";
          }
        } catch (e) { result.modelOk = false; result.modelError = e.message; }
      } else {
        result.modelError = result.authError || result.networkError;
      }
      result.latencyMs = Date.now() - t0;
      result.ok = result.networkOk && result.authOk && result.modelOk;
      send(res, 200, 'application/json', JSON.stringify(result));
    });
    return;
  }
  if ((req.method === 'GET' || req.method === 'POST') && req.url === '/api/config/models') {
    let raw = '';
    req.on('data', c => raw += c);
    (async () => {
      await new Promise(r => req.on('end', r));
      let base = apiBase();
      let key = apiKey();
      let prov = provider();
      if (req.method === 'POST') {
        try {
          const body = JSON.parse(raw || '{}');
          if (body.provider && runtimeConfig.providerMeta(body.provider)) prov = body.provider;
          if (body.baseUrl) base = String(body.baseUrl).trim().replace(/\/$/, '');
          if (body.apiKey) key = String(body.apiKey).trim();
          if (body.openaiBaseUrl) base = String(body.openaiBaseUrl).trim().replace(/\/$/, '');
          if (body.openaiApiKey) key = String(body.openaiApiKey).trim();
        } catch (_) {}
      }
      if (!base || !key) return send(res, 400, 'application/json', JSON.stringify({ ok: false, error: '尚未填入 BASE_URL 或 Key，请先在表单填写再拉取', provider: prov }));
      const meta = runtimeConfig.providerMeta(prov) || {};
      const listEndpoint = (meta.listEndpoint === undefined ? '/models' : meta.listEndpoint);
      const listAuth = meta.listAuth || 'bearer';
      const listResponse = meta.listResponse || 'openai';
      if (listEndpoint === null) {
        return send(res, 200, 'application/json', JSON.stringify({
          ok: true, unsupported: true,
          provider: prov,
          reason: '该服务不暴露实时模型列表端点，已加载预设模型',
          hint: '可以从下方选择预设模型，或在上方输入框手动填入模型名',
          preset: meta.models || []
        }));
      }
      function buildHeaders() {
        if (listAuth === 'anthropic') return { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
        return { 'Authorization': 'Bearer ' + key };
      }
      const endpoints = [listEndpoint];
      if (listEndpoint === '/models') endpoints.push('/v1/models');
      if (listEndpoint === '/v1/models') endpoints.push('/models');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      let lastNetErr = null;
      for (const ep of endpoints) {
        const url = base + ep;
        let r;
        try {
          r = await fetch(url, { method: 'GET', signal: ctrl.signal, headers: buildHeaders() });
        } catch (netErr) {
          clearTimeout(timer);
          const cause = netErr.cause || {};
          const detail = cause.code || cause.message || netErr.message || 'network unreachable';
          return send(res, 200, 'application/json', JSON.stringify({
            ok: false, status: 0, networkError: true, provider: prov,
            error: '网络不通，无法连接 ' + url + ' · ' + detail,
            hint: '检查网络、本机代理、或 BASE_URL 是否正确（结尾要带 /v1 /v3 /v4 ）',
            preset: meta.models || []
          }));
        }
        if (r.ok) {
          clearTimeout(timer);
          const data = await r.json().catch(() => ({}));
          let models = [];
          if (listResponse === 'volces') {
            const arr = Array.isArray(data.data) ? data.data : (Array.isArray(data.models) ? data.models : []);
            models = arr.map(function (m) {
              if (typeof m === 'string') return { id: m, source: 'endpoint' };
              return { id: (m.id || m.name || '').toString(), model: (m.model && (m.model.name || m.model.id)) || null, source: 'endpoint' };
            }).filter(function (m) { return m.id; });
          } else {
            const arr = Array.isArray(data.data) ? data.data : (Array.isArray(data.models) ? data.models : []);
            models = arr.map(function (m) {
              if (typeof m === 'string') return { id: m, source: 'live' };
              return { id: (m.id || m.name || '').toString(), source: 'live' };
            }).filter(function (m) { return m.id; });
          }
          const seen = new Set();
          models = models.filter(function (m) { if (seen.has(m.id)) return false; seen.add(m.id); return true; });
          models.sort(function (a, b) { return a.id.localeCompare(b.id); });
          return send(res, 200, 'application/json', JSON.stringify({
            ok: true, provider: prov, endpoint: url, auth: listAuth, response: listResponse,
            models: models.map(function (m) { return m.id; }),
            details: models, count: models.length,
            preset: meta.models || []
          }));
        }
        if (r.status === 404) {
          lastNetErr = { status: 404, url: url, hint: '该路径不存在（HTTP 404）' };
          continue;
        }
        clearTimeout(timer);
        const data = await r.json().catch(() => ({}));
        const errInfo = data.error || {};
        const msg = errInfo.message || errInfo.type || ('HTTP ' + r.status);
        let hint = '';
        if (r.status === 401) hint = 'Key 无效或被拒，检查 API_KEY 是否复制完整';
        else if (r.status === 403) hint = 'Key 权限不足，可能未开通对应模型权限';
        else if (r.status === 429) hint = '请求频率过高，等几秒再试';
        else if (r.status >= 500) hint = '服务端错误，稍后重试';
        return send(res, 200, 'application/json', JSON.stringify({
          ok: false, status: r.status, provider: prov, endpoint: url,
          error: msg, hint: hint,
          preset: meta.models || []
        }));
      }
      clearTimeout(timer);
      return send(res, 200, 'application/json', JSON.stringify({
        ok: true, unsupported: true, provider: prov,
        reason: '该服务不暴露实时模型列表端点（已尝试 ' + endpoints.length + ' 个路径）',
        tried: endpoints.map(function (ep) { return base + ep; }),
        hint: '可以从下方选择预设模型，或在上方输入框手动填入模型名',
        preset: meta.models || []
      }));
    })();
    return;
  }
  if (req.method === 'GET' && req.url === '/api/health') {
    return send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ok:true, provider: apiBase() ? provider() : 'demo', model: model(), configured: Boolean(apiBase() && apiKey()), media:{image:Boolean(mediaUrl('image')),video:Boolean(mediaUrl('video')),audio:Boolean(mediaUrl('audio'))}}));
  }
  if (req.method === 'POST' && req.url === '/api/media/mock') { let raw=''; req.on('data',c=>raw+=c); req.on('end',()=>{try{const input=JSON.parse(raw||'{}');const type=input.type||'image';if(!['image','video','audio'].includes(type))return send(res,400,'application/json',JSON.stringify({error:'invalid media type'}));send(res,200,'application/json; charset=utf-8',JSON.stringify({type,path:`mock://${type}/${Date.now()}`,url:`mock://${type}/${Date.now()}`,prompt:input.prompt||'',duration:Number(input.duration||0),provider:'local-mock',model:'mock-v1'}));}catch(e){send(res,400,'application/json',JSON.stringify({error:e.message}))}});return; }
  if (req.method === 'POST' && req.url === '/api/media/openai') {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', async () => {
      try {
        const input = JSON.parse(raw || '{}');
        if (!apiBase() || !apiKey()) return send(res, 400, 'application/json', JSON.stringify({error:'Configure API base URL and key'}));
        if (!['image','audio'].includes(input.type)) return send(res, 400, 'application/json', JSON.stringify({error:'Invalid media type'}));
        const selectedModel = input.model || (input.type === 'audio' ? process.env.AUDIO_MODEL : process.env.IMAGE_MODEL);
        if (!selectedModel) return send(res, 400, 'application/json', JSON.stringify({error:'Configure media model'}));
        const body = input.type === 'image'
          ? {model:selectedModel, prompt:input.prompt, n:1, size:input.size || '1024x1024'}
          : {model:selectedModel, input:input.text || input.prompt, voice:input.voice || 'alloy', response_format:'mp3'};
        const endpoint = input.type === 'image' ? '/images/generations' : '/audio/speech';
        const upstream = await fetch(`${apiBase()}/chat/completions`, {method:'POST', signal:AbortSignal.timeout(120000), headers:{'Content-Type':'application/json', Authorization:'Bearer ' + apiKey()}, body:JSON.stringify(body)});
        const media = await require('./media-output').saveMediaResponse(upstream, input.type, path.join(__dirname,'outputs','media'));
        const saved = {...media, id:require('node:crypto').randomUUID(), prompt:input.prompt || input.text, model:selectedModel, createdAt:new Date().toISOString()};
        const assets = readAssets();
        assets.push(saved);
        writeAssets(assets);
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(saved));
      } catch (error) { send(res, 502, 'application/json', JSON.stringify({error:error.message})); }
    });
    return;
  }
  if (req.method === 'GET' && /^\/media\/[a-f0-9-]+\.(png|jpg|webp|mp3)$/.test(req.url)) {
    const file = path.join(__dirname,'outputs','media',path.basename(req.url));
    if (!fs.existsSync(file)) return send(res,404,'text/plain','Not found');
    const mime = {'.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.mp3':'audio/mpeg'}[path.extname(file)];
    return send(res,200,mime,fs.readFileSync(file));
  }
  if (req.method === 'GET' && req.url === '/api/assets') return send(res, 200, 'application/json; charset=utf-8', JSON.stringify(readAssets()));
  if (req.method === 'POST' && req.url === '/api/media/generate') { let raw=''; req.on('data',c=>raw+=c); req.on('end',async()=>{try{const input=JSON.parse(raw); const endpoint=mediaUrl(input.type); if(!endpoint) return send(res,400,'application/json',JSON.stringify({error:`未配置 ${input.type} 媒体供应商`})); const upstream=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}); const result=await upstream.json(); if(!upstream.ok)return send(res,502,'application/json',JSON.stringify({error:result.error||'媒体供应商请求失败'})); const asset={...result,type:input.type,prompt:input.prompt,project:input.project,scene:input.scene,duration:input.duration}; if(asset.path||asset.url){const all=readAssets(); const saved={...asset,id:Date.now().toString(),createdAt:new Date().toISOString()}; all.push(saved); writeAssets(all); return send(res,200,'application/json; charset=utf-8',JSON.stringify(saved));} send(res,502,'application/json',JSON.stringify({error:'媒体服务未返回 path 或 url'}));}catch(e){send(res,502,'application/json',JSON.stringify({error:e.message}))}}); return; }
  if (req.method === 'GET' && req.url === '/api/timeline') return send(res, 200, 'application/json; charset=utf-8', JSON.stringify(readTimeline()));
  if (req.method === 'GET' && req.url === '/api/export/timeline') { res.writeHead(200, {'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="timeline.json"'}); return res.end(JSON.stringify({version:1,project:readProject().project||{},tracks:readTimeline()},null,2)); }
  if (req.method === 'GET' && req.url === '/api/export/srt') { const stamp=s=>{const ms=Math.max(0,Math.round(Number(s||0)*1000)),h=Math.floor(ms/3600000),m=Math.floor(ms%3600000/60000),sec=Math.floor(ms%60000/1000),mill=ms%1000;return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')},${String(mill).padStart(3,'0')}`};const lines=readTimeline().filter(x=>x.subtitle && (x.track==='subtitle' || x.track==='audio')).sort((a,b)=>a.start-b.start).map((x,i)=>`${i+1}\n${stamp(x.start)} --> ${stamp(Number(x.start)+Number(x.duration||3))}\n${x.subtitle}\n`);res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Content-Disposition':'attachment; filename="subtitles.srt"'});return res.end(lines.join('\n')); }
  if (req.method === 'POST' && req.url === '/api/timeline') { let raw=''; req.on('data',c=>raw+=c); req.on('end',()=>{try{const item=JSON.parse(raw); if(item.start===undefined||!item.assetId) return send(res,400,'application/json','{"error":"assetId and start are required"}'); const all=readTimeline(); const saved={...item,id:Date.now().toString()}; all.push(saved); all.sort((a,b)=>a.start-b.start); writeTimeline(all); send(res,201,'application/json; charset=utf-8',JSON.stringify(saved));}catch(e){send(res,400,'application/json',JSON.stringify({error:e.message}))}}); return; }
  if (req.method === 'DELETE' && req.url.startsWith('/api/timeline/')) { const id=req.url.slice('/api/timeline/'.length); const all=readTimeline(); const next=all.filter(item=>item.id!==id); if(next.length===all.length)return send(res,404,'application/json',JSON.stringify({error:'clip not found'})); writeTimeline(next); return send(res,200,'application/json',JSON.stringify({deleted:id})); }
  if (req.method === 'PUT' && req.url.startsWith('/api/timeline/')) { const id=req.url.slice('/api/timeline/'.length); let raw=''; req.on('data',c=>raw+=c); req.on('end',()=>{try{const patch=JSON.parse(raw||'{}');const all=readTimeline();const index=all.findIndex(item=>item.id===id);if(index<0)return send(res,404,'application/json',JSON.stringify({error:'clip not found'}));const allowed=['assetId','start','duration','track','scene','subtitle'];for(const key of allowed)if(patch[key]!==undefined)all[index][key]=patch[key];all.sort((a,b)=>a.start-b.start);writeTimeline(all);send(res,200,'application/json; charset=utf-8',JSON.stringify(all.find(item=>item.id===id)));}catch(e){send(res,400,'application/json',JSON.stringify({error:e.message}))}});return; }
  if (req.method === 'GET' && req.url === '/api/project') return send(res, 200, 'application/json; charset=utf-8', JSON.stringify(readProject()));
  if (req.method === 'GET' && req.url === '/api/export/markdown') {
    const wizState = wizardStore.readState();
    const title = (wizState.project && wizState.project.name) || readProject().project?.name || '未命名项目';
    const idea = (wizState.project && wizState.project.idea) || readProject().project?.idea || '';
    const sections = [];
    if (idea) sections.push('> ' + idea);
    const grouped = {};
    for (const a of (wizState.assets || [])) {
      if (!grouped[a.type]) grouped[a.type] = [];
      grouped[a.type].push(a);
    }
    const titles = { world:'世界观', character:'人物档案', outline:'故事大纲', chapter:'章节', polish:'精修', screenplay:'剧本', storyboard:'分镜', visual:'视觉资产', audio:'配音' };
    const fieldLabels = {
      era:'时代', geography:'地理', rules:'规则', conflict:'核心冲突', tone:'基调',
      themes:'主题思想', motifs:'意象母题', culturalNotes:'文化细节', foreshadowingSeeds:'伏笔种子', keyLocations:'关键场所',
      name:'姓名', basics:'基础信息', appearance:'外貌', defaultCostume:'默认服饰', voice:'基础音色',
      personality:'性格', backstory:'背景与经历', motivation:'动机', arc:'成长弧线',
      stageEarly:'早期形象', stageMiddle:'中期形象', stageLate:'后期形象',
      voiceVariants:'音色变化', relationships:'人物关系', abilities:'能力', weaknesses:'弱点', secrets:'秘密',
      structure:'结构', summary:'一句话概要', chapters:'章节清单', characterArcs:'角色弧线', foreshadowingPlan:'伏笔计划', keyBeats:'关键节拍',
      content:'正文', scenes:'场景', plotBeats:'情节节拍', characterDevelopment:'角色心理', foreshadowingPlanted:'本章伏笔', foreshadowingPaid:'本章揭示',
      notes:'精修要点', pacing:'节奏', consistency:'一致性', style:'风格建议', dialogue:'对白建议', atmosphere:'氛围设计',
      chapterId:'关联章节', sceneId:'场景编号', location:'场所', timeOfDay:'时段', charactersInScene:'登场角色',
      action:'详细动作', subtext:'潜台词', cameraNotes:'镜头建议', transitions:'转场', emotionalTone:'情绪基调',
      shotNumber:'镜号', shotType:'景别', cameraMovement:'运镜', duration:'时长', charactersInShot:'登场角色（含阶段）',
      visualPrompt:'画面提示词', lighting:'光影', colorPalette:'色调', composition:'构图方式', audio:'声音设计',
      storyboardId:'关联分镜', prompt:'画面提示词', characterRefs:'角色引用', costumeRefs:'服饰引用', aspectRatio:'画幅', moodBoard:'情绪基调',
      characterId:'角色或 narrator', text:'文案', emotion:'情绪', delivery:'演绎', breathCues:'呼吸提示', context:'情境',
      role:'身份', goal:'目标', turn:'转折', act:'幕次', model:'模型', path:'路径'
    };
    const bigContent = new Set(['chapter']);
    const skipFields = new Set(['chapterId','sceneId','storyboardId','characterId','path','model']);
    for (const [type, assets] of Object.entries(grouped)) {
      sections.push('## ' + (titles[type] || type));
      for (const a of assets) {
        sections.push('### ' + ((a.fields && (a.fields.title || a.fields.name)) || a.summary || a.id));
        for (const [k, v] of Object.entries(a.fields || {})) {
          if (skipFields.has(k)) continue;
          const label = fieldLabels[k] || k;
          if (k === 'content' && bigContent.has(type)) { sections.push(''); sections.push(String(v)); sections.push(''); }
          else if (k === 'prompt' && type === 'visual') { sections.push(''); sections.push('> ' + String(v)); sections.push(''); }
          else if (k === 'dialogue' && type === 'screenplay') { sections.push(''); sections.push('> ' + String(v).replace(/\n/g, '\n> ')); sections.push(''); }
          else sections.push('- **' + label + '**: ' + String(v).replace(/\n/g, ' / '));
        }
        sections.push('');
      }
    }
    const legacyProject = readProject();
    for (const [stage, content] of Object.entries(legacyProject.stages || {})) {
      sections.push('## ' + stage + '\n\n' + (content || '（暂无内容）'));
    }
    sections.push('## 版本记录');
    sections.push((legacyProject.versions || []).map((v, i) => '- ' + (i+1) + '. ' + v.savedAt).join('\n'));
    const md = '# ' + title + '\n\n' + sections.join('\n\n');
    res.writeHead(200, {'Content-Type':'text/markdown; charset=utf-8','Content-Disposition':'attachment; filename="' + encodeURIComponent(title) + '.md"'});
    return res.end(md);
  }
  if (req.method === 'POST' && req.url === '/api/project') {
    let raw=''; req.on('data', c => raw += c); req.on('end', () => { try { const incoming=JSON.parse(raw); const saved=mergeProject(readProject(),incoming); repository.writeState(saved); send(res,200,'application/json; charset=utf-8',JSON.stringify(saved)); } catch(e) { send(res,400,'application/json',JSON.stringify({error:e.message})); } }); return;
  }
  if (req.method === 'POST' && req.url === '/api/assets') {
    let raw=''; req.on('data', c => raw += c); req.on('end', () => { try { const item=JSON.parse(raw); if (!item.type || !item.path) return send(res,400,'application/json','{"error":"type and path are required"}'); const assets=readAssets(); const saved={...item,id:Date.now().toString(),createdAt:new Date().toISOString()}; assets.push(saved); writeAssets(assets); send(res,201,'application/json; charset=utf-8',JSON.stringify(saved)); } catch(e) { send(res,400,'application/json',JSON.stringify({error:e.message})); } }); return;
  }
  if (req.method === 'POST' && req.url === '/api/generate') {
    let raw = ''; req.on('data', chunk => raw += chunk); req.on('end', async () => {
      let input = {}; try { input = JSON.parse(raw || '{}'); } catch {}
      if (!apiBase() || !apiKey()) {
        const content = `【${input.stage || '创作'}】\n\n本地演示初稿。\n\n创作灵感：${input.context?.idea || ''}\n\n配置 OPENAI_BASE_URL 与 OPENAI_API_KEY 后将调用真实模型。`;
        return send(res, 200, 'application/json; charset=utf-8', JSON.stringify({content, model: 'local-demo', version: '1'}));
      }
      try {
        const prompt = `你是长篇小说与影视内容总编。当前阶段：${input.stage}\n项目上下文：${JSON.stringify(input.context)}\n请生成可直接编辑的中文内容，保持人物、世界观和前文一致。`;
        const override = (input.params && typeof input.params === 'object') ? input.params : {};
        const content = await chatCompletion({
          system: '你是严谨的中文内容创作助手。',
          user: prompt,
          temperature: override.temperature,
          maxTokens: override.maxTokens,
          topP: override.topP,
          frequencyPenalty: override.frequencyPenalty,
          presencePenalty: override.presencePenalty,
          timeoutMs: override.timeoutMs
        });

        return send(res, 200, 'application/json; charset=utf-8', JSON.stringify({content, model: model(), provider: provider(), version: provider() === 'anthropic' ? 'anthropic-messages' : 'openai-compatible'}));
      } catch (error) { return send(res, 502, 'application/json', JSON.stringify({error: error.message})); }
    }); return;
  }
  const pathOnly = (req.url || '/').split('?')[0];
  const requested = pathOnly === '/' ? '/welcome.html' : pathOnly;
  const publicPages = new Set(['/welcome.html', '/welcome.js', '/workspace.html', '/workspace.js', '/workspace-studio.js', '/workspace-jobs.js', '/timeline.js', '/wizard.html', '/studio.html', '/studio-live.html', '/timeline.html', '/index.html']);
  if (req.method !== 'GET' || !publicPages.has(requested)) return send(res, 404, 'text/plain', 'Not found');
  const file = path.join(__dirname, requested.replace(/^\/+/, ''));
  if (!file.startsWith(__dirname) || !fs.existsSync(file)) return send(res, 404, 'text/plain', 'Not found');
  const type = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.json') ? 'application/json' : 'text/html';
  send(res, 200, type + '; charset=utf-8', fs.readFileSync(file));
}
server.listen(port, '127.0.0.1', () => console.log(`Narrative Studio: http://localhost:${port}`));
  try { let _mt = fs.statSync(__filename).mtimeMs; setInterval(function () { try { const mt = fs.statSync(__filename).mtimeMs; if (mt !== _mt) { console.log('[hot-reload] server.js changed, exiting for restart'); process.exit(0); } } catch (e) {} }, 1500); } catch (e) {}

