const {test}=require('node:test'),assert=require('node:assert/strict'),{createState}=require('./story-domain/kernel/state'),D=require('./story-domain/model/chapter-draft'),{generate}=require('./application/chapter-writing');
function spec(){return {version:1,state:createState({projectId:'schedule',characters:['a','b'].map(id=>({id,name:id,locationId:null,destinationId:null,knownFactIds:[]})),locations:[],objects:[],facts:[]}),viewpointId:'a',setting:'合成广播站故事：负载试验没有名额，不能直接交付；决定是否承担延期损失。',minimumCharacters:1280,targetCharacters:1600,maximumCharacters:2400,authorContext:{sourceProjection:'all-accepted-prose',world:[],characters:[],acceptedChapters:[{assetId:'one',number:2,revision:1,content:'设备未经试验不能交付，今晚没有名额。'}]},chapterScope:{number:3,totalChapters:3,title:'选择',goal:'是否交付',plotPoints:[],policy:'建议'}};}
const read=()=>JSON.stringify({clock:{epochDate:null,deadlines:[]}});

test('project scene protocol requests prose and positive next work without a dialogue selector',()=>{
 const p=D.prepare(spec());for(const maxTokens of [1024,8192]){const q=D.draftPrompt(p,null,{maxScenes:5,callsRemaining:5,maxTokens}),b=JSON.parse(q.user);assert.equal(b.scene.maxTokens,undefined);assert.equal(b.tentativePlan,null);assert.deepEqual(q.schema.required,['content','nextScene']);assert.ok(!Object.hasOwn(q.schema.properties,'chapterComplete'));assert.ok(!b.scene.purpose.includes('停在这项具体提议之后'));assert.match(b.task.scope,/背景/);}
});

test('project development and closing expose only this rounds numeric length instruction without rewriting the author brief',()=>{
 const input=spec();input.setting+=' 作者另行明确：共三章，每章目标1600字。';
 const prepared=D.prepare(input),original=structuredClone(input),next='询问值班负责人当前是否有空余试验名额，答复在实际写作中形成。';
 const lengthPaths=(value,prefix='')=>Object.entries(value||{}).flatMap(([key,child])=>{const location=prefix?prefix+'.'+key:key;return typeof child==='number'&&['minimumCharacters','targetCharacters','maximumCharacters'].includes(key)?[location]:child&&typeof child==='object'?lengthPaths(child,location):[];});
 for(const options of [{index:1},{index:2,segments:[{content:'已完成的本章行动。'+'甲'.repeat(1700)}],nextScene:next}]){
  const body=JSON.parse(D.draftPrompt(prepared,null,options).user);
  assert.equal(body.task.authorBrief.text,input.setting,'authored numeric requirements remain literal author data');
  assert.equal(body.task.chapter.length,undefined);assert.equal(body.task.length,undefined);
  assert.deepEqual(lengthPaths(body).sort(),['scene.maximumCharacters','scene.targetCharacters']);
  assert.ok(body.scene.targetCharacters>0);assert.ok(body.scene.maximumCharacters>=body.scene.targetCharacters);
  assert.equal(body.scene.phase,options.index===1?'development':'closing');
 }
 assert.deepEqual(input,original,'projection does not change configured chapter targets or author text');
 assert.equal(prepared.material.targetCharacters,1600);assert.equal(prepared.material.minimumCharacters,1280);assert.equal(prepared.material.maximumCharacters,2400);
});

test('whole chapter revision retains chapter length while generic writing keeps its previous chapter allowance',()=>{
 const revision=spec();Object.assign(revision,{operation:'revise',revision:{content:'未修改开篇保持。\n\n原稿结尾。',instructions:'只改结尾的承诺，保留其他原文。'}});
 const body=JSON.parse(D.draftPrompt(D.prepare(revision),null).user);
 assert.equal(body.scene.phase,'revision');assert.match(body.scene.purpose,/完整本章正文/);
 assert.deepEqual(body.task.chapter.length,{minimumCharacters:1280,targetCharacters:1600,maximumCharacters:2400});assert.equal(body.sourceDraft,revision.revision.content);assert.equal(body.scene.targetCharacters,1600);assert.equal(body.scene.maximumCharacters,2400);
 const generic=spec();delete generic.authorContext;const prompt=D.draftPrompt(D.prepare(generic),null),old=JSON.parse(prompt.user);
 assert.deepEqual(prompt.schema.required,['content','chapterComplete']);assert.equal(old.task.minimumCharacters,1280);assert.equal(old.task.maximumCharacters,2400);assert.equal(old.continuation.targetCharacters,1600);
});

