const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const repo=require('./project-repository'),novel=require('./novel-domain'),jobs=require('./novel-jobs');
const {structureSchema}=require('./novel-structure');
const {createNovelModel}=require('./model-adapters/novel');
repo.setDirectory(fs.mkdtempSync(path.join(os.tmpdir(),'outline-contract-')));
function fixture(){
 const p=repo.createProject('合成大纲协议夹具','虚构渡口交接故事，允许人物选择，九章成篇。');
 repo.withProject(p.project.id,()=>{const s=repo.readState();s.chapterEngine='writing';s.novelSettings={totalChapters:9,wordsPerChapter:3300};s.assets=[
  {id:'w',type:'world',revision:1,fields:{era:'当代'},data:{era:'当代',geography:'虚构渡口'}},
  {id:'c',type:'character',revision:1,fields:{name:'合成角色'},data:{name:'合成角色',role:'值班员'}}
 ];repo.writeState(s);});return p.project.id;
}
function document(count=1){return {candidates:Array.from({length:count},(_,i)=>({label:'合成候选'+i,data:{title:'虚构渡口'+i,summary:'值班员面对交接中的困难并作出选择。',arcs:[{id:'arc-1',title:'过渡',units:[{id:'unit-1',title:'交接',chapters:Array.from({length:9},(_,n)=>({number:n+1,title:'章'+(n+1),goal:'面对本章尚待解决的交接阻力',characterIds:['c'],plotPoints:['查证有关线索，承担选择的后果']}))}]}]}}))};}
function tables(data){return {title:data.title,summary:data.summary,arcs:data.arcs.map(a=>({id:a.id,title:a.title})),units:data.arcs.flatMap(a=>a.units.map(u=>({id:u.id,arcId:a.id,title:u.title}))),chapters:data.arcs.flatMap(a=>a.units.flatMap(u=>u.chapters.map(c=>({...c,unitId:u.id}))))};}
const native=count=>JSON.stringify({candidates:document(count).candidates.map(c=>({...c,data:tables(c.data)}))});
// Synthetic reproduction of an extra closing brace at a candidate boundary.
const malformed=native().replace('合成候选0','BROKEN_RESPONSE_ONLY').slice(0,-2)+'}]}';
const ledger=id=>JSON.parse(fs.readFileSync(path.join(repo.jobDirectory(),id+'.json'),'utf8'));

test('outline count has one owner across prepared instructions, schema and strict parsing',async()=>{
 await repo.withProject(fixture(),async()=>{
  for(const count of [undefined,2,3]){
   const prepared=await novel.worker({action:'prepare',step:'outline',state:repo.readState(),chapterNumber:1,authorityMode:'author-led',...(count===undefined?{}:{candidateCount:count})});
   const expected=count??1;assert.equal(prepared.candidateCount,expected);
   assert.match(prepared.prompt.user,new RegExp('candidates必须恰好返回'+expected+'个'));assert.doesNotMatch(prepared.prompt.user,/返回两个候选/);
   const shape=structureSchema('outline',prepared).schema.properties.candidates;assert.equal(shape.minItems,expected);assert.equal(shape.maxItems,expected);
   const parse=n=>novel.worker({action:'parse',step:'outline',raw:native(n),candidateCount:prepared.candidateCount,outlineFormat:prepared.outlineFormat,settings:prepared.settings,characterIds:['c']});
   const result=await parse(expected);assert.equal(result.candidates.length,expected);
   assert.ok(result.candidates[0].data.arcs[0].units[0].chapters.every(c=>c.wordTarget===3300));
   await assert.rejects(parse(expected===1?2:1),/必须恰好返回/);
  }
 });
});

test('invalid explicit count fails before any model call and does not alter drafts',async()=>{
 await repo.withProject(fixture(),async()=>{
  const before=repo.readState();let calls=0;const complete=async()=>{calls++;return native();};
  for(const count of [0,4,1.5,'1',null,true])await assert.rejects(novel.generate({step:'outline',candidateCount:count},complete),/候选数量/);
  await assert.rejects(novel.generate({step:'character',candidateCount:1},complete),/仅用于大纲/);
  assert.equal(calls,0);assert.deepEqual(repo.readState(),before);
 });
});

