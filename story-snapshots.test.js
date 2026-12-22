// Synthetic state only. Executed in the npm source-copy sandbox.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const memory=require('./story-domain/model/story-snapshots'),repo=require('./project-repository'),service=require('./application/chapter-service'),novel=require('./application/novel');
const evaluation=require('./evaluation/project-writing'),example=require('./evaluation/project-writing-cases').cases[0];
const {digest}=require('./story-domain/kernel/state');
repo.setDirectory(fs.mkdtempSync(path.join(os.tmpdir(),'snapshot-contract-')));
const plans=data=>data.arcs.flatMap(a=>a.units.flatMap(u=>u.chapters));
function fixture(){const c=structuredClone(example);c.settings.storyDirection=true;const o=c.assets.find(a=>a.type==='outline');o.data.schemaVersion=1;o.data.summary='合成故事方向';o.fields.summary=o.data.summary;o.fields.chapters=JSON.stringify(o.data.arcs);return evaluation.createFixture(c);}
const row=(key,kind,value,quote,subjectIds=[],status='established')=>({key,kind,subjectIds,status,value,quote});
function stateRow(content,key='seed-31',value='本季三十一号袋仍在甲手中。'){return {...memory.empty(),world:[row(key,'object',value,content)]};}
function model(fn){let pending=[];const result=async p=>{
 const body=JSON.parse(p.user);
 if(p.template?.id==='state-register'){
  const selected=Object.fromEntries(Object.keys(memory.empty()).map(g=>[g,pending.flatMap(v=>v[g]).map(({quote,...r})=>({...r,paragraph:body.chapter.paragraphs.find(p=>p.text.includes(quote))?.number??999}))]));pending=[];return JSON.stringify(selected);
 }
 const value=await fn(p,body);if(value.stateChanges){pending.push(value.stateChanges);delete value.stateChanges;}return JSON.stringify(value);
};result.draft=result;result.story=result;result.review=()=>{throw Error('No reviewer');};return result;}
function patch(state){const a=state.assets.filter(a=>a.type==='chapter').at(-1);return {progress:[{sourceId:'chapter:'+a.id,paragraph:1,change:'按实际行动继续。'}],adjustment:'当前后续计划可以保留。',closure:{question:'原袋去哪了？',choice:'主角决定是否交出原袋并承担后果。',leaveOpen:[]},outline:{summary:null,chapters:[]},possibleOutcomes:null};}

test('snapshot delta preserves event identity, original deadline and per-person knowledge',()=>{
 const first='甲答应周五交件。',last='双方把交件改到周六。';
 const a={...memory.empty(),world:[row('delivery','deadline','周五',first,['a'],'open')],characters:[row('a-knows','knowledge','甲听说旧件丢失。',first,['a'],'reported')]};
 const b={...memory.empty(),world:[row('delivery','deadline','周六',last,['a'],'open')]};
 const delta=memory.compile(memory.empty(),[{content:first,stateChanges:a},{content:last,stateChanges:b}],['a','b']);
 const snap=memory.merge(memory.empty(),delta,{assetId:'one',revision:1,number:1});
 assert.equal(snap.world.length,1);assert.equal(snap.world[0].origin.quote,first);assert.equal(snap.world[0].source.quote,last);
 assert.deepEqual(snap.characters[0].subjectIds,['a']);assert.equal(snap.characters[0].status,'reported');
 assert.throws(()=>memory.merge(snap,{...memory.empty(),world:[row('delivery','deadline','等半小时',last,['b'],'open')]},{}),/同一身份/);
 assert.throws(()=>memory.changes({...memory.empty(),characters:[row('shared','knowledge','大家知道',first,['a','b'])]},first,['a','b']),/只属于一个/);
 assert.throws(()=>memory.changes(a,'完全不同的正文',['a','b']),/本轮实际正文/);
 assert.throws(()=>memory.changes(a,first,['other-project']),/本项目/);
 const unchanged=memory.merge(snap,memory.empty(),{});assert.deepEqual(unchanged,snap,'omission never resolves or deletes a pending obligation');
});