test('a temporary transport allowance changes no project creative task or scene size',()=>{
 const p=D.prepare(spec()),a=D.draftPrompt(p,null,{maxScenes:1,callsRemaining:1,maxTokens:1024}),b=D.draftPrompt(p,null,{maxScenes:5,callsRemaining:5,maxTokens:8192});assert.equal(a.user,b.user);assert.equal(a.sys,b.sys);assert.deepEqual(a.schema,b.schema);
 const segments=[{content:'前场实际落点。'+'甲'.repeat(300)}],nextScene='让程禾当面询问可用试验时段，答复在本场形成。',c=D.draftPrompt(p,null,{segments,nextScene,index:2,maxScenes:2,callsRemaining:1,maxTokens:1024}),d=D.draftPrompt(p,null,{segments,nextScene,index:2,maxScenes:5,callsRemaining:4,maxTokens:8192});assert.equal(c.user,d.user);
});

test('successive calls receive the exact native next task while chapter directions remain background',async()=>{
 const input={...spec(),targetCharacters:3200,maximumCharacters:4800},parts=['程禾请求提前交付，对方拒绝。她决定撤回申请。'+'甲'.repeat(780),'她发出延期通知，失去本周报酬，但不再交付未经试验的设备。'+'乙'.repeat(650)],next='写程禾如何向电台通知无法如期交付，呈现当下回应；不预定对方接受。',seen=[],stages=[];let calls=0,writes=0;
 const f=async p=>{calls++;if(p.sys.startsWith('CHAPTER_CONTINUITY_READ'))return read();assert.ok(p.sys.startsWith('CHAPTER_WRITING_DRAFT'));seen.push(JSON.parse(p.user));return JSON.stringify({content:parts[writes++],nextScene:writes===2?null:next});};
 const r=await generate(input,{settings:{maxTokens:8192},allocation:()=>({callsRemaining:6-calls}),story:f,draft:f},{invoke:async(fn,build,stage)=>{stages.push(stage);return fn(build({}));}});
 assert.deepEqual(stages,['chapter-context','chapter-scene-1','chapter-scene-2']);assert.equal(r.planCalls,0);assert.equal(r.content,parts.join('\n\n'));assert.equal(seen[1].continuity.liveScene.content,parts[0]);assert.equal(seen[1].scene.phase,'development');assert.equal(seen[1].scene.purpose,next);assert.notEqual(seen[0].scene.purpose,seen[1].scene.purpose);assert.deepEqual(seen[0].task,seen[1].task);assert.equal(r.nativeChapterComplete,true);assert.equal(calls,3);
});

test('a natural ending consumes no extra call and does not extend prose to satisfy a minimum',async()=>{
 for(const sufficient of [false,true]){let writes=0;const content=sufficient?'原文落到当下结果。'+'甲'.repeat(1300):'原文已经自然停下。';const run=generate(spec(),{story:read,draft:async()=>{writes++;return JSON.stringify({content,nextScene:null});}});if(sufficient){const r=await run;assert.equal(r.content,content);assert.equal(r.nativeChapterComplete,true);}else await assert.rejects(run,/篇幅目标/);assert.equal(writes,1);}
});

test('project local revision asks for the complete revised body and retains untouched source passages',async()=>{
 const input=spec(),unchanged='开篇原文保持：程禾在值班室等待试验名额。',oldEnding='她答应当晚未经试验交付。',newEnding='她说明设备仍需试验，没有作出交付承诺。';
 Object.assign(input,{minimumCharacters:20,targetCharacters:100,maximumCharacters:500,operation:'revise',revision:{content:unchanged+'\n\n'+oldEnding,instructions:'只改结尾的交付承诺，开篇原文保持。'}});
 input.chapterScope.goal='原章仍待决定最终是否交付；局部修订不应代替这个开放的决定。';
 let writes=0;const content=unchanged+'\n\n'+newEnding,result=await generate(input,{story:read,draft:async prompt=>{writes++;const body=JSON.parse(prompt.user);assert.equal(body.operation,'revise');assert.equal(body.sourceDraft,input.revision.content);assert.match(body.scene.purpose,/完整本章正文/);assert.match(body.scene.purpose,/含未修改部分/);assert.ok(!body.scene.purpose.includes('首个待改场面'));assert.deepEqual(prompt.schema.required,['content']);return JSON.stringify({content});}});
 assert.equal(writes,1);assert.equal(result.content,content);assert.ok(result.content.startsWith(unchanged+'\n\n'));assert.equal(result.nativeChapterComplete,null);assert.equal(result.completionContract,'whole-body-revision');assert.equal(Object.hasOwn(result,'nativeNextScene'),false);
});

