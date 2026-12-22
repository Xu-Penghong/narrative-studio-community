const F=require('./story-domain/model/writing-focus');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const D=require('./story-domain/model/chapter-draft');
const {createState,digest}=require('./story-domain/kernel/state');
const {generate}=require('./application/chapter-writing');
const {createNovelModel}=require('./model-adapters/novel');
const {budgeted,BUDGET}=require('./evaluation/writing-evaluation');

// Deliberately independent of the three-scene benchmark and its writing cards.
function fixture(){
 const state=createState({projectId:'discovery-fixture',
  characters:[
   {id:'a',name:'林禾',locationId:'front',destinationId:null,knownFactIds:['record']},
   {id:'b',name:'陈墨',locationId:'workshop',destinationId:null,knownFactIds:['observation','cause']},
   {id:'c',name:'许清',locationId:'front',destinationId:null,knownFactIds:['secret']}
  ],
  locations:[{id:'front',name:'前厅',kind:'scene',parentId:null},{id:'workshop',name:'工作间',kind:'scene',parentId:null},{id:'archive',name:'前厅木柜',kind:'storage',parentId:'front'}],
  objects:[
   {id:'letter',name:'场地便笺',kind:'document',custody:{status:'known',characterId:'a'},placement:{kind:'carried',characterId:'a',locationId:null}},
   {id:'key',name:'木柜钥匙',kind:'physical',custody:{status:'known',characterId:'c'},placement:{kind:'carried',characterId:'c',locationId:null}}
  ],
  facts:[
   {id:'record',text:'便笺提议下周再借场地，尚未确认。',kind:'claim',locationId:null,sourceObjectId:'letter'},
   {id:'observation',text:'陈墨看到纸片边缘有一道折痕。',kind:'verified',locationId:'workshop'},
   {id:'cause',text:'陈墨怀疑折痕是叠放时压出的，尚未验证。',kind:'hypothesis',locationId:null,sourceActorId:'b'},
   {id:'secret',text:'许清私下决定明早搬走编号紫梧零七的匣子。',kind:'claim',locationId:null,sourceActorId:'c'}
  ]});
 return {version:1,state,viewpointId:'a',setting:'初秋，前厅与工作间相邻。',
  profiles:[{id:'a',role:'临时组织者',voice:'短句',desire:'想慢一点作决定'},{id:'b',role:'制作者',voice:'直接但留有余地'}],
  history:[{text:'上章林禾读过场地便笺。',audience:['a'],factIds:['record']},{text:'许清的旧章私密片段含紫梧零七。',audience:['c'],factIds:['secret']}],
  chapterIntent:'讨论当前交付，结局开放。',creativeScope:'相容的童年背景、当下行动与未解决的选择可在写作中自然产生。',
  protectedConstraints:['木柜钥匙由许清持有，不能无过程改成林禾持有。','便笺是未确认提议，不等于确定安排。'],
  availableFactIds:['observation','cause'],openQuestions:['林禾会不会继续留下？'],minimumCharacters:20,targetCharacters:160};
}
function emptyPlan(){return {taskIds:['request:1'],sourceIds:[]};}
function response(){return {content:'  林禾小时候听过潮声。\n陈墨说：“我见过这样的纸。”他猜折痕也许是压出来的。两人没有决定继续还是离开。\n',draftIntroductions:[
 {key:'new-childhood',statement:'林禾小时候听过潮声。',kind:'worldFact',subjectRefs:['a'],sourceRefs:[],evidence:'林禾小时候听过潮声。'},
 {key:'new-claim',statement:'陈墨声称见过这样的纸。',kind:'characterClaim',subjectRefs:['b'],sourceRefs:['b'],evidence:'陈墨说：“我见过这样的纸。”'},
 {key:'new-question',statement:'陈墨仍将折痕原因视为猜测。',kind:'hypothesis',subjectRefs:['b'],sourceRefs:['cause'],evidence:'他猜折痕也许是压出来的。'}
 ],openQuestions:['两人会不会继续？']};}
