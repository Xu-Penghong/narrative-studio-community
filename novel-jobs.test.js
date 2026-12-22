const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const repo=require('./project-repository'),novel=require('./novel-domain');let jobs=require('./novel-jobs');
repo.setDirectory(fs.mkdtempSync(path.join(os.tmpdir(),'novel-jobs-')));
const prose='安禾查阅封签后，仍不能确定事故原因。'.repeat(40);
function fixture(){const p=repo.createProject('恢复夹具','调查事故');repo.withProject(p.project.id,()=>{const s=repo.readState();s.novelSettings={totalChapters:1,wordsPerChapter:600};s.assets=[{id:'w',type:'world',revision:1,fields:{era:'未来'},data:{era:'未来'}},{id:'c',type:'character',revision:1,fields:{name:'安禾'},data:{name:'安禾'}},{id:'o',type:'outline',revision:1,fields:{title:'封签'},data:{title:'封签',arcs:[{units:[{chapters:[{number:1,title:'封签',goal:'调查',characterIds:['c'],plotPoints:['查阅封签'],wordTarget:600}]}]}]}}];repo.writeState(s);});return p.project.id;}
function adapter(){const c=async()=>JSON.stringify({candidates:[{label:'提取',data:{chapterNumber:1,title:'封签',summary:'安禾调查事故原因，尚未证实',scenes:['档案室'],plotBeats:['查阅'],snapshots:{world:{setting:'档案室',time:'夜间',facts:['安禾查阅封签']},chapter:{majorEvents:['查阅封签'],openQuestions:['事故原因']},characters:[{characterId:'c',emotion:'谨慎',goal:'调查',relationships:{},knownFacts:['尚未查明原因'],inventoryDecisions:[],newPossessions:[]}]},threadUpdates:[],newThreads:[]}}]});c.prose=async()=>prose;c.review=async()=>'{"issues":[]}';return c;}
test('pause persists a completed real adapter step; resume reuses it and preserves project ownership',async()=>{
  const pid=fixture();await repo.withProject(pid,async()=>{
    let release,started;const ready=new Promise(r=>started=r),gate=new Promise(r=>release=r);let proseCalls=0;
    const c=adapter();c.prose=async()=>{proseCalls++;started();await gate;return prose;};
    const j=jobs.start({step:'chapter'},novel,c,'model');await ready;jobs.control(j.id,'pause');release();const paused=await jobs.wait(j.id);
    assert.equal(paused.status,'paused');assert.equal(paused.modelCheckpoints,1);assert.equal(paused.workerCheckpoints,1);assert.equal(paused.completedSteps,2);assert.equal(repo.readState().drafts.chapter,undefined);
    const other=fixture();repo.withProject(other,()=>{assert.throws(()=>jobs.get(j.id),/不属于当前项目/);assert.equal(jobs.list().length,0);});
    // Load a fresh manager to model restarting the service, with no active map.
    delete require.cache[require.resolve('./novel-jobs')];const fresh=require('./novel-jobs');jobs=fresh;
    fresh.resume(j.id,60,novel,c,'model');const done=await fresh.wait(j.id);assert.equal(done.status,'completed',done.error);assert.equal(proseCalls,1);assert.ok(done.reused>=1);assert.equal(repo.readState().drafts.chapter[0].data.content,prose);assert.equal(repo.readState().assets.length,3);
  });
});
test('budget exhaustion is recoverable and source or model changes invalidate checkpoints',async()=>{
  await repo.withProject(fixture(),async()=>{const c=adapter(),j=jobs.start({step:'chapter',maxCalls:1},novel,c,'model');const paused=await jobs.wait(j.id);assert.equal(paused.status,'paused');assert.equal(paused.calls.length,1);assert.throws(()=>jobs.resume(j.id,10,novel,c,'changed-model'),/模型设置已变化/);
    jobs.resume(j.id,10,novel,c,'model');assert.equal((await jobs.wait(j.id)).status,'completed');
    const next=jobs.start({step:'chapter',maxCalls:1},novel,c,'model');await jobs.wait(next.id);const s=repo.readState();s.project.idea+='修改';repo.writeState(s);assert.throws(()=>jobs.resume(next.id,10,novel,c,'model'),/作品资料/);
  });
});
test('only one job may run per project and cancellation remains terminal',async()=>{
  await repo.withProject(fixture(),async()=>{let release,ready;const started=new Promise(r=>ready=r),gate=new Promise(r=>release=r),c=adapter();c.prose=async()=>{ready();await gate;return prose;};const j=jobs.start({step:'chapter'},novel,c,'m');await started;assert.throws(()=>jobs.start({step:'chapter'},novel,c,'m'),/已有正在运行/);jobs.control(j.id,'cancel');release();assert.equal((await jobs.wait(j.id)).status,'cancelled');assert.throws(()=>jobs.resume(j.id,60,novel,c,'m'),/已结束/);});
});
test('a domain library edit invalidates paused generation checkpoints',async()=>{
 const relative=path.relative(os.tmpdir(),__dirname);assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative),'this mutation is allowed only inside the isolated npm source copy');
 const file=path.join(__dirname,'story-domain','policies.js'),original=fs.readFileSync(file);
 try{await repo.withProject(fixture(),async()=>{const c=adapter(),j=jobs.start({step:'chapter',maxCalls:1},novel,c,'domain-fingerprint');assert.equal((await jobs.wait(j.id)).status,'paused');fs.appendFileSync(file,'\n// synthetic code-version change\n');assert.throws(()=>jobs.resume(j.id,10,novel,c,'domain-fingerprint'),/程序|代码/);});}
 finally{fs.writeFileSync(file,original);}
});
test('local summary repair keeps prose, title, snapshots and threads byte-for-byte and never calls prose or metadata extraction',async()=>{
  await repo.withProject(fixture(),async()=>{const first=(await novel.generate({step:'chapter'},adapter())).drafts[0];let calls=0;const c=async p=>{calls++;assert.match(p.sys,/NOVEL_LOCAL_REPAIR/);return JSON.stringify({replacements:{summary:'安禾查阅封签，事故原因仍待查证。'}});};c.prose=async()=>{throw new Error('unexpected prose');};c.review=c.stateReview=c.consequenceReview=async()=>'{"issues":[]}';
    const fixed=(await novel.generate({step:'chapter',repairDraftId:first.id,repairScope:'summary'},c)).drafts[0];assert.equal(calls,1);const {summary:old,...oldRest}=first.data,{summary:updated,...newRest}=fixed.data;assert.deepEqual(newRest,oldRest);assert.notEqual(old,updated);assert.equal(fixed.generation.metadataGenerations,0);assert.equal(fixed.generation.localRepairs.length,1);assert.equal(repo.readState().assets.length,3);
  });
});
test('out-of-scope local patch is rejected without replacing the pending draft',async()=>{
  await repo.withProject(fixture(),async()=>{const first=(await novel.generate({step:'chapter'},adapter())).drafts[0];const c=async()=>JSON.stringify({replacements:{summary:'改摘要',content:'偷偷换正文'}});c.prose=async()=>prose;c.review=async()=>'{"issues":[]}';await assert.rejects(novel.generate({step:'chapter',repairDraftId:first.id,repairScope:'summary'},c),/指定字段/);assert.deepEqual(repo.readState().drafts.chapter,[first]);});
});
test('a grounded summary conflict invokes a narrow model repair without repeating core extraction',async()=>{
  await repo.withProject(fixture(),async()=>{const base=adapter();let extractions=0,repairs=0;const c=async p=>{extractions++;const m=JSON.parse(await base(p));m.candidates[0].data.summary='安禾已查明事故原因';return JSON.stringify(m);};c.prose=base.prose;c.review=base.review;
    c.stateReview=async p=>p.user.includes('安禾已查明事故原因')?JSON.stringify({issues:[{candidateIndex:0,type:'state',evidence:'安禾已查明事故原因',canonEvidence:'仍不能确定事故原因',message:'尚未证实不能写成查明'}]}):'{"issues":[]}';
    c.localRepair=async p=>{repairs++;assert.deepEqual(Object.keys(p.schema.schema.properties.replacements.properties),['summary']);return JSON.stringify({replacements:{summary:'安禾查阅封签，事故原因仍未查明'}});};
    const d=(await novel.generate({step:'chapter'},c)).drafts[0];assert.equal(extractions,1);assert.equal(repairs,1);assert.equal(d.data.content,prose);assert.equal(d.generation.metadataGenerations,1);assert.equal(d.generation.localRepairs[0].scope,'summary');
  });
});
test('a failed extraction can retry its last model decision while retaining completed prose checkpoints',async()=>{
  await repo.withProject(fixture(),async()=>{let valid=false,proseCalls=0;const base=adapter(),c=async p=>valid?base(p):'{invalid';c.prose=async()=>{proseCalls++;return prose;};c.review=base.review;
    const j=jobs.start({step:'chapter'},novel,c,'m');assert.equal((await jobs.wait(j.id)).status,'failed');valid=true;jobs.resume(j.id,60,novel,c,'m');const done=await jobs.wait(j.id);assert.equal(done.status,'completed',done.error);assert.equal(proseCalls,1);assert.ok(done.reused>=2);
  });
});
test('thread repair only changes selected current decisions and keeps other questions and prose intact',async()=>{
  const {repairThreads}=require('./novel-repair');const prior=[{id:'t1',description:'原因是否已查明',status:'open',plantedChapter:1,resolvedChapter:null,resolutionEvidence:'',developments:[]},{id:'t2',description:'另一问题',status:'open',plantedChapter:1,resolvedChapter:null,resolutionEvidence:'',developments:[]}];
  const candidates=[{label:'本章',data:{chapterNumber:2,content:'安禾仍无法确定原因。',summary:'保持摘要',threads:[{...prior[0],status:'resolved',resolvedChapter:2,resolutionEvidence:'安禾仍无法确定原因。'},prior[1]]}}];
  const complete={threadSelect:async p=>{assert.match(p.user, /"id":\s*"t1"/);assert.doesNotMatch(p.user,/"id":\s*"t2"/);return JSON.stringify({threadUpdates:[{id:'t1',resolutionDecision:'leave_open',evidenceIds:[],resolutionEvidenceId:null}]});}};
  const fixed=await repairThreads(candidates,['t1'],[],{settings:{totalChapters:2},context:{chapterPlan:{number:2},threads:prior,snapshots:{characters:[]},characterRegistry:[]}},complete,{modelCalls:0,repairs:[]},()=>{});
  assert.deepEqual(fixed[0].data.threads,prior);assert.equal(fixed[0].data.content,candidates[0].data.content);assert.equal(fixed[0].data.summary,'保持摘要');
});
test('an in-flight generation cannot overwrite a pending draft edited in another tab',async()=>{
  await repo.withProject(fixture(),async()=>{
    const state=repo.readState();state.drafts.chapter=[{id:'pending',data:{content:'原有待审稿'}}];repo.writeState(state);
    let release,started;const ready=new Promise(r=>started=r),gate=new Promise(r=>release=r),c=adapter();c.prose=async()=>{started();await gate;return prose;};
    const j=jobs.start({step:'chapter'},novel,c,'m');await ready;
    const edited=repo.readState();edited.drafts.chapter[0].data.content='另一标签页已保存的修改';repo.writeState(edited);release();
    const paused=await jobs.wait(j.id);assert.equal(paused.status,'paused');assert.match(paused.error,/待审稿已修改/);assert.equal(repo.readState().drafts.chapter[0].data.content,'另一标签页已保存的修改');
    assert.throws(()=>jobs.resume(j.id,60,novel,c,'m'),/待审稿已修改/);
  });
});
test('a paused new-generation task refuses replacing a newer draft collection',async()=>{
  await repo.withProject(fixture(),async()=>{
    const c=adapter(),j=jobs.start({step:'chapter',maxCalls:1},novel,c,'m');assert.equal((await jobs.wait(j.id)).status,'paused');
    const edited=repo.readState();edited.drafts.chapter=[{id:'newer',data:{content:'更新的候选'}}];repo.writeState(edited);
    assert.throws(()=>jobs.resume(j.id,60,novel,c,'m'),/待审稿已修改或替换/);assert.equal(repo.readState().drafts.chapter[0].id,'newer');
  });
});
test('worker failures are replayed in sequence after restart without extra model calls or incidental-state divergence',async()=>{
  await repo.withProject(fixture(),async()=>{
    let prepareCalls=0,parseCalls=0,release,started;const ready=new Promise(r=>started=r),gate=new Promise(r=>release=r);
    const runner={fingerprint:novel.fingerprint,generate:async()=>{
      const prepare={action:'prepare',step:'chapter',state:repo.readState(),chapterNumber:1,note:'固定创作要求'};
      await jobs.invokeWorker(async()=>{prepareCalls++;return {prepared:true};},prepare);
      const body=await jobs.invoke(async()=>prose,{user:'正文请求'},'prose');
      let correction='';try{await jobs.invokeWorker(async()=>{parseCalls++;throw new Error('一次临时资料处理失败');},{action:'parse',raw:'第一份真实模拟提取',prose:body});}catch(e){correction=e.message;}
      const fixed=await jobs.invoke(async()=>'{"fixed":true}',{user:'提取纠正：'+correction},'metadata');
      await jobs.invokeWorker(async()=>{parseCalls++;return {parsed:true};},{action:'parse',raw:fixed,prose:body});
      await jobs.invoke(async()=>{started();await gate;return '{"issues":[]}';},{user:'固定核查'},'state-review');
      return {drafts:[{id:'worker-replay-result'}]};
    }};
    const j=jobs.start({step:'chapter'},runner,{},'m');await ready;jobs.control(j.id,'pause');release();const paused=await jobs.wait(j.id);
    assert.equal(paused.status,'paused');assert.equal(paused.calls.length,3);assert.equal(paused.modelCheckpoints,3);assert.equal(paused.workerCheckpoints,2);
    const chatted=repo.readState();chatted.conversations.push({id:'pause-chat',role:'user',text:'不修改创作资料的会话'});chatted.history.push({action:'view-only'});repo.writeState(chatted);
    delete require.cache[require.resolve('./novel-jobs')];jobs=require('./novel-jobs');jobs.resume(j.id,60,runner,{},'m');const done=await jobs.wait(j.id);
    assert.equal(done.status,'completed',done.error);assert.equal(done.calls.length,3);assert.equal(prepareCalls,1);assert.equal(parseCalls,2);assert.equal(done.reused,6);
  });
});
test('a terminal worker failure retries processing against the saved prose instead of regenerating it',async()=>{
  await repo.withProject(fixture(),async()=>{
    let fixed=false,proseCalls=0,parseCalls=0;
    const runner={fingerprint:novel.fingerprint,generate:async()=>{
      const body=await jobs.invoke(async()=>{proseCalls++;return prose;},{user:'固定正文请求'},'prose');
      await jobs.invokeWorker(async()=>{parseCalls++;if(!fixed)throw new Error('资料处理暂不可用');return {valid:true};},{action:'parse',raw:'固定提取',prose:body});
      return {drafts:[{id:'processing-retry-result'}]};
    }};
    const j=jobs.start({step:'chapter'},runner,{},'m');assert.equal((await jobs.wait(j.id)).status,'failed');fixed=true;
    jobs.resume(j.id,60,runner,{},'m');const done=await jobs.wait(j.id);assert.equal(done.status,'completed',done.error);assert.equal(proseCalls,1);assert.equal(parseCalls,2);assert.equal(done.calls.length,1);assert.equal(done.workerCheckpoints,1);
  });
});
test('real domain processor outages preserve completed model responses and resume only the failed parse or review decode',async()=>{
  const originalPython=process.env.NARRATIVE_PYTHON;
  const restorePython=()=>{if(originalPython===undefined)delete process.env.NARRATIVE_PYTHON;else process.env.NARRATIVE_PYTHON=originalPython;};
  try{
    for(const failureAt of ['parse','inventory-review-decode'])await repo.withProject(fixture(),async()=>{
      const oldDraft={id:'pending-before-outage',data:{content:'原有待审正文'}};
      const state=repo.readState();state.drafts.chapter=[oldDraft];repo.writeState(state);
      let proseCalls=0,metadataCalls=0,inventoryReviewCalls=0;
      const base=adapter(),breakProcessor=()=>{process.env.NARRATIVE_PYTHON=path.join(os.tmpdir(),'missing-novel-python-'+path.basename(repo.jobDirectory()),'python-does-not-exist.exe');};
      const c=async p=>{metadataCalls++;const result=await base(p);if(failureAt==='parse')breakProcessor();return result;};
      c.prose=async()=>{proseCalls++;return prose;};c.review=base.review;
      if(failureAt==='inventory-review-decode')c.inventoryReview=async()=>{
        inventoryReviewCalls++;breakProcessor();return JSON.stringify({carried:{checked:true,items:[]},personalStorage:{checked:true,items:[]},workDocuments:{checked:true,items:[]}});
      };
      const j=jobs.start({step:'chapter'},novel,c,'processor-outage-model'),failed=await jobs.wait(j.id);
      assert.equal(failed.status,'failed',failureAt);assert.match(failed.error,/无法启动小说服务/);
      assert.equal(proseCalls,1);assert.equal(metadataCalls,1);assert.deepEqual(repo.readState().drafts.chapter,[oldDraft]);
      const saved=JSON.parse(fs.readFileSync(path.join(repo.jobDirectory(),j.id+'.json'),'utf8'));
      assert.equal(saved.entries.at(-1).kind,'worker');assert.equal(saved.entries.at(-1).error.workerFailure,true);
      assert.equal(saved.entries.at(-1).action,failureAt==='parse'?'parse':'decode');
      restorePython();delete require.cache[require.resolve('./novel-jobs')];jobs=require('./novel-jobs');
      jobs.resume(j.id,60,novel,c,'processor-outage-model');const done=await jobs.wait(j.id);
      assert.equal(done.status,'completed',done.error);assert.equal(done.calls.length,failed.calls.length);
      assert.equal(done.restartFrom.kind,'worker');assert.equal(done.restartFrom.stage,failureAt==='parse'?'worker-parse':'worker-decode');
      assert.equal(proseCalls,1);assert.equal(metadataCalls,1);assert.equal(inventoryReviewCalls,failureAt==='parse'?0:1);
      assert.equal(repo.readState().drafts.chapter[0].data.content,prose);assert.equal(repo.readState().assets.length,3);
    });
  }finally{restorePython();}
});
test('validation failure retries the matching core output even when a later thread model returned identical text',async()=>{
  await repo.withProject(fixture(),async()=>{
    let fixed=false,proseCalls=0,metadataCalls=0,threadCalls=0,parseCalls=0;
    const runner={fingerprint:novel.fingerprint,generate:async()=>{
      const body=await jobs.invoke(async()=>{proseCalls++;return prose;},{user:'固定正文请求'},'prose');
      const raw=await jobs.invoke(async()=>{metadataCalls++;return fixed?'{"valid":true}':'{"threadUpdates":[]}';},{user:'固定核心状态请求'},'metadata');
      await jobs.invoke(async()=>{threadCalls++;return '{"threadUpdates":[]}';},{user:'固定伏笔请求'},'thread-selection');
      await jobs.invokeWorker(async()=>{parseCalls++;if(raw!=='{"valid":true}')throw Object.assign(new Error('缺少摘要等核心字段'),{workerValidation:true});return {valid:true};},{action:'parse',raw,prose:body});
      return {drafts:[{id:'core-retry-result'}]};
    }};
    const j=jobs.start({step:'chapter'},runner,{},'m');assert.equal((await jobs.wait(j.id)).status,'failed');fixed=true;
    jobs.resume(j.id,60,runner,{},'m');const done=await jobs.wait(j.id);assert.equal(done.status,'completed',done.error);assert.equal(proseCalls,1);assert.equal(metadataCalls,2);assert.equal(threadCalls,2);assert.equal(parseCalls,2);assert.equal(done.calls.length,5);assert.equal(done.restartFrom.stage,'metadata');
  });
});
test('a semantic rejection after successful parsing can refresh its model output without losing prose',async()=>{
  await repo.withProject(fixture(),async()=>{
    let fixed=false,proseCalls=0,metadataCalls=0;
    const runner={fingerprint:novel.fingerprint,generate:async()=>{
      const body=await jobs.invoke(async()=>{proseCalls++;return prose;},{user:'固定正文请求'},'prose');
      const raw=await jobs.invoke(async()=>{metadataCalls++;return fixed?'{"summary":"仍待证实"}':'{"summary":"结论确定"}';},{user:'固定提取请求'},'metadata');
      const parsed=await jobs.invokeWorker(async()=>JSON.parse(raw),{action:'parse',raw,prose:body});
      if(parsed.summary==='结论确定')throw new Error('末阶段语义校验拒绝无据结论');return {drafts:[{id:'semantic-retry-result'}]};
    }};
    const j=jobs.start({step:'chapter'},runner,{},'m');assert.equal((await jobs.wait(j.id)).status,'failed');fixed=true;
    jobs.resume(j.id,60,runner,{},'m');const done=await jobs.wait(j.id);assert.equal(done.status,'completed',done.error);assert.equal(proseCalls,1);assert.equal(metadataCalls,2);assert.equal(done.calls.length,3);assert.equal(done.restartFrom.stage,'metadata');
  });
});
test('a persisted scoped inventory rejection resumes the latest local repair and keeps prose, core and other people checkpoints',async()=>{
  await repo.withProject(fixture(),async()=>{
    const original=repo.readState();original.drafts.chapter=[{id:'old-pending',data:{content:'原候选正文'}}];repo.writeState(original);
    let fixed=false;const calls={prose:0,metadata:0,otherPerson:0,repairs:[0,0],reviews:[0,0]};
    const runner={fingerprint:novel.fingerprint,generate:async()=>{
      const content=await jobs.invoke(async()=>{calls.prose++;return prose;},{user:'固定正文'},'prose');
      const core=await jobs.invoke(async()=>{calls.metadata++;return {summary:'保持已核实摘要'};},{user:'固定核心状态'},'metadata');
      const other=await jobs.invoke(async()=>{calls.otherPerson++;return {characterId:'other',possessions:['检修日志']};},{user:'其他人物已核实库存'},'inventory-discovery');
      let target,review;
      for(let round=0;round<2;round++){
        const raw=await jobs.invoke(async()=>{calls.repairs[round]++;return JSON.stringify({possessions:fixed&&round===1?['工作证','签字笔']:['工作证']});},{user:'仅修复target库存',round},'local-inventory-repair');
        target=await jobs.invokeWorker(async()=>({characterId:'target',...JSON.parse(raw)}),{action:'inventory',raw,characterId:'target'});
        review=await jobs.invoke(async()=>{calls.reviews[round]++;return {supported:target.possessions.includes('签字笔')};},{user:'核对target完整库存',target},'inventory-review');
      }
      if(!review.supported)throw Object.assign(new Error('两轮局部库存修复后仍有遗漏，保留其他正确字段'),{retryStage:'local-inventory-repair'});
      const saved=repo.readState(),draft={id:'scoped-result',generation:{jobId:jobs.context().job.id},data:{content,...core,characters:[other,target]}};
      saved.drafts.chapter=[draft];repo.writeState(saved);return {drafts:[draft]};
    }};
    const j=jobs.start({step:'chapter'},runner,{},'scoped-model'),failed=await jobs.wait(j.id);assert.equal(failed.status,'failed');assert.deepEqual(repo.readState().drafts.chapter,original.drafts.chapter);
    const jobFile=path.join(repo.jobDirectory(),j.id+'.json'),persisted=JSON.parse(fs.readFileSync(jobFile,'utf8'));
    assert.equal(persisted.retryStage,'local-inventory-repair');assert.equal(persisted.entries.at(-1).stage,'inventory-review');
    fixed=true;delete require.cache[require.resolve('./novel-jobs')];jobs=require('./novel-jobs');
    jobs.resume(j.id,60,runner,{},'scoped-model');const done=await jobs.wait(j.id);assert.equal(done.status,'completed',done.error);assert.equal(done.restartFrom.stage,'local-inventory-repair');
    assert.deepEqual(calls,{prose:1,metadata:1,otherPerson:1,repairs:[1,2],reviews:[1,2]});
    const saved=repo.readState().drafts.chapter[0];assert.equal(saved.data.content,prose);assert.equal(saved.data.summary,'保持已核实摘要');assert.deepEqual(saved.data.characters[0],{characterId:'other',possessions:['检修日志']});assert.deepEqual(saved.data.characters[1].possessions,['工作证','签字笔']);
    assert.equal(JSON.parse(fs.readFileSync(jobFile,'utf8')).retryStage,undefined);
  });
});
test('scoped retry hints cannot rewind paused tasks, processor failures or unapproved stages and safely fall back when absent',async()=>{
  for(const mode of ['paused','processor','unapproved','absent'])await repo.withProject(fixture(),async()=>{
    let fixed=false,coreCalls=0,repairCalls=0,processorCalls=0;
    const runner={fingerprint:novel.fingerprint,generate:async()=>{
      await jobs.invoke(async()=>{coreCalls++;return '固定核心';},{user:'固定核心'},'metadata');
      if(mode!=='absent')await jobs.invoke(async()=>{repairCalls++;return '固定局部回复';},{user:'局部库存'},'local-inventory-repair');
      await jobs.invokeWorker(async()=>{processorCalls++;if(!fixed&&mode==='processor')throw Object.assign(new Error('处理器暂不可用'),{workerFailure:true,retryStage:'local-inventory-repair'});return {valid:true};},{action:'inventory',raw:'固定局部回复'});
      if(!fixed)throw Object.assign(new Error('核对暂未通过'),{retryStage:mode==='unapproved'?'metadata':'local-inventory-repair',...(mode==='paused'?{jobControl:true}:{})});
      return {drafts:[{id:'guarded-result'}]};
    }};
    const j=jobs.start({step:'chapter'},runner,{},'guarded-model'),failed=await jobs.wait(j.id),jobFile=path.join(repo.jobDirectory(),j.id+'.json');
    assert.equal(failed.status,mode==='paused'?'paused':'failed');assert.equal(JSON.parse(fs.readFileSync(jobFile,'utf8')).retryStage,mode==='absent'?'local-inventory-repair':undefined);
    fixed=true;delete require.cache[require.resolve('./novel-jobs')];jobs=require('./novel-jobs');jobs.resume(j.id,60,runner,{},'guarded-model');const done=await jobs.wait(j.id);
    assert.equal(done.status,'completed',done.error);assert.equal(coreCalls,1);assert.equal(repairCalls,mode==='absent'?0:mode==='unapproved'?2:1);assert.equal(processorCalls,mode==='paused'?1:2);
    assert.equal(JSON.parse(fs.readFileSync(jobFile,'utf8')).retryStage,undefined);if(mode!=='paused')assert.equal(done.restartFrom.stage,mode==='unapproved'?'local-inventory-repair':'worker-inventory');
  });
});
test('resume completes an already-saved own candidate without generating or overwriting it again',async()=>{
  await repo.withProject(fixture(),async()=>{
    const original=repo.readState();original.drafts.chapter=[{id:'old-pending'}];repo.writeState(original);let generations=0;
    const runner={fingerprint:novel.fingerprint,generate:async()=>{
      generations++;await jobs.invoke(async()=>prose,{user:'固定正文请求'},'prose');
      const saved=repo.readState();saved.drafts.chapter=[{id:'committed-once',generation:{jobId:jobs.context().job.id},data:{content:prose}}];repo.writeState(saved);jobs.check();
      throw Object.assign(new Error('模拟候选写入后进程中断'),{jobControl:true});
    }};
    const j=jobs.start({step:'chapter'},runner,{},'m');assert.equal((await jobs.wait(j.id)).status,'paused');
    jobs.resume(j.id,60,runner,{},'m');const done=await jobs.wait(j.id);assert.equal(done.status,'completed',done.error);assert.equal(generations,1);assert.deepEqual(done.result.draftIds,['committed-once']);assert.equal(repo.readState().drafts.chapter[0].id,'committed-once');assert.equal(done.calls.length,1);
  });
});

