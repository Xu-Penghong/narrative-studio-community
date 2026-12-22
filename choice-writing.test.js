// Synthetic projects and model replies. Use the source-copy npm wrapper.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const repo=require('./project-repository');
const service=require('./application/chapter-service');
const novel=require('./application/novel');
const jobs=require('./application/jobs');
const evaluation=require('./evaluation/project-writing');
const {cases}=require('./evaluation/project-writing-cases');
const protocol=require('./story-domain/model/chapter-draft');
const {build}=require('./application/chapter-context');
assert.ok(process.env.TEST_PORT,'Use npm test');
repo.setDirectory(path.join(__dirname,'choice-writing-fixtures'));

function fixture(director=false,example=cases[0]){
 const input=structuredClone(example);
 input.settings.storyDirection=director;
 const outline=input.assets.find(a=>a.type==='outline').data;
 outline.summary='旧计划预设的结局';
 const first=outline.arcs[0].units[0].chapters[0];
 Object.assign(first,{title:'旧计划标题',goal:'旧计划落点',plotPoints:['旧计划情节']});
 return evaluation.createFixture(input);
}
const first={decision:'程禾撤下预告。',consequence:'栏目空了半小时。',nextScene:'空出的时间让罗叔面对什么难题？'};
const second={decision:'罗叔把话筒递给程禾。',consequence:'她的声音从操场传了出来。',nextScene:null};
const prose=(turn,n=14)=>turn.decision+'合成场景，仅供验证写作模式切换和正文引用。'.repeat(n)+turn.consequence;
const scene=(turn,n)=>({content:prose(turn,n),...turn});
const memory={world:[],characters:[],chapter:[]};
function model(seen,scenes,delta=memory){
 const send=async p=>{
  const input=JSON.parse(p.user);
  seen.push({id:p.template.id,input,p});
  if(p.template.id==='state-register')return JSON.stringify(delta);
  if(p.template.id==='story-director'){
   const a=repo.readState().assets.filter(a=>a.type==='chapter').at(-1);
   return JSON.stringify({
    progress:[{sourceId:'chapter:'+a.id,paragraph:1,change:'节目已经调整。'}],
    adjustment:'保留未写部分的原计划。',closure:{question:'广播能否完成？',choice:'保住栏目还是放弃？',leaveOpen:[]},
    outline:{summary:null,chapters:[]},possibleOutcomes:null
   });
  }
  assert.ok(scenes.length,'No extra call');
  return JSON.stringify(scenes.shift());
 };
 return Object.assign(send,{story:send,draft:send});
}
const run=(body,seen,scenes,delta)=>service.run({step:'chapter',maxCalls:3,...body},model(seen,scenes,delta),'choice-fixture');
const classic=()=>({content:'合成原有模式正文。'.repeat(90),nextScene:null});

test('omitted mode and explicit classic produce identical inputs and digests, choice has its own contract',()=>{
 const id=fixture(true);
 repo.withProject(id,()=>{
  const before=repo.readState();
  const prepare=options=>protocol.prepare(build(before,1,options).spec);
  const old=prepare({}),classic=prepare({writingMode:'classic'}),choice=prepare({writingMode:'choice'});
  assert.deepEqual(old,classic);
  assert.deepEqual(protocol.draftPrompt(old,null),protocol.draftPrompt(classic,null));
  assert.notEqual(choice.sourceDigest,old.sourceDigest);
  const prompt=protocol.draftPrompt(choice,null),body=JSON.parse(prompt.user);
  assert.deepEqual(prompt.template,{id:'choice-draft',version:1});
  assert.doesNotMatch(prompt.sys+prompt.user,/旧计划|chapter\.landing|task\.outline/);
  assert.equal(body.task.chapter.landing,undefined);
  assert.equal(body.task.storyDirection,undefined);
  assert.equal(body.task.outline,undefined);
  assert.equal(body.scene.previousChoice,undefined);
  assert.deepEqual(prompt.schema.required,['content','decision','consequence','nextScene']);
  assert.equal(body.task.authorBrief.text,before.project.idea);
  assert.equal(body.material.canon.characters[1].authorProfile.desires,'设备得到妥善保管');
  assert.ok(body.continuity.world.length);
  assert.ok(body.task.chapter.lengthBudget);
  assert.throws(()=>protocol.parseScene(scene(first),classic),/格式/);
  assert.deepEqual(repo.readState(),before);
 });
});