test('adoption commits all three snapshots atomically; reload, revision, isolation and sparse plans retain identities',async()=>{
 const id=fixture(),other=fixture();
 await repo.withProject(id,async()=>{
  let count=0;const seen=[];
  const complete=model((p,b)=>{
   seen.push(b);
   if(p.template?.id==='story-director')return patch(repo.readState());
   count++;const content=count===1?'周三，甲把本季三十一号袋锁进柜中。甲答应周五交件。':'周四，甲取出同一只袋，交给乙。双方把交件改到周六。';
   const person=repo.readState().assets.find(a=>a.type==='character').id;
   return {content,nextScene:null,stateChanges:{world:[row('seed-31','object',count===1?'本季三十一号袋在柜中。':'本季三十一号袋由乙保管。',content),row('delivery','deadline',count===1?'周五':'周六',content,[person],'open')],characters:count===1?[row('heard','knowledge','听说旧袋丢失，未核实。',content,[person],'reported')]:[],chapter:count===1?[row('missing','thread','旧袋失踪仍未解释。',content,[],'open')]:[]}};
  });
  const initial=structuredClone(repo.readState()),d1=(await service.run({step:'chapter',maxCalls:2},complete,'snapshots')).drafts[0];
  assert.equal(repo.readState().assets.filter(a=>a.type==='chapter').length,0);
  assert.equal(d1.data.continuity.snapshotCommit,undefined);
  const a1=service.accept(d1),first=structuredClone(a1.data.continuity.snapshotCommit);
  assert.equal(first.snapshots.world.length,2);assert.equal(first.snapshots.characters.length,1);assert.equal(first.snapshots.chapter.length,1);
  assert.equal(service.view().writingSnapshots.projectId,id);
  const before=structuredClone(repo.readState().assets.find(a=>a.type==='outline'));
  const d2=(await service.run({step:'chapter',maxCalls:3},complete,'snapshots')).drafts[0];
  assert.equal(d2.storyDirection.schemaVersion,6);
  const a2=service.accept(d2),state=repo.readState(),record=a2.data.continuity.snapshotCommit;
  assert.deepEqual(state.assets.find(a=>a.type==='outline'),before,'a no-op patch does not create an outline revision');
  assert.equal(record.snapshots.world.length,2);assert.equal(record.snapshots.world.find(r=>r.key==='delivery').origin.assetId,a1.id);
  assert.equal(record.snapshots.world.find(r=>r.key==='delivery').value,'周六');
  assert.equal(record.snapshots.chapter[0].status,'open');assert.deepEqual(memory.load(state,state.assets.filter(a=>a.type==='chapter')).covered,[1,2]);
  assert.deepEqual(state.assets.find(a=>a.id===a1.id).data.continuity.snapshotCommit,first);
  assert.deepEqual(initial.assets.filter(a=>a.type!=='outline'),state.assets.filter(a=>a.type!=='chapter'&&a.type!=='outline'));
  const writer=seen.at(-1);assert.equal(writer.material.authorContext.snapshotContext.snapshots.world.length,2);
  assert.equal(writer.material.canon.facts[0].kind,'claim');assert.equal(writer.material.canon.facts[0].initiallyKnownBy.length,1);
  assert.ok(writer.sourceArchive.catalog.length);assert.ok(writer.continuity.startingEvidence.passages.some(p=>p.sourceId==='chapter:'+a1.id));
  const foreign={...state,project:{...state.project,id:other}};assert.throws(()=>memory.load(foreign,state.assets.filter(a=>a.type==='chapter')),/项目/);
  const modified=structuredClone(state);modified.assets.find(a=>a.id===a1.id).data.content+='修改。';assert.throws(()=>memory.load(modified,modified.assets.filter(a=>a.type==='chapter')),/版本|正文/);
  const rewritten='首章修订：本季三十一号袋交给乙。'+'纯合成修订场景，验证采用与版本，不评价文学。'.repeat(40);
  const revised=(await service.run({step:'chapter',assetId:a1.id,chapterOperation:'rewrite',maxCalls:2,allowOverlength:true},model(()=>({content:rewritten,nextScene:null,stateChanges:stateRow('首章修订：本季三十一号袋交给乙。','seed-31','本季三十一号袋由乙保管。')})),'snapshot-revision')).drafts[0];
  const replacement=service.accept(revised);assert.equal(replacement.id,a1.id);assert.equal(replacement.revision,a1.revision+1);
  assert.equal(replacement.data.continuity.snapshotCommit.snapshots.world[0].value,'本季三十一号袋由乙保管。');
  assert.ok(replacement.versions.some(v=>v.data?.continuity?.snapshotCommit?.hash===first.hash));
  assert.equal(repo.readState().assets.find(a=>a.id===a2.id).stale,true);
 });
 assert.equal(repo.withProject(other,()=>repo.readState()).assets.filter(a=>a.type==='chapter').length,0);
});

