const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const script=path.join(__dirname,'scripts/probe-writing.cjs');
const run=(args)=>spawnSync(process.execPath,[script,...args],{encoding:'utf8'});
function cleanup(directory){const target=path.resolve(directory);if(path.dirname(target)===path.resolve(os.tmpdir())&&path.basename(target).startsWith('chapter-writing-runner-'))fs.rmSync(target,{recursive:true,force:true});}

test('writer-level probe pairs independent briefs with native writer responses and unchanged budget',()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'chapter-writing-runner-'));
 try{
  const content='  未改写的合成正文，新生活背景可在写作中出现。  \n'.repeat(30);
  fs.writeFileSync(path.join(directory,'text-model.js'),`exports.profile=()=>({provider:'fixture',model:'synthetic',configured:true,signature:'fixed'});exports.chatCompletion=async request=>{
   if(!request.jsonObject||request.jsonSchema||!request.requireComplete)throw Error('native JSON writer contract');
   request.onUsage({input:10,output:20});
   if(request.system.startsWith('CHAPTER_WRITING_PLAN')){if(request.maxTokens!==2048||request.temperature!==0)throw Error('plan budget');return JSON.stringify({taskIds:['request:1'],sourceIds:[]});}
   if(!request.system.startsWith('CHAPTER_WRITING_DRAFT')||request.maxTokens!==4096||request.temperature!==0.3)throw Error('writer budget');
   const data=JSON.parse(request.user);
   return JSON.stringify({content:String(data.scene.index)+${JSON.stringify(content)},chapterComplete:data.scene.index===2});
  };`);
  const output=path.join(directory,'report.json'),args=['--live','--runtime',directory,'--output',output],first=run(args);
  assert.equal(first.status,0,first.stderr);
  const report=JSON.parse(fs.readFileSync(output)),{BUDGET,hash,inputFor}=require('./evaluation/writing-evaluation'),cases=require('./evaluation/discovery-writing-cases').cases;
  assert.equal(report.manifest.kind,'chapter-writing-evaluation');assert.deepEqual(report.manifest.methods,['direct','light-plan']);assert.deepEqual(report.manifest.budget,BUDGET);
  assert.equal(report.cells.length,4);assert.equal(report.cost.calls,12);assert.equal(report.cost.unknown,0);assert.equal(report.manifest.corpusHash,hash(cases));
  assert.deepEqual(report.cells.map(row=>row.method),['direct','light-plan','light-plan','direct']);
  for(const row of report.cells){
   const requests=row.requests,raw=JSON.parse(requests.at(-1).raw);
   assert.equal(row.status,'completed');assert.equal(requests.length,row.method==='direct'?2:4);
   const expected='1'+content+'\n\n2'+content;assert.equal(row.content,expected);assert.equal(row.segments[1].content,raw.content);assert.deepEqual(row.draftIntroductions,[]);assert.deepEqual(row.openQuestions,[]);
   assert.equal(row.introductionStatus,'draft-only');assert.equal(row.applicationStatus,'experimental-prose-only');assert.equal(row.bodyHash,hash('1'+content+'\n\n2'+content));
   assert.equal(row.materialHash,hash(inputFor(cases.find(example=>example.id===row.caseId))));
   assert.ok(requests.every(request=>request.jsonObject));assert.equal(requests.at(-1).maxTokens,4096);
  }
  for(const example of cases){const pair=report.cells.filter(row=>row.caseId===example.id);assert.equal(pair[0].materialHash,pair[1].materialHash);}
  assert.ok(fs.existsSync(path.join(report.manifest.sourceDirectory,'application/chapter-writing.js')));assert.ok(!fs.existsSync(path.join(report.manifest.sourceDirectory,'evaluation/route-comparison.js')));
  assert.ok(!fs.existsSync(path.join(directory,'data')));assert.ok(!fs.existsSync(path.join(report.manifest.sourceDirectory,'.env')));
  const original=fs.readFileSync(output,'utf8');assert.notEqual(run(args).status,0);assert.equal(fs.readFileSync(output,'utf8'),original);
  assert.notEqual(run([]).status,0);
  for(const args of [['--study','discovery-writing'],['--model','other'],['--thinking','low']]){const rejected=run(args);assert.notEqual(rejected.status,0);assert.match(rejected.stderr,/未知选项/);}
 }finally{cleanup(directory);}
});

test('provider failure preserves the first measured response and stops without retries or invented completion',()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'chapter-writing-runner-'));
 try{
  fs.writeFileSync(path.join(directory,'text-model.js'),`exports.profile=()=>({provider:'fixture',model:'synthetic',configured:true,signature:'fixed'});exports.chatCompletion=async()=>{throw Error('synthetic offline (request id: hidden-trace)');};`);
  const output=path.join(directory,'failed.json'),result=run(['--live','--runtime',directory,'--output',output]);assert.equal(result.status,0,result.stderr);
  const raw=fs.readFileSync(output,'utf8'),report=JSON.parse(raw),row=report.cells[0];
  assert.equal(report.cells.length,1);assert.equal(report.cost.calls,1);assert.equal(report.cost.unknown,1);assert.equal(row.status,'failed');assert.equal(row.requests.length,1);
  assert.equal(row.accounting.outputCharged,4096);assert.equal(row.content,undefined);assert.equal(row.characters,0);assert.equal(row.error,'synthetic offline');assert.ok(!raw.includes('hidden-trace'));
 }finally{cleanup(directory);}
});

test('independent assessment uses current material and never treats a retained partial body as completion',()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'chapter-writing-runner-'));
 try{
  const {hash}=require('./evaluation/writing-evaluation'),cases=require('./evaluation/discovery-writing-cases').cases,example=cases[0],content='真实正文'.repeat(400),notes={bodyHash:hash(content),checkedCheckpoints:[1,2,3,4,5],omissions:[],contradictions:[],unsupportedFacts:[],literature:Object.fromEntries(['character','conflict','prose','pacing'].map(key=>[key,{score:3,quote:'真实正文',reason:'合成评测'}]))};
  const report={manifest:{kind:'chapter-writing-evaluation',corpusHash:hash(cases),methods:['direct','light-plan']},cells:[{id:example.id+'--direct',caseId:example.id,method:'direct',content},{id:example.id+'--light-plan',caseId:example.id,method:'light-plan',status:'failed',partialSegments:[{id:'chapter',content}]}]},reportFile=path.join(directory,'report.json'),notesFile=path.join(directory,'notes.json');
  fs.writeFileSync(reportFile,JSON.stringify(report));fs.writeFileSync(notesFile,JSON.stringify({[report.cells[0].id]:notes}));
  const result=run(['--assess',reportFile,'--annotations',notesFile]);assert.equal(result.status,0,result.stderr);
  const assessment=JSON.parse(fs.readFileSync(reportFile+'.assessment.json'));
  assert.equal(assessment.results[0].passed,true);assert.equal(assessment.results[1].generated,false);assert.equal(assessment.results[1].passed,false);
  report.manifest.corpusHash='other';fs.writeFileSync(reportFile,JSON.stringify(report));const mismatch=run(['--assess',reportFile,'--annotations',notesFile]);assert.notEqual(mismatch.status,0);assert.match(mismatch.stderr,/冻结语料不一致/);
 }finally{cleanup(directory);}
});
