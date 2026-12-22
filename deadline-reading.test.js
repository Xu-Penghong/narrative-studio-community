const {test}=require('node:test');
const assert=require('node:assert/strict');
const K=require('./story-domain/kernel/clock');
const P=require('./story-domain/model/story-clock');
const D=require('./story-domain/model/chapter-draft');
const C=require('./story-domain/model/scene-continuity');
const {createState}=require('./story-domain/kernel/state');

// Authored synthetic sources exercise deadline arithmetic and provenance.
// Current time, occurrence coordinates, background classifications and active
// obligations stay in prose. Legacy chronology remains covered at the kernel.
function spec(){
 return {version:1,state:createState({projectId:'synthetic-deadline-reading',characters:[{id:'a',name:'甲',locationId:null,destinationId:null,knownFactIds:[]}],locations:[],objects:[],facts:[]}),viewpointId:'a',setting:'合成资料：故事始于2040年1月31日。',chapterIntent:'讨论当前约定，结局保持开放。',minimumCharacters:5,targetCharacters:40,authorContext:{world:[],acceptedChapters:[{assetId:'one',revision:1,number:1,title:'合成约定',content:'一月三十一日23:50，甲答应一天后提交方案，物品须三天后归还。\n\n二月一日00:10，双方同意方案从原期限顺延一天，物品期限不变。\n\n二月一日10:00，甲又提出从现行期限再延两天，乙没有同意。\n\n二月一日18:00，双方只同意从现行期限再延一天。\n\n二月一日19:00，甲整理原约定。'}]}};
}
const unit=paragraph=>'chapter:one#'+paragraph;
const at=(day,minute,paragraph)=>({day,minute,unitId:unit(paragraph)});
const postponement=(paragraph,days,status='accepted')=>({unitId:unit(paragraph),days,status});
function seed(){
 return {epochDate:'2040-01-31',deadlines:[
  {label:'方案',unitId:unit(1),deadline:{kind:'elapsed',from:at(0,1430,1),days:1},mutable:true,postponements:[postponement(2,1)]},
  {label:'归还物品',unitId:unit(1),deadline:{kind:'elapsed',from:at(0,1430,1),days:3},mutable:false,postponements:[]}
 ]};
}
function read(value=seed(),input=spec()){return P.parseSeed(value,D.prepare(input));}
const commitment=(state,label='方案')=>state.commitments.find(c=>c.label===label);
const agreement=(state,label='方案')=>P.writingContext(state).agreements.find(row=>row.subject===label);
function noActiveState(view){
 for(const key of ['sourceMoment','current','background','occurredAt'])assert.equal(Object.hasOwn(view,key),false,key+' must stay in prose');
 for(const row of view.agreements){
  for(const key of ['kind','status','occurredAt'])assert.equal(Object.hasOwn(row,key),false,key+' is not an arithmetic result');
  for(const change of row.changes)assert.equal(Object.hasOwn(change,'at'),false,'extension occurrence time was not read');
 }
}

test('synthetic reading preserves the old due minute across midnight and month change',()=>{
 const value=seed(),before=structuredClone(value),state=read(value),card=agreement(state);
 assert.equal(card.originalDue,'2040-02-01 23:50');
 assert.equal(card.due,'2040-02-02 23:50');
 assert.equal(card.changes[0].previousDue,card.originalDue);
 assert.equal(card.changes[0].due,card.due);
 assert.equal(card.changes[0].status,'accepted');
 assert.equal(card.changes[0].sourceId,'chapter:one');
 assert.equal(agreement(state,'归还物品').due,'2040-02-03 23:50');
 assert.deepEqual(value,before);
 assert.deepEqual(K.validate(state,state.projectId),state);
 noActiveState(P.writingContext(state));
});

