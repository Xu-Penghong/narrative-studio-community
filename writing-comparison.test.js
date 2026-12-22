const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const baseline=require('./scripts/freeze-baseline.cjs'),comparison=require('./scripts/compare-writing.cjs');
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'writing-comparison-'));
 t.after(()=>{if(path.dirname(path.resolve(root))===path.resolve(os.tmpdir())&&path.basename(root).startsWith('writing-comparison-'))fs.rmSync(root,{recursive:true,force:true});});
 const first=path.join(root,'first'),second=path.join(root,'second');baseline.freeze(__dirname,first);
 // Different source identities for orchestration tests only. These are not
 // two quality strategies and do not serve as evidence for the live comparison.
 const staging=path.join(root,'staging');fs.mkdirSync(staging);for(const entry of baseline.identity(__dirname).files){const target=path.join(staging,entry.path);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(__dirname,entry.path),target);}
 fs.appendFileSync(path.join(staging,'workspace.html'),'\n<!-- synthetic comparison identity -->');baseline.freeze(staging,second);
 const file=path.join(root,'plan.json'),plan=comparison.prepare(first,second,file);return {root,first,second,file,plan};
}
function model({failChapter=0,failOnce=false}={}){
 let calls=0,failures=0;return {get calls(){return calls;},profile:()=>({configured:true,provider:'deepseek',model:'synthetic-only',signature:'synthetic'}),chatCompletion:async request=>{
  calls++;const b=JSON.parse(request.user);request.onUsage?.({input:10,output:20});
  if(request.system.startsWith('CHAPTER_STATE_REGISTER'))return JSON.stringify({world:[],characters:[],chapter:[]});
  if(request.system.startsWith('STORY_DIRECTION')){const chapter=b.acceptedChapters.at(-1);return JSON.stringify({progress:[{sourceId:chapter.sourceId,paragraph:chapter.paragraphs[0].number,change:'合成进展，仅检查编排。'}],adjustment:'保留现有方向。',closure:{question:'遗漏由谁造成？',choice:'是否说明责任？',leaveOpen:[]},outline:{summary:null,chapters:[]},possibleOutcomes:null});}
  if(b.task.chapter.number===failChapter&&(!failOnce||!failures)){failures++;throw Error('synthetic provider failure');}
  return JSON.stringify({content:'合成评测正文，只验证两份源码的隔离编排、预算与采用边界，不代表文学质量。'.repeat(25),nextScene:null});
 }};
}
test('new-material comparison is prepared without calls, binds two actual sources, and leaves each final draft unaccepted',async t=>{
 const {root,file,plan}=fixture(t),client=model();assert.equal(client.calls,0);assert.equal(plan.budget.maxCalls,36);assert.equal(plan.budget.maxOutputTokens,147456);assert.equal(plan.cases[0].origin,'authored-fixture');assert.equal(plan.cases[0].chapters.length,3);
 const result=await comparison.run(file,client,path.join(root,'results'));assert.equal(result.protocolStatus,'completed');assert.equal(result.qualityStatus,'manual-pending');assert.equal(result.cells.length,6);assert.equal(result.cost.calls,16);assert.equal(result.cost.unknown,0);
 assert.equal(result.cells.filter(c=>c.acceptedForContinuity).length,4);assert.ok(result.cells.filter(c=>c.chapterNumber===3).every(c=>!c.acceptedForContinuity));
 for(const review of result.review){const db=JSON.parse(fs.readFileSync(path.join(review.dataDirectory,'projects.json'))),state=db.projects[review.projectId];assert.equal(state.assets.filter(a=>a.type==='chapter').length,2);assert.equal(state.drafts.chapter.length,1);assert.equal(state.drafts.chapter[0].data.chapterNumber,3);}
 await assert.rejects(comparison.run(file,client,path.join(root,'results')),/不覆盖/);
});
test('source or plan changes stop before paid execution and protocol failures retain their original cost',async t=>{
 const {root,file,first,plan}=fixture(t),client=model({failChapter:2,failOnce:true});
 const edited=JSON.parse(fs.readFileSync(file));edited.budget.maxCalls=999;fs.writeFileSync(path.join(root,'edited.json'),JSON.stringify(edited));await assert.rejects(comparison.run(path.join(root,'edited.json'),client,path.join(root,'bad')),/计划/);assert.equal(client.calls,0);
 const result=await comparison.run(file,client,path.join(root,'failure'));assert.equal(result.protocolStatus,'failed');assert.equal(result.cells.length,5);assert.equal(result.cost.calls,12);assert.equal(result.cells[0].acceptedForContinuity,true);assert.equal(result.cells[1].status,'failed');assert.equal(result.review.length,2);assert.ok(result.cells.filter(c=>c.variant==='candidate').every(c=>c.status==='completed'),'the independent arm is not suppressed or rerolled by the other arm failure');
 fs.appendFileSync(path.join(first,'source','server.js'),'\n// synthetic change');await assert.rejects(comparison.run(file,model(),path.join(root,'changed')),/已经变化/);
 assert.equal(plan.variants[0].id,'baseline');
});
