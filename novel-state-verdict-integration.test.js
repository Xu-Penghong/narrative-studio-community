const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const novel=require('./novel-domain'),repo=require('./project-repository');
repo.setDirectory(fs.mkdtempSync(path.join(os.tmpdir(),'novel-verdict-integration-')));
const prose=('安禾从工作夹里取出检验卡。安禾把检验卡递给陆青，陆青接过并锁入自己控制的柜子。安禾拿起对讲机离开大厅，预计五分钟后抵达检修屋，目前仍在路上。陆青留在大厅核对登记，记录原因仍待查证。').repeat(12);
function fixture(){
  const project=repo.createProject('逐项核对隔离夹具','两位值班员核对交接，不凭计划推断已发生事件');
  return repo.withProject(project.project.id,()=>{
    const state=repo.readState();state.novelSettings={totalChapters:1,wordsPerChapter:600};
    state.assets=[{id:'world',type:'world',revision:1,fields:{era:'当代'},data:{era:'当代',rules:[]}},
      ...[['a','安禾'],['b','陆青']].map(([id,name])=>({id,type:'character',revision:1,fields:{name},data:{name,role:'值班员'}})),
      {id:'outline',type:'outline',revision:1,fields:{title:'交接'},data:{title:'交接',arcs:[{units:[{chapters:[{number:1,title:'交接',goal:'核对交接并各自行动',characterIds:['a','b'],plotPoints:['交接','动身'],wordTarget:600}]}]}]}}];
    state.drafts.chapter=[{id:'kept-original',label:'旧待审稿'}];repo.writeState(state);return state.project.id;
  });
}
function core(bad=false){return {candidates:[{label:'虚构核对候选',data:{chapterNumber:1,title:'交接',summary:bad?'安禾已经到达检修屋，陆青继续核对登记':'安禾交接检验卡后携对讲机出发，仍在前往检修屋的途中',scenes:['大厅','通往检修屋的道路'],plotBeats:['交接检验卡','安禾出发'],snapshots:{world:{setting:'大厅与途中',time:'夜间',facts:['检验卡已由陆青保管']},chapter:{majorEvents:['陆青收下检验卡','安禾离开大厅'],openQuestions:['记录差异原因']},characters:[{characterId:'a',emotion:'谨慎',goal:'到检修屋核验',relationships:{b:'同事'},knownFacts:['记录原因仍待查证']},{characterId:'b',emotion:'专注',goal:'核对登记',relationships:{a:'同事'},knownFacts:[]}]} } }]};}
function discovery(bad=false){return {inventories:[{characterId:'a',inventoryDecisions:[],newPossessions:bad?[{name:'检验卡',evidenceId:'s1'}]:[{name:'对讲机',evidenceId:'s3'}]},
  {characterId:'b',inventoryDecisions:[],newPossessions:bad?[]:[{name:'检验卡',evidenceId:'s2'}]}],newThreads:[]};}
const allSupported=p=>JSON.stringify({decisions:p.claims.map(c=>({claimId:c.id,decision:'supported',evidenceId:c.selectedEvidenceIds?.[0]||p.units[0].id,reason:'固定正文支持该项'}))});
function quietAudits(complete){complete.review=complete.stateReview=complete.consequenceReview=async()=>'{"issues":[]}';return complete;}

