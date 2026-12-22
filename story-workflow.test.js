const {test}=require('node:test'),assert=require('node:assert/strict');
const {base}=require('./story-state-cases'),{digest,makeBatch,projectBatch,semanticState}=require('./story-state');
const {generateStoryChapter,approveStoryChapter,alignmentPrompt}=require('./story-workflow');
const text='安禾把铜钥匙递给陆青，陆青接过钥匙。陆青在安禾保管的交接单上签字，未接收原件。'+('窗外的风雨敲着玻璃，两人核对值守安排，纪遥仍在机房。').repeat(7);
const events=[{id:'handover',type:'transfer',objectId:'object-key',fromId:'person-a',toId:'person-b'},{id:'signature',type:'sign',actorId:'person-b',documentId:'object-form'}];
const input=()=>({state:base(),goal:'安禾把铜钥匙交给陆青；陆青仅签署交接单，不取得原件；纪遥留在机房。',minCharacters:100,batchId:'chapter-one'});
const plan=()=>JSON.stringify({decision:'propose',reason:'安排交接与临时签署',title:'雨中的交接',events});
function alignment(status='supported'){return JSON.stringify({goalStatus:'satisfied',summary:'钥匙交给陆青，交接单仍由安禾保管。',events:events.map(e=>({id:e.id,status,evidence:status==='supported'?(e.id==='handover'?'安禾把铜钥匙递给陆青，陆青接过钥匙。':'陆青在安禾保管的交接单上签字，未接收原件。'):null})),unplannedChanges:[],notes:[]});}
function scripted(){const calls=[];return {calls,complete:{plan:async()=>{calls.push('plan');return plan();},prose:async()=>{calls.push('prose');return text;},align:async()=>{calls.push('align');return alignment();}}};}

test('alignment contract remains explicit when the provider only supports JSON object mode',()=>{
 const prompt=alignmentPrompt(base(),JSON.parse(plan()),'交接',text);assert.match(prompt.user,/恰好含goalStatus、summary、events、unplannedChanges、notes/);assert.match(prompt.user,/只能为satisfied、uncertain、not_satisfied/);assert.match(prompt.user,/proseSource/);assert.ok(prompt.schema.schema.$defs.sourceRange.properties.from);assert.deepEqual(Object.keys(prompt.schema.schema.properties),['goalStatus','summary','events','unplannedChanges','notes']);
});
test('event-first generation calls plan/write/align once, never reconstructs inventory or commits before author approval',async()=>{
 const request=input(),before=structuredClone(request.state),{complete,calls}=scripted(),draft=await generateStoryChapter(request,complete);assert.deepEqual(calls,['plan','prose','align']);assert.equal(draft.status,'ready');assert.equal(draft.modelCalls,3);assert.equal(draft.repairUsed,false);assert.deepEqual(request.state,before);
 assert.equal(draft.proposedState.objects.find(o=>o.id==='object-key').custody.characterId,'person-b');assert.equal(draft.proposedState.objects.find(o=>o.id==='object-form').custody.characterId,'person-a');assert.throws(()=>approveStoryChapter(request.state,draft),/明确确认/);
 const approved=approveStoryChapter(request.state,draft,{authorReviewed:true});assert.deepEqual(semanticState(approved),semanticState(draft.proposedState));assert.deepEqual(request.state,before);assert.equal(approved.revision,1);
});
test('a deterministic plan rejection allows only one corrected proposal and preserves the input',async()=>{
 const request=input(),{complete,calls}=scripted();let n=0;complete.plan=async p=>{calls.push('plan');n++;if(n===1)return JSON.stringify({decision:'propose',reason:'错误跨场景移交',title:'交接',events:[{id:'handover',type:'transfer',objectId:'object-key',fromId:'person-a',toId:'person-c'}]});assert.match(p.user,/最多修正一次/);return plan();};
 const draft=await generateStoryChapter(request,complete);assert.equal(draft.status,'ready');assert.equal(draft.repairUsed,true);assert.equal(draft.modelCalls,4);assert.deepEqual(calls,['plan','plan','prose','align']);
});
test('repeated invalid plans stop with no prose call and no proposed canonical state',async()=>{
 const request=input(),{complete,calls}=scripted();complete.plan=async()=>{calls.push('plan');return '{broken';};const draft=await generateStoryChapter(request,complete);assert.equal(draft.status,'needs_review');assert.equal(draft.stage,'plan');assert.equal(draft.proposedState,null);assert.deepEqual(calls,['plan','plan']);assert.equal(request.state.revision,0);
});