test('a choice hands off only literal evidence and the next unresolved question, with no extra calls or automatic adoption',async()=>{
 const id=fixture(),seen=[];
 await repo.withProject(id,async()=>{
  const before=repo.readState(),note='保留程禾的决定权。';
  const {drafts:[draft],job}=await run({writingMode:'choice',note,planning:true},seen,[scene(first,16),scene(second,16)]);
  assert.equal(service.view().capabilities.features.characterChoice,true);
  assert.equal(job.writingMode,'choice');
  assert.equal(jobs.get(job.id).writingMode,'choice');
  assert.deepEqual(job.calls.map(c=>c.template.id),['choice-draft','choice-draft','state-register']);
  assert.equal(draft.generation.planCalls,0);
  assert.equal(draft.generation.writingMode,'choice');
  assert.equal(draft.generation.planning,false);
  assert.deepEqual(draft.generation.choiceTrail,[first,second]);
  assert.equal(draft.data.content,[prose(first,16),prose(second,16)].join('\n\n'));
  assert.equal(draft.generation.nativeNextScene,null);
  assert.equal(draft.generation.nativeChapterComplete,true);
  assert.equal(seen[0].input.task.chapterRequest,note);
  assert.equal(seen[0].input.task.chapter.minimumCharacters,640);
  assert.match(seen[0].input.scene.completion,/达到最低篇幅/);
  assert.equal(seen[1].input.continuity.liveScene.content,prose(first,16));
  assert.deepEqual(seen[1].input.scene.previousChoice,first);
  assert.equal(seen[1].input.scene.phase,'closing');
  assert.ok(!seen[2].p.user.includes(first.nextScene));
  assert.deepEqual(repo.readState().assets,before.assets);
  assert.deepEqual(repo.readState().novelSettings,before.novelSettings);
  const edited=await novel.editDraft({step:'chapter',id:draft.id,data:{...draft.data,content:draft.data.content+'已编辑。'}});
  assert.equal(edited.generation.choiceTrail,undefined);
  assert.equal(edited.data.continuity.stateChanges,undefined);
  assert.throws(()=>service.accept(draft),/请先保存/);
  assert.deepEqual(repo.readState().assets,before.assets);
 });
});

test('choice on/off keeps the same adopted facts and restores the original director without a settings migration',async()=>{
 const id=fixture(true);
 await repo.withProject(id,async()=>{
  const initial=repo.readState(),seen=[];
  const prior=await run({},[],[classic()]);
  service.accept(prior.drafts[0]);
  const delta={...memory,world:[{key:'program-gap',kind:'fact',subjectIds:[],status:'established',value:first.consequence,paragraph:1}]};
  const choice=await run({writingMode:'choice',maxCalls:2},seen,[scene({...first,nextScene:null},34)],delta);
  assert.deepEqual(seen.map(r=>r.id),['choice-draft','state-register']);
  assert.equal(choice.drafts[0].storyDirection,undefined);
  assert.equal(seen[0].input.task.chapter.number,2);
  assert.equal(seen[0].input.task.chapter.minimumCharacters,undefined);
  assert.equal(seen[0].input.sourceArchive.catalog.length,1);
  assert.deepEqual(seen[0].input.material.authorContext.snapshotContext.coverage.covered,[1]);
  const adopted=service.accept(choice.drafts[0]);
  assert.equal(adopted.generation.writingMode,'choice');
  assert.deepEqual(repo.readState().assets.find(a=>a.type==='outline'),initial.assets.find(a=>a.type==='outline'));
  const restore=[];
  const result=await run({writingMode:'classic'},restore,[classic()]);
  assert.deepEqual(restore.map(r=>r.id),['story-director','draft','state-register']);
  assert.equal(result.drafts[0].generation.writingMode,'classic');
  assert.equal(result.drafts[0].generation.choiceTrail,undefined);
  assert.equal(restore[1].input.material.authorContext.snapshotContext.snapshots.world[0].value,first.consequence);
  assert.deepEqual(repo.readState().novelSettings,initial.novelSettings);
  assert.deepEqual(repo.readState().assets.find(a=>a.id===adopted.id),adopted);
 });
});

test('different second-scene decisions change the third task without leaking the other branch',async()=>{
 const input=structuredClone(cases[0]);
 input.settings.wordsPerChapter=1800;
 const id=evaluation.createFixture(input);
 await repo.withProject(id,async()=>{
  const before=repo.readState().assets;
  const turns=[
   {decision:'罗叔交出话筒。',consequence:'程禾接通直播。',nextScene:'直播已经开始，她如何说明缺音？'},
   {decision:'罗叔收回话筒。',consequence:'直播室的门锁上了。',nextScene:'留在门外的程禾如何通知同学？'}
  ];
  const prompts=[];
  for(const [n,turn] of turns.entries()){
   const last=n===0?{decision:'她承认误删了录音。',consequence:'操场上一片安静。'}:
    {decision:'她把停播通知贴在门口。',consequence:'同学们散去了。'};
   const seen=[];
   const result=await run({writingMode:'choice',maxCalls:4},seen,[scene(first,25),scene(turn,25),scene({...last,nextScene:null},25)]);
   assert.deepEqual(seen.map(v=>v.id),['choice-draft','choice-draft','choice-draft','state-register']);
   assert.deepEqual(seen[2].input.scene.previousChoice,turn);
   assert.equal(seen[2].input.continuity.liveScene.content,prose(turn,25));
   assert.ok(!seen[2].p.user.includes(turns[1-n].decision));
   assert.equal(result.drafts[0].generation.choiceTrail.length,3);
   prompts.push(seen.map(v=>v.p.user));
  }
  assert.deepEqual(prompts[0].slice(0,2),prompts[1].slice(0,2));
  assert.notEqual(prompts[0][2],prompts[1][2]);
  assert.deepEqual(repo.readState().assets,before);
 });
});

