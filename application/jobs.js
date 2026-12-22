// Durable, project-scoped model checkpoints. Only completed provider responses
// are reused, and only for an identical prompt, source, code and model setup.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { AsyncLocalStorage } = require('node:async_hooks');
const repo = require('../project-repository');
const {domainSourceFiles}=require('../scripts/source-snapshot.cjs');
const scope = new AsyncLocalStorage(), active = new Map();
const RETRY_STAGES = new Set(['local-inventory-repair']);
const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const GENERATION_FILES=[
 'server.js','text-model.js','project-repository.js','novel-jobs.js','novel-domain.js',
 'story-state.js','story-context.js','story-declarations.js','story-thread-plan.js','story-character-plan.js','story-novel.js','story-event-protocol.js','story-workflow.js',
 'novel-generation.js','novel-structure.js','novel-discovery.js','novel-state-verdict.js','novel-inventory-review.js','novel-inventory-events.js','novel-repair.js','novel-evidence.js','novel-audit.js','novel-review.js',
 'novel_engine/worker.py','novel_engine/evidence.py','scripts/source-snapshot.cjs'
];
function codeVersion(){return hash([...GENERATION_FILES,...domainSourceFiles(path.resolve(__dirname,'..'))].sort().map(f=>[f,fs.readFileSync(path.join(__dirname,'..',f),'utf8')]));}
function error(message, status = 409) { return Object.assign(new Error(message), {status, jobControl:true}); }
function file(id) { if(!/^[a-f0-9-]{36}$/.test(id)) throw error('生成任务不存在。',404); return path.join(repo.jobDirectory(),id+'.json'); }
function save(job) { const running=active.get(job.projectId);if(running?.id===job.id){job.activeMs=(job.activeMs||0)+Date.now()-running.started;running.started=Date.now();} const f=file(job.id);fs.mkdirSync(path.dirname(f),{recursive:true});const tmp=f+'.'+randomUUID()+'.tmp';job.updatedAt=new Date().toISOString();fs.writeFileSync(tmp,JSON.stringify(job));fs.renameSync(tmp,f); }
function read(id) { try{return JSON.parse(fs.readFileSync(file(id),'utf8'));}catch(e){if(e.code==='ENOENT')throw error('生成任务不属于当前项目。',404);throw e;} }
function publicJob(j) {
  const running=active.get(j.projectId)?.id===j.id;
  const completedScenes=new Set(j.entries.filter(e=>e.ok&&/^chapter-scene-\d+(?:-lookup-\d+)?$/.test(e.stage)).flatMap(e=>{try{return typeof JSON.parse(e.value).content==='string'?[e.stage.match(/^chapter-scene-(\d+)/)[1]]:[];}catch{return [];}})).size;
  return {id:j.id,projectId:j.projectId,step:j.body.step,operation:j.body.chapterOperation==='rewrite'?'整章重写':j.body.chapterOperation==='revise'?'局部修订':j.body.repairScope?'局部修复 · '+({summary:'摘要',state:'人物与世界状态',threads:'伏笔'}[j.body.repairScope]||''):j.body.reextractDraftId?'保留正文重核':j.body.rewriteDraftId?'修订正文':'生成候选',
    ...(j.body.writingMode?{writingMode:j.body.writingMode}:{}),
    status:j.status==='running'&&!running?'interrupted':j.status,stage:j.stage,createdAt:j.createdAt,updatedAt:j.updatedAt,error:j.error||'',errorStatus:j.errorStatus,maxCalls:j.maxCalls,calls:(j.calls||[]).map(c=>!running&&c.status==='running'?{...c,status:'interrupted'}:c),reused:j.reused||0,
    completedSteps:j.entries.filter(e=>e.ok).length,completedScenes,modelCheckpoints:j.entries.filter(e=>e.ok&&e.kind!=='worker').length,workerCheckpoints:j.entries.filter(e=>e.ok&&e.kind==='worker').length,restartFrom:j.restartFrom||null,activeMs:(j.activeMs||0)+(running?Date.now()-active.get(j.projectId).started:0),result:j.result||null,
    usage:{input:j.calls.reduce((n,c)=>n+(c.usage?.input||0),0),output:j.calls.reduce((n,c)=>n+(c.usage?.output||0),0),unknown:j.calls.filter(c=>!c.usage).length},costNote:'用量来自供应商；未返回用量的调用标为未知。未配置价格，不估算金额。'};
}
function list() { const dir=repo.jobDirectory();return fs.existsSync(dir)?fs.readdirSync(dir).filter(f=>f.endsWith('.json')).map(f=>read(f.slice(0,-5))).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,30).map(publicJob):[]; }
function context() { return scope.getStore(); }
function draftsFingerprint(state,step){return hash(state.drafts[step]||[]);}
function hasCommittedDrafts(j,state){const drafts=state.drafts[j.body.step]||[];return drafts.length>0&&drafts.every(d=>d.generation?.jobId===j.id);}
function checkDrafts(j,state){if(j.draftsFingerprint!==draftsFingerprint(state,j.body.step)&&!hasCommittedDrafts(j,state))throw error('本步骤待审稿已修改或替换，本次任务不能覆盖，请新建任务。');}
function check() { const c=context();if(c?.signatureCheck&&!c.signatureCheck())throw error('模型设置已变化，请新建任务。');if(c?.controller.signal.aborted)throw error('任务已暂停，已完成步骤已保存。');if(c)checkDrafts(c.job,repo.readState()); }
function promptMetadata(prompt){
  const template=prompt.template,templates=require('../story-domain/model/prompt-templates').entries;
  // Store only an identity and digest; source text and arbitrary metadata stay
  // out of the public call ledger. Older/legacy prompts have no template.
  const valid=template&&!Array.isArray(template)&&typeof template.id==='string'&&Object.hasOwn(templates,template.id)&&Number.isSafeInteger(template.version)&&template.version>0;
  return {promptHash:hash(prompt),...(valid?{template:{id:template.id,version:template.version}}:{})};
}
async function invoke(fn,promptOrFactory,stage) {
  const factory=typeof promptOrFactory==='function',c=context();
  if(!c)return fn(factory?promptOrFactory({},{replay:false}):promptOrFactory);
  check();const {job}=c,index=c.cursor++,entry=job.entries[index];
  // Replaying a completed response must rebuild its original prompt, even if
  // the user increased the job budget. Only new calls see the current balance.
  if(factory&&entry&&!entry.allocation)throw error('保存步骤缺少原始调用预算，请新建生成任务。');
  const allocation=factory?structuredClone(entry?.allocation||{callsRemaining:Math.max(0,job.maxCalls-job.calls.length)}):undefined;
  const prompt=factory?promptOrFactory(structuredClone(allocation),{replay:Boolean(entry)}):promptOrFactory,key=hash({stage,prompt});
  if(entry){if(entry.key!==key)throw error('保存步骤与当前输入不一致，请新建生成任务。');job.reused++;if(entry.ok)return structuredClone(entry.value);throw Object.assign(new Error(entry.error.message),entry.error);}
  if(job.calls.length>=job.maxCalls)throw error('已达到调用上限，增加预算后可继续。');
  const effectiveAllocation=factory?structuredClone(prompt.allocation??allocation):undefined;
  job.stage=stage;const call={stage,status:'running',startedAt:new Date().toISOString(),...promptMetadata(prompt),...(factory?{allocation:effectiveAllocation}: {})};job.calls.push(call);save(job);
  const started=Date.now();
  try{
    const value=await fn({...prompt,signal:c.controller.signal,onUsage:usage=>{call.usage=usage;},onDiagnostics:diagnostics=>{call.responseDiagnostics=structuredClone(diagnostics);}});
    call.status='completed';call.durationMs=Date.now()-started;
    job.entries.push({key,kind:'model',stage,ok:true,value:structuredClone(value),...(factory?{allocation:effectiveAllocation}: {})});save(job);check();return value;
  }catch(e){
    if(call.status!=='completed'){call.status=c.controller.signal.aborted?'interrupted':'failed';call.durationMs=Date.now()-started;
      if(!c.controller.signal.aborted&&!e.jobControl)job.entries.push({key,kind:'model',stage,ok:false,error:{message:e.message,retryable:!!e.retryable,unsupportedFormat:!!e.unsupportedFormat,status:e.status},...(factory?{allocation:effectiveAllocation}: {})});save(job);}
    if(c.controller.signal.aborted)throw error('任务已暂停，已完成步骤已保存。');throw e;
  }
}
function workerInput(payload){
  if(payload.action!=='prepare')return payload;
  // prepare does not read conversations, timestamps, draft buffers or history.
  // Binding those incidental fields would make an otherwise identical restart
  // diverge just because the user chatted while the job was paused.
  const state=payload.state;
  const authorLed = payload.authorityMode === 'author-led';
  return {...payload,state:{project:state.project,novelSettings:state.novelSettings,assets:state.assets.map(a=>({id:a.id,type:a.type,revision:a.revision,stale:a.stale,fields:a.fields,data:a.data,...(authorLed&&a.source==='ai'?{source:a.source}:{})}))}};
}
async function invokeWorker(fn,payload){
  const c=context();if(!c)return fn(payload);
  check();const {job}=c,key=hash({kind:'worker',payload:workerInput(payload)}),index=c.cursor++,entry=job.entries[index];
  if(entry){if(entry.kind!=='worker'||entry.key!==key)throw error('保存的资料处理步骤与当前输入不一致，请新建任务。');job.reused++;if(entry.ok)return structuredClone(entry.value);throw Object.assign(new Error(entry.error.message),entry.error);}
  job.stage='worker-'+payload.action;save(job);let saved=false;
  const metadata={action:payload.action,rawInputHash:typeof payload.raw==='string'?hash(payload.raw):null};
  try{const value=await fn(payload);job.entries.push({key,kind:'worker',...metadata,ok:true,value:structuredClone(value)});saved=true;save(job);check();return value;}
  catch(e){if(!saved&&!c.controller.signal.aborted&&!e.jobControl){job.entries.push({key,kind:'worker',...metadata,ok:false,error:{message:e.message,status:e.status,retryable:!!e.retryable,workerFailure:!!e.workerFailure,workerValidation:!!e.workerValidation}});save(job);}if(c.controller.signal.aborted)throw error('任务已暂停，已完成步骤已保存。');throw e;}
}
function metrics(){const c=context();return c?{jobId:c.job.id,actualModelCalls:c.job.calls.length,checkpointReuses:c.job.reused,usage:publicJob(c.job).usage}:{};}
function bound(body,state){const id=body.reextractDraftId||body.rewriteDraftId||body.repairDraftId;return id?hash(state.drafts.chapter?.find(d=>d.id===id)||null):null;}
function assertSource(j,novel,modelSignature){const s=repo.readState();if(j.source!==novel.fingerprint(s)||(j.bound!==bound(j.body,s)&&!hasCommittedDrafts(j,s))||j.code!==codeVersion()||j.model!==modelSignature)throw error('作品资料、来源草稿、程序或模型设置已变化，请新建任务。');checkDrafts(j,s);}
function rewindFailure(j){
  const last=j.entries.at(-1);if(!last||last.ok&&j.status!=='failed')return;
  let from=j.entries.length-1,scoped=false;
  // Only explicitly supported semantic failures may rewind a local repair.
  // Processing failures retain the provider response and retry the processor.
  if(j.status==='failed'&&RETRY_STAGES.has(j.retryStage)&&!last.error?.workerFailure){
    for(let i=from;i>=0;i--){const entry=j.entries[i];if(entry.kind!=='worker'&&entry.ok&&entry.stage===j.retryStage){from=i;scoped=true;break;}}
  }
  // A processing outage should retry the processor. A deterministic validation
  // rejection must re-ask the model that supplied that exact raw input, rather
  // than replaying the same malformed JSON forever. Thread selection can occur
  // between core extraction and parsing, so "last model call" is insufficient.
  if(!scoped&&last.kind==='worker'&&!last.error?.workerFailure&&(last.ok||last.error?.workerValidation)&&last.rawInputHash){
    let found=false;
    for(let i=from-1;i>=0;i--){const e=j.entries[i];if(e.kind!=='worker'&&e.ok&&typeof e.value==='string'&&hash(e.value)===last.rawInputHash&&(last.action!=='parse'||['metadata','generate'].includes(e.stage))){from=i;found=true;break;}}
    // Local repairs compile a full candidate from replacements, so the final
    // parse input is not byte-identical to the provider's small patch object.
    if(!found&&last.action==='parse')for(let i=from-1;i>=0;i--){const e=j.entries[i];if(e.kind!=='worker'&&e.ok&&/^local-.*-repair$/.test(e.stage||'')){from=i;break;}}
  }
  j.restartFrom={checkpointIndex:from,kind:j.entries[from].kind||'model',stage:j.entries[from].stage||'worker-'+j.entries[from].action};
  // Keep rejected native responses for diagnosis; resuming never edits them.
  (j.supersededCheckpoints||=[]).push({from,at:new Date().toISOString(),entries:structuredClone(j.entries.slice(from))});
  j.entries.splice(from);
}
function launch(j,novel,complete,modelSignature){
  const pid=repo.currentId();if(active.has(pid))throw error('本项目已有正在运行的生成任务。');assertSource(j,novel,modelSignature);
  rewindFailure(j);
  delete j.retryStage;
  for(const c of j.calls)if(c.status==='running')c.status='interrupted';
  j.status='running';j.error='';j.reused=0;save(j);
  const execution={id:j.id,job:j,cursor:0,controller:new AbortController(),started:Date.now(),signatureCheck:complete.guard};active.set(pid,execution);
  const heartbeat=setInterval(()=>save(j),3000);heartbeat.unref?.();
  execution.promise=scope.run(execution,async()=>{
    try{
      const existing=repo.readState().drafts[j.body.step]?.filter(d=>d.generation?.jobId===j.id);
      const result=existing?.length?{source:'ai',drafts:existing}:await novel.generate(j.body,complete);
      check();j.result={draftIds:result.drafts.map(d=>d.id)};j.status='completed';j.stage='complete';
    }catch(e){j.status=execution.cancelled?'cancelled':e.jobControl?'paused':'failed';j.error=String(e.message).slice(0,6000);j.errorStatus=e.status||400;
      if(j.status==='failed'&&!e.workerFailure&&!e.modelFailure&&RETRY_STAGES.has(e.retryStage))j.retryStage=e.retryStage;else delete j.retryStage;}
    finally{clearInterval(heartbeat);save(j);active.delete(pid);}
    return publicJob(j);
  });
  return publicJob(j);
}
function start(body,novel,complete,modelSignature){
  const maxCalls=Number(body.maxCalls??60);if(!Number.isInteger(maxCalls)||maxCalls<1||maxCalls>200)throw error('调用上限需为1–200。',400);
  const s=repo.readState();
  require('./novel-capabilities').checkWritingMode(body,s.chapterEngine);
  const j={id:randomUUID(),projectId:s.project.id,body,source:novel.fingerprint(s),bound:bound(body,s),draftsFingerprint:draftsFingerprint(s,body.step),code:codeVersion(),model:modelSignature,maxCalls,entries:[],calls:[],createdAt:new Date().toISOString(),activeMs:0};
  return launch(j,novel,complete,modelSignature);
}
function resume(id,maxCalls,novel,complete,signature){const j=read(id);if(j.status==='completed'||j.status==='cancelled')throw error('任务已结束。');if(maxCalls!==undefined){if(!Number.isInteger(maxCalls)||maxCalls<j.calls.length||maxCalls>200)throw error('新调用上限需不小于已用次数且不超过200。',400);j.maxCalls=maxCalls;}return launch(j,novel,complete,signature);}
function control(id,action){const j=read(id),a=active.get(repo.currentId());if(['completed','cancelled'].includes(j.status))throw error('任务已结束。');if(a?.id===id){a.cancelled=action==='cancel';a.controller.abort();return {...publicJob(a.job),status:'pausing'};}j.status=action==='cancel'?'cancelled':'paused';save(j);return publicJob(j);}
async function wait(id){const a=active.get(repo.currentId());if(a?.id===id)await a.promise;return publicJob(read(id));}
module.exports={codeVersion,start,resume,control,list,get:id=>publicJob(read(id)),invoke,invokeWorker,check,metrics,context,wait,hash};