function sceneReply(d,done=true){return JSON.stringify({content:d.content,chapterComplete:done});}
function payload(prompt){return JSON.parse(prompt.user);}

test('discovery inputs do not require three frames or pre-register every compatible background',()=>{
 const spec=fixture(),before=structuredClone(spec),p=D.prepare(spec),prompt=D.draftPrompt(p,null);
 assert.equal(p.projectId,spec.state.projectId);assert.equal(p.sourceDigest,digest(spec));
 assert.equal(p.material.chapterIntent,spec.chapterIntent);assert.equal(p.material.creativeScope,spec.creativeScope);
 assert.deepEqual(p.material.protectedConstraints,spec.protectedConstraints);
 assert.equal(p.material.minimumCharacters,20);assert.equal(p.material.targetCharacters,160);
 assert.equal(Object.hasOwn(spec,'writingFrames'),false);
 assert.deepEqual(payload(prompt).tentativePlan,null);
 assert.ok(!prompt.user.includes(response().draftIntroductions[0].statement),'new background is created with the prose, not placed in advance by the program');
 assert.ok(Object.isFrozen(p.material.canon.facts));assert.deepEqual(spec,before);
 for(const changed of [{...spec,version:2},{...spec,viewpointId:'other-project-person'},{...spec,projectId:'different-project'}])assert.throws(()=>D.prepare(changed));
});

test('a selected scene does not prescribe character agreement or close every open question',()=>{
 const plan={taskIds:['request:1'],sourceIds:[]};
 const p=D.prepare(fixture()),prompt=D.draftPrompt(p,D.parsePlan(plan));
 assert.deepEqual(payload(prompt).tentativePlan,F.compile(plan,p));
 // The body is allowed to find another outcome; the parser validates no plot.
 const draft={content:'林禾没有离开。她坐下来，直到天色变暗，仍未想好下一步。',draftIntroductions:[],openQuestions:['下一步是什么？']};
 assert.strictEqual(D.parseDraft(draft,p),draft);
 assert.throws(()=>D.parsePlan({...emptyPlan(),writerId:'a'}));
 assert.throws(()=>D.parsePlan({...emptyPlan(),sceneTask:{speakerId:'a'}}));
});

test('source projection keeps private fact text and private history out of both prompts',()=>{
 const spec=fixture(),before=structuredClone(spec),p=D.prepare(spec);
 assert.deepEqual(p.audit.withheldFactIds,['secret']);
 assert.deepEqual(p.material.rememberedHistory,['上章林禾读过场地便笺。']);
 assert.deepEqual(p.material.canon.facts.map(f=>f.ref),['record','observation','cause']);
 const record=p.material.canon.facts.find(f=>f.ref==='record'),discovery=p.material.canon.facts.find(f=>f.ref==='cause');
 assert.deepEqual(record.source,{documentRef:'letter'});assert.equal(record.kind,'claim');
 assert.deepEqual(discovery.source,{characterRef:'b'});assert.equal(discovery.kind,'hypothesis');
 assert.deepEqual(discovery.initiallyKnownBy,['b']);assert.notEqual(discovery.availability,record.availability);
 assert.deepEqual(p.material.canon.characters.find(c=>c.ref==='a').knownFactRefs,['record']);
 for(const prompt of [D.planPrompt(p),D.draftPrompt(p,emptyPlan())]){
  assert.ok(!prompt.user.includes('紫梧零七'));
  assert.ok(!prompt.user.includes('"secret"'));
 }
 // Object positions are author continuity, not a claim of physical redaction.
 assert.deepEqual(p.material.canon.objects.find(o=>o.ref==='key').placement,{kind:'carried',characterId:'c',locationId:null});
 assert.deepEqual(spec,before);
});