test('multiple scene checkpoints carry native delta once and resume without promoting a draft',async()=>{
 const id=fixture();await repo.withProject(id,async()=>{
  const s=repo.readState();s.novelSettings.wordsPerChapter=2400;repo.writeState(s);let calls=0;
  const complete=model((p,b)=>{
   calls++;const content=calls===1?'本季三十一号袋放在柜中。':'甲从柜中取出本季三十一号袋。';
   if(calls===2){assert.equal(b.material.authorContext.snapshotContext.snapshots.world.length,0);assert.equal(b.continuity.liveScene.content,'本季三十一号袋放在柜中。');}
   return {content,nextScene:calls===1?'取出原袋':null,stateChanges:stateRow(content,'seed-31',content)};
  });
  const job=service.start({step:'chapter',maxCalls:2},complete,'resume-memory');
  const paused=await service.wait(job.id);assert.equal(paused.status,'paused');assert.equal(calls,1);
  service.resume(job.id,3,complete,'resume-memory');const done=await service.wait(job.id);assert.equal(done.status,'completed',done.error);assert.equal(calls,2);assert.equal(done.calls.length,3);
  const draft=repo.readState().drafts.chapter[0];assert.equal(repo.readState().assets.filter(a=>a.type==='chapter').length,0);
  const adopted=service.accept(draft),record=adopted.data.continuity.snapshotCommit;
  assert.equal(record.snapshots.world.length,1);assert.equal(record.snapshots.world[0].origin.quote,'本季三十一号袋放在柜中。');assert.equal(record.snapshots.world[0].source.quote,'甲从柜中取出本季三十一号袋。');
 });
});