test('call ledger persists only managed template identity and prompt digest, including across budget resume',async()=>{
  await repo.withProject(fixture(),async()=>{
    const privateText='SYNTHETIC_PROMPT_TEXT_NOT_FOR_LEDGER',privateMetadata='SYNTHETIC_METADATA_NOT_FOR_LEDGER';
    const prompts=[
      {sys:privateText,user:privateText,schema:{type:'object'},template:{id:'draft',version:1,apiKey:privateMetadata,source:privateText}},
      {sys:privateText,user:'second',template:{id:'unmanaged-'+privateMetadata,version:1}}
    ];
    let calls=0;
    const runner={fingerprint:novel.fingerprint,generate:async()=>{
      for(const [index,prompt] of prompts.entries())await jobs.invoke(async()=>{calls++;return {ok:true};},prompt,'chapter-scene-'+(index+1));
      return {drafts:[{id:'template-ledger-result'}]};
    }};
    const j=jobs.start({step:'chapter',maxCalls:1},runner,{},'template-ledger-model');
    const paused=await jobs.wait(j.id);assert.equal(paused.status,'paused');
    assert.deepEqual(paused.calls[0].template,{id:'draft',version:1});assert.equal(paused.calls[0].promptHash,jobs.hash(prompts[0]));
    const file=path.join(repo.jobDirectory(),j.id+'.json'),raw=fs.readFileSync(file,'utf8');
    assert.ok(!raw.includes(privateText));assert.ok(!raw.includes(privateMetadata));
    assert.deepEqual(JSON.parse(raw).calls[0].template,paused.calls[0].template);
    jobs.resume(j.id,2,runner,{},'template-ledger-model');const done=await jobs.wait(j.id);
    assert.equal(done.status,'completed',done.error);assert.equal(done.reused,1);assert.equal(calls,2);
    assert.deepEqual(done.calls[0].template,{id:'draft',version:1});assert.equal(done.calls[1].template,undefined);
    assert.equal(done.calls[1].promptHash,jobs.hash(prompts[1]));
    assert.ok(!fs.readFileSync(file,'utf8').includes(privateMetadata));
    assert.deepEqual(jobs.list()[0].calls,done.calls);
  });
});