test('choice rewrite excludes the old body and keeps revision, adoption and asset identity separate',async()=>{
 const id=fixture(false,cases[1]);
 await repo.withProject(id,async()=>{
  const original=service.accept((await run({},[],[classic()])).drafts[0]);
  const seen=[],body={assetId:original.id,chapterOperation:'rewrite',writingMode:'choice'};
  const replacement=await run(body,seen,[scene(second,34)]);
  assert.equal(seen[0].input.operation,'rewrite');
  assert.equal(seen[0].input.task.chapter.position,'final');
  assert.match(seen[0].input.scene.completion,/核心悬念/);
  assert.ok(!seen[0].p.user.includes(original.data.content));
  assert.equal(seen[0].input.material.narration.mode,'first-person');
  const saved=service.accept(replacement.drafts[0]);
  assert.equal(saved.id,original.id);
  assert.equal(saved.revision,original.revision+1);
  assert.ok(saved.versions.some(v=>v.data?.content===original.data.content));
  const edits=[];
  const revised=await run({assetId:saved.id,chapterOperation:'revise'},edits,[{content:saved.data.content}]);
  assert.equal(edits[0].id,'revision');
  assert.equal(revised.drafts[0].generation.writingMode,undefined);
  assert.equal(revised.drafts[0].generation.choiceTrail,undefined);
  const rolledBack=require('./wizard-store').rollbackAsset(saved.id,0);
  assert.equal(rolledBack.id,original.id);
  assert.equal(rolledBack.data.content,original.data.content);
  assert.equal(rolledBack.generation?.choiceTrail,undefined);
  assert.notEqual(rolledBack.generation?.writingMode,'choice');
 });
});

test('choice keeps strict length limits and cannot add filler or silently truncate when the writer stops',async()=>{
 const id=fixture();
 await repo.withProject(id,async()=>{
  const before=repo.readState();
  for(const [size,issue] of [[2,/未达到篇幅/],[80,/超过本章篇幅/]]){
   const seen=[];
   await assert.rejects(run({writingMode:'choice'},seen,[scene(second,size)]),issue);
   assert.equal(seen.length,1);
   assert.deepEqual(repo.readState(),before);
  }
 });
});

test('invalid modes, compatibility projects and implicit edits cannot silently use the wrong writer',async()=>{
 const id=fixture();
 await repo.withProject(id,async()=>{
  const draft=(await run({},[],[classic()])).drafts[0],before=jobs.list();
  const seen=[],start=body=>service.start({step:'chapter',writingMode:'choice',...body},model(seen,[]),'reject');
  for(const writingMode of ['','default',null,'prototype',[],false])assert.throws(()=>start({writingMode}),/请选择/);
  for(const params of [{rewriteDraftId:draft.id},{chapterOperation:'revise',rewriteDraftId:draft.id}])assert.throws(()=>start(params),/模式/);
  assert.throws(()=>jobs.start({step:'outline',writingMode:'choice'},novel,model(seen,[]),'reject'),/模式/);
  for(const engine of ['legacy','events-v2']){
   novel.configureEngine({engine});
   assert.throws(()=>start({}),/模式/);
   await assert.rejects(novel.generate({step:'chapter',writingMode:'choice'},model(seen,[])),/模式/);
  }
  assert.deepEqual(jobs.list(),before);
  assert.equal(seen.length,0);
 });
});

test('invalid excerpts or a missing native stop cannot promote an ungrounded turn into a draft',async()=>{
 const id=fixture();
 await repo.withProject(id,async()=>{
  const before=repo.readState(),prepared=protocol.prepare(build(before,1,{writingMode:'choice'}).spec);
  for(const patch of [{decision:''},{decision:'不存在的选择'},{consequence:null},{consequence:'甲'.repeat(241)},{extra:true},{nextScene:undefined},{nextScene:''}]){
   assert.throws(()=>protocol.parseScene({...scene(first),...patch},prepared),/摘录|格式/);
  }
  const seen=[];
  await assert.rejects(run({writingMode:'choice'},seen,[scene(first),{...scene(second),consequence:first.consequence}]),/后果须为本场正文/);
  assert.deepEqual(seen.map(v=>v.id),['choice-draft','choice-draft']);
  assert.deepEqual(repo.readState(),before);
  const next=[];
  await assert.rejects(run({writingMode:'choice'},next,[scene(first),scene({...second,nextScene:'仍有未决问题'})]),/收束轮仍未完成/);
  assert.equal(next.length,2);
  assert.deepEqual(repo.readState(),before);
 });
});