test('synthetic accepted and proposed changes retain their own arithmetic base',()=>{
 const value=seed();value.deadlines[0].postponements.push(postponement(3,2,'proposed'),postponement(4,1));
 const state=read(value),c=commitment(state),card=agreement(state);
 assert.equal(card.originalDue,'2040-02-01 23:50');
 assert.equal(card.due,'2040-02-03 23:50');
 assert.deepEqual(card.changes.map(r=>r.status),['accepted','proposed','accepted']);
 assert.deepEqual(card.changes.map(r=>[r.previousDue,r.due]),[
  ['2040-02-01 23:50','2040-02-02 23:50'],
  ['2040-02-02 23:50','2040-02-04 23:50'],
  ['2040-02-02 23:50','2040-02-03 23:50']]);
 assert.deepEqual(K.originalDue(state,c),{day:1,minute:1430});
 assert.deepEqual(c.revisions.map(r=>r.type),['postpone','propose','postpone']);
 assert.equal(agreement(state,'归还物品').due,'2040-02-03 23:50');
});

test('a proposal alone does not alter the calculated due or assert an active promise',()=>{
 const value=seed();value.deadlines[0].postponements=[postponement(3,2,'proposed')];
 const state=read(value),card=agreement(state);
 assert.equal(state.commitments.length,2);
 assert.equal(card.due,'2040-02-01 23:50');
 assert.equal(card.changes[0].due,'2040-02-03 23:50');
 assert.equal(card.changes[0].status,'proposed');
 noActiveState(P.writingContext(state));
});

test('synthetic year crossing is calculated from the original deadline',()=>{
 const input=spec(),value=seed();value.epochDate='2040-12-31';
 input.setting='合成资料：故事始于2040年12月31日。';
 input.authorContext.acceptedChapters[0].content='十二月三十一日23:50，甲答应一天后提交方案，物品三天后归还。\n\n一月一日00:10，双方同意方案从原期限顺延一天。\n\n一月一日10:00，甲提出另一个提议。\n\n一月一日18:00，双方继续谈话。\n\n一月一日19:00，甲整理约定。';
 const card=agreement(read(value,input));
 assert.equal(card.originalDue,'2041-01-01 23:50');
 assert.equal(card.due,'2041-01-02 23:50');
 assert.equal(card.changes[0].at,undefined);
});

test('known dates in prose do not become inferred current or occurrence coordinates',()=>{
 const state=read(),unknown={day:null,minute:null};
 assert.deepEqual({day:state.current.day,minute:state.current.minute},unknown);
 for(const c of state.commitments){
  assert.deepEqual({day:c.origin.day,minute:c.origin.minute},unknown);
  for(const change of c.revisions)assert.deepEqual(change.at,unknown);
 }
 assert.deepEqual(state.events,[]);
 assert.deepEqual(state.stack,[]);
 assert.equal(agreement(state).due,'2040-02-02 23:50');
 noActiveState(P.writingContext(state));
});

test('an unspecified deadline stays in source prose without a fabricated arithmetic entry',()=>{
 const input=spec();input.authorContext.acceptedChapters[0].content='甲说方案将来再提交，原定期限未记载。\n\n乙没有要求具体日期。';
 const p=D.prepare(input),state=read({epochDate:null,deadlines:[]},input),view=P.writingContext(state);
 assert.deepEqual(view.agreements,[]);
 assert.deepEqual(view.calendar,[]);
 const documents=JSON.parse(P.augment(C.seedPrompt(p)).user).documents;
 assert.equal(documents.find(d=>d.sourceId==='chapter:one').passages.map(p=>p.text).join('\n\n'),input.authorContext.acceptedChapters[0].content);
 const invalid=seed();invalid.deadlines[0].deadline={kind:'unknown'};
 assert.throws(()=>read(invalid),/期限/);
});

test('flashbacks and returns remain in original order without a reconstructed narrative cursor',()=>{
 const input=spec(),value=seed();
 input.authorContext.acceptedChapters[0].content='二月一日19:00，甲坐在桌前。\n\n他想起一月三十一日23:50约定一天后提交方案，物品三天后归还。\n\n随后又想起二月一日00:10双方同意方案从原期限顺延一天。\n\n更早的童年回忆没有具体日期。\n\n回忆结束，仍是二月一日19:00。';
 for(const row of value.deadlines){row.unitId=unit(2);row.deadline.from.unitId=unit(2);}
 value.deadlines[0].postponements[0].unitId=unit(3);
 const p=D.prepare(input),state=read(value,input),view=P.writingContext(state),draft=JSON.parse(D.draftPrompt(p,null,{storyClock:state}).user);
 assert.equal(agreement(state).due,'2040-02-02 23:50');
 noActiveState(view);
 assert.deepEqual(draft.continuity.startingEvidence.passages.filter(p=>p.kind==='prose').map(p=>p.quote),input.authorContext.acceptedChapters[0].content.split('\n\n'));
 assert.equal(state.current.day,null);
 assert.equal(state.current.minute,null);
});

