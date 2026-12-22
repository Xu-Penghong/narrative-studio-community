const {test}=require('node:test'),assert=require('node:assert/strict');
const {createNovelModel}=require('./model-adapters/novel');
const {budgeted,BUDGET}=require('./evaluation/writing-evaluation');

test('allocation is resolved before writing and dynamic limits reach every provider role',async()=>{
 const requests=[],stages=[];
 const complete=createNovelModel({
  allocation:stage=>{stages.push(stage);return {callsRemaining:2,maxTokens:8192};},
  chatCompletion:async request=>{requests.push(request);return '{}';}
 },{parameters:{maxTokens:1024}});
 assert.deepEqual(complete.allocation('chapter-scene-1'),{callsRemaining:2,maxTokens:1024});
 assert.deepEqual(stages,['chapter-scene-1']);
 const prompt={sys:'SYNTHETIC',user:'x'};
 for(const role of [complete,complete.draft,complete.story,complete.prose,complete.review]){
  await role({...prompt,maxTokens:300});assert.equal(requests.at(-1).maxTokens,300);
  await role({...prompt,maxTokens:8192});assert.equal(requests.at(-1).maxTokens,1024);
 }
 await complete.draft(prompt);assert.equal(requests.at(-1).maxTokens,1024);
 await complete.review(prompt);assert.equal(requests.at(-1).maxTokens,4096,'uncapped compatibility review keeps its existing parameters');
 const count=requests.length;assert.throws(()=>complete.draft({...prompt,maxTokens:-1}),/预算无效/);assert.equal(requests.length,count);
 assert.deepEqual(createNovelModel({chatCompletion:async()=>''}).allocation('chapter-plan'),{});
});

test('the shared adapter exposes the evaluation balance instead of its original token setting',async()=>{
 const requests=[],meter=budgeted({chatCompletion:async request=>{requests.push(request);request.onUsage({input:10,output:Math.min(request.maxTokens,600)});return '{}';}},{model:'fixture'},null,{...BUDGET,calls:3,outputTokens:1000,proseTokens:900,structuredTokens:700});
 const complete=createNovelModel({chatCompletion:request=>meter.chatCompletion(request),allocation:stage=>meter.allocation(stage)},{parameters:{maxTokens:800}});
 assert.deepEqual(complete.allocation('chapter-context'),{callsRemaining:3,maxTokens:700,outputTokensRemaining:1000});
 await complete.story({sys:'CHAPTER_WRITING_CONTEXT',user:'x',maxTokens:700});
 const allowance=complete.allocation('chapter-scene-1');
 assert.deepEqual(allowance,{callsRemaining:2,maxTokens:400,outputTokensRemaining:400});
 await complete.draft({sys:'CHAPTER_WRITING_DRAFT',user:'x',maxTokens:allowance.maxTokens});
 assert.equal(requests[1].maxTokens,400);
 assert.deepEqual(complete.allocation('chapter-scene-2'),{callsRemaining:1,maxTokens:0,outputTokensRemaining:0});
});