test('historical call records without prompt metadata remain readable and reusable',async()=>{
  await repo.withProject(fixture(),async()=>{
    let calls=0;
    const runner={fingerprint:novel.fingerprint,generate:async()=>{
      for(let index=0;index<2;index++)await jobs.invoke(async()=>{calls++;return {ok:true};},{user:'synthetic legacy request '+index},'legacy-'+index);
      return {drafts:[{id:'legacy-ledger-result'}]};
    }};
    const j=jobs.start({step:'chapter',maxCalls:1},runner,{},'legacy-ledger-model');assert.equal((await jobs.wait(j.id)).status,'paused');
    const file=path.join(repo.jobDirectory(),j.id+'.json'),saved=JSON.parse(fs.readFileSync(file,'utf8'));
    delete saved.calls[0].template;delete saved.calls[0].promptHash;fs.writeFileSync(file,JSON.stringify(saved));
    assert.equal(jobs.get(j.id).calls[0].promptHash,undefined);
    jobs.resume(j.id,2,runner,{},'legacy-ledger-model');const done=await jobs.wait(j.id);
    assert.equal(done.status,'completed',done.error);assert.equal(done.reused,1);assert.equal(calls,2);
    assert.equal(done.calls[0].template,undefined);assert.equal(done.calls[0].promptHash,undefined);
    assert.equal(done.calls[1].template,undefined);assert.match(done.calls[1].promptHash,/^[a-f0-9]{64}$/);
  });
});