test('deadline reading rejects foreign evidence, incomplete bases and invented action fields',()=>{
 for(const mutate of [
  s=>{s.deadlines[0].unitId='chapter:other-project#1';},
  s=>{s.deadlines[0].postponements[0].unitId='chapter:other-project#1';},
  s=>{s.deadlines[0].deadline.from.unitId='chapter:other-project#1';},
  s=>{delete s.deadlines[0].deadline.from.minute;},
  s=>{delete s.deadlines[0].postponements;},
  s=>{s.deadlines[0].postponements[0].status='fulfilled';},
  s=>{s.deadlines[0].postponements[0].at=at(1,10,2);},
  s=>{s.deadlines[0].occurredAt=at(0,1430,1);},
  s=>{s.deadlines[0].kind='promise';}
 ]){const value=seed();mutate(value);assert.throws(()=>read(value));}
});

test('deadline and extension evidence bind exact source paragraphs rather than inferred event dates',()=>{
 const input=spec(),state=read(seed(),input),c=commitment(state),paragraphs=input.authorContext.acceptedChapters[0].content.split('\n\n');
 assert.deepEqual(c.source,{sourceId:'chapter:one',quote:paragraphs[0]});
 assert.deepEqual(c.origin.source,c.source);
 assert.deepEqual(c.revisions[0].source,{sourceId:'chapter:one',quote:paragraphs[1]});
 const p=D.prepare(input),foreign=structuredClone(state);foreign.projectId='another-project';
 assert.throws(()=>C.project([],p,[],foreign),/本项目/);
 const forged=structuredClone(state);forged.commitments[0].revisions[0].source.quote='人工增加的同意';
 assert.throws(()=>C.project([],p,[],forged),/原文/);
});

test('legacy kernel unknown dates or minutes cannot erase earlier comparable event times',()=>{
 const source={sourceId:'synthetic-order',quote:'专用合成时间序列，用于核对历史先后约束。'};
 for(const [first,unknown,reversed]of [
  [{day:5,minute:600},{day:null,minute:null},{day:3,minute:600}],
  [{day:1,minute:600},{day:1,minute:null},{day:1,minute:10}]
 ]){
  let state=K.create({epochDate:'2040-01-31',anchors:[{id:'origin',label:'合成原点',day:0,minute:0,source},{id:'now',label:'合成当前',day:9,minute:0,source}],currentId:'now',commitments:[{id:'reply',label:'合成答复',kind:'promise',originId:'origin',afterDays:1,mutable:true,source}]},'synthetic-order');
  for(const time of [first,unknown])state=K.postpone(state,{id:'reply',days:1,at:time,source});
  assert.throws(()=>K.postpone(state,{id:'reply',days:1,at:reversed,source}),/倒序/);
  const forged=structuredClone(state),c=forged.commitments[0],previous=structuredClone(c.due),due=K.shift(previous,{days:1});
  c.revisions.push({type:'postpone',days:1,previous,due,at:reversed,source});c.due=due;
  assert.throws(()=>K.validate(forged,forged.projectId),/倒序/);
 }
});

test('synthetic duplicate postponement is rejected even when JSON field order differs',()=>{
 const value=seed(),original=value.deadlines[0].postponements[0];
 const reordered={status:original.status,days:original.days,unitId:original.unitId};
 assert.notDeepEqual(Object.keys(original),Object.keys(reordered));
 value.deadlines[0].postponements.push(reordered);
 assert.throws(()=>read(value),/延期|重复/);
});