test('100k-plus old prose is archived locally; writer/director inputs are bounded and old coverage is explicit',async()=>{
 const id=fixture();await repo.withProject(id,async()=>{
  const state=repo.readState(),outline=state.assets.find(a=>a.type==='outline'),template=plans(outline.data)[0];
  state.novelSettings.totalChapters=30;outline.data.arcs[0].units[0].chapters=Array.from({length:30},(_,i)=>({...structuredClone(template),number:i+1,title:'合成章'+(i+1)}));
  outline.fields.chapters=JSON.stringify(outline.data.arcs);
  for(let n=1;n<=14;n++){const content=('合成'+n+'的旧章全文，不是用户作品。'.repeat(100)+'\n\n').repeat(8);state.assets.push({id:'old-'+n,type:'chapter',revision:1,fields:{title:'旧章',content},data:{schemaVersion:3,chapterNumber:n,title:'旧章',content,continuity:{mode:'accepted-prose'}}});}
  assert.ok(state.assets.filter(a=>a.type==='chapter').reduce((n,a)=>n+a.data.content.length,0)>100000);
  const context=require('./application/chapter-context').build(state,15),p=require('./story-domain/model/chapter-draft').prepare(context.spec);
  const writing=require('./story-domain/model/chapter-draft').draftPrompt(p,null);
  assert.ok(writing.user.length+writing.sys.length+JSON.stringify(writing.schema).length<55000);
  const body=JSON.parse(writing.user);assert.equal(body.material.authorContext.snapshotContext.coverage.uncovered.length,14);
  assert.equal(body.material.authorContext.acceptedChapters,undefined);assert.doesNotMatch(writing.user,/合成1的旧章全文/);
  let seen;const bundle=await require('./application/story-director').plan(state,async prompt=>{seen=prompt;return JSON.stringify(patch(state));},{invoke:(f,p)=>f(p({callsRemaining:3})),invokeWorker:fn=>fn()});
  assert.ok(seen.user.length+seen.sys.length+JSON.stringify(seen.schema).length<65000);
  console.log('SNAPSHOT_CAPACITY',JSON.stringify({syntheticProseCharacters:state.assets.filter(a=>a.type==='chapter').reduce((n,a)=>n+a.data.content.length,0),writerCharacters:writing.user.length+writing.sys.length+JSON.stringify(writing.schema).length,directorCharacters:seen.user.length+seen.sys.length+JSON.stringify(seen.schema).length}));
  assert.equal(bundle.schemaVersion,6);assert.deepEqual(bundle.outline.data,outline.data);
  const source=require('./story-domain/model/story-director').sources(state),changed=patch(state);changed.outline.chapters=[{number:16,title:'只调整这章',goal:'保留阻力，改变尝试。',characterIds:template.characterIds,movement:{action:'询问原件去向。',landing:'人物必须决定是否交出。'}}];
  const result=require('./story-domain/model/story-director').parse(changed,source);assert.equal(result.outline.chapters.length,16);assert.equal(result.outline.chapters.find(c=>c.number===16).title,'只调整这章');assert.deepEqual(result.outline.chapters.find(c=>c.number===17).plotPoints,template.plotPoints);
  changed.outline.chapters[0].number=21;assert.throws(()=>require('./story-domain/model/story-director').parse(changed,source),/越界/,'a sparse patch cannot exceed the explicitly offered six-chapter window');
  changed.outline.chapters[0].number=14;assert.throws(()=>require('./story-domain/model/story-director').parse(changed,source),/越界/);
 });
});

test('invalid memory resumes only registration and retains the original prose and rejected raw response',async()=>{
 const id=fixture();await repo.withProject(id,async()=>{
  let writes=0,registrations=0;const content='甲把原袋放进柜子。',complete={draft:async()=>{writes++;return JSON.stringify({content,nextScene:null});},story:async()=>{registrations++;return JSON.stringify({...memory.empty(),world:[{key:'bag',kind:'object',subjectIds:[],status:'established',value:'原袋在柜中。',paragraph:registrations===1?999:1}]});}};
  const started=service.start({step:'chapter',maxCalls:3},complete,'invalid-memory'),failed=await service.wait(started.id);
  assert.equal(failed.status,'failed');assert.match(failed.error,/段落不存在/);assert.equal(writes,1);assert.equal(registrations,1);
  assert.equal(repo.readState().assets.filter(a=>a.type==='chapter').length,0);
  service.resume(started.id,2,complete,'invalid-memory');const capped=await service.wait(started.id);
  assert.equal(capped.status,'paused');assert.equal(capped.calls.length,2);assert.equal(writes,1);assert.equal(registrations,1);
  service.resume(started.id,3,complete,'invalid-memory');const done=await service.wait(started.id);assert.equal(done.status,'completed',done.error);assert.equal(writes,1);assert.equal(registrations,2);
  assert.equal(done.calls.length,3);assert.equal(done.restartFrom.stage,'chapter-state');assert.equal(repo.readState().drafts.chapter[0].data.content,content);
  const journal=JSON.parse(fs.readFileSync(path.join(repo.jobDirectory(),started.id+'.json')));
  assert.ok(journal.supersededCheckpoints[0].entries.some(e=>typeof e.value==='string'&&e.value.includes('999')));
 });
});