test('prompt factories replay their saved allocation after restart while new calls use the increased budget',async()=>{
 await repo.withProject(fixture(),async()=>{
  const sent=[],built=[];
  const runner={fingerprint:novel.fingerprint,generate:async()=>{
   for(let index=0;index<3;index++)await jobs.invoke(async prompt=>{
    const stored=JSON.parse(fs.readFileSync(path.join(repo.jobDirectory(),jobs.context().job.id+'.json'),'utf8'));
    assert.equal(stored.calls.at(-1).status,'running');
    assert.deepEqual(stored.calls.at(-1).allocation,JSON.parse(prompt.user));
    sent.push(prompt.user);return {content:'未改写的保存正文 '+index};
   },allocation=>{built.push({...allocation});return {sys:'synthetic factory',user:JSON.stringify(allocation)};},'chapter-scene-'+(index+1));
   return {drafts:[{id:'allocation-replay-result'}]};
  }};
  const j=jobs.start({step:'chapter',maxCalls:1},runner,{},'allocation-model');
  const paused=await jobs.wait(j.id);assert.equal(paused.status,'paused');assert.equal(sent.length,1);
  const originalHash=paused.calls[0].promptHash;
  delete require.cache[require.resolve('./application/jobs')];delete require.cache[require.resolve('./novel-jobs')];jobs=require('./novel-jobs');
  jobs.resume(j.id,3,runner,{},'allocation-model');const done=await jobs.wait(j.id);
  assert.equal(done.status,'completed',done.error);assert.equal(done.reused,1);assert.equal(sent.length,3);
  assert.deepEqual(sent.map(raw=>JSON.parse(raw).callsRemaining),[1,2,1]);
  assert.deepEqual(built.map(value=>value.callsRemaining),[1,0,1,2,1]);
  assert.equal(done.calls[0].promptHash,originalHash);
  const stored=JSON.parse(fs.readFileSync(path.join(repo.jobDirectory(),j.id+'.json'),'utf8'));
  assert.deepEqual(stored.entries.map(entry=>entry.allocation),[{callsRemaining:1},{callsRemaining:2},{callsRemaining:1}]);
  assert.deepEqual(done.calls.map(call=>call.allocation),stored.entries.map(entry=>entry.allocation));
 });
});

