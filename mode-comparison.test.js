const {test}=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const runner=require('./scripts/compare-modes.cjs'),baseline=require('./scripts/freeze-baseline.cjs');
test('one release, three pairs, identical caps, no adoption or reroll even after a failed first pair',async()=>{
 assert.ok(process.env.TEST_PORT,'Use npm test');
 const root=path.join(__dirname,'mock-paired'),source=path.join(root,'baseline'),file=path.join(root,'plan.json');
 baseline.freeze(__dirname,source);
 const plan=runner.prepare(source,file),calls=[];
 const client={profile:()=>({provider:'deepseek',model:'deepseek-flash',signature:'offline',configured:true}),chatCompletion:async r=>{
  calls.push(r);
  const b=JSON.parse(r.user);
  if(!b.scene)return JSON.stringify({world:[],characters:[],chapter:[]});
  const decision='甲选了'+b.scene.index+'号。',consequence='乙离开了。';
  return JSON.stringify({content:decision+'合成资料。'.repeat(110)+consequence,...(b.task.writingMode?{decision,consequence}:{}),nextScene:calls.length===1||b.scene.index===3?null:'乙接下来怎么办？'});
 }};
 const {cells,cost}=await runner.run(file,client);
 assert.equal(cells.length,6);assert.equal(cost.calls,21);
 assert.equal(cells[0].status,'failed');assert.equal(cells[0].requests.length,1);
 assert.ok(cells.slice(1).every(c=>c.status==='completed'&&c.stages[0]===(c.mode==='choice'?'choice-draft':'draft')));
 for(const c of plan.cases){
  const pair=cells.filter(r=>r.id===c.id);
  assert.equal(pair[0].materialHash,pair[1].materialHash);
  assert.notEqual(pair[0].mode,pair[1].mode);
  assert.notEqual(pair[0].projectId,pair[1].projectId);
 }
 assert.ok(calls.every(r=>r.maxTokens===4096&&r.thinking.type==='disabled'&&r.topP===1&&r.temperature===(r.system.startsWith('CHAPTER_WRITING_DRAFT')?.3:0)));
 await assert.rejects(runner.run(file,client),/EEXIST/);
 fs.writeFileSync(file,JSON.stringify({...plan,limits:{calls:10}}));
 assert.throws(()=>runner.readPlan(file),/变化/);assert.equal(calls.length,21);
});
