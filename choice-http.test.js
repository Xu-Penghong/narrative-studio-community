// Exercise the two workbench endpoints against the wrapper's isolated server.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {once}=require('node:events');
const path=require('node:path');
const repo=require('./project-repository');
const {createFixture}=require('./evaluation/project-writing');
const {cases}=require('./evaluation/project-writing-cases');

test('HTTP workbench advertises choice, binds the mode to jobs and switches back without adopting drafts',async t=>{
 assert.ok(process.env.TEST_PORT,'Use npm test');
 repo.setDirectory(path.join(__dirname,'data'));
 const id=createFixture(cases[0]);
 const before=repo.withProject(id,()=>repo.readState().assets);
 const requests=[];
 const provider=http.createServer((req,res)=>{
  let raw='';
  req.on('data',c=>raw+=c);
  req.on('end',()=>{
   const {messages}=JSON.parse(raw),input=JSON.parse(messages[1].content);
   requests.push(input);
   const choice=input.task?.writingMode==='choice';
   const decision='程禾按下暂停键。',consequence='广播室安静下来。';
   const reply=input.scene?{
    content:decision+'合成场景，仅用于本地接口验证。'.repeat(48)+consequence,
    ...(choice?{decision,consequence}:{}),nextScene:null
   }:{world:[],characters:[],chapter:[]};
   res.setHeader('Content-Type','application/json');
   res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(reply)},finish_reason:'stop'}]}));
  });
 });
 provider.listen(0,'127.0.0.1');
 await once(provider,'listening');
 const base='http://127.0.0.1:'+process.env.TEST_PORT;
 async function api(route,body,status=200){
  const response=await fetch(base+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-Project-Id':id},body:JSON.stringify(body)});
  const result=await response.json();
  assert.equal(response.status,status,result.error);
  return result;
 }
 t.after(async()=>{provider.close();await fetch(base+'/api/config',{method:'DELETE'});});
 await api('/api/config',{provider:'deepseek',openaiBaseUrl:'http://127.0.0.1:'+provider.address().port+'/v1',openaiApiKey:'synthetic-only',openaiModel:'fixture'});
 for(const state of [await api('/api/wizard/state'),await api('/api/wizard/step',{step:'chapter'})]){
  assert.equal(state.novelCapabilities.features.characterChoice,true);
 }
 await api('/api/novel/jobs',{step:'chapter',writingMode:'invalid'},400);
 assert.equal((await api('/api/novel/jobs')).jobs.length,0);
 const {job}=await api('/api/novel/jobs',{step:'chapter',writingMode:'choice',maxCalls:2},202);
 assert.equal(job.writingMode,'choice');
 await api('/api/novel/jobs/resume',{id:job.id,writingMode:'classic'},400);
 let latest=job;
 for(let n=0;n<200&&latest.status==='running';n++){
  await new Promise(resolve=>setTimeout(resolve,30));
  latest=(await api('/api/novel/jobs')).jobs.find(j=>j.id===job.id);
 }
 assert.equal(latest.status,'completed',latest.error);
 const state=await api('/api/wizard/state');
 assert.deepEqual(state.assets,before);
 assert.equal(state.drafts.chapter[0].generation.choiceTrail[0].decision,'程禾按下暂停键。');
 const classic=await api('/api/novel/generate',{step:'chapter',writingMode:'classic',maxCalls:2});
 assert.equal(classic.drafts[0].generation.writingMode,'classic');
 assert.equal(classic.drafts[0].generation.choiceTrail,undefined);
 assert.equal(requests.length,4);
 assert.equal(requests[0].task.writingMode,'choice');
 assert.ok(requests[2].task.outline);
 assert.deepEqual((await api('/api/wizard/state')).assets,before);
});
