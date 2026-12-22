const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const script=path.join(__dirname,'scripts/evaluate-writing.cjs'),{hash}=require('./evaluation/writing-evaluation');
const run=args=>spawnSync(process.execPath,[script,...args],{encoding:'utf8',maxBuffer:2e6});
function cleanup(dir){const p=path.resolve(dir);if(path.dirname(p)===path.resolve(os.tmpdir())&&path.basename(p).startsWith('project-writing-runner-'))fs.rmSync(p,{recursive:true,force:true});}
function fixtureClient(directory,{failChapter=0}={}){
 fs.writeFileSync(path.join(directory,'text-model.js'),`exports.profile=()=>({provider:'deepseek',model:'offline',configured:true,signature:'fixed'});exports.parameters=()=>({temperature:.3,maxTokens:4096,timeoutMs:180000});
 exports.chatCompletion=async r=>{if(!r.jsonObject||r.jsonSchema||!r.requireComplete)throw Error('format');
  if(r.system.startsWith('CHAPTER_STATE_REGISTER')){r.onUsage({input:10,output:20});return JSON.stringify({world:[],characters:[],chapter:[]});}const b=JSON.parse(r.user);if(r.system.startsWith('CHAPTER_WRITING_DRAFT')){if(r.temperature!==.3||b.scene.maxTokens!==undefined)throw Error('allocation');if(b.task.chapter.number===${failChapter})throw Error('synthetic failure (request id: never-save-this)');}
  r.onUsage({input:10,output:20});
  if(r.system.startsWith('CHAPTER_CONTINUITY_READ'))return JSON.stringify({clock:{epochDate:null,deadlines:[]}});
  if(r.system.startsWith('CHAPTER_WRITING_PLAN'))return JSON.stringify({proposalId:b.catalog.proposals[0]?.id??null,barrierIds:[],responderId:b.catalog.proposals.length?b.material.narration.viewpointRef:null});
  return JSON.stringify({content:('离线合成第'+b.task.chapter.number+'章正文，仅验证项目入口与保存，不代表文学质量。').repeat(28),nextScene:null});};`);
}

test('primary CLI evaluates isolated projects through durable drafts, adoption and actual prior chapters',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'project-writing-runner-'));
 try{
  fixtureClient(dir);const output=path.join(dir,'result.json'),args=['--live','--runtime',dir,'--output',output],first=run(args);assert.equal(first.status,0,first.stderr);
  const report=JSON.parse(fs.readFileSync(output)),cases=require('./evaluation/project-writing-cases').cases;
  assert.equal(report.manifest.kind,'project-writing-evaluation');assert.equal(report.manifest.version,2);assert.deepEqual(report.manifest.methods,['project']);assert.equal(report.manifest.effectiveStrategy,'project-scenes');assert.equal(report.manifest.entry,'application/chapter-service');assert.equal(report.manifest.corpusHash,hash(cases));assert.equal(report.qualityStatus,'manual-pending');assert.equal(report.cells.length,4);assert.equal(report.cost.calls,8);assert.equal(report.cost.unknown,0);assert.equal(report.projects.length,2);
  assert.deepEqual(report.verification,{software:{status:'not-run',reason:'本报告不执行npm test；软件检查须绑定相同源码另行记录。'},protocol:{status:'completed'},continuity:{status:'manual-pending'},literature:{status:'manual-pending'}});
  for(const row of report.cells){assert.equal(row.status,'completed');assert.equal(row.acceptedForContinuity,true);assert.equal(row.semanticStatus,'ungraded');assert.ok(row.candidateId);assert.ok(row.assetId);assert.equal(row.revision,1);assert.equal(row.sourceChapters.length,row.chapterNumber-1);assert.equal(row.bodyHash,hash(row.content));assert.equal(row.requests.length,2);}
  for(const project of report.projects){const state=JSON.parse(fs.readFileSync(project.stateFile));const chapters=state.assets.filter(a=>a.type==='chapter');assert.equal(chapters.length,cases.find(c=>c.id===project.caseId).chapters.length);for(const a of chapters){const row=report.cells.find(r=>r.assetId===a.id);assert.equal(a.data.content,row.content);assert.equal(a.data.schemaVersion,3);}}
  const third=report.cells.find(c=>c.caseId==='school-radio'&&c.chapterNumber===3),reader=JSON.parse(third.requests[0].user);assert.equal(reader.sourceArchive.catalog.length,2);
  const firstPerson=report.cells.find(c=>c.caseId==='watchshop-first-person');assert.equal(JSON.parse(firstPerson.requests[0].user).material.narration.mode,'first-person');
  assert.ok(fs.existsSync(path.join(report.manifest.sourceDirectory,'application/chapter-context.js')));assert.ok(!fs.existsSync(path.join(report.manifest.sourceDirectory,'story-domain/model/manuscript-context.js')));assert.ok(!fs.existsSync(path.join(dir,'data')));assert.ok(!fs.existsSync(path.join(report.manifest.sourceDirectory,'.runtime-config.json')));
  const before=fs.readFileSync(output,'utf8');assert.notEqual(run(args).status,0);assert.equal(fs.readFileSync(output,'utf8'),before);
  assert.notEqual(run([]).status,0);assert.notEqual(run(['--model','something']).status,0);
  const notes=path.join(dir,'notes.json');fs.writeFileSync(notes,'{}');const assessed=run(['--assess',output,'--annotations',notes]);assert.equal(assessed.status,0,assessed.stderr);const grades=JSON.parse(fs.readFileSync(output+'.assessment.json'));assert.ok(grades.results.every(r=>!r.passed&&r.manualPending));
  const historical=structuredClone(report);historical.manifest.version=1;historical.manifest.methods=['direct','light-plan'];historical.cells.forEach(row=>row.method='direct');const oldFile=path.join(dir,'old.json');fs.writeFileSync(oldFile,JSON.stringify(historical));assert.equal(run(['--assess',oldFile,'--annotations',notes]).status,0,'historical reports stay assessable');
  historical.manifest.version=2;fs.writeFileSync(path.join(dir,'invalid.json'),JSON.stringify(historical));assert.notEqual(run(['--assess',path.join(dir,'invalid.json'),'--annotations',notes]).status,0,'new reports cannot reintroduce the false comparison');
 }finally{cleanup(dir);}
});

test('a failed second chapter retains the adopted first chapter and stops without wrapping JSON, adoption or rerolls',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'project-writing-runner-'));
 try{
  fixtureClient(dir,{failChapter:2});const output=path.join(dir,'failed.json'),result=run(['--live','--runtime',dir,'--output',output]);assert.equal(result.status,0,result.stderr);
  const raw=fs.readFileSync(output,'utf8'),report=JSON.parse(raw);assert.equal(report.cells.length,2);assert.equal(report.cost.calls,3);assert.equal(report.cost.unknown,1);assert.equal(report.cells[0].acceptedForContinuity,true);assert.equal(report.cells[1].status,'failed');assert.equal(report.cells[1].content,undefined);assert.equal(report.cells[1].acceptedForContinuity,undefined);assert.ok(!raw.includes('never-save-this'));
  const state=JSON.parse(fs.readFileSync(report.projects[0].stateFile));assert.equal(state.assets.filter(a=>a.type==='chapter').length,1);assert.equal(state.drafts.chapter.length,0);assert.equal(report.stoppedReason,'synthetic failure');
 }finally{cleanup(dir);}
});
