const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),{once}=require('node:events');
const repo=require('./project-repository'),service=require('./application/chapter-service'),novel=require('./novel-domain'),jobs=require('./novel-jobs'),store=require('./wizard-store');
const evaluation=require('./evaluation/project-writing'),cases=require('./evaluation/project-writing-cases').cases,{createNovelModel}=require('./model-adapters/novel');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'project-writing-service-'));repo.setDirectory(root);
const text=n=>('离线合成第'+n+'章正文，仅验证项目入口与保存，不代表文学质量。').repeat(28);
function reply(system,user){if(system.startsWith('CHAPTER_STATE_REGISTER'))return JSON.stringify({world:[],characters:[],chapter:[]});const b=JSON.parse(user);if(system.startsWith('CHAPTER_CONTINUITY_READ'))return JSON.stringify({clock:{epochDate:null,deadlines:[]}});if(system.startsWith('CHAPTER_WRITING_PLAN'))return JSON.stringify({proposalId:b.catalog.proposals[0]?.id??null,barrierIds:[],responderId:b.catalog.proposals.length?b.material.narration.viewpointRef:null});return JSON.stringify({content:text(b.task.chapter.number),...(b.operation==='revise'?{}:{nextScene:null})});}
function model(seen=[]){return createNovelModel({profile:()=>({provider:'deepseek',model:'fixture'}),parameters:()=>({temperature:.3,maxTokens:4096}),chatCompletion:async r=>{seen.push({system:r.system,user:r.user,maxTokens:r.maxTokens,temperature:r.temperature,jsonObject:r.jsonObject,jsonSchema:r.jsonSchema});r.onUsage?.({input:10,output:20});return reply(r.system,r.user);}});}
// Distinct fixture projects have distinct wire aliases. Compare the complete
// payload after validating and normalizing only that request-bound namespace.
function portablePayload(request){const copy=structuredClone(request);if(!copy.messages[0].content.startsWith('CHAPTER_CONTINUITY_READ'))return copy;const body=JSON.parse(copy.messages[1].content);let index=0,prefix;for(const doc of body.documents)for(const row of doc.passages){const match=/^u([a-f0-9]{8})-([1-9]\d*)$/.exec(row.unitId);assert.ok(match,'project reader uses a request-bound alias');prefix??=match[1];assert.equal(match[1],prefix);assert.equal(Number(match[2]),++index);row.unitId='unit-'+index;}copy.messages[1].content=JSON.stringify(body);return copy;}

test('project evaluation and workspace service produce identical requests and neither silently adopts a draft',async()=>{
 const id=evaluation.createFixture(cases[0]),first=[],second=[];
 await repo.withProject(id,async()=>{
  const direct=await service.run({step:'chapter',planning:true,note:'保留原磁带。',maxCalls:5},model(first),'same');
  assert.equal(repo.readState().assets.filter(a=>a.type==='chapter').length,0);assert.equal(direct.drafts[0].data.content,text(1));
 });
 const measured=await evaluation.runChapter(id,model(second),{note:'保留原磁带。',maxCalls:5,signature:'same'});
 assert.deepEqual(second,first);assert.equal(measured.content,text(1));assert.equal(measured.semanticStatus,'ungraded');assert.equal(measured.acceptedForContinuity,false);
 repo.withProject(id,()=>assert.equal(repo.readState().assets.filter(a=>a.type==='chapter').length,0));
});