test('syntax failure regenerates from source without reinserting the rejected body, and keeps native output',async()=>{
 await repo.withProject(fixture(),async()=>{
  const prompts=[],before=repo.readState();
  const complete=async prompt=>{prompts.push(prompt);return prompts.length===1?malformed:native();};
  complete.review=async()=>{throw Error('Writing setup must not add a review call');};
  const job=jobs.start({step:'outline',maxCalls:6},novel,complete,'synthetic-model'),done=await jobs.wait(job.id);
  assert.equal(done.status,'completed',done.error);assert.equal(done.calls.length,2);
  assert.equal(prompts.length,2);assert.ok(prompts[1].user.startsWith(prompts[0].user));assert.doesNotMatch(prompts[1].user,/BROKEN_RESPONSE_ONLY|待纠正的上一轮输出/);
  assert.deepEqual(prompts[1].schema,prompts[0].schema);
  const draft=repo.readState().drafts.outline[0],actual=structuredClone(draft.data);delete actual.schemaVersion;
  for(const a of actual.arcs)for(const u of a.units)for(const c of u.chapters)delete c.wordTarget;
  assert.deepEqual(actual,document().candidates[0].data);assert.deepEqual(repo.readState().assets,before.assets);
  assert.deepEqual(ledger(job.id).entries.filter(e=>e.kind==='model').map(e=>e.value),[malformed,native()]);
 });
});

test('the same invalid native response twice stops without a third paid attempt or a saved draft',async()=>{
 const other=fixture(),otherBefore=repo.withProject(other,()=>repo.readState());
 await repo.withProject(fixture(),async()=>{
  let calls=0;const before=repo.readState();
  const job=jobs.start({step:'outline',maxCalls:6},novel,async()=>{calls++;return malformed;},'synthetic-model');
  const done=await jobs.wait(job.id);assert.equal(done.status,'failed');assert.match(done.error,/相同的无效输出/);assert.equal(calls,2);assert.equal(done.calls.length,2);
  assert.deepEqual(repo.readState(),before);assert.deepEqual(ledger(job.id).entries.filter(e=>e.kind==='model').map(e=>e.value),[malformed,malformed]);
 });
 assert.deepEqual(repo.withProject(other,()=>repo.readState()),otherBefore);
});

test('explicit multiple alternatives use the same count after a mismatch and keep every valid alternative',async()=>{
 await repo.withProject(fixture(),async()=>{
  let calls=0;
  const result=await novel.generate({step:'outline',candidateCount:2},async prompt=>{
   assert.equal(prompt.schema.schema.properties.candidates.minItems,2);assert.equal(prompt.schema.schema.properties.candidates.maxItems,2);
   assert.match(prompt.user,/candidates必须恰好返回2个/);calls++;return native(calls===1?1:2);
  });
  assert.equal(calls,2);assert.equal(result.drafts.length,2);
 });
});

test('call cap still pauses regeneration; resume preserves paid failures and project ownership',async()=>{
 await repo.withProject(fixture(),async()=>{
  let calls=0;const complete=async()=>++calls===1?malformed:native();
  const job=jobs.start({step:'outline',maxCalls:1},novel,complete,'synthetic-model');
  const paused=await jobs.wait(job.id);assert.equal(paused.status,'paused');assert.equal(calls,1);assert.equal(paused.calls.length,1);
  const old=ledger(job.id);assert.equal(old.entries.find(e=>e.kind==='model').value,malformed);
  const other=fixture();repo.withProject(other,()=>assert.throws(()=>jobs.get(job.id),/不属于当前项目/));
  jobs.resume(job.id,2,novel,complete,'synthetic-model');const done=await jobs.wait(job.id);
  assert.equal(done.status,'completed',done.error);assert.equal(done.calls.length,2);assert.equal(calls,2);
  const persisted=ledger(job.id);assert.ok(JSON.stringify(persisted.supersededCheckpoints).includes('BROKEN_RESPONSE_ONLY'));
 });
});

