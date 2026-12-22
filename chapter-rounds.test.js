const F=require('./story-domain/model/writing-focus'),D=require('./story-domain/model/chapter-draft');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {generate}=require('./application/chapter-writing'),{createState}=require('./story-domain/kernel/state');
const {createNovelModel}=require('./model-adapters/novel'),{budgeted,BUDGET}=require('./evaluation/writing-evaluation');
function spec(){return {version:1,state:createState({projectId:'round-fixture',characters:[{id:'a',name:'林禾',locationId:null,destinationId:null,knownFactIds:[]}],locations:[],objects:[],facts:[]}),viewpointId:'a',setting:'合成场面',chapterIntent:'两人改变合作方式，具体结果仍可开放。',minimumCharacters:10,targetCharacters:100};}
function metered(handler,budget){
 const requests=[],meter=budgeted({chatCompletion:async request=>{requests.push(request);const result=await handler(request,requests.length);request.onUsage({input:10,output:result.tokens||40});return JSON.stringify(result.value);}}, {provider:'fixture',model:'offline'},()=>{},{...BUDGET,...budget});
 const complete=createNovelModel(meter,{parameters:{maxTokens:4096},capabilities:{structuredFormat:'json_object'}});
 return {complete,meter,requests};
}
test('each planned round selects from actual prose, replaces its prior task and exposes the real final opportunity',async()=>{
 const seen=[],tasks=[{taskIds:['request:1'],sourceIds:[]},{taskIds:['request:1'],sourceIds:[]}];
 const texts=[' 林禾没有得到答应。对方摇头，仍站在门外。 ', '林禾把邀请信收回口袋，决定明早再来；这一次她没有催促。'];
 let plans=0,writes=0;
 const {complete,requests}=metered(request=>{const body=JSON.parse(request.user);seen.push(body);return {value:request.system.startsWith('CHAPTER_WRITING_PLAN')?tasks[plans++]:{content:texts[writes++],chapterComplete:writes===2}};},{calls:4});
 const result=await generate(spec(),complete);
 assert.equal(requests.length,4);assert.equal(result.modelCalls,4);assert.equal(result.planCalls,2);
 assert.deepEqual(seen[1].tentativePlan,F.compile(tasks[0],D.prepare(spec())));assert.deepEqual(seen[3].tentativePlan,F.compile(tasks[1],D.prepare(spec())));assert.equal(seen[2].written[0].content,texts[0]);
 assert.equal(seen[2].written[0].content,texts[0]);assert.equal(seen[3].continuity.liveScene.content,texts[0]);
 assert.equal(seen[0].round.maxScenes,2);assert.equal(seen[2].round.closing,true);assert.equal(seen[3].scene.callsRemaining,1);assert.match(seen[3].scene.completion,/整章要求尚未完成则chapterComplete=false/);
 assert.equal(result.content,texts.join('\n\n'));assert.equal(result.formalState,undefined);
});
test('insufficient budget for a plan and prose pair preserves unfinished prose without spending a lone planning call',async()=>{
 let saved;const {complete,requests}=metered(request=>({value:request.system.startsWith('CHAPTER_WRITING_PLAN')?{taskIds:['request:1'],sourceIds:[]}:{content:'林禾仍在门边等候，谈话尚未结束。',chapterComplete:false}}),{calls:3});
 await assert.rejects(generate(spec(),complete,{onSegment:value=>saved=value}),e=>e.budgetExceeded&&/计划与正文/.test(e.message));
 assert.equal(requests.length,2);assert.equal(saved[0].content,'林禾仍在门边等候，谈话尚未结束。');
});
test('declining token balances reach both the writer prompt and actual provider parameters',async()=>{
 const tokens=[100,400,100,100],writers=[];let count=0;
 const {complete,requests}=metered((request,index)=>{if(request.system.startsWith('CHAPTER_WRITING_PLAN'))return {tokens:tokens[index-1],value:{taskIds:['request:1'],sourceIds:[]}};writers.push(request);return {tokens:tokens[index-1],value:{content:'林禾留在门边，没有冒称已完成交接。'+(++count),chapterComplete:count===2}};},{calls:4,outputTokens:1100,proseTokens:800,structuredTokens:400});
 await generate(spec(),complete);assert.deepEqual(requests.map(r=>r.maxTokens),[400,800,344,500]);
 for(const writer of writers)assert.equal(JSON.parse(writer.user).scene.maxTokens,writer.maxTokens);
});
test('every source lookup rebuilds its allocation without treating the lookup as scene progress',async()=>{
 const s=spec();s.authorContext={world:[],acceptedChapters:[{assetId:'one',number:1,revision:1,content:'林禾把蓝袋留在柜子里。'}]};
 let left=4,writes=0;const seen=[];
 const complete={allocation:()=>({callsRemaining:left,maxTokens:2048}),story:async()=>{left--;return JSON.stringify({anchors:[],clock:{epochDate:null,deadlines:[]}});},draft:async p=>{seen.push(JSON.parse(p.user));left--;return ++writes===1?JSON.stringify({read:{sourceId:'chapter:one',paragraph:1}}):JSON.stringify({content:'林禾只在柜前等待，没有取走蓝袋。',chapterComplete:true});}};
 const result=await generate(s,complete,{planning:false,sourceAccess:true});
 assert.deepEqual(seen.map(p=>p.scene.callsRemaining),[3,2]);assert.deepEqual(seen.map(p=>p.scene.index),[1,1]);assert.equal(result.modelCalls,3);assert.equal(result.planCalls,0);assert.equal(result.sourceLookups.length,1);
});
test('direct revision retains the exact original draft and each saved continuation without adding a planner',async()=>{
 const s=spec(),seen=[];s.revision={content:'  待修整章原稿。\n不能自动当作已采用事实。  ',instructions:'只修语气，保持原有行动。'};
 const texts=[' 修订第一段：林禾站在门边。 ', '修订第二段：她仍没有推开门。'];
 const result=await generate(s,{draft:async prompt=>{seen.push(JSON.parse(prompt.user));return JSON.stringify({content:texts[seen.length-1],chapterComplete:seen.length===2});}},{planning:false});
 assert.equal(result.planCalls,0);assert.equal(result.modelCalls,2);for(const p of seen){assert.equal(p.sourceDraft,s.revision.content);assert.equal(p.task.chapterRequest,s.revision.instructions);assert.equal(p.tentativePlan,null);}
 assert.equal(seen[1].continuity.liveScene.content,texts[0]);assert.equal(result.content,texts.join('\n\n'));
});
test('the final available call offers only prose, never an unusable archive lookup',async()=>{
 const s=spec();s.authorContext={world:[],acceptedChapters:[{assetId:'one',number:1,revision:1,content:'林禾把蓝袋留在柜子里。'}]};let calls=0;
 const complete={allocation:()=>({callsRemaining:2-calls,maxTokens:1024}),story:async()=>{calls++;return JSON.stringify({anchors:[],clock:{epochDate:null,deadlines:[]}});},draft:async p=>{
  calls++;const body=JSON.parse(p.user);assert.equal(body.sourceArchive.remainingLookups,0);assert.equal(p.schema.anyOf,undefined);assert.equal(body.scene.callsRemaining,1);
  return JSON.stringify({content:'林禾留在柜前，尚未决定如何答复对方。',chapterComplete:true});
 }};
 await generate(s,complete,{planning:false,sourceAccess:true});assert.equal(calls,2);
});
test('explicitly planned revisions supply the unchanged original to the planner as draft material',async()=>{
 const s=spec();s.revision={content:'  未采用的待改原文。  ',instructions:'改对白语气。'};
 const complete={story:async p=>{const b=JSON.parse(p.user);assert.equal(b.sourceDraft,s.revision.content);assert.equal(JSON.stringify(b.written).includes(s.revision.content),false);return JSON.stringify({taskIds:['request:1'],sourceIds:[]});},draft:async()=>JSON.stringify({content:'修订稿：林禾平静地回应，谈话仍留有余地。',chapterComplete:true})};
 const result=await generate(s,complete);assert.equal(result.planCalls,1);
});
test('a plan is not sent when the known output balance cannot leave room for a writer response',async()=>{
 const {complete,requests}=metered(()=>{throw Error('No call expected');},{calls:2,outputTokens:300});
 await assert.rejects(generate(spec(),complete),e=>e.budgetExceeded);assert.equal(requests.length,0);
});