test('three evaluated chapters use real draft/adoption/source revisions, isolate projects and invalidate downstream after revision',async()=>{
 const id=evaluation.createFixture(cases[0]),other=evaluation.createFixture(cases[1]),before=repo.withProject(other,()=>repo.readState()),seen=[];
 const rows=[];for(let n=1;n<=3;n++)rows.push(await evaluation.runChapter(id,model(seen),{acceptForContinuity:true}));
 repo.withProject(id,()=>{
  const state=repo.readState(),chapters=state.assets.filter(a=>a.type==='chapter');assert.equal(chapters.length,3);assert.deepEqual(rows.map(r=>r.sourceChapters.length),[0,1,2]);assert.ok(rows.every(r=>r.acceptedForContinuity&&r.semanticStatus==='ungraded'));
  const context=JSON.parse(seen.filter(r=>r.system.startsWith('CHAPTER_WRITING_DRAFT')).at(-1).user);assert.equal(context.sourceArchive.catalog.length,2);assert.deepEqual(context.material.authorContext.snapshotContext.coverage.covered,[1,2]);
  const first=chapters[0];store.upsertAsset('chapter',{...first.fields,content:first.data.content+'新的已保存句子。'},'编辑',first.id);
 });
 await assert.rejects(evaluation.runChapter(id,model()),/前文/);
 await repo.withProject(id,async()=>{
  const first=repo.readState().assets.find(a=>a.type==='chapter'&&a.data.chapterNumber===1),r=await service.run({step:'chapter',assetId:first.id,maxCalls:4},model(),'revision');
  assert.equal(r.drafts[0].targetId,first.id);const adopted=service.accept(r.drafts[0]);assert.equal(adopted.id,first.id);assert.equal(adopted.revision,3);assert.ok(repo.readState().assets.some(a=>a.type==='chapter'&&a.data.chapterNumber===2&&a.stale));
 });
 assert.deepEqual(repo.withProject(other,()=>repo.readState()),before);
});

test('same-version budget pause resumes the project service and cannot be resumed or adopted in another project',async()=>{
 const id=evaluation.createFixture(cases[0]),other=evaluation.createFixture(cases[1]),seen=[];let job,n=0;const resumeModel=model(seen),base=resumeModel.draft;resumeModel.draft=async p=>{const v=JSON.parse(await base(p));v.content=('第'+n+'场。合成中断场面。').repeat(40);v.nextScene=++n===1?'当面交接。':null;return JSON.stringify(v);};
 await repo.withProject(id,async()=>{job=service.start({step:'chapter',maxCalls:2},resumeModel,'resume');assert.equal((await service.wait(job.id)).status,'paused');});
 repo.withProject(other,()=>assert.throws(()=>service.resume(job.id,4,model(),'resume'),/不属于/));
 await repo.withProject(id,async()=>{service.resume(job.id,4,resumeModel,'resume');const done=await service.wait(job.id);assert.equal(done.status,'completed');assert.equal(done.reused,2);assert.equal(seen.length,3);assert.equal(repo.readState().assets.filter(a=>a.type==='chapter').length,0);const draft=service.result(done).drafts[0];repo.withProject(other,()=>assert.throws(()=>service.accept(draft),/候选/));});
});

test('capabilities describe incremental state and legacy-format coverage honestly and unsupported repair spends no calls or job writes',async()=>{
 const id=evaluation.createFixture(cases[1]),seen=[];await evaluation.runChapter(id,model(seen),{acceptForContinuity:true});
 repo.withProject(id,()=>{const v=service.view();assert.equal(v.capabilities.features.cumulativeThreads,true);assert.equal(v.capabilities.features.characterState,true);assert.equal(v.capabilities.quality,'unverified');assert.equal(v.chapters[0].hasSnapshots,false);assert.equal(v.chapters[0].hasContinuity,true);const count=jobs.list().length;assert.throws(()=>service.start({repairDraftId:'missing',repairScope:'state'},model(seen),'repair'),/不支持/);assert.equal(jobs.list().length,count);});
 const body=JSON.parse(seen.find(r=>r.system.startsWith('CHAPTER_WRITING_DRAFT')).user);assert.equal(body.material.narration.mode,'first-person');assert.match(body.material.narration.scope,/第一人称/);assert.ok(!seen.at(-1).system.includes('保持给定的第三人称'));
 repo.withProject(evaluation.createFixture(cases[0]),()=>{const old=repo.readState().novelSettings;const updated=novel.configure({...old,narration:'first-person'});assert.equal(updated.settings.narration,'first-person');assert.ok(repo.readState().assets.find(a=>a.type==='outline').stale);assert.throws(()=>novel.configure({...old,narration:'invented'}),/叙述约定/);});
});