test('malformed strict verdict JSON retries only that verdict while retaining core, discovery and prose',async()=>{
  await repo.withProject(fixture(),async()=>{
    let proseCalls=0,coreCalls=0,discoveryCalls=0,verdictCalls=0;
    const complete=quietAudits(async()=>{coreCalls++;return JSON.stringify(core());});
    complete.prose=async()=>{proseCalls++;return prose;};complete.threadSelect=async()=>'{"threadUpdates":[]}';
    complete.discovery=async()=>{discoveryCalls++;return JSON.stringify(discovery());};
    complete.stateVerdicts=async p=>{verdictCalls++;assert.equal(repo.readState().drafts.chapter[0].id,'kept-original');if(verdictCalls===1)return '{broken-verdict';assert.match(p.user,/上次格式错误/);return allSupported(p);};
    const draft=(await novel.generate({step:'chapter'},complete)).drafts[0];
    assert.equal(proseCalls,1);assert.equal(coreCalls,1);assert.equal(discoveryCalls,1);assert.equal(verdictCalls,2);assert.equal(draft.data.content,prose);
    assert.equal(draft.generation.metadataGenerations,1);assert.equal(draft.review.stateVerdicts.status,'passed');assert.equal(repo.readState().assets.filter(a=>a.type==='chapter').length,0);
  });
});

test('negative arrival and final-inventory decisions preserve old drafts until model core and discovery corrections pass',async()=>{
  await repo.withProject(fixture(),async()=>{
    let proseCalls=0,coreCalls=0,discoveryCalls=0,verdictCalls=0;
    const complete=quietAudits(async()=>{coreCalls++;assert.equal(repo.readState().drafts.chapter[0].id,'kept-original');return JSON.stringify(core(coreCalls===1));});
    complete.prose=async()=>{proseCalls++;return prose;};complete.threadSelect=async()=>'{"threadUpdates":[]}';
    complete.discovery=async p=>{discoveryCalls++;if(discoveryCalls>1)assert.match(p.user,/章末状态冲突/);return JSON.stringify(discovery(coreCalls===1));};
    complete.stateVerdicts=async p=>{
      verdictCalls++;assert.equal(repo.readState().drafts.chapter[0].id,'kept-original');const result=JSON.parse(allSupported(p));
      if(coreCalls===1)for(const claim of p.claims.filter(c=>c.kind==='summary'||c.kind==='inventory')){
        const unit=p.units.find(u=>u.id===(claim.kind==='summary'?'s3':'s2'));
        Object.assign(result.decisions.find(d=>d.claimId===claim.id),{decision:claim.kind==='summary'?'not_established':'contradicts_prose',evidenceId:unit.id,reason:claim.kind==='summary'?'出发和预计抵达不能记成已经到达':'应按后续交接判定最终完整库存，不能仍归初始持有人或漏记接收者'});
      }
      return JSON.stringify(result);
    };
    const draft=(await novel.generate({step:'chapter'},complete)).drafts[0];
    assert.equal(proseCalls,1);assert.equal(coreCalls,2);assert.equal(discoveryCalls,2);assert.equal(verdictCalls,2);assert.equal(draft.data.content,prose);
    assert.deepEqual(draft.data.snapshots.characters.map(c=>c.possessions),[['对讲机'],['检验卡']]);assert.match(draft.data.summary,/仍在前往/);
    assert.ok(draft.generation.stateVerdicts[0].decisions.some(d=>d.decision==='not_established'));assert.ok(draft.generation.stateVerdicts[0].decisions.some(d=>d.decision==='contradicts_prose'));
    assert.ok(draft.generation.stateVerdicts.at(-1).decisions.every(d=>d.decision==='supported'));assert.equal(draft.review.stateVerdicts.status,'passed');
    assert.equal(repo.readState().assets.length,4);assert.equal(repo.readState().drafts.chapter[0].id,draft.id);
  });
});

