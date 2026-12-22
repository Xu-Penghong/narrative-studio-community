const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const novel=require('./novel-domain'),repo=require('./project-repository');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'novel-auto-inventory-'));repo.setDirectory(directory);
const prose=('陆青把检验片交给安禾。安禾接过检验片，放入自己的抽屉。陆青拿起手电，走出大厅。').repeat(20);
function fixture(){const s=repo.createProject('定向库存修复夹具','两名值班员进行有据交接');return repo.withProject(s.project.id,()=>{const state=repo.readState();state.novelSettings={totalChapters:1,wordsPerChapter:600};state.assets=[{id:'world',type:'world',revision:1,fields:{era:'当代'},data:{era:'当代',rules:[]}},...['a','b'].map((id,i)=>({id,type:'character',revision:1,fields:{name:['安禾','陆青'][i]},data:{name:['安禾','陆青'][i],role:'值班员'}})),{id:'outline',type:'outline',revision:1,fields:{title:'交接'},data:{title:'交接',arcs:[{units:[{chapters:[{number:1,title:'交接',goal:'交接并出发',plotPoints:['交接'],characterIds:['a','b'],wordTarget:600}]}]}]}}];state.drafts.chapter=[{id:'old-draft'}];repo.writeState(state);return state.project.id;});}
const core=()=>({candidates:[{label:'当前章',data:{chapterNumber:1,title:'交接',summary:'安禾收存检验片，陆青携手电出发',scenes:['大厅'],plotBeats:['交接检验片','陆青出发'],snapshots:{world:{setting:'大厅',time:'夜间',facts:['完成检验片交接']},chapter:{majorEvents:['安禾收存检验片'],openQuestions:[]},characters:[{characterId:'a',emotion:'谨慎',goal:'保管',knownFacts:['检验片由本人保管'],relationships:{b:'同事'}},{characterId:'b',emotion:'镇定',goal:'到现场核查',knownFacts:['检验片已交出'],relationships:{a:'同事'}}]}}}]});
const buckets=()=>({carried:{checked:true,items:[]},personalStorage:{checked:true,items:[]},workDocuments:{checked:true,items:[]}});
const supported=p=>JSON.stringify({decisions:p.claims.map(c=>({claimId:c.id,decision:'supported',evidenceId:c.selectedEvidenceIds?.[0]||p.units[0].id,reason:'隔离夹具提供显式结论'}))});
function adapter(missing){
 const counts={core:0,prose:0,primary:0,repair:0,review:{a:0,b:0},state:0,verdict:0,verification:0};
 const complete=async()=>{counts.core++;assert.equal(counts.core,1,'a scoped omission must not regenerate core metadata');return JSON.stringify(core());};
 complete.prose=async()=>{counts.prose++;return prose;};complete.review=complete.consequenceReview=async()=>'{"issues":[]}';complete.threadSelect=async()=>'{"threadUpdates":[]}';complete.discovery=async()=>{throw new Error('combined path is unused');};
 complete.inventoryDiscovery=async p=>{counts.primary++;return JSON.stringify({inventoryDecisions:[],controlledObjects:p.characterId==='a'?(missing?[]:[{name:'检验片',evidenceId:'s2',controlMode:'personal_storage'}]):[{name:'手电',evidenceId:'s3',controlMode:'carried'}]});};
 complete.newThreadDiscovery=async()=>'{"newThreads":[]}';
 complete.inventoryRepair=async p=>{counts.repair++;assert.equal(p.characterId,'a');assert.equal(repo.readState().drafts.chapter[0].id,'old-draft');return JSON.stringify({inventoryDecisions:[],controlledObjects:[{name:'检验片',evidenceId:'s2',controlMode:'personal_storage'}]});};
 complete.inventoryReview=async p=>{counts.review[p.characterId]++;const r=buckets();if(p.characterId==='a')r.personalStorage.items=[{name:'检验片',evidenceId:'s2',inventoryName:p.inventory.includes('检验片')?'检验片':null}];else r.carried.items=[{name:'手电',evidenceId:'s3',inventoryName:'手电'}];return JSON.stringify(r);};
 complete.inventoryVerification=async p=>{counts.verification++;return JSON.stringify({verdicts:p.issues.map((_,index)=>({index,decision:'correct_candidate',reason:'该人已接收并存入自己的抽屉，当前清单确实遗漏'}))});};
 complete.stateReview=async p=>{counts.state++;assert.ok(p.user.includes('检验片'));return '{"issues":[]}';};
 complete.stateVerdicts=async p=>{counts.verdict++;assert.deepEqual(p.claims.find(c=>c.kind==='inventory'&&c.characterId==='a').value,['检验片'],'final whole-state checks must see the repaired inventory');return supported(p);};
 return {complete,counts};
}
test('an omission repairs only its person while preserving core/prose and reusing an unchanged passed inventory review',async()=>{
 await repo.withProject(fixture(),async()=>{const {complete,counts}=adapter(true),before=core().candidates[0].data,draft=(await novel.generate({step:'chapter'},complete)).drafts[0];
   assert.equal(counts.core,1);assert.equal(counts.prose,1);assert.equal(counts.primary,2);assert.equal(counts.repair,1);assert.deepEqual(counts.review,{a:2,b:1});assert.equal(counts.verdict,1);assert.equal(counts.state,1);
   assert.equal(draft.data.content,prose);assert.equal(draft.data.summary,before.summary);assert.deepEqual(draft.data.scenes,before.scenes);assert.deepEqual(draft.data.plotBeats,before.plotBeats);assert.deepEqual(draft.data.snapshots.world,before.snapshots.world);
   assert.deepEqual(draft.data.snapshots.characters.map(c=>c.possessions),[['检验片'],['手电']]);assert.deepEqual(draft.data.snapshots.characters.map(c=>c.knownFacts),before.snapshots.characters.map(c=>c.knownFacts));
   assert.ok(draft.generation.inventoryReviewReuses>=1);assert.equal(draft.generation.metadataGenerations,1);assert.deepEqual(draft.generation.localRepairs.find(r=>r.scope==='inventory').characterIds,['a']);assert.equal(draft.review.stateVerdicts.status,'passed');assert.equal(draft.review.inventoryCompleteness.status,'passed');
 });
});
test('a disproved missing-item claim cannot force the former holder to regain an item already handed to someone else',async()=>{
 await repo.withProject(fixture(),async()=>{const {complete,counts}=adapter(false);complete.inventoryReview=async p=>{counts.review[p.characterId]++;const r=buckets();if(p.characterId==='a')r.personalStorage.items=[{name:'检验片',evidenceId:'s2',inventoryName:'检验片'}];else{r.carried.items=[{name:'手电',evidenceId:'s3',inventoryName:'手电'}];r.workDocuments.items=[{name:'检验片',evidenceId:'s1',inventoryName:null}];}return JSON.stringify(r);};
   complete.inventoryVerification=async p=>{counts.verification++;assert.equal(p.characterId,'b');return JSON.stringify({verdicts:p.issues.map((_,index)=>({index,decision:'dismiss_finding',reason:'该物随后明确交给安禾并被接收，不能再列作陆青章末持有'}))});};
   const draft=(await novel.generate({step:'chapter'},complete)).drafts[0];assert.equal(counts.repair,0);assert.equal(counts.core,1);assert.equal(counts.verification,1);assert.deepEqual(draft.data.snapshots.characters.map(c=>c.possessions),[['检验片'],['手电']]);assert.ok(draft.generation.repairs.some(r=>r.stage==='inventory-verification'&&r.kind==='unsupported-finding'));
 });
});
test('two unsuccessful inventory repairs fail closed without rerolling correct metadata or replacing the pending draft',async()=>{
 await repo.withProject(fixture(),async()=>{const {complete,counts}=adapter(true);complete.inventoryRepair=async()=>{counts.repair++;return '{"inventoryDecisions":[],"controlledObjects":[]}';};
   await assert.rejects(novel.generate({step:'chapter'},complete),e=>e.fatalGeneration&&e.retryStage==='local-inventory-repair'&&/保留原待审稿/.test(e.message));
   assert.equal(counts.core,1);assert.equal(counts.prose,1);assert.equal(counts.primary,2);assert.equal(counts.repair,2);assert.equal(repo.readState().drafts.chapter[0].id,'old-draft');
 });
});
test('an independently dismissed inventory verdict cannot remove correctly stored property or reroll the core',async()=>{
 await repo.withProject(fixture(),async()=>{const {complete,counts}=adapter(false);let verification=0;
   complete.stateVerdicts=async p=>{counts.verdict++;const r=JSON.parse(supported(p)),claim=p.claims.find(c=>c.kind==='inventory'&&c.characterId==='a');Object.assign(r.decisions.find(d=>d.claimId===claim.id),{decision:'not_established',evidenceId:'s2',reason:'物品被放进抽屉后不在手中，故不能列为控制物'});return JSON.stringify(r);};
   complete.stateVerification=async p=>{verification++;assert.equal(p.issues.length,1);return JSON.stringify({verdicts:[{index:0,decision:'dismiss_finding',reason:'本人接收并存入自己抽屉，未交给别人，仍有保管责任和实际控制'}]});};
   const draft=(await novel.generate({step:'chapter'},complete)).drafts[0];assert.equal(verification,1);assert.equal(counts.core,1);assert.equal(counts.repair,0);assert.deepEqual(draft.data.snapshots.characters[0].possessions,['检验片']);assert.ok(draft.generation.repairs.some(r=>r.stage==='state-verdict-verification'&&r.kind==='unsupported-finding'));assert.equal(draft.review.stateVerdicts.status,'passed');
 });
});
test('sentence checks catch a real omission missed by empty category reports and retain other peoples passed checks',async()=>{
 await repo.withProject(fixture(),async()=>{const {complete,counts}=adapter(true),eventCalls={a:0,b:0};
   complete.inventoryReview=async p=>{counts.review[p.characterId]++;const r=buckets();if(p.characterId==='b')r.carried.items=[{name:'手电',evidenceId:'s3',inventoryName:'手电'}];return JSON.stringify(r);};
   complete.inventoryEventReview=async p=>{eventCalls[p.characterId]++;return JSON.stringify({checks:p.units.map(unit=>({evidenceId:unit.id,controlledObjects:unit.id===(p.characterId==='a'?'s2':'s3')?[{name:p.characterId==='a'?'检验片':'手电',inventoryName:p.inventory.includes(p.characterId==='a'?'检验片':'手电')?(p.characterId==='a'?'检验片':'手电'):null,bucket:p.characterId==='a'?'personalStorage':'carried'}]:[]}))});};
   const draft=(await novel.generate({step:'chapter'},complete)).drafts[0];assert.equal(counts.core,1);assert.equal(counts.repair,1);assert.deepEqual(eventCalls,{a:2,b:1});assert.deepEqual(draft.data.snapshots.characters.map(c=>c.possessions),[['检验片'],['手电']]);assert.ok(draft.generation.inventoryReviews.every(r=>r.eventObservations.checks.length===60));assert.equal(draft.review.inventoryCompleteness.method,'model-assisted-per-person-and-sentence-check');
 });
});
test('chapter metadata uses its extraction adapter while prose and planning compatibility stay separate',async()=>{
 await repo.withProject(fixture(),async()=>{const {complete:extraction,counts}=adapter(false),complete=Object.assign(async()=>{throw new Error('creative planning adapter must not extract chapter metadata');},extraction);complete.metadata=extraction;
   const draft=(await novel.generate({step:'chapter'},complete)).drafts[0];assert.equal(counts.core,1);assert.equal(counts.prose,1);assert.equal(draft.data.content,prose);
 });
});
test.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