test('HTTP chapter generation and project evaluation share provider payloads and actual adoption',async t=>{
 assert.ok(process.env.TEST_PORT,'Run through npm run test:unit, never a user service');
 // The wrapper's service and this test use the same isolated test store. The
 // fixture is seeded before HTTP starts; this is not concurrent writer support.
 repo.setDirectory(path.join(__dirname,'data'));
 const a=evaluation.createFixture(cases[0]),b=evaluation.createFixture(cases[0]),requests=[];
 const provider=http.createServer((req,res)=>{let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{const body=JSON.parse(raw);requests.push(body);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:reply(body.messages[0].content,body.messages[1].content)},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:20}}));});});
 provider.listen(0,'127.0.0.1');await once(provider,'listening');
 const base='http://127.0.0.1:'+process.env.TEST_PORT;
 async function call(route,id,body){const r=await fetch(base+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(id?{'X-Project-Id':id}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};}
 t.after(async()=>{await fetch(base+'/api/config',{method:'DELETE'});provider.close();repo.setDirectory(root);});
 const configured=await call('/api/config',null,{provider:'deepseek',openaiBaseUrl:'http://127.0.0.1:'+provider.address().port+'/v1',openaiApiKey:'test-only',openaiModel:'fixture',temperature:.3,maxTokens:4096});assert.equal(configured.status,200);
 const before=repo.withProject(a,()=>repo.readState());
 for(const route of ['/api/wizard/generate','/api/wizard/regenerate'])assert.equal((await call(route,a,{step:'chapter'})).status,409);
 assert.equal((await call('/api/wizard/accept',a,{step:'chapter',fields:{title:'旁路章节',content:'未走草稿的正文'}})).status,409);
 assert.deepEqual(repo.withProject(a,()=>repo.readState()),before);assert.equal(requests.length,0,'generic compatibility routes cannot bypass novel generation or create demo chapters');
 const generated=await call('/api/novel/generate',a,{step:'chapter',planning:true,note:'',maxCalls:5});assert.equal(generated.status,200,JSON.stringify(generated.data));const split=requests.length;
 const client=require('./text-model'),measured=await evaluation.runChapter(b,createNovelModel(client),{method:'light-plan',maxCalls:5,signature:'http-parity'});
 assert.deepEqual(requests.slice(split).map(portablePayload),requests.slice(0,split).map(portablePayload));assert.equal(measured.content,generated.data.drafts[0].data.content);
 assert.equal((await call('/api/wizard/accept',b,{step:'chapter',draft:generated.data.drafts[0]})).status,409);
 const adopted=await call('/api/wizard/accept',a,{step:'chapter',draft:generated.data.drafts[0]});assert.equal(adopted.status,200);assert.equal(adopted.data.fields.content,text(1));
 const state=await call('/api/wizard/state',a);assert.equal(state.data.novelCapabilities.features.storySnapshots,true);assert.equal(state.data.assets.filter(a=>a.type==='chapter').length,1);
});