test('project local revision rejects continuation or completion fields after one response rather than doubling the revised chapter',async()=>{
 const input=spec();Object.assign(input,{minimumCharacters:20,targetCharacters:100,maximumCharacters:500,operation:'revise',revision:{content:'原生开篇未改。\n\n角色尚未决定是否交付，事情保持开放。',instructions:'只修改一句对话，其他内容保留，不续写。'}});
 const content='原生开篇未改。\n\n角色说明尚需核实，仍未决定是否交付。';
 for(const extra of [{nextScene:'再写角色最终是否交付的结局。'},{chapterComplete:false},{chapterComplete:true}]){let writes=0,saved=[];await assert.rejects(generate(input,{story:read,draft:async()=>{writes++;return JSON.stringify({content,...extra});}},{onSegment:scenes=>saved=scenes}));assert.equal(writes,1);assert.equal(saved.length,1);assert.equal(saved[0].content,content);}
});

test('continuation permission is explicit: old false, missing, empty or malformed next work never starts another request',async()=>{
 const content='保留原生响应的正文。'+'甲'.repeat(1300),bad=[{content,chapterComplete:false},{content},{content,nextScene:''},{content,nextScene:'   '},{content,nextScene:23},{content,nextScene:'甲'.repeat(401)},{content,nextScene:null,extra:true}];
 for(const value of bad){let writes=0,saved;await assert.rejects(generate(spec(),{story:read,draft:async()=>{writes++;return JSON.stringify(value);}},{onSegment:s=>saved=s}));assert.equal(writes,1);assert.equal(saved[0].content,content);}
});

test('chapter background keeps local and final scope while closing owns the current assignment',()=>{
 const next='让视角人物当场尝试联系负责人，答复留给实际写作。';for(const number of [1,2,3]){const input=spec();input.chapterScope.number=number;const p=D.prepare(input),segments=[{content:'现场试验未排上，申请仍待处理。'+'甲'.repeat(1000)}],b=JSON.parse(D.draftPrompt(p,null,{segments,index:2,maxScenes:5,callsRemaining:4,nextScene:next}).user);assert.equal(b.task.authorBrief.text,input.setting);assert.equal(b.task.outline.direction,input.chapterScope.goal);assert.equal(b.continuity.liveScene.content,segments[0].content);assert.equal(b.task.chapter.position,number===3?'final':'continuing');assert.equal(b.scene.phase,'closing');assert.equal(b.scene.proposedContinuation,next);assert.notEqual(b.scene.purpose,next);assert.match(b.scene.purpose,/当下结果|直接反应|后果|落点|收束/);if(number<3){assert.match(b.scene.purpose,/本章的局部变化/);assert.doesNotMatch(b.scene.purpose,/全篇主要阻力/);}else{assert.match(b.scene.purpose,/全篇主要阻力/);assert.match(b.scene.purpose,/实际取舍/);}}
});

test('overlength save policy does not change the one closing request or its original prose',async()=>{
 const parts=['甲'.repeat(2500),'乙'.repeat(100)],next='处理刚收到的实际答复，落到本章当前结果。',seen=[],run=allowOverlength=>{let calls=0;return generate(spec(),{story:read,draft:async p=>{seen.push({allowOverlength,prompt:p});const body=JSON.parse(p.user);if(calls){assert.equal(body.scene.phase,'closing');assert.equal(body.scene.proposedContinuation,next);assert.notEqual(body.scene.purpose,next);}return JSON.stringify({content:parts[calls++],nextScene:calls===2?null:next});}},{allowOverlength});};
 await assert.rejects(run(false),/篇幅上限/);const result=await run(true);assert.equal(result.content,parts.join('\n\n'));assert.equal(result.lengthWarning.actualCharacters,2600);assert.equal(result.lengthWarning.maximumCharacters,2400);assert.equal(result.segments.length,2);assert.equal(seen.length,4);for(let index=0;index<2;index++){assert.equal(seen[index].prompt.user,seen[index+2].prompt.user);assert.deepEqual(seen[index].prompt.schema,seen[index+2].prompt.schema);}
});

test('a project closing response cannot authorize another side quest, even with overlength saving enabled',async()=>{
 const input=spec(),parts=['原生首场已经推进人物处境。'+'甲'.repeat(1800),'原生收束轮仍留下待办，未声称结束。'+'乙'.repeat(300)],next=['让程禾明早另找一台设备，回应留给正文。','再让程禾去借另一件工具，之后再处理当前决定。'],seen=[],saved=[],raw=[];let writes=0;
 await assert.rejects(generate(input,{story:read,draft:async p=>{const b=JSON.parse(p.user);seen.push(b);assert.ok(writes<2,'the closing response must not trigger a third writer');const response={content:parts[writes],nextScene:next[writes]};raw.push(structuredClone(response));writes++;return JSON.stringify(response);}},{allowOverlength:true,onSegment:s=>saved.push(s)}),e=>e.jobControl===true&&/收束|未完成|未收章/.test(e.message));
 assert.equal(writes,2);assert.equal(seen[0].scene.phase,'development');assert.equal(seen[1].scene.phase,'closing');assert.equal(seen[1].scene.proposedContinuation,next[0]);assert.notEqual(seen[1].scene.purpose,next[0]);assert.deepEqual(saved.at(-1).map(s=>s.content),parts);assert.deepEqual(raw.map(s=>s.nextScene),next);assert.equal(raw[1].nextScene,next[1]);
});