test('synthetic immutable deadline can record a proposal without accepting its changed due',()=>{
 const value=seed();value.deadlines[1].postponements=[postponement(3,2,'proposed')];
 const state=read(value),card=agreement(state,'归还物品');
 assert.equal(card.canChange,false);
 assert.equal(card.originalDue,'2040-02-03 23:50');
 assert.equal(card.due,'2040-02-03 23:50');
 assert.equal(card.changes[0].status,'proposed');
 assert.equal(card.changes[0].previousDue,'2040-02-03 23:50');
 assert.equal(card.changes[0].due,'2040-02-05 23:50');
 assert.deepEqual(K.validate(state,state.projectId),state);
 value.deadlines[1].postponements[0].status='accepted';
 assert.throws(()=>read(value),/不可延期/);
});

test('synthetic shared postponement operation does not mutate input or reset the original due',()=>{
 const value=seed();value.deadlines[0].postponements=[];const before=read(value),snapshot=structuredClone(before),c=commitment(before);
 const change={days:1,at:{day:null,minute:null},source:{sourceId:'synthetic-change',quote:'合成记录：双方同意从原期限顺延一天。'}};
 const after=K.postpone(before,{id:c.id,...change});
 assert.deepEqual(before,snapshot);
 assert.equal(agreement(after).due,'2040-02-02 23:50');
 assert.deepEqual(K.originalDue(after,commitment(after)),{day:1,minute:1430});
 assert.deepEqual(commitment(after).origin,c.origin);
 assert.throws(()=>K.postpone(before,{id:commitment(before,'归还物品').id,...change}),/不可延期/);
});

test('synthetic reader integration gives plan and writer the same dates while preserving raw prose',async()=>{
 const {generate}=require('./application/chapter-writing'),input=spec(),before=structuredClone(input),seen=[],raw='  甲把笔停在纸上。\n“我还需要想一想。”  ';
 const result=await generate(input,{story:async prompt=>{
  seen.push({kind:prompt.sys.includes('CHAPTER_CONTINUITY_READ')?'read':'plan',prompt,body:JSON.parse(prompt.user)});
  return JSON.stringify(prompt.sys.includes('CHAPTER_CONTINUITY_READ')?{anchors:[],clock:seed()}:{taskIds:['request:1'],sourceIds:[]});
 },draft:async prompt=>{seen.push({kind:'draft',prompt,body:JSON.parse(prompt.user)});return JSON.stringify({content:raw,chapterComplete:true});}});
 const planning=seen.find(r=>r.kind==='plan'),draft=seen.find(r=>r.kind==='draft');
 assert.deepEqual(seen.map(r=>r.kind),['read','plan','draft']);
 assert.deepEqual(planning.body.storyTime,draft.body.storyTime);
 assert.equal(draft.body.storyTime.agreements[0].due,'2040-02-02 23:50');
 assert.deepEqual(draft.prompt.schema.required,['content','chapterComplete']);
 assert.deepEqual(Object.keys(draft.prompt.schema.properties),['content','chapterComplete']);
 noActiveState(draft.body.storyTime);
 assert.equal(result.content,raw);
 assert.equal(result.storyClock,undefined);
 assert.deepEqual(input,before);
});

function morning(){
 const input=spec();input.authorContext.acceptedChapters[0].content='一月三十一日21点，甲和乙在门口商量次日的安排。\n\n甲说：“我明早七点半到。”\n\n乙说：“我明早八点登记。”\n\n门边通知写着：“二月三日08:00装船。”通知何时发布不详。\n\n当晚21点，谈话结束。';
 const value={epochDate:'2040-01-31',deadlines:[
  {label:'甲到岗',unitId:unit(2),deadline:{kind:'fixed',at:at(1,450,2)},mutable:true,postponements:[]},
  {label:'乙登记',unitId:unit(3),deadline:{kind:'fixed',at:at(1,480,3)},mutable:true,postponements:[]},
  {label:'外部装船',unitId:unit(4),deadline:{kind:'fixed',at:at(3,480,4)},mutable:false,postponements:[]}
 ]};
 return {input,value};
}