test('discovery opportunities must cite real sources and cannot manufacture an earlier contact',()=>{
 const unknown=fixture();unknown.availableFactIds.push('not-in-project');assert.throws(()=>D.prepare(unknown));
 const duplicate=fixture();duplicate.availableFactIds.push('cause');assert.throws(()=>D.prepare(duplicate));
 const noSource=fixture();noSource.state.facts.push({id:'unsupported-opportunity',text:'尚未获知的无来源内容',kind:'claim',locationId:null});noSource.availableFactIds.push('unsupported-opportunity');assert.throws(()=>D.prepare(noSource));
 const bypass=fixture();bypass.history.push({text:'以历史片段偷渡秘密',audience:['a'],factIds:['secret']});assert.throws(()=>D.prepare(bypass));
 const p=D.prepare(fixture());assert.ok(p.sourceRefs.includes('letter'));assert.ok(!p.sourceRefs.includes('key'));assert.ok(!p.sourceRefs.includes('secret'));
});

test('same-response first creation preserves narrator additions, attributed claims and hypotheses as draft declarations',()=>{
 const spec=fixture(),before=structuredClone(spec),p=D.prepare(spec),raw=response(),rawBefore=structuredClone(raw),parsed=D.parseDraft(raw,p);
 assert.strictEqual(parsed,raw);assert.deepEqual(parsed,rawBefore);
 assert.deepEqual(parsed.draftIntroductions.map(r=>r.kind),['worldFact','characterClaim','hypothesis']);
 assert.deepEqual(D.introductionBindings(parsed),parsed.draftIntroductions.map(row=>({key:row.key,evidenceStatus:'literal',semanticStatus:'unverified'})));
 assert.equal(parsed.content,rawBefore.content);assert.deepEqual(parsed.openQuestions,rawBefore.openQuestions);
 assert.deepEqual(spec,before);assert.ok(!spec.state.facts.some(f=>f.text==='林禾小时候听过潮声。'));
 assert.ok(!spec.state.characters.find(c=>c.id==='a').knownFactIds.includes('cause'));
 const noNew={content:'只是翻了翻纸，没有决定什么。',draftIntroductions:[],openQuestions:[]};assert.strictEqual(D.parseDraft(noNew,p),noNew);
});

test('declaration IDs, references and evidence types are checked without inventing replacements',()=>{
 const p=D.prepare(fixture());
 const invalid=[
  value=>{value.draftIntroductions[0].key='a';},
  value=>{value.draftIntroductions[0].key='record';},
  value=>{value.draftIntroductions.push(structuredClone(value.draftIntroductions[0]));},
  value=>{value.draftIntroductions[0].subjectRefs=['somebody-else'];},
  value=>{value.draftIntroductions[0].subjectRefs=['a','a'];},
  value=>{value.draftIntroductions[0].sourceRefs=['secret'];},
  value=>{value.draftIntroductions[0].sourceRefs=['missing-document'];},
  value=>{value.draftIntroductions[0].sourceRefs=['letter','letter'];},
  value=>{delete value.draftIntroductions[0].evidence;},
  value=>{value.draftIntroductions[0].evidence=42;},
  value=>{value.draftIntroductions[0].kind='verified';},
  value=>{value.draftIntroductions[0].statement='';},
  value=>{value.draftIntroductions[0].formalState={};},
  value=>{value.openQuestions=[{}];},
  value=>{value.draftIntroductions=null;}
 ];
 for(const mutate of invalid){const value=response();mutate(value);const before=structuredClone(value);assert.throws(()=>D.parseDraft(value,p));assert.deepEqual(value,before,'invalid output is rejected without repair or completion');}
});