test('project prose progress changes the actual task to closing independently of transport capacity',()=>{
 const p=D.prepare(spec()),next='次日另试一种方案，结果尚未确定。',segments=[{content:'原生首场已有结果。'+'甲'.repeat(1800)}],build=limits=>JSON.parse(D.draftPrompt(p,null,{segments,nextScene:next,index:2,...limits}).user),a=build({maxScenes:2,callsRemaining:1,maxTokens:1024}),b=build({maxScenes:6,callsRemaining:5,maxTokens:8192});
 assert.deepEqual(a,b);assert.equal(a.scene.phase,'closing');assert.notEqual(a.scene.purpose,next);assert.equal(a.scene.proposedContinuation,next);assert.equal(a.continuity.liveScene.content,segments[0].content);assert.match(a.scene.purpose,/当下结果|直接反应|后果|落点|收束/);assert.equal(D.roundFor(p,{segments,index:2,callsRemaining:5,maxTokens:8192}).remainingCharacters,0);
});

test('generic boolean compatibility keeps its production boundary regardless of overlength save permission',async()=>{
 const input=spec();delete input.authorContext;const content='保留通用布尔协议的原生正文。'+'甲'.repeat(2500);
 for(const allowOverlength of [false,true]){let writes=0,saved;await assert.rejects(generate(input,{draft:async prompt=>{writes++;assert.deepEqual(prompt.schema.required,['content','chapterComplete']);return JSON.stringify({content,chapterComplete:false});}},{planning:false,allowOverlength,onSegment:s=>saved=s}),/篇幅上限/);assert.equal(writes,1);assert.equal(saved[0].content,content);}
});

test('author-directed native draft compilation retains a pending scene instead of inventing completion',()=>{
 const p=D.prepare(spec()),content='原生场面仍留下未解决的问题。'+'甲'.repeat(1300),next='写程禾把延期通知送到值班室，呈现实际反应。',scene=D.parseScene({content,nextScene:next},p),options={segments:[{content,contentHash:scene.handoff.contentHash}],drafts:[scene]};const compile=require('./application/chapter-writing').resultFromScenes;assert.throws(()=>compile(p,options),/作者明确选择/);const result=compile(p,{...options,allowIncomplete:true});assert.equal(result.content,content);assert.equal(result.nativeChapterComplete,false);assert.equal(result.lastScene.content,content);assert.equal(scene.nextScene,next);
});

test('budget suspension retains native next work and replay transfers exactly that task without recharging the earlier scene',async()=>{
 const input=spec(),first='原生首场，程禾决定延期但尚未通知。'+'甲'.repeat(800),second='她送出延期通知并面对损失。'+'乙'.repeat(600),next='让程禾将延期通知送到值班室并处理当场回应。',entries=[],seen=[];let cap=2,charged=0,reused=0;
 const invoke=async(fn,factory,stage)=>{const prior=entries.find(e=>e.stage===stage);if(prior){reused++;assert.equal(JSON.stringify(factory(prior.allocation,{replay:true})),prior.key);return prior.value;}if(charged>=cap)throw Object.assign(Error('预算暂停'),{budgetExceeded:true});const allocation={callsRemaining:cap-charged,maxTokens:8192},prompt=factory(allocation);charged++;const value=await fn(prompt);entries.push({stage,allocation,key:JSON.stringify(prompt),value});return value;};
 const complete={settings:{maxTokens:8192},story:async()=>read(),draft:async prompt=>{const b=JSON.parse(prompt.user);seen.push(b);return JSON.stringify({content:b.scene.index===1?first:second,nextScene:b.scene.index===1?next:null});}};
 await assert.rejects(generate(input,complete,{invoke}),/预算暂停/);assert.equal(charged,2);cap=3;const result=await generate(input,complete,{invoke});assert.equal(charged,3);assert.equal(reused,2);assert.equal(seen.length,2);assert.equal(seen[1].scene.phase,'closing');assert.equal(seen[1].scene.proposedContinuation,next);assert.notEqual(seen[1].scene.purpose,next);assert.equal(seen[1].continuity.liveScene.content,first);assert.equal(result.content,first+'\n\n'+second);
});