test('same-evening source agreements retain distinct next-morning times without inferred occurrences',()=>{
 const {input,value}=morning(),before=structuredClone(value),state=read(value,input),view=P.writingContext(state);
 assert.equal(agreement(state,'甲到岗').due,'2040-02-01 07:30');
 assert.equal(agreement(state,'乙登记').due,'2040-02-01 08:00');
 assert.equal(agreement(state,'外部装船').due,'2040-02-03 08:00');
 for(const c of state.commitments)assert.deepEqual({day:c.origin.day,minute:c.origin.minute},{day:null,minute:null});
 noActiveState(view);
 assert.deepEqual(value,before);
});

test('elapsed deadlines use cited starts rather than borrowing hours from nearby prose',()=>{
 const input=spec();input.authorContext.acceptedChapters[0].content='一月三十一日21点，双方定下借用安排。\n\n原约定从二月一日08:00起借两天。\n\n一月三十一日22点，双方同意原到期点顺延一天。\n\n一月三十一日23点，两人结束交谈。';
 const value={epochDate:'2040-01-31',deadlines:[{label:'借用',unitId:unit(1),deadline:{kind:'elapsed',from:at(1,480,2),days:2},mutable:true,postponements:[postponement(3,1)]}]};
 const state=read(value,input),card=agreement(state,'借用');
 assert.equal(card.deadline.from,'2040-02-01 08:00');
 assert.equal(card.originalDue,'2040-02-03 08:00');
 assert.equal(card.due,'2040-02-04 08:00');
 assert.deepEqual({day:commitment(state,'借用').origin.day,minute:commitment(state,'借用').origin.minute},{day:null,minute:null});
});

test('all inline deadline evidence reaches plan and writer in original narrative order',()=>{
 const {input,value}=morning(),p=D.prepare(input),state=read(value,input),plan=JSON.parse(D.planPrompt(p,[],state).user),draft=JSON.parse(D.draftPrompt(p,null,{storyClock:state}).user);
 assert.deepEqual(plan.storyTime,draft.storyTime);
 assert.ok(plan.catalog.sources.every(r=>typeof r.text==='string'));assert.equal(plan.written.length,0);
 const passages=draft.continuity.startingEvidence.passages.filter(p=>p.kind==='prose');
 assert.deepEqual(passages.map(p=>p.unitId),[1,2,3,4,5].map(unit));
 assert.deepEqual(passages.map(p=>p.quote),input.authorContext.acceptedChapters[0].content.split('\n\n'));
 const bad=structuredClone(value);bad.deadlines[0].deadline.at.unitId='chapter:foreign#1';assert.throws(()=>read(bad,input),/出处|本项目/);
});

test('reader contract contains only deadline arithmetic inputs and no model-maintained identity graph',()=>{
 const p=D.prepare(spec()),prompt=P.augment(C.seedPrompt(p)),properties=prompt.schema.properties.clock.properties;
 assert.deepEqual(Object.keys(properties).sort(),['deadlines','epochDate']);
 function check(node){if(!node||typeof node!=='object')return;for(const key of Object.keys(node.properties||{}))assert.ok(!['id','current','currentId','originId','atId','fromId','anchors','background','occurredAt'].includes(key),'model must not maintain '+key);for(const child of Object.values(node))if(child&&typeof child==='object')check(child);}
 check(prompt.schema.properties.clock);
 const value=seed(),before=structuredClone(value),first=read(value),again=read(JSON.parse(JSON.stringify(value)));
 assert.deepEqual(first,again);assert.deepEqual(value,before);
 for(const mutate of [s=>{s.current=at(1,1140,5);},s=>{s.background=[];},s=>{s.deadlines[0].id='model-owned';},s=>{s.deadlines[0].deadline.fromId='old-reference';}]){const invalid=seed();mutate(invalid);assert.throws(()=>read(invalid));}
});

