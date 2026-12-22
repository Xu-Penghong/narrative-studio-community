const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const repo=require('./project-repository'),novel=require('./novel-domain'),store=require('./wizard-store'),jobs=require('./novel-jobs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'manuscript-workbench-'));repo.setDirectory(root);
test('DeepSeek workbench shares native object format and nonthinking mode with writing evaluation',async()=>{
 let request;const complete=require('./model-adapters/novel').createNovelModel({profile:()=>({provider:'deepseek'}),chatCompletion:async p=>{request=p;return '{}';}});
 await complete.draft({sys:'CHAPTER_WRITING_DRAFT',user:'fixture',schema:{type:'object'}});
 assert.equal(request.jsonObject,true);assert.equal(request.jsonSchema,undefined);assert.deepEqual(request.thinking,{type:'disabled'});assert.equal(request.temperature,0.8);
 assert.match(request.system,/Response JSON schema: \{"type":"object"\}/);
});
function fixture(){const pid=repo.createProject('模拟闭环','资料交接，模拟模型').project.id;repo.withProject(pid,()=>{const s=repo.readState();s.novelSettings={totalChapters:3,wordsPerChapter:400};s.assets=[{id:'w',type:'world',revision:1,fields:{era:'当代'},data:{era:'当代',rules:['原件只有一份']}},{id:'c1',type:'character',revision:1,fields:{name:'林川'},data:{name:'林川',secret:'作者层秘密',arc:'不可提前完成的人物弧线',endBelief:'未达到的终点信念'}},{id:'c2',type:'character',revision:1,fields:{name:'周禾'},data:{name:'周禾'}},{id:'o',type:'outline',revision:1,fields:{title:'交接'},data:{arcs:[{units:[{chapters:[1,2,3].map(number=>({number,title:'交接'+number,goal:'核实来历',plotPoints:['未经正文发生的建议动作'],characterIds:['c1','c2']}))}]}]}}];repo.writeState(s);novel.configureEngine({engine:'writing'});});return pid;}
function clockReply(p){return JSON.stringify({...(p.schema.properties.anchors?{anchors:[]}:{}),...(p.schema.properties.clock?{clock:{epochDate:null,deadlines:[]}}:{})});}
function model(n,seen=[]){return {story:async p=>{if(p.template?.id==='state-register')return JSON.stringify({world:[],characters:[],chapter:[]});if(p.sys.startsWith('CHAPTER_CONTINUITY_READ')){seen.push({stage:'context',prompt:p});return clockReply(p);}if(p.sys.startsWith('CHAPTER_SCENE_TIME')){seen.push({stage:'time',prompt:p});return clockReply(p);}seen.push({stage:'plan',prompt:p});const b=JSON.parse(p.user);return JSON.stringify({proposalId:b.catalog.proposals[0]?.id??null,barrierIds:[],responderId:b.catalog.proposals.length?b.material.narration.viewpointRef:null});},draft:async p=>{seen.push({stage:'draft',prompt:p});return JSON.stringify({content:('模拟正文：第'+n+'章。林川把文件留在桌上，周禾没有读过，暂时不知道里面写了什么。').repeat(15),...((p.schema.anyOf?.[0]||p.schema).properties.nextScene?{nextScene:null}:{})});}};}
test('workbench uses one writer for three chapters, adopts exact prose and reads only accepted prior project assets',async()=>{
 const pid=fixture(),other=fixture(),otherBefore=repo.withProject(other,()=>repo.readState());
 await repo.withProject(pid,async()=>{let last;for(let n=1;n<=3;n++){
 const seen=[],d=(await novel.generate({step:'chapter'},model(n,seen))).drafts[0];assert.equal(d.data.schemaVersion,3);assert.equal(repo.readState().assets.filter(a=>a.type==='chapter').length,n-1);assert.deepEqual(seen.map(x=>x.stage),['draft']);
 const prompt=seen.at(-1).prompt.user;if(last)assert.ok(seen.find(x=>x.stage==='draft').prompt.user.includes(JSON.stringify(last.data.content).slice(1,-1)));assert.equal(d.data.continuity.sourceChapters.length,n-1);assert.equal(d.data.storyState,undefined);assert.ok(!prompt.includes('不可提前完成的人物弧线'));assert.ok(!prompt.includes('未达到的终点信念'));const body=JSON.parse(prompt);assert.deepEqual(body.task.outline.possibilities,['未经正文发生的建议动作']);assert.equal(body.task.outline.status,'proposed-directions-not-required-events');assert.ok(!JSON.stringify(body.continuity).includes('未经正文发生的建议动作'));assert.ok(!prompt.includes('林川说文件来自库房'),'unverified metadata must not become next chapter material');
 const a=store.acceptDraft('chapter',d);assert.equal(a.data.content,d.data.content);assert.ok(a.data.continuity.snapshotCommit);assert.equal(a.schemaVersion,3);assert.equal(repo.readState().currentStep,4);last=a;
 }assert.equal(novel.view(repo.readState()).chapters.every(c=>c.hasContinuity&&!c.hasSnapshots&&!c.hasStoryState),true);await assert.rejects(novel.generate({step:'chapter'},model(4)),/目标章数/);
 const first=repo.readState().assets.find(a=>a.type==='chapter'&&a.data.chapterNumber===1);store.upsertAsset('chapter',{...first.fields,content:first.data.content+'修改'},'编辑',first.id);assert.ok(repo.readState().assets.filter(a=>a.type==='chapter').every(a=>a.stale));await assert.rejects(novel.generate({step:'chapter',assetId:last.id},model(3)),/前文/);
 const revisionCalls=[];const revised=(await novel.generate({step:'chapter',assetId:first.id},model(1,revisionCalls))).drafts[0];assert.deepEqual(revisionCalls.map(c=>c.stage),['draft']);assert.equal(JSON.parse(revisionCalls.at(-1).prompt.user).sourceDraft,repo.readState().assets.find(a=>a.id===first.id).data.content);assert.equal(JSON.parse(revisionCalls.at(-1).prompt.user).operation,'revise');assert.ok(revisionCalls.at(-1).prompt.user.includes('\"chapterRequest\":'));assert.ok(!revisionCalls.at(-1).prompt.user.includes('revisionSource'));const a=store.acceptDraft('chapter',revised);assert.equal(a.id,first.id);assert.equal(a.revision,3);assert.ok(repo.readState().assets.some(a=>a.type==='chapter'&&a.data.chapterNumber===2&&a.stale));
 });assert.deepEqual(repo.withProject(other,()=>repo.readState()),otherBefore);
});
test('paused budget resumes a native scene, rejects foreign jobs and never adopts automatically',async()=>{
 const pid=fixture(),foreign=fixture(),seen=[];let id;const resumeModel=model(1,seen);let n=0;const base=resumeModel.draft;resumeModel.draft=async p=>{const value=JSON.parse(await base(p));value.content=('第'+n+'场。合成续跑场面。').repeat(24);value.nextScene=++n===1?'回应原件交接。':null;return JSON.stringify(value);};
 await repo.withProject(pid,async()=>{id=jobs.start({step:'chapter',maxCalls:2},novel,resumeModel,'fixed').id;const paused=await jobs.wait(id);assert.equal(paused.status,'paused');assert.equal(paused.modelCheckpoints,1);assert.equal(repo.readState().drafts.chapter,undefined);});
 repo.withProject(foreign,()=>assert.throws(()=>jobs.resume(id,4,novel,model(1),'fixed'),/不属于/));
 await repo.withProject(pid,async()=>{jobs.resume(id,4,novel,resumeModel,'fixed');const done=await jobs.wait(id);assert.equal(done.status,'completed');assert.equal(done.reused,2);assert.deepEqual(seen.map(x=>x.stage),['draft','draft']);assert.equal(repo.readState().assets.filter(a=>a.type==='chapter').length,0);assert.equal(repo.readState().drafts.chapter[0].generation.jobId,id);});
});

test('an explicitly accepted overlength draft uses the ordinary compiler and retains exact native prose',async()=>{
 await repo.withProject(fixture(),async()=>{const content='原生超长正文：林川面对当下阻力作出选择。'.repeat(100),complete=model(1);complete.draft=async()=>JSON.stringify({content,nextScene:null});await assert.rejects(novel.generate({step:'chapter'},complete),/篇幅上限/);const d=(await novel.generate({step:'chapter',allowOverlength:true},complete)).drafts[0];assert.equal(d.data.content,content);assert.ok(d.generation.lengthWarning.actualCharacters>d.generation.lengthWarning.maximumCharacters);assert.ok(d.review.warnings.some(w=>w.includes('超出目标篇幅')));const a=store.acceptDraft('chapter',d);assert.equal(a.data.content,content);assert.equal(a.data.continuity.lastScene.content,content);});
});

test('story direction preserves a naturally stopped short draft without a length-fill call',async()=>{
 await repo.withProject(fixture(),async()=>{
  novel.configure({totalChapters:3,wordsPerChapter:400,storyDirection:true});
  const content='林川把原件还给周禾。她接过去，没有再问。',seen=[],complete=model(1,seen);
  complete.draft=async p=>{seen.push({stage:'draft',prompt:p});return JSON.stringify({content,nextScene:null});};
  const draft=(await novel.generate({step:'chapter'},complete)).drafts[0];
  assert.deepEqual(seen.map(x=>x.stage),['draft']);
  assert.deepEqual(draft.generation.lengthWarning,{actualCharacters:[...content].length,minimumCharacters:320,policy:'native-short-draft'});
  assert.equal(draft.generation.nativeNextScene,null);assert.equal(draft.data.content,content);
  assert.match(draft.review.warnings.join(' '),/低于参考篇幅/);
  assert.equal(repo.readState().assets.some(a=>a.type==='chapter'),false);
  assert.equal(store.acceptDraft('chapter',draft).data.content,content);
 });
});

test('the next scene inherits the chapter landing instead of executing the writer’s proposed detour',async()=>{
 await repo.withProject(fixture(),async()=>{
  const state=repo.readState();
  state.novelSettings={...state.novelSettings,wordsPerChapter:2400,storyDirection:true};
  const outline=state.assets.find(asset=>asset.type==='outline');
  outline.data.summary='后章才开启的全篇安排';
  const node=outline.data.arcs[0].units[0].chapters[0];
  node.goal='首章止于原件的来历得到确认。';
  repo.writeState(state);
  const packets=[],detour='直接写后章，把已查清的原件毁掉。',complete=model(1);
  complete.draft=async prompt=>{
   packets.push(JSON.parse(prompt.user));
   return JSON.stringify(packets.length===1?{content:'林川看了看手里的原件。',nextScene:detour}:{content:'周禾指出签名的位置。林川核实了原件的来历。',nextScene:null});
  };
  const draft=(await novel.generate({step:'chapter'},complete)).drafts[0];
  assert.equal(packets.length,2);
  assert.equal(packets[1].task.chapter.landing,node.goal);
  assert.equal(packets[1].scene.purpose,packets[0].scene.purpose);
  assert.equal(packets[1].continuity.liveScene.content,'林川看了看手里的原件。');
  assert.doesNotMatch(JSON.stringify(packets[1]),/把已查清的原件毁掉|后章才开启的全篇安排/);
  assert.equal(draft.data.content,'林川看了看手里的原件。\n\n周禾指出签名的位置。林川核实了原件的来历。');
 });
});

test('a saved scene resumes into the next scene without repeating prose or selecting dialogue',async()=>{
 const pid=fixture(),seen=[],request='林川问：“你愿意接收原件吗？”',parts=['他在门口等候。'.repeat(16)+request,'周禾回答：“不愿意。”林川选择自己保管，放弃当天提交机会。'+'他收起原件。'.repeat(30)];let writes=0,plans=0,id;
 const complete={story:async p=>{if(p.template?.id==='state-register')return JSON.stringify({world:[],characters:[],chapter:[]});seen.push(p);if(p.sys.startsWith('CHAPTER_CONTINUITY_READ'))return clockReply(p);plans++;throw Error('Unexpected selector');},draft:async p=>{seen.push(p);const b=JSON.parse(p.user);if(writes)assert.equal(b.continuity.liveScene.content,parts[0]);assert.equal(b.tentativePlan,null);return JSON.stringify({content:parts[writes++],nextScene:writes===2?null:'将原件交接后的新决定付诸行动。'});}};
 await repo.withProject(pid,async()=>{id=jobs.start({step:'chapter',maxCalls:2},novel,complete,'scene-fixed').id;const paused=await jobs.wait(id);assert.equal(paused.status,'paused');assert.equal(writes,1);assert.equal(plans,0);jobs.resume(id,3,novel,complete,'scene-fixed');const done=await jobs.wait(id);assert.equal(done.status,'completed',done.error);assert.equal(done.reused,2);assert.equal(writes,2);assert.equal(plans,0);assert.equal(seen.length,2);assert.equal(repo.readState().drafts.chapter[0].data.content,parts.join('\n\n'));assert.equal(repo.readState().assets.filter(a=>a.type==='chapter').length,0);});
});
test('draft edits clear stale model notes; short bodies and forged derived records are rejected',async()=>{
 await repo.withProject(fixture(),async()=>{const d=(await novel.generate({step:'chapter',planning:false},model(1))).drafts[0];const forged=structuredClone(d.data);forged.openQuestions=['伪造的派生记录'];await assert.rejects(novel.editDraft({step:'chapter',id:d.id,data:forged}),/不能手工/);
 const edited=await novel.editDraft({step:'chapter',id:d.id,data:{...d.data,content:d.data.content+'新结尾'}});assert.deepEqual(edited.data.draftIntroductions,[]);assert.deepEqual(edited.data.openQuestions,[]);assert.equal(store.acceptDraft('chapter',edited).data.content,edited.data.content);
 const bad=model(2);bad.draft=async p=>JSON.stringify({content:'太短',nextScene:null});await assert.rejects(novel.generate({step:'chapter'},bad),/目标/);assert.equal(repo.readState().assets.filter(a=>a.type==='chapter').length,1);
 });
});
test('source change during completion cannot overwrite a newer project or candidate',async()=>{
 await repo.withProject(fixture(),async()=>{const m=model(1);m.draft=async()=>{const s=repo.readState();s.project.idea+='变化';repo.writeState(s);return '{}';};await assert.rejects(novel.generate({step:'chapter'},m),/资料已变化/);assert.equal(repo.readState().drafts.chapter,undefined);});
});
test('scene checkpoint survives budget pause and only unfinished scenes call the model',async()=>{
 const pid=fixture(),foreign=fixture(),seen=[];
 const one='模拟第一场：林川将原件交给周禾，周禾收进蓝袋。'.repeat(10),two='模拟第二场：周禾从蓝袋取出原件，放到桌上，两人暂不作结论。'.repeat(10);
 const complete={story:async p=>p.template?.id==='state-register'?JSON.stringify({world:[],characters:[],chapter:[]}):clockReply(p),draft:async p=>{const input=JSON.parse(p.user);seen.push(input);return JSON.stringify({content:input.scene.index===1?one:two,nextScene:input.scene.index===2?null:'周禾从蓝袋取出原件，在桌上继续核对。'});}};
 let id;await repo.withProject(pid,async()=>{id=jobs.start({step:'chapter',planning:false,maxCalls:2},novel,complete,'scene-fixture').id;const paused=await jobs.wait(id);assert.equal(paused.status,'paused');assert.equal(paused.completedScenes,1);assert.equal(repo.readState().drafts.chapter,undefined);});
 repo.withProject(foreign,()=>assert.throws(()=>jobs.resume(id,3,novel,complete,'scene-fixture'),/不属于/));
 await repo.withProject(pid,async()=>{jobs.resume(id,3,novel,complete,'scene-fixture');const done=await jobs.wait(id);assert.equal(done.status,'completed');assert.equal(done.completedScenes,2);assert.equal(done.reused,2);const draft=repo.readState().drafts.chapter[0];assert.equal(draft.data.content,one+'\n\n'+two);assert.equal(draft.generation.sceneCount,2);assert.equal(seen.length,2);assert.equal(seen[1].continuity.liveScene.content,one);assert.equal(repo.readState().assets.filter(a=>a.type==='chapter').length,0);store.acceptDraft('chapter',draft);});
});
test('adoption keeps exact final scene; the next chapter reads prose and edits invalidate that marker',async()=>{
 await repo.withProject(fixture(),async()=>{
  const first=(await novel.generate({step:'chapter'},model(1))).drafts[0];
  assert.equal(first.data.continuity.lastScene.content,first.data.content);assert.equal(first.data.continuity.anchors,undefined);const a=store.acceptDraft('chapter',first);
  const nextSeen=[],next=(await novel.generate({step:'chapter'},model(2,nextSeen))).drafts[0];assert.ok(nextSeen.every(c=>c.stage==='draft'));
  const input=JSON.parse(nextSeen.find(c=>c.stage==='draft').prompt.user);assert.equal(input.continuity.startingEvidence.passages.filter(s=>s.sourceId==='chapter:'+a.id).map(p=>p.quote).join('\n\n'),a.data.content);
  const edited=await novel.editDraft({step:'chapter',id:next.id,data:{...next.data,content:next.data.content+'尾声'}});assert.equal(edited.data.continuity.lastScene,undefined);assert.equal(edited.data.continuity.protocol,undefined);
 });
});

test('workbench sends complete adopted biography on its identity card while future arcs and secrets remain outside character knowledge',()=>{
 repo.withProject(fixture(),()=>{
  const state=repo.readState(),asset=state.assets.find(a=>a.id==='c1');
  Object.assign(asset.data,{appearance:'合成人物四十二岁，袖口有墨痕。',backstory:'合成经历：在资料室任职十六年。\n此前做过两年临时工。  ',voice:'停顿之后才回答',relationship:{c2:'未公开的关系设定'}});
  const before=structuredClone(state),{spec}=require('./application/chapter-context').build(state,1),D=require('./story-domain/model/chapter-draft'),prepared=D.prepare(spec);
  for(const prompt of [D.planPrompt(prepared,[],null,{segments:[{content:'林川问：“你要接收原件吗？”',pendingProposal:'林川问：“你要接收原件吗？”'}]}),D.draftPrompt(prepared,null)]){
   const material=JSON.parse(prompt.user).material,card=material.canon.characters.find(p=>p.ref==='c1');
   if(prompt.template.id==='scene-plan'){assert.equal(card.authorProfile.backstory,undefined);assert.equal(JSON.parse(prompt.user).catalog.sources.find(s=>s.ownerRef==='c1'&&s.field==='backstory').text,asset.data.backstory);}else assert.deepEqual(card.authorProfile,Object.fromEntries(Object.entries(asset.data).filter(([key])=>!['arc','endBelief'].includes(key))));
   assert.equal(card.assetRevision,asset.revision);assert.equal(material.authorContext.characters,undefined);assert.equal(typeof material.authorContext.scope,'string');
   assert.deepEqual(material.canon.characters.map(p=>p.knownFactRefs),[[],[]]);assert.equal(material.canon.facts,undefined);
   for(const absent of [asset.data.arc,asset.data.endBelief])assert.ok(!prompt.user.includes(absent));
  }
  assert.deepEqual(state,before);assert.deepEqual(spec.authorContext.characters.find(p=>p.assetId==='c1').authorProfile,prepared.material.authorContext.characters.find(p=>p.assetId==='c1').authorProfile);
 });
});

test('imported outline keeps its complete current scope while the book proposal never enters factual reading',()=>{
 repo.withProject(fixture(),()=>{
  const state=repo.readState(),world=state.assets.find(a=>a.id==='w'),outline=state.assets.find(a=>a.id==='o');
  world.data.conflict='未来建议：女儿退掉工作，父亲同意搬家，最后迁入新屋。';
  const nodes=outline.data.arcs[0].units[0].chapters;
  nodes[0].plotPoints=['女儿回到老院。','父亲热饭，两人没有谈搬家。','晚间她看见父亲独自浇树，在这里停章。'];
  nodes[1].plotPoints=['第二章才发生的当众争吵。'];
  const before=structuredClone(state),{spec}=require('./application/chapter-context').build(state,1,{note:'保留沉默，不安排和解。'}),D=require('./story-domain/model/chapter-draft'),C=require('./story-domain/model/scene-continuity'),p=D.prepare(spec);
  assert.deepEqual(state,before);assert.equal(world.data.conflict,before.assets[0].data.conflict);
  const reader=C.seedPrompt(p);assert.ok(!reader.user.includes(world.data.conflict));assert.ok(!reader.user.includes(nodes[0].plotPoints[0]));assert.ok(reader.user.includes('原件只有一份'));
  for(const prompt of [D.planPrompt(p,[],null,{segments:[{content:'林川问：“你愿意回应吗？”',pendingProposal:'林川问：“你愿意回应吗？”'}]}),D.draftPrompt(p,null)]){
   const body=JSON.parse(prompt.user);assert.deepEqual((body.catalog?.outline||body.task.outline).possibilities,nodes[0].plotPoints);assert.equal(body.task.chapter.number,1);assert.equal(body.task.chapter.totalChapters,3);assert.equal(body.task.chapterRequest,'保留沉默，不安排和解。');
   assert.ok(!prompt.user.includes(world.data.conflict));assert.ok(!prompt.user.includes(nodes[1].plotPoints[0]));
  }
  assert.equal(spec.minimumCharacters,320);assert.equal(spec.maximumCharacters,600);
 });
});

test('workbench uses snapshots, selected original evidence and a read-only full archive',async()=>{
 await repo.withProject(fixture(),async()=>{
  for(let n=1;n<=2;n++){const d=(await novel.generate({step:'chapter'},model(n))).drafts[0];store.acceptDraft('chapter',d);}
  const state=repo.readState(),seen=[],m=model(3,seen);await novel.generate({step:'chapter'},m);
  assert.equal(seen.some(c=>c.stage==='context'),false);
  const writer=JSON.parse(seen.find(c=>c.stage==='draft').prompt.user);
  assert.equal(writer.sourceArchive.catalog.length,2);for(const chapter of state.assets.filter(a=>a.type==='chapter').slice(-1)){
   assert.equal(writer.continuity.startingEvidence.passages.filter(p=>p.sourceId==='chapter:'+chapter.id).map(p=>p.quote).join('\n\n'),chapter.data.content);
  }
  assert.equal(writer.material.canon.facts,undefined);assert.equal(writer.material.canon.objects,undefined);
 });
});

test('an unfinished closing checkpoint remains paused and replay cannot buy another scene',async()=>{
 const pid=fixture(),foreign=fixture(),foreignBefore=repo.withProject(foreign,()=>repo.readState()),parts=['原生首场：林川将原件留在值班桌，周禾仍未决定是否接收。'.repeat(10),'原生收束：林川说明当下的选择，下一步仍未解决。'.repeat(8)],next=['让林川处理周禾当场的回应，结果由正文形成。','明早再找另一个窗口询问，之后再处理交付。'];let writes=0,id;
 const complete={story:async p=>p.template?.id==='state-register'?JSON.stringify({world:[],characters:[],chapter:[]}):clockReply(p),draft:async p=>{const body=JSON.parse(p.user);assert.ok(writes<2,'a closing response cannot trigger another provider call');assert.equal(body.scene.phase,writes?'closing':'development');return JSON.stringify({content:parts[writes],nextScene:next[writes++]});}};
 await repo.withProject(pid,async()=>{
  id=jobs.start({step:'chapter',maxCalls:6,allowOverlength:true},novel,complete,'closing-fixture').id;const paused=await jobs.wait(id);assert.equal(paused.status,'paused');assert.equal(paused.calls.length,2);assert.equal(paused.completedScenes,2);assert.match(paused.error,/收束/);assert.equal(writes,2);assert.equal(repo.readState().drafts.chapter,undefined);
  const nativePath=path.join(repo.jobDirectory(),id+'.json'),before=JSON.parse(fs.readFileSync(nativePath)),nativeScenes=before.entries.filter(e=>e.ok&&/^chapter-scene-/.test(e.stage)).map(e=>JSON.parse(e.value));assert.deepEqual(nativeScenes.map(s=>s.content),parts);assert.deepEqual(nativeScenes.map(s=>s.nextScene),next);
  jobs.resume(id,6,novel,complete,'closing-fixture');const replayed=await jobs.wait(id);assert.equal(replayed.status,'paused');assert.equal(replayed.calls.length,2);assert.equal(replayed.completedScenes,2);assert.equal(writes,2);assert.equal(replayed.reused,4);assert.equal(repo.readState().assets.filter(a=>a.type==='chapter').length,0);const after=JSON.parse(fs.readFileSync(nativePath));assert.deepEqual(after.entries,before.entries);
 });
 assert.deepEqual(repo.withProject(foreign,()=>repo.readState()),foreignBefore);
});

test.after(()=>{if(path.dirname(root)===os.tmpdir()&&path.basename(root).startsWith('manuscript-workbench-'))fs.rmSync(root,{recursive:true,force:true});});