test('HTTP and application setup keep adapter review capabilities while writing saves all candidates in one call and compatibility engines retain review',async t=>{
 assert.ok(process.env.TEST_PORT,'Run through the isolated npm wrapper');repo.setDirectory(path.join(__dirname,'data'));
 const requests=[];let selectedStep='world';
 const world={era:'合成当代',geography:'合成河港',tone:'克制的悬疑',conflict:'人物对旧事有分歧',rules:[{id:'rule-1',rule:'只有一件原物。',explanation:'线索须有可追溯来源。'}],factions:[]};
 const character={name:'合成新增人物',role:'调查旧事的修理者',appearance:'灰色外套',voice:'说话谨慎',personality:'愿意追问',values:'尊重当事人',desires:'弄清失踪原因',fears:'再次误判',blindSpot:'过度信任旧友',nonNegotiable:'不伪造证据',sacrifice:'公开自己的过错',startBelief:'记忆不会错',endBelief:'愿意承认未知',secret:'曾隐瞒一封信',backstory:'在河港长大后离开',arc:'由独断走向合作',relationships:[]};
 const plan={title:'合成灯下',summary:'人物沿证据追问旧事，最后作出有后果的选择。',arcs:[{id:'arc-1',title:'追问',units:[{id:'unit-1',title:'当前故事',chapters:[1,2,3].map(number=>({number,title:'合成第'+number+'章',goal:'面对当下阻力并推进调查',plotPoints:['旧线索带来不同解释。'],characterIds:['person-1','person-2']}))}]}]};
 const {rules,...worldBackground}=world;
 const authorLedWorld={...worldBackground,operationalConditions:rules.map(({id,rule,explanation})=>({id,condition:rule,consequence:explanation})),authorActionRefs:[]};
 const tables=data=>({title:data.title,summary:data.summary,arcs:data.arcs.map(a=>({id:a.id,title:a.title})),units:data.arcs.flatMap(a=>a.units.map(u=>({id:u.id,arcId:a.id,title:u.title}))),chapters:data.arcs.flatMap(a=>a.units.flatMap(u=>u.chapters.map(({wordTarget,...c})=>({...c,unitId:u.id}))))});
 const candidates=(step,authorLed,flat)=>[1,2].map(n=>({label:'合成候选'+n,data:step==='world'?{...(authorLed?authorLedWorld:world),tone:world.tone+n}:step==='character'?{...character,name:character.name+n}:flat?tables({...plan,title:plan.title+n}):{...plan,title:plan.title+n}}));
 const provider=http.createServer((req,res)=>{let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{const body=JSON.parse(raw),review=body.messages[0].content.includes('NOVEL_CONSISTENCY_REVIEW');const authorLed=body.messages[1].content.includes('"authorActionCatalog"'),flat=body.messages[1].content.includes('"arcId"');requests.push({body,review,step:selectedStep});res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(review?{issues:[]}:{candidates:candidates(selectedStep,authorLed,flat)})},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:20}}));});});
 provider.listen(0,'127.0.0.1');await once(provider,'listening');const base='http://127.0.0.1:'+process.env.TEST_PORT;
 const call=async(route,id,body)=>{const r=await fetch(base+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(id?{'X-Project-Id':id}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};
 t.after(async()=>{await fetch(base+'/api/config',{method:'DELETE'});provider.close();repo.setDirectory(root);});
 assert.equal((await call('/api/config',null,{provider:'deepseek',openaiBaseUrl:'http://127.0.0.1:'+provider.address().port+'/v1',openaiApiKey:'test-only',openaiModel:'fixture',temperature:.3,maxTokens:4096})).status,200);
 const client=require('./text-model'),adapter=createNovelModel(client);assert.equal(typeof adapter.review,'function','the real adapter must keep its review capability for compatibility engines');
 for(const engine of ['writing','legacy','events-v2'])for(const step of ['world','character','outline']){
  selectedStep=step;const id=evaluation.createFixture(cases[0]);
  repo.withProject(id,()=>{const state=repo.readState();state.chapterEngine=engine;repo.writeState(state);});
  const original=repo.withProject(id,()=>repo.readState().assets),maxCalls=engine==='writing'?1:3,begin=requests.length;
  const request={step,maxCalls,...(step==='outline'?{candidateCount:2}:{})};
  const generated=await call('/api/novel/generate',id,request);assert.equal(generated.status,200,engine+'/'+step+': '+JSON.stringify(generated.data));
  const split=requests.length;let direct;
  await repo.withProject(id,async()=>{const initial=jobs.start(request,novel,adapter,'setup-parity'),done=await jobs.wait(initial.id);assert.equal(done.status,'completed',done.error);direct={job:done,drafts:repo.readState().drafts[step]};});
  const left=requests.slice(begin,split),right=requests.slice(split);assert.deepEqual(right,left,'HTTP and explicit application jobs must use identical setup provider requests');
  for(const result of [generated.data,direct]){assert.equal(result.job.calls.length,maxCalls);assert.equal(result.drafts.length,2);assert.deepEqual(result.drafts.map(d=>d.label),['合成候选1','合成候选2']);assert.ok(result.drafts.every(d=>d.review.consistency.status===(engine==='writing'?'not-run':'passed')));}
  assert.equal(left.filter(r=>!r.review).length,1);assert.equal(left.filter(r=>r.review).length,engine==='writing'?0:2,'only compatibility engines retain one review per setup candidate');
  assert.deepEqual(repo.withProject(id,()=>repo.readState().assets),original,'setup only saves drafts; it does not silently adopt assets');
 }
 assert.equal(typeof adapter.review,'function','application policy must not remove adapter methods');
});

test.after(()=>{const target=path.resolve(root);if(path.dirname(target)===path.resolve(os.tmpdir())&&path.basename(target).startsWith('project-writing-service-'))fs.rmSync(target,{recursive:true,force:true});});