test('a repeated phrase shared by summary and personal knowledge repairs only the explicitly selected knowledge path',async()=>{
  await repo.withProject(fixture(),async()=>{
    const content='陆青独自在密室查看墙上的封签标记，发现少了一枚。安禾仍在外室，尚未得知核对结果。'.repeat(20),claim='封签标记少了一枚';
    let coreCalls=0,proseCalls=0,repairCalls=0;
    const complete=quietAudits(async()=>{coreCalls++;const m=core();m.candidates[0].data.title='封签核验';m.candidates[0].data.summary=claim;m.candidates[0].data.scenes=['密室','外室'];m.candidates[0].data.plotBeats=['陆青核对墙面标记'];m.candidates[0].data.snapshots.world={setting:'密室和外室',time:'夜间',facts:[claim]};m.candidates[0].data.snapshots.chapter={majorEvents:['陆青发现标记缺失'],openQuestions:['标记缺失原因']};m.candidates[0].data.snapshots.characters[0].knownFacts=[claim];m.candidates[0].data.snapshots.characters[1].knownFacts=[claim];
      for(const c of m.candidates[0].data.snapshots.characters){c.inventoryDecisions=[];c.newPossessions=[];}m.candidates[0].data.threadUpdates=[];m.candidates[0].data.newThreads=[];return JSON.stringify(m);});
    complete.prose=async()=>{proseCalls++;return content;};complete.stateVerdicts=allSupported;
    complete.stateReview=async p=>{
      const e=p.catalogs.evidence.find(r=>r.path==='source.snapshots.characters.0.knownFacts.0');if(e.text!==claim)return '{"issues":[]}';
      const canon=p.catalogs.canon.find(r=>r.id.startsWith('b')&&r.text==='安禾仍在外室，尚未得知核对结果。');
      return JSON.stringify({issues:[{candidateIndex:0,type:'state',evidenceId:e.id,canonEvidenceId:canon.id,message:'安禾没有得知密室结果，不能把该结果列为其已知事实'}]});
    };
    complete.localRepair=async p=>{repairCalls++;assert.deepEqual(Object.keys(p.schema.schema.properties.replacements.properties),['snapshots.characters.0.knownFacts.0']);return JSON.stringify({replacements:{'snapshots.characters.0.knownFacts.0':'尚未得知密室核对结果'}});};
    const draft=(await novel.generate({step:'chapter'},complete)).drafts[0];
    assert.equal(proseCalls,1);assert.equal(coreCalls,1);assert.equal(repairCalls,1);assert.equal(draft.data.summary,claim);assert.deepEqual(draft.data.snapshots.characters[1].knownFacts,[claim]);
    assert.deepEqual(draft.data.snapshots.characters[0].knownFacts,['尚未得知密室核对结果']);assert.equal(draft.data.content,content);assert.equal(draft.review.stateVerdicts.status,'passed');
    assert.deepEqual(draft.generation.localRepairs[0].paths,['snapshots.characters.0.knownFacts.0']);
  });
});

test('production-style per-person extraction and category review catch missing stored property even when the general verdict says supported',async()=>{
  await repo.withProject(fixture(),async()=>{
    let coreCalls=0,proseCalls=0,inventoryCalls=0,clueCalls=0,reviewCalls=0;
    const complete=quietAudits(async()=>{coreCalls++;assert.equal(repo.readState().drafts.chapter[0].id,'kept-original');return JSON.stringify(core());});
    complete.prose=async()=>{proseCalls++;return prose;};complete.threadSelect=async()=>'{"threadUpdates":[]}';complete.discovery=async()=>{throw new Error('combined discovery must not be used in this path');};
    complete.inventoryDiscovery=async p=>{inventoryCalls++;return JSON.stringify({inventoryDecisions:[],controlledObjects:p.characterId==='a'?[{name:'对讲机',evidenceId:'s3',controlMode:'carried'}]:coreCalls===1?[]:[{name:'检验卡',evidenceId:'s2',controlMode:'personal_storage'}]});};
    complete.newThreadDiscovery=async()=>{clueCalls++;return '{"newThreads":[]}';};
    complete.inventoryReview=async p=>{reviewCalls++;const report={carried:{checked:true,items:[]},personalStorage:{checked:true,items:[]},workDocuments:{checked:true,items:[]}};
      if(p.characterId==='a')report.carried.items=[{name:'对讲机',evidenceId:'s3',inventoryName:'对讲机'}];
      else report.personalStorage.items=[{name:'检验卡',evidenceId:'s2',inventoryName:coreCalls===1?null:'检验卡'}];
      return JSON.stringify(report);
    };
    complete.stateVerdicts=allSupported;
    const draft=(await novel.generate({step:'chapter'},complete)).drafts[0];
    assert.equal(coreCalls,2);assert.equal(proseCalls,1);assert.equal(inventoryCalls,4);assert.equal(clueCalls,2);assert.equal(reviewCalls,4);
    assert.equal(draft.data.content,prose);assert.deepEqual(draft.data.snapshots.characters.map(c=>c.possessions),[['对讲机'],['检验卡']]);
    assert.equal(draft.review.inventoryCompleteness.status,'passed');assert.equal(draft.generation.discoveryExtractionMode,'per-person-controlled-objects');
    assert.ok(draft.generation.inventoryReviews[1].observations.personalStorage.items.some(i=>i.inventoryName===null));
    assert.equal(draft.generation.inventoryDiscoveries.at(-1).controlledObjects[0].controlMode,'personal_storage');
  });
});