test('saved allocation does not bypass prompt identity validation during resume',async()=>{
 await repo.withProject(fixture(),async()=>{
  let text='原始任务',sent=0;
  const runner={fingerprint:novel.fingerprint,generate:async()=>{
   for(let index=0;index<2;index++)await jobs.invoke(async()=>{sent++;return '保存返回';},allocation=>({user:JSON.stringify({text,allocation})}),'chapter-scene-'+(index+1));
   return {drafts:[{id:'must-not-complete'}]};
  }};
  const j=jobs.start({step:'chapter',maxCalls:1},runner,{},'allocation-hash');await jobs.wait(j.id);
  text='被修改的任务';jobs.resume(j.id,3,runner,{},'allocation-hash');const stopped=await jobs.wait(j.id);
  assert.equal(stopped.status,'paused');assert.match(stopped.error,/保存步骤与当前输入不一致/);assert.equal(sent,1);
 });
});

test('combined provider and job allocation is frozen while replay metadata stays outside the prompt',async()=>{
 await repo.withProject(fixture(),async()=>{
  const sent=[],replayed=[];let providerCalls=3,providerTokens=1000;
  const runner={fingerprint:novel.fingerprint,generate:async()=>{
   for(let index=0;index<2;index++)await jobs.invoke(async prompt=>{
    sent.push(structuredClone(prompt.allocation));providerCalls--;providerTokens-=300;return {content:'保存的正文 '+index};
   },(jobAllocation,{replay})=>{
    replayed.push(replay);
    const allocation=replay?jobAllocation:{callsRemaining:Math.min(jobAllocation.callsRemaining,providerCalls),maxTokens:providerTokens};
    return {user:JSON.stringify(allocation),maxTokens:allocation.maxTokens,allocation};
   },'chapter-scene-'+(index+1));
   return {drafts:[{id:'combined-allocation-result'}]};
  }};
  const j=jobs.start({step:'chapter',maxCalls:1},runner,{},'combined-allocation');const paused=await jobs.wait(j.id);
  assert.equal(paused.status,'paused');assert.deepEqual(paused.calls[0].allocation,{callsRemaining:1,maxTokens:1000});
  const beforeHash=paused.calls[0].promptHash;
  delete require.cache[require.resolve('./application/jobs')];delete require.cache[require.resolve('./novel-jobs')];jobs=require('./novel-jobs');
  jobs.resume(j.id,3,runner,{},'combined-allocation');const done=await jobs.wait(j.id);
  assert.equal(done.status,'completed',done.error);assert.equal(done.reused,1);
  assert.deepEqual(sent,[{callsRemaining:1,maxTokens:1000},{callsRemaining:2,maxTokens:700}]);
  assert.deepEqual(replayed,[false,false,true,false]);assert.equal(done.calls[0].promptHash,beforeHash);
  const saved=JSON.parse(fs.readFileSync(path.join(repo.jobDirectory(),j.id+'.json'),'utf8'));
  assert.deepEqual(saved.entries.map(entry=>entry.allocation),sent);
  assert.ok(saved.calls.every(call=>!Object.hasOwn(call.allocation,'replay')));
 });
});