test('legacy clocks remain readable without projecting a global cursor or obligation status to writers',()=>{
 const source={sourceId:'synthetic-old-clock',quote:'合成旧时钟：第一天约定三天后归还。'};
 const state=K.create({epochDate:'2040-01-31',anchors:[{id:'old',label:'旧约定',day:0,minute:480,source},{id:'now',label:'旧主线当前',day:8,minute:600,source}],currentId:'now',commitments:[{id:'old-deadline',label:'归还',kind:'promise',originId:'old',afterDays:3,mutable:true,source}]},'synthetic-old');
 const before=structuredClone(state),view=P.writingContext(state);
 assert.equal(view.agreements[0].due,'2040-02-03 08:00');
 noActiveState(view);
 assert.deepEqual(state,before);
 assert.deepEqual(K.validate(state,state.projectId),state);
});

test('non-temporal selections cannot duplicate the deadline reading contract',()=>{
 const p=D.prepare(spec()),normal=C.seedPrompt(p),prompt=P.augment(normal),body=JSON.parse(prompt.user);
 assert.deepEqual(body.allowedKinds,['knowledge','object','access']);
 assert.deepEqual(prompt.schema.properties.anchors.items.properties.kind.enum,body.allowedKinds);
 assert.deepEqual(JSON.parse(normal.user).allowedKinds,['time','deadline','knowledge','object','access']);
 assert.deepEqual(Object.keys(prompt.schema.properties.clock.properties).sort(),['deadlines','epochDate']);
 const original=spec().authorContext.acceptedChapters[0].content;
 assert.equal(body.documents.find(d=>d.sourceId==='chapter:one').passages.map(p=>p.text).join('\n\n'),original);
});

test('project deadline aliases retain literal provenance and cannot be replayed against another project or changed source',()=>{
 const input=spec();input.authorContext.sourceProjection='all-accepted-prose';
 const before=structuredClone(input),prepared=D.prepare(input),prompt=P.seedPrompt(prepared),body=JSON.parse(prompt.user),doc=body.documents.find(d=>d.sourceId==='chapter:one');
 assert.equal(doc.passages.map(p=>p.text).join('\n\n'),input.authorContext.acceptedChapters[0].content);
 assert.equal(new Set(body.documents.flatMap(d=>d.passages.map(p=>p.unitId))).size,body.documents.reduce((n,d)=>n+d.passages.length,0));
 assert.ok(doc.passages.every(p=>p.unitId.length<20&&!p.unitId.includes('chapter:one')));
 const alias=paragraph=>doc.passages[paragraph-1].unitId,value=seed();
 for(const row of value.deadlines){row.unitId=alias(1);row.deadline.from.unitId=alias(1);for(const change of row.postponements)change.unitId=alias(2);}
 const mapped=P.parseSeed(value,prepared),legacy=read();
 assert.deepEqual(mapped,legacy,'short wire references compile to the same real source IDs and exact quotes');
 assert.equal(mapped.commitments[0].source.sourceId,'chapter:one');assert.equal(mapped.commitments[0].source.quote,input.authorContext.acceptedChapters[0].content.split('\n\n')[0]);
 assert.ok(!JSON.stringify(mapped).includes(alias(1)),'request aliases are not stored as story identities');
 assert.deepEqual(P.seedPrompt(prepared),prompt,'same project/source has stable aliases for checkpoint replay');
 for(const mutate of [s=>{s.state.projectId='different-project';},s=>{s.authorContext.acceptedChapters[0].content+='\n\n新的已采用原文。';}]){
  const other=structuredClone(input);mutate(other);const p=D.prepare(other),rows=JSON.parse(P.seedPrompt(p).user).documents.flatMap(d=>d.passages);
  assert.ok(!rows.some(p=>p.unitId===alias(1)));assert.throws(()=>P.parseSeed(value,p),/出处/);
 }
 for(const invalid of ['u-does-not-exist',unit(1)]){const bad=structuredClone(value);bad.deadlines[0].unitId=invalid;assert.throws(()=>P.parseSeed(bad,prepared),/出处/);}
 const generic=C.seedPrompt(D.prepare(spec())),augmented=P.augment(generic);
 assert.equal(JSON.parse(augmented.user).documents.find(d=>d.sourceId==='chapter:one').passages[0].unitId,unit(1));assert.deepEqual(read(),legacy);assert.deepEqual(input,before);
});
