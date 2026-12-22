const {test}=require('node:test'),assert=require('node:assert/strict');
const http=require('node:http'),{once}=require('node:events');
const {chatCompletion}=require('./text-model');
async function mock(handler,fn){const server=http.createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');try{await fn('http://127.0.0.1:'+server.address().port);}finally{await new Promise(resolve=>server.close(resolve));}}
test('shared backend client preserves explicit settings, usage, model overrides and JSON format without a server import',async()=>{
 const before={model:require('./runtime-config').effective('openaiModel')};let request,usage;
 await mock(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;request=JSON.parse(raw);assert.equal(req.headers.authorization,'Bearer synthetic-only');res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({choices:[{message:{content:'{"ok":true}'},finish_reason:'stop'}],usage:{prompt_tokens:12,completion_tokens:5}}));},async base=>{
   const raw=await chatCompletion({base,key:'synthetic-only',model:'fixture-model',provider:'openai',system:'system',user:'scene',jsonObject:true,temperature:0,maxTokens:4096,requireComplete:true,onUsage:value=>{usage=value;}});assert.equal(raw,'{"ok":true}');
 });
 assert.equal(request.model,'fixture-model');assert.equal(request.temperature,0);assert.equal(request.max_tokens,4096);assert.deepEqual(request.response_format,{type:'json_object'});assert.deepEqual(usage,{input:12,output:5});assert.equal(require('./runtime-config').effective('openaiModel'),before.model);
});
test('provider errors and truncated output are explicit failures rather than repaired text',async()=>{
 await mock((req,res)=>{req.resume();res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({choices:[{message:{content:'{"cut"'},finish_reason:'length'}]}));},async base=>{await assert.rejects(chatCompletion({base,key:'fake',model:'fixture',provider:'openai',requireComplete:true}),/未完整结束/);});
 await mock((req,res)=>{req.resume();res.writeHead(400,{'content-type':'application/json'});res.end(JSON.stringify({error:{message:'json_schema is unsupported'}}));},async base=>{await assert.rejects(chatCompletion({base,key:'fake',model:'fixture',provider:'openai',jsonSchema:{name:'fixture',schema:{type:'object'}}}),e=>e.unsupportedFormat===true);});
});
test('abort signals cancel only the active backend request',async()=>{
 await mock((req,res)=>{req.resume();req.on('close',()=>res.destroy());},async base=>{const controller=new AbortController();const promise=chatCompletion({base,key:'fake',model:'fixture',provider:'openai',signal:controller.signal,timeoutMs:1000});controller.abort();await assert.rejects(promise);});
});
test('explicit thinking mode is forwarded without retaining private reasoning',async()=>{
 let request;await mock(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;request=JSON.parse(raw);res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({choices:[{message:{content:'ready',reasoning_content:'synthetic private reasoning'},finish_reason:'stop'}]}));},async base=>{assert.equal(await chatCompletion({base,key:'synthetic',provider:'deepseek',model:'fixture',thinking:{type:'disabled'},requireComplete:true}),'ready');});
 assert.deepEqual(request.thinking,{type:'disabled'});await assert.rejects(chatCompletion({thinking:{type:'auto'}}),/thinking/);
});
test('thinking effort and numeric reasoning usage preserve the shared completion budget without exposing reasoning text',async()=>{
 let request,usage;await mock(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;request=JSON.parse(raw);res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({choices:[{message:{content:'public result',reasoning_content:'synthetic non-public content'},finish_reason:'stop'}],usage:{prompt_tokens:15,completion_tokens:30,completion_tokens_details:{reasoning_tokens:20}}}));},async base=>{const content=await chatCompletion({base,key:'synthetic',provider:'deepseek',model:'fixture',thinking:{type:'enabled'},reasoningEffort:'low',maxTokens:2048,onUsage:u=>usage=u,requireComplete:true});assert.equal(content,'public result');});assert.equal(request.reasoning_effort,'low');assert.equal(request.max_tokens,2048);assert.deepEqual(usage,{input:15,output:30,reasoning:20});await assert.rejects(chatCompletion({thinking:{type:'disabled'},reasoningEffort:'low'}),/reasoningEffort/);
});

test('empty and unsupported response shapes retain only safe metadata, never hidden or credential text',async()=>{
 for(const content of ['',null,[],{text:'synthetic-private'}]){
  let observed;
  await mock((req,res)=>{req.resume();res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({id:'synthetic-private-id',choices:[{finish_reason:'stop',message:{content,reasoning_content:'synthetic-private-reasoning',refusal:'synthetic-private-refusal',tool_calls:[{arguments:'synthetic-private-args'}]}}],usage:{prompt_tokens:10,completion_tokens:20,completion_tokens_details:{reasoning_tokens:8}}}));},async base=>{
   await assert.rejects(chatCompletion({base,key:'synthetic-private-key',provider:'deepseek',model:'fixture',requireComplete:true,onDiagnostics:d=>observed=d}),e=>{
    assert.deepEqual(e.responseDiagnostics,observed);return true;
   });
  });
  assert.equal(observed.httpStatus,200);assert.equal(observed.finishReason,'stop');assert.equal(observed.contentPresent,true);assert.equal(observed.contentType,content===null?'null':Array.isArray(content)?'array':typeof content);
  assert.equal(observed.toolCallCount,1);assert.equal(observed.refusalPresent,true);assert.deepEqual(observed.usage,{input:10,output:20,reasoning:8});assert.ok(!JSON.stringify(observed).includes('synthetic-private'));
 }
});

test('diagnostics distinguish invalid JSON and absent content and do not alter successful prose or request payload',async()=>{
 let observed,request;
 await mock(async(req,res)=>{let raw='';for await(const part of req)raw+=part;request=JSON.parse(raw);res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'  原样\n正文  '}}]}));},async base=>{
  assert.equal(await chatCompletion({base,key:'fake',model:'fixture',provider:'openai',requireComplete:true,onDiagnostics:d=>{observed=d;throw Error('observer failure');}}),'  原样\n正文  ');
 });assert.equal(request.onDiagnostics,undefined);assert.equal(observed.contentLength,'  原样\n正文  '.length);assert.equal(observed.nonWhitespaceLength,4);
 await mock((req,res)=>{req.resume();res.writeHead(502);res.end('synthetic-private-html');},async base=>{
  await assert.rejects(chatCompletion({base,key:'fake',model:'fixture',provider:'openai',onDiagnostics:d=>observed=d}),e=>e.responseDiagnostics.httpStatus===502&&e.responseDiagnostics.responseIsJson===false);
 });assert.equal(observed.contentPresent,false);assert.equal(observed.contentType,'undefined');assert.equal(observed.usage.output,null);
});