test('non-contiguous or empty quote notes remain unbound draft declarations without blocking or completing the prose',async()=>{
 for(const evidence of ['林禾小时候……潮声。','没有出现在正文里的字句','','   ']){
  const spec=fixture(),before=structuredClone(spec),value=response();value.draftIntroductions[0].evidence=evidence;
  const original=structuredClone(value),p=D.prepare(spec);
  assert.strictEqual(D.parseDraft(value,p),value);assert.deepEqual(value,original);
  assert.deepEqual(D.introductionBindings(value),value.draftIntroductions.map((row,index)=>({key:row.key,evidenceStatus:index?'literal':'unbound',semanticStatus:'unverified'})));
  for(const planning of [false,true]){
   let plans=0,writes=0;
   const result=await generate(spec,{story:async()=>{plans++;return JSON.stringify(emptyPlan());},draft:async()=>{writes++;return sceneReply(value);}},{planning});
   assert.equal(plans,planning?1:0);assert.equal(writes,1);
   assert.equal(result.content,original.content);assert.deepEqual(result.draftIntroductions,[]);assert.deepEqual(result.openQuestions,[]);
   assert.deepEqual(result.introductionBindings,[]);assert.equal(result.introductionStatus,'draft-only');
   for(const field of ['formalState','proposedState','adopted','accepted'])assert.equal(Object.hasOwn(result,field),false);
   assert.deepEqual(spec,before,'quote binding cannot promote a background or change character knowledge');
  }
 }
});

test('application uses one optional plan and one writer, saves exact content, and never adopts introductions',async()=>{
 for(const planning of [true,false]){
  const spec=fixture(),before=structuredClone(spec),raw=response(),plan=emptyPlan(),calls=[],saved=[];
  const complete={story:async prompt=>{calls.push(prompt);return JSON.stringify(plan);},draft:async prompt=>{calls.push(prompt);return sceneReply(raw);}};
  const stages=[];
  const result=await generate(spec,complete,{planning,invoke:async(fn,prompt,stage)=>{stages.push(stage);return fn(prompt);},onSegment:value=>saved.push(value)});
  assert.equal(calls.length,planning?2:1);assert.deepEqual(stages,planning?['chapter-plan','chapter-scene-1']:['chapter-scene-1']);
  assert.ok(calls.at(-1).sys.startsWith('CHAPTER_WRITING_DRAFT'));assert.deepEqual(payload(calls.at(-1)).tentativePlan,planning?F.compile(plan,D.prepare(spec)):null);
  assert.equal(result.content,raw.content);assert.deepEqual(result.draftIntroductions,[]);assert.deepEqual(result.openQuestions,[]);
  assert.deepEqual(result.introductionBindings,[]);
  assert.deepEqual(result.plan,planning?plan:null);assert.equal(result.introductionStatus,'draft-only');assert.equal(result.projectId,spec.state.projectId);assert.equal(result.sourceDigest,digest(spec));
  assert.equal(result.segments.length,1);assert.equal(result.segments[0].content,raw.content);assert.equal(result.segments[0].contentHash,digest(raw.content));assert.deepEqual(saved,[result.segments]);
  for(const field of ['formalState','proposedState','adopted','accepted'])assert.equal(Object.hasOwn(result,field),false);
  assert.deepEqual(spec,before);
 }
});

test('retired experiment fields are rejected rather than reinterpreted or routed to old generators',async()=>{
 for(const field of [{writingVersion:1},{writingVersion:6},{writingVersion:7},{writingFrames:[]},{publicConflict:{focalWant:'旧字段'}}]){
  const spec={...fixture(),...field};assert.throws(()=>D.prepare(spec));
  for(const planning of [true,false]){
   const calls=[];const complete={story:async()=>{calls.push('story');return JSON.stringify(emptyPlan());},draft:async()=>{calls.push('draft');return JSON.stringify(response());},prose:async()=>{calls.push('retired-prose');throw Error('retired flow must not run');}};
   await assert.rejects(()=>generate(spec,complete,{planning}));assert.deepEqual(calls,[]);
  }
 }
});