function multiarc(){
 const data=document().candidates[0].data,chapters=data.arcs[0].units[0].chapters;
 data.arcs=Array.from({length:3},(_,a)=>({id:'a'+a,title:'卷“'+a+'”',units:[
  {id:'u'+a+'x',title:'开端\n线索',chapters:chapters.slice(a*3,a*3+1)},
  {id:'u'+a+'y',title:'取舍与后果',chapters:chapters.slice(a*3+1,a*3+3)}
 ]}));return data;
}
const parseTables=data=>novel.worker({action:'parse',step:'outline',raw:JSON.stringify({candidates:[{label:'合成',data}]}),outlineFormat:'linked-tables-v1',candidateCount:1,settings:{totalChapters:9,wordsPerChapter:3300},characterIds:['c']});

test('linked tables preserve model-selected multi-arc grouping, text and order in the existing stored shape',async()=>{
 const expected=multiarc(),wire=tables(expected),before=structuredClone(wire),result=await parseTables(wire),actual=result.candidates[0].data;
 delete actual.schemaVersion;for(const a of actual.arcs)for(const u of a.units)for(const c of u.chapters){assert.equal(c.wordTarget,3300);delete c.wordTarget;}
 assert.deepEqual(actual,expected);assert.deepEqual(wire,before);
 const depth=v=>v&&typeof v==='object'?1+Math.max(0,...Object.values(v).map(depth)):0;
 const envelope=data=>({candidates:[{label:'合成',data}]});
 assert.equal(depth(envelope(expected)),11);assert.equal(depth(envelope(wire)),7);
});

test('linked tables reject absent parents, duplicate identities, empty groups and noncontiguous ownership without guessing',async()=>{
 const cases=[
  [d=>d.units[0].arcId='missing',/不存在的卷/],
  [d=>d.chapters[0].unitId='missing',/不存在的单元/],
  [d=>d.arcs[1].id=d.arcs[0].id,/卷ID重复/],
  [d=>d.units[1].id=d.units[0].id,/单元ID重复/],
  [d=>d.arcs.push({id:'empty',title:'空卷'}),/空卷或空单元/],
  [d=>d.units.push({id:'empty',arcId:'a0',title:'空单元'}),/空卷或空单元/],
  [d=>{[d.chapters[0].unitId,d.chapters[1].unitId]=[d.chapters[1].unitId,d.chapters[0].unitId];},/顺序不一致/],
  [d=>d.units[1].units=[],/不嵌套章节或其他单元/],
  [d=>d.chapters[0].number=2,/章号必须完整连续/],
  [d=>d.chapters[0].characterIds=['foreign-character'],/人物|character/]
 ];
 for(const [mutate,expected] of cases){const data=tables(multiarc());mutate(data);await assert.rejects(parseTables(data),expected);}
});

test('new outline format is explicit and old nested protocols still parse independently',async()=>{
 const result=await novel.worker({action:'parse',step:'outline',raw:JSON.stringify(document()),candidateCount:1,settings:{totalChapters:9,wordsPerChapter:3300},characterIds:['c']});
 assert.equal(result.candidates[0].data.arcs[0].units[0].chapters.length,9);
 await assert.rejects(parseTables(document().candidates[0].data),/大纲平表/);
});

test('DeepSeek outline receives one schema through the adapter and persists response diagnostics even on syntax failure',async()=>{
 await repo.withProject(fixture(),async()=>{
  const requests=[];
  const complete=createNovelModel({profile:()=>({provider:'deepseek',model:'synthetic'}),parameters:()=>({temperature:.3,maxTokens:8192}),chatCompletion:async request=>{
   requests.push(request);request.onDiagnostics?.({httpStatus:200,finishReason:'stop',contentType:'string',contentLength:malformed.length});request.onUsage?.({input:10,output:20});return malformed;
  }});
  const job=jobs.start({step:'outline',maxCalls:2},novel,complete,'synthetic-model'),done=await jobs.wait(job.id);
  assert.equal(done.status,'failed');assert.equal(requests.length,2);
  for(const request of requests){
   assert.equal(request.jsonObject,true);assert.equal(request.jsonSchema,undefined);assert.equal(request.requireComplete,true);
   assert.equal(request.system.split('Response JSON schema:').length,2);assert.doesNotMatch(request.user,/additionalProperties|返回对象必须符合本次JSON Schema/);
   assert.ok(JSON.parse(request.user.split('\n')[1]).candidates[0].data.units[0].arcId);
  }
  for(const call of ledger(job.id).calls){assert.equal(call.responseDiagnostics.finishReason,'stop');assert.deepEqual(call.usage,{input:10,output:20});}
 });
});
