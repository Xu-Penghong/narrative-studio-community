const {test}=require('node:test'),assert=require('node:assert/strict');
const {createNovelModel}=require('./model-adapters/novel');
test('MiniMax M3 requests a JSON contract without unsupported response_format and retains local schema and prose sampling',async()=>{
 for(const name of ['MiniMax-M3','MiniMax-M3.1-Flash']){
  const requests=[],client={profile:()=>({provider:'minimax',model:name}),chatCompletion:async request=>{requests.push(request);return '{"content":"合成正文","nextScene":null}';}};
  const complete=createNovelModel(client,{parameters:{temperature:.3,maxTokens:4096}}),prompt={sys:'CHAPTER_WRITING_DRAFT',user:'合成资料',schema:{name:'synthetic',schema:{type:'object',properties:{content:{type:'string'}}}}};
  await complete.draft(prompt);await complete.story(prompt);
  assert.equal(complete.capabilities.structuredFormat,'prompt-contract');
  for(const request of requests){assert.equal(request.jsonSchema,undefined);assert.equal(request.jsonObject,false);assert.equal(request.requireComplete,true);assert.match(request.system,/Return one valid JSON object/);assert.ok(request.system.includes(JSON.stringify(prompt.schema)));assert.equal(request.maxTokens,4096);}
  assert.equal(requests[0].temperature,.3);assert.equal(requests[1].temperature,0);
 }
});
test('Text-01 structured output and explicitly advertised gateway capabilities are preserved',()=>{
 const client=model=>({profile:()=>({provider:'minimax',model}),chatCompletion:async()=>'{"synthetic":true}'});
 assert.equal(createNovelModel(client('MiniMax-Text-01')).capabilities.structuredFormat,'json_schema');
 assert.equal(createNovelModel(client('MiniMax-M3'),{capabilities:{structuredFormat:'json_schema'}}).capabilities.structuredFormat,'json_schema');
});