test('the real-model offsite-observation failure stays rejected when its correction merely substitutes another offsite actor',async()=>{
 const request=input(),{complete,calls}=scripted();let n=0;complete.plan=async()=>{calls.push('plan');return JSON.stringify({decision:'propose',reason:'尝试读取机房记录',title:'交接',events:[...events,{id:'remote-read',type:'observe',actorId:++n===1?'person-a':'person-b',factId:'fact-record'}]});};
 const before=structuredClone(request.state),draft=await generateStoryChapter(request,complete);assert.equal(draft.status,'needs_review');assert.equal(draft.stage,'plan');assert.match(draft.reason,/离场人物/);assert.deepEqual(calls,['plan','plan']);assert.equal(draft.content,'');assert.equal(draft.proposedState,null);assert.deepEqual(request.state,before);
});
test('a checker reporting uncertainty cannot erase correct ownership or force a repair call',async()=>{
 const request=input(),{complete,calls}=scripted();complete.align=async()=>{calls.push('align');return alignment('uncertain');};const draft=await generateStoryChapter(request,complete);assert.equal(draft.status,'needs_review');assert.equal(draft.modelCalls,3);assert.equal(draft.repairUsed,false);assert.equal(draft.proposedState.objects[0].custody.characterId,'person-b');assert.equal(request.state.objects[0].custody.characterId,'person-a');assert.throws(()=>approveStoryChapter(request.state,draft,{authorReviewed:true}),/已对齐/);
});
test('checker feedback can revise the prose once and rebind evidence, never rewrite the event plan',async()=>{
 const request=input(),{complete,calls}=scripted();let n=0;complete.align=async()=>{calls.push('align');return alignment(++n===1?'not_written':'supported');};complete.prose=async p=>{calls.push('prose');if(calls.filter(c=>c==='prose').length===2)assert.match(p.user,/问题/);return text;};const draft=await generateStoryChapter(request,complete);assert.equal(draft.status,'ready');assert.equal(draft.modelCalls,5);assert.equal(draft.repairUsed,true);assert.deepEqual(draft.plan.events,events);assert.deepEqual(calls,['plan','prose','align','prose','align']);
});
test('persistent checker disagreement ends after one content revision instead of adding another reviewer',async()=>{
 const request=input(),{complete,calls}=scripted();complete.align=async()=>{calls.push('align');return alignment('contradicts');};const draft=await generateStoryChapter(request,complete);assert.equal(draft.status,'needs_review');assert.equal(draft.modelCalls,5);assert.equal(calls.filter(c=>c==='prose').length,2);assert.equal(request.state.revision,0);
});
test('alignment cannot smuggle replacement state or events through its response',async()=>{
 const request=input(),{complete,calls}=scripted();complete.align=async()=>{calls.push('align');return JSON.stringify({...JSON.parse(alignment()),proposedState:{objects:[]}});};const draft=await generateStoryChapter(request,complete);assert.equal(draft.status,'needs_review');assert.equal(draft.modelCalls,4);assert.equal(draft.proposedState.objects[0].custody.characterId,'person-b');assert.deepEqual(draft.plan.events,events);
});
test('source changes and transport outages stop without semantic retries or stale approval',async()=>{
 const request=input(),{complete}=scripted();complete.prose=async()=>{request.state.characters[0].name='已更名';return text;};await assert.rejects(generateStoryChapter(request,complete),e=>e.status===409);
 const next=input(),{complete:offline,calls}=scripted();offline.plan=async()=>{calls.push('plan');throw Object.assign(new Error('offline'),{retryable:true});};await assert.rejects(generateStoryChapter(next,offline),/offline/);assert.deepEqual(calls,['plan']);
});
test('approval rejects changed content, foreign projects and a substituted grounded plan',async()=>{
 const request=input(),{complete}=scripted(),draft=await generateStoryChapter(request,complete);
 assert.throws(()=>approveStoryChapter(request.state,{...draft,content:draft.content+'改字'},{authorReviewed:true}),/正文已变化/);
 const foreign=structuredClone(request.state);foreign.projectId='another-project';assert.throws(()=>approveStoryChapter(foreign,draft,{authorReviewed:true}),/当前项目/);
 const forged=structuredClone(draft);forged.groundedEvents[0].toId='person-c';assert.throws(()=>approveStoryChapter(request.state,forged,{authorReviewed:true}),/不能替换/);
 const newer=projectBatch(request.state,makeBatch(request.state,'other-change',[]));assert.throws(()=>approveStoryChapter(newer,draft,{authorReviewed:true}),e=>e.status===409);
});