test('chapter character range never shrinks transport allowance to cut a closing scene',async()=>{
 const s={...spec(),minimumCharacters:800,targetCharacters:1000,maximumCharacters:1500},texts=['甲'.repeat(700),'乙'.repeat(300)],seen=[];
 const {complete,requests}=metered(request=>{seen.push(JSON.parse(request.user));return {value:{content:texts[seen.length-1],chapterComplete:seen.length===2}};},{calls:2,outputTokens:20000,proseTokens:8192});
 const result=await generate(s,complete,{planning:false});
 assert.deepEqual(requests.map(r=>r.maxTokens),[4096,4096]);assert.deepEqual(seen.map(b=>b.scene.maxTokens),[4096,4096]);
 assert.equal(result.content,texts.join('\n\n'));assert.equal(result.modelCalls,2);assert.equal(result.segments[0].content,texts[0]);
 assert.equal(seen[1].task.maximumCharacters,1500);assert.equal(seen[1].task.minimumCharacters,800);
});

test('an overlong unfinished chapter is retained and never gets another planning or prose call',async()=>{
 const s={...spec(),minimumCharacters:80,targetCharacters:100,maximumCharacters:150},text='合'.repeat(151);let calls=0,saved;
 await assert.rejects(generate(s,{draft:async()=>{calls++;return JSON.stringify({content:text,chapterComplete:false});}},{planning:false,onSegment:segments=>saved=segments}),/篇幅上限/);
 assert.equal(calls,1);assert.equal(saved[0].content,text);
});

test('large token capacity never changes one-scene scope into a whole-chapter assignment',()=>{
 const s={...spec(),minimumCharacters:800,targetCharacters:1000,maximumCharacters:1500},p=D.prepare(s);
 const small=JSON.parse(D.draftPrompt(p,{taskIds:['request:1'],sourceIds:[]},{maxTokens:3000}).user);
 assert.match(small.scene.purpose,/当前一个连续场面/);assert.equal(small.task.ending,undefined);assert.equal(small.scene.targetCharacters,500);
 const large=JSON.parse(D.draftPrompt(p,{taskIds:['request:1'],sourceIds:[]},{maxTokens:700}).user);
 assert.equal(large.scene.purpose,small.scene.purpose);assert.equal(large.scene.targetCharacters,small.scene.targetCharacters);
 const tail=JSON.parse(D.draftPrompt(p,{taskIds:['request:1'],sourceIds:[]},{segments:[{content:'甲'.repeat(1400)}],maxTokens:800}).user);
 assert.equal(tail.scene.targetCharacters,100);assert.equal(tail.continuation.maximumRemainingCharacters,100);assert.equal(tail.scene.purpose,small.scene.purpose);
});
