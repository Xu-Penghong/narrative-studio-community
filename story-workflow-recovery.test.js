const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {fork}=require('node:child_process'),{once}=require('node:events');
const repo=require('./project-repository'),{digest}=require('./story-state');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'event-workflow-recovery-')),fixture=path.join(__dirname,'scripts','story-workflow-recovery-fixture.cjs');
function launch(args){const child=fork(fixture,args,{stdio:['ignore','ignore','pipe','ipc'],windowsHide:true});let stderr='';child.stderr.on('data',data=>{stderr+=data;});return {child,errors:()=>stderr};}
test('a hard process restart reuses the event plan and completed prose, without adopting or crossing project boundaries',{timeout:30000},async()=>{
 const first=launch(['start',root]);let checkpoint;
 try{
   checkpoint=await Promise.race([once(first.child,'message').then(([message])=>message),once(first.child,'exit').then(([code])=>{throw new Error('fixture exited '+code+' '+first.errors());})]);
   assert.equal(checkpoint.phase,'prose-checkpoint-saved');const exited=once(first.child,'exit');first.child.kill();await exited;
 }finally{if(first.child.exitCode===null&&!first.child.killed)first.child.kill();}
 repo.setDirectory(root);const pid=checkpoint.projectId;
 await repo.withProject(pid,async()=>{
   const jobs=require('./novel-jobs'),interrupted=jobs.get(checkpoint.jobId);assert.equal(interrupted.status,'interrupted');assert.equal(interrupted.modelCheckpoints,2);assert.equal(interrupted.workerCheckpoints,1);assert.equal(repo.readState().assets.length,0);assert.equal(repo.readState().drafts.chapter,undefined);
   const saved=JSON.parse(fs.readFileSync(path.join(repo.jobDirectory(),checkpoint.jobId+'.json')));assert.equal(digest(saved.entries.find(e=>e.stage==='story-prose').value),checkpoint.contentHash);
   const foreign=repo.createProject('另一个合成项目','其他故事').project.id;repo.withProject(foreign,()=>{assert.throws(()=>jobs.get(checkpoint.jobId),e=>e.status===404);assert.deepEqual(jobs.list(),[]);});
   const restarted=launch(['resume',root,pid,checkpoint.jobId]);const [code]=await once(restarted.child,'exit');assert.equal(code,0,restarted.errors());
   const done=JSON.parse(fs.readFileSync(path.join(root,'fixture-result.json')));assert.equal(done.status,'completed',done.error);assert.equal(done.calls.length,4);assert.equal(done.calls[2].status,'interrupted');assert.ok(done.reused>=3);assert.equal(done.usage.unknown,4);
   assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,'fixture-calls.json'))),{plan:1,prose:1,align:2});
   const current=repo.readState();assert.equal(current.assets.length,0);assert.equal(current.drafts.chapter.length,1);assert.equal(current.drafts.chapter[0].workflow.status,'ready');assert.equal(digest(current.drafts.chapter[0].data.content),checkpoint.contentHash);assert.equal(current.drafts.chapter[0].workflow.proposedState.revision,1);
   const approvedCount=current.assets.length;assert.throws(()=>jobs.resume(checkpoint.jobId,5,{}, {},'fixture-model'),/已结束/);assert.equal(repo.readState().assets.length,approvedCount);
 });
});
test('pausing an in-flight new prose request retries only that interrupted stage under the same project and budget',async()=>{
 const jobs=require('./novel-jobs'),{generateStoryChapter}=require('./story-workflow'),{base}=require('./story-state-cases'),novel=require('./novel-domain');
 repo.setDirectory(root);const pid=repo.createProject('正文进行时暂停','合成交接').project.id;
 await repo.withProject(pid,async()=>{
   let started,phase='pause',proseCalls=0,planCalls=0;const ready=new Promise(resolve=>started=resolve);
   const events=[{id:'handover',type:'transfer',objectId:'object-key',fromId:'person-a',toId:'person-b'}],content='安禾把铜钥匙交给陆青，陆青接过。'+'风雨敲着大厅的窗玻璃。'.repeat(10);
   const complete={plan:async()=>{planCalls++;return JSON.stringify({decision:'propose',reason:'交接钥匙',title:'风雨',events});},prose:async prompt=>{proseCalls++;if(phase==='pause'){started();await new Promise((resolve,reject)=>prompt.signal.addEventListener('abort',()=>reject(new Error('fixture interrupted')),{once:true}));}return content;},align:async()=>JSON.stringify({goalStatus:'satisfied',summary:'交接完成',events:[{id:'handover',status:'supported',evidence:'安禾把铜钥匙交给陆青，陆青接过。'}],unplannedChanges:[],notes:[]})};
   const runner={fingerprint:novel.fingerprint,generate:async()=>{const state=base();state.projectId=pid;const result=await generateStoryChapter({state,goal:'交接钥匙',minCharacters:50,batchId:'chapter-one'},complete);const current=repo.readState();current.drafts.chapter=[{id:'paused-prose-result',workflow:result,generation:jobs.metrics()}];repo.writeState(current);return {drafts:current.drafts.chapter};}};
   const job=jobs.start({step:'chapter',maxCalls:5},runner,{},'fixture-model');await ready;jobs.control(job.id,'pause');const paused=await jobs.wait(job.id);assert.equal(paused.status,'paused');assert.equal(paused.modelCheckpoints,1);assert.equal(paused.calls[1].status,'interrupted');assert.equal(repo.readState().drafts.chapter,undefined);
   const foreign=repo.createProject('外部项目','另一个故事').project.id;repo.withProject(foreign,()=>assert.throws(()=>jobs.resume(job.id,5,runner,{},'fixture-model'),e=>e.status===404));
   phase='resume';jobs.resume(job.id,5,runner,{},'fixture-model');const done=await jobs.wait(job.id);assert.equal(done.status,'completed',done.error);assert.equal(planCalls,1);assert.equal(proseCalls,2);assert.equal(done.calls.length,4);assert.equal(repo.readState().assets.length,0);assert.equal(repo.readState().drafts.chapter.length,1);
 });
});
test('hard restart reuses each saved scene response and preserves their composition byte for byte',{timeout:30000},async()=>{
 const directory=path.join(root,'scene-checkpoints'),first=launch(['start',directory,'','','scenes']);let saved;
 try{saved=await Promise.race([once(first.child,'message').then(([m])=>m),once(first.child,'exit').then(([code])=>{throw Error('scene fixture exited '+code+' '+first.errors());})]);const exited=once(first.child,'exit');first.child.kill();await exited;}finally{if(first.child.exitCode===null&&!first.child.killed)first.child.kill();}
 repo.setDirectory(directory);await repo.withProject(saved.projectId,async()=>{const jobs=require('./novel-jobs'),before=JSON.parse(fs.readFileSync(path.join(repo.jobDirectory(),saved.jobId+'.json')));const texts=before.entries.filter(e=>e.ok&&/^story-prose-scene-/.test(e.stage)).map(e=>e.value);assert.equal(texts.length,2);assert.equal(digest(texts.join('\n\n')),saved.contentHash);assert.equal(jobs.get(saved.jobId).status,'interrupted');
 const resumed=launch(['resume',directory,saved.projectId,saved.jobId,'scenes']);const [code]=await once(resumed.child,'exit');assert.equal(code,0,resumed.errors());const result=JSON.parse(fs.readFileSync(path.join(directory,'fixture-result.json')));assert.equal(result.status,'completed',result.error);assert.equal(result.calls.length,4);assert.ok(result.reused>=2);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory,'fixture-calls.json'))),{'prose-scene-1':1,'prose-scene-2':1,align:2});const draft=repo.readState().drafts.chapter[0];assert.equal(digest(draft.data.content),saved.contentHash);assert.deepEqual(draft.workflow.proseSegments.map(s=>s.content),texts);assert.equal(repo.readState().assets.length,0);});
});
test.after(()=>{if(path.dirname(root)===os.tmpdir()&&path.basename(root).startsWith('event-workflow-recovery-'))fs.rmSync(root,{recursive:true,force:true});});
