const {test}=require('node:test'),assert=require('node:assert/strict');
const {createMode}=require('./evaluation/deepseek-mode');
test('paired evaluation changes only thinking controls, preserves budget and binds mode identity',async()=>{
 const sent=[],settings={temperature:0.3,maxTokens:8192,timeoutMs:180000,topP:1};
 const client={profile:()=>({provider:'deepseek',model:'synthetic',signature:'synthetic'}),parameters:()=>({...settings}),chatCompletion:async p=>{sent.push(p);p.onUsage?.({input:10,output:50,reasoning:30});return '{"content":"原样正文","chapterComplete":true}';}};
 const a=createMode(client,'off'),b=createMode(client,'low');assert.notEqual(a.fingerprint,b.fingerprint);assert.equal(createMode(client,'low').fingerprint,b.fingerprint);
 const usages=[],prompt={sys:'CHAPTER_WRITING_DRAFT',user:'synthetic-only',schema:{type:'object'},onUsage:u=>usages.push(u)};
 assert.equal(await a.model.draft(prompt),await b.model.draft(prompt));assert.deepEqual(sent[0].thinking,{type:'disabled'});assert.equal(sent[0].reasoningEffort,undefined);assert.deepEqual(sent[1].thinking,{type:'enabled'});assert.equal(sent[1].reasoningEffort,'low');
 const clean=r=>{const x={...r};delete x.thinking;delete x.reasoningEffort;return x;};assert.deepEqual(clean(sent[0]),clean(sent[1]));assert.equal(sent[1].maxTokens,8192);assert.equal(usages[1].output,50);assert.equal(usages[1].reasoning,30);assert.deepEqual(client.parameters(),settings);
 await require('./model-adapters/novel').createNovelModel(client).draft(prompt);assert.deepEqual(sent[2].thinking,{type:'disabled'});
 assert.throws(()=>createMode(client,'high'));assert.throws(()=>createMode({...client,profile:()=>({provider:'other'})},'low'));
});