test('recheck focus reaches extraction and state checks as questions without becoming canon or rewriting the saved prose',async()=>{
  await repo.withProject(fixture(),async()=>{
    const focus='REVIEW_FOCUS_ONLY：核对交接与知情；正文没有火灾，不得将北门火灾写为既成事实。',planning='FUTURE_PLANNING_ONLY';
    let rechecking=false,proseCalls=0;const seen=new Set();
    const inspect=(p,stage)=>{assert.doesNotMatch(p.user,/"creatorNote":/);assert.ok(!p.user.includes(planning));if(rechecking){assert.ok(p.user.includes(focus),stage);assert.match(p.user,/只作检查问题，不能当作已发生事实/);seen.add(stage);}else assert.ok(!p.user.includes(focus));};
    const complete=quietAudits(async p=>{inspect(p,'metadata');return JSON.stringify(core());});
    complete.prose=async p=>{proseCalls++;assert.ok(p.user.includes(planning));return prose;};complete.threadSelect=async()=>'{"threadUpdates":[]}';
    complete.discovery=async()=>{throw new Error('combined path is unused');};
    complete.inventoryDiscovery=async p=>{inspect(p,'inventory-discovery');return JSON.stringify({inventoryDecisions:[],controlledObjects:p.characterId==='a'?[{name:'对讲机',evidenceId:'s3',controlMode:'carried'}]:[{name:'检验卡',evidenceId:'s2',controlMode:'personal_storage'}]});};
    complete.newThreadDiscovery=async p=>{inspect(p,'new-thread-discovery');return '{"newThreads":[]}';};
    complete.inventoryReview=async p=>{inspect(p,'inventory-review');return JSON.stringify({carried:{checked:true,items:p.characterId==='a'?[{name:'对讲机',inventoryName:'对讲机',evidenceId:'s3'}]:[]},personalStorage:{checked:true,items:p.characterId==='b'?[{name:'检验卡',inventoryName:'检验卡',evidenceId:'s2'}]:[]},workDocuments:{checked:true,items:[]}});};
    complete.stateReview=async p=>{inspect(p,'state-review');return '{"issues":[]}';};
    complete.stateVerdicts=async p=>{inspect(p,'state-verdicts');return allSupported(p);};
    const first=(await novel.generate({step:'chapter',note:planning},complete)).drafts[0];rechecking=true;
    const second=(await novel.generate({step:'chapter',reextractDraftId:first.id,note:focus},complete)).drafts[0];
    assert.equal(proseCalls,1);assert.deepEqual(second.data,first.data);assert.equal(second.generation.reviewFocus,focus);
    assert.deepEqual([...seen].sort(),['inventory-discovery','inventory-review','metadata','new-thread-discovery','state-review','state-verdicts'].sort());
    assert.ok(!JSON.stringify(second.data).includes('火灾'));assert.equal(second.generation.proseGenerations,0);
  });
});