test('model public API exposes the active chapter draft protocol and does not load retired modules',()=>{
 const script="const api=require('./story-domain/model'); const loaded=Object.keys(require.cache).map(f=>f.split(require('path').sep).join('/')); process.stdout.write(JSON.stringify({exports:Object.keys(api),protocolExports:Object.keys(api.chapterDraft||{}),loaded}));";
 const run=spawnSync(process.execPath,['-e',script],{cwd:__dirname,encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);const result=JSON.parse(run.stdout);
 assert.ok(result.exports.includes('chapterDraft'));assert.ok(!result.exports.includes('perspectiveInput'));assert.ok(!result.exports.includes('lightScenes'));
 assert.deepEqual(result.protocolExports.sort(),['draftPrompt','introductionBindings','parseDraft','parseScene','parsePlan','planPrompt','prepare','roundFor'].sort());
 for(const filename of ['light-scenes.js','light-scene-tasks.js','argument-plan.js','chapter-permissions.js','perspective-input.js'])assert.ok(!result.loaded.some(file=>file.endsWith('/story-domain/model/'+filename)),filename+' must not be loaded');
 assert.deepEqual(Object.keys(require('./application/chapter-writing')),['generate','resultFromScenes']);
});

test('invalid output stops without correction while any returned prose is retained as evidence',async()=>{
 for(const raw of ['not JSON',JSON.stringify({content:'原文保留',chapterComplete:true,extra:'bad'}),JSON.stringify({content:'原文保留',chapterComplete:true,changes:[{id:'unknown',kind:'knowledge',knowerId:'foreign',status:'observed'}]})]){
  let writes=0;const saved=[];
  await assert.rejects(()=>generate(fixture(),{draft:async()=>{writes++;return raw;}},{planning:false,onSegment:value=>saved.push(value)}));
  assert.equal(writes,1);
  if(raw==='not JSON')assert.deepEqual(saved,[]);
  else {const original=JSON.parse(raw).content;assert.equal(saved.length,1);assert.deepEqual(saved[0],[{id:'scene-1',content:original,contentHash:digest(original)}]);}
 }
 const spec=fixture();let saves=0,writes=0;
 await assert.rejects(()=>generate(spec,{draft:async()=>{writes++;spec.creativeScope+='被异步改动';return JSON.stringify(response());}},{planning:false,onSegment:()=>saves++}),/输入已变化/);
 assert.equal(writes,1);assert.equal(saves,0);
});

test('native JSON writing retains prose sampling and existing 2048/4096 budget for both routes',async()=>{
 for(const planning of [true,false]){
  const requests=[],client={chatCompletion:async request=>{requests.push(request);request.onUsage?.({input:60,output:90});return request.system.startsWith('CHAPTER_WRITING_DRAFT')?sceneReply(response()):JSON.stringify(emptyPlan());}};
  const accounted=budgeted(client,{model:'synthetic-model',provider:'synthetic'},()=>{});
  const complete=createNovelModel(accounted,{parameters:{temperature:0.73,maxTokens:4096},capabilities:{structuredFormat:'json_schema'}});
  await generate(fixture(),complete,{planning});
  const writer=requests.at(-1);assert.equal(requests.length,planning?2:1);assert.equal(writer.temperature,BUDGET.proseTemperature);assert.equal(writer.maxTokens,4096);assert.equal(writer.jsonObject,true);assert.deepEqual(writer.jsonSchema,D.draftPrompt(D.prepare(fixture()),null).schema);assert.equal(writer.requireComplete,true);
  if(planning){assert.equal(requests[0].temperature,0);assert.equal(requests[0].maxTokens,2048);}
  assert.equal(accounted.calls.length,planning?2:1);assert.equal(BUDGET.calls,5);assert.equal(BUDGET.outputTokens,12288);assert.equal(BUDGET.automaticCorrections,0);
 }
 // The adapter itself must not turn a JSON writer into a zero-temperature planner.
 const requests=[],complete=createNovelModel({chatCompletion:async request=>{requests.push(request);return JSON.stringify(response());}},{parameters:{temperature:0.73},capabilities:{structuredFormat:'json_object'}});
 await complete.draft(D.draftPrompt(D.prepare(fixture()),null));
 assert.equal(requests[0].temperature,0.73);assert.equal(requests[0].jsonObject,true);assert.equal(requests[0].jsonSchema,undefined);
});

test('a scene task requires its own stopping boundary and rejects retired future-route output',()=>{const plan=emptyPlan();assert.strictEqual(D.parsePlan(plan),plan);for(const invalid of [{sceneTask:'交谈'},{...plan,stopAfter:''},{chapterIntent:'修订',scenes:['过去的整章计划'],openQuestions:[]}])assert.throws(()=>D.parsePlan(invalid));});

test('optional annotation omission keeps exact prose and does not fabricate story information',()=>{const p=D.prepare(fixture()),content='仅返回正文，无新说明。';assert.deepEqual(D.parseDraft({content},p),{content,draftIntroductions:[],openQuestions:[]});assert.throws(()=>D.parseDraft({content,draftIntroductions:null},p));assert.throws(()=>D.parseDraft({content,extra:'unknown'},p));});

test('scenes follow exact accumulated prose and stop without a model reviewer or manual state synthesis',async()=>{
 const spec=fixture(),saved=[],inputs=[];
 const raw=[{content:' 林禾没有接钥匙。她等许清把木柜打开。 ',chapterComplete:false},{content:'许清把钥匙收好。林禾只读了柜面上的便笺，仍未决定去留。',chapterComplete:true}];
 const result=await generate(spec,{draft:async p=>{inputs.push(payload(p));return sceneReply(raw[inputs.length-1],raw[inputs.length-1].chapterComplete);}},{planning:false,onSegment:s=>saved.push(s)});
 assert.equal(result.content,raw.map(s=>s.content).join('\n\n'));assert.equal(inputs.length,2);assert.equal(inputs[0].continuation.afterSourceId,null);assert.equal(inputs[1].continuation.afterSourceId,'scene:1');assert.equal(inputs[1].continuity.liveScene.content,raw[0].content);assert.equal(saved[0].length,1);assert.equal(saved[1].length,2);assert.deepEqual(result.draftIntroductions,[]);
 assert.throws(()=>D.parseScene({content:'正文'},D.prepare(spec)),/格式无效/);
});

test('only the selected scene is passed as a task and never promoted to completed history',()=>{
 const spec={...fixture(),authorRequest:'旧稿误写人物已经离开，请按真实前文重写。'},p=D.prepare(spec),plan=emptyPlan();
 const first=payload(D.draftPrompt(p,plan,{segments:[],index:1,maxScenes:5}));assert.deepEqual(first.tentativePlan,F.compile(plan,p));assert.equal(first.task.chapterRequest,spec.authorRequest);assert.equal(first.material.authorRequest,undefined);assert.equal(first.material.minimumCharacters,undefined);assert.equal(first.material.targetCharacters,undefined);
 const next={taskIds:['request:1'],sourceIds:[]};
 const second=payload(D.draftPrompt(p,next,{segments:[{content:'人物仍坐在柜台前。'}],index:2,maxScenes:5}));assert.deepEqual(second.tentativePlan,F.compile(next,p));assert.equal(second.continuity.liveScene.content,'人物仍坐在柜台前。');assert.ok(!(second.material.rememberedHistory||[]).includes(spec.authorRequest));
});

test('unfinished, repeated or prematurely ended scenes cannot be presented as a completed chapter',async()=>{
 const spec=fixture();let calls=0,saved=[];
 await assert.rejects(generate(spec,{draft:async()=>sceneReply({content:'保留的场景'+(++calls)},false)},{planning:false,onSegment:s=>saved=s}),/场景数量/);assert.equal(calls,12);assert.equal(saved.length,12);
 await assert.rejects(generate(spec,{draft:async()=>sceneReply({content:'重复场景'},false)},{planning:false}),/重复/);
 await assert.rejects(generate(spec,{draft:async()=>sceneReply({content:'过短'})},{planning:false}),/篇幅目标/);
});
