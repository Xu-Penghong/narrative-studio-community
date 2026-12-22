const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const repo=require('./project-repository'),service=require('./application/chapter-service'),evaluation=require('./evaluation/project-writing'),cases=require('./evaluation/project-writing-cases').cases,{build}=require('./application/chapter-context'),D=require('./story-domain/model/chapter-draft');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'chapter-operation-'));repo.setDirectory(root);
const oldMark='只属于旧第三章的倒置结局XYZ。';
const prose=n=>('离线合成第'+n+'章。人物沿前文行动，没有质量通过声明。').repeat(30)+(n===3?oldMark:'');
function model(seen=[],replacement){const f=async p=>{seen.push(p);const b=JSON.parse(p.user);if(p.template?.id==='state-register')return JSON.stringify({world:[],characters:[],chapter:[]});if(p.sys.startsWith('CHAPTER_CONTINUITY_READ'))return JSON.stringify({clock:{epochDate:null,deadlines:[]}});if(p.sys.startsWith('CHAPTER_WRITING_PLAN'))return JSON.stringify({proposalId:b.catalog.proposals[0]?.id??null,barrierIds:[],responderId:b.catalog.proposals.length?b.material.narration.viewpointRef:null});return JSON.stringify({content:replacement||prose(b.task.chapter.number),...((p.schema.anyOf?.[0]||p.schema).properties.nextScene?{nextScene:null}:{})});};return {settings:{maxTokens:4096},story:f,draft:f};}
async function book(){const id=evaluation.createFixture(cases[0]);await repo.withProject(id,async()=>{for(let i=0;i<3;i++){const r=await service.run({step:'chapter',planning:true,maxCalls:3},model(),'fixture');service.accept(r.drafts[0]);}});return id;}
function sourceReading(user){const body=JSON.parse(user);let index=0,prefix;for(const doc of body.documents)for(const row of doc.passages){const match=/^u([a-f0-9]{8})-([1-9]\d*)$/.exec(row.unitId);assert.ok(match,'project reader uses a request-bound alias');prefix??=match[1];assert.equal(match[1],prefix);assert.equal(Number(match[2]),++index);row.unitId='unit-'+index;}return body;}
test('revision and full rewrite share prior source versions and budget but only revision sends the target body',async()=>{
 const id=await book(),other=await book(),otherBefore=repo.withProject(other,()=>repo.readState());
 await repo.withProject(id,async()=>{
  const original=repo.readState(),target=original.assets.find(a=>a.type==='chapter'&&a.data.chapterNumber===3),notes='完成作者要求的当下选择，保持前文事实。',seen={};
  for(const mode of ['revise','rewrite']){
   const requests=[];const r=await service.run({step:'chapter',assetId:target.id,chapterOperation:mode,note:notes,planning:true,maxCalls:3},model(requests,'新的未采用候选。'.repeat(90)),'same-profile');seen[mode]={r,requests};
   assert.equal(r.job.calls.length,2);assert.equal(r.job.operation,mode==='revise'?'局部修订':'整章重写');assert.equal(r.drafts[0].generation.operation,mode);assert.equal(r.drafts[0].targetId,target.id);assert.deepEqual(r.drafts[0].data.continuity.sourceChapters,build(original,3).sourceChapters);assert.deepEqual(repo.readState().assets,original.assets);
   const writer=JSON.parse(requests.find(p=>p.sys.startsWith('CHAPTER_WRITING_DRAFT')).user);assert.equal(writer.operation,mode);assert.equal(writer.task.chapter.position,'final');assert.equal(writer.task.chapterRequest,notes);
   if(mode==='revise'){assert.equal(writer.sourceDraft,target.data.content);}else{assert.equal(writer.sourceDraft,undefined);assert.ok(requests.every(p=>!p.user.includes(oldMark)));}
  }
  assert.deepEqual(JSON.parse(seen.revise.requests[0].user).continuity,JSON.parse(seen.rewrite.requests[0].user).continuity,'both operations use the same adopted evidence');assert.deepEqual(repo.withProject(other,()=>repo.readState()),otherBefore);
 });
});
test('rewrite adoption preserves target ID and old version, invalidates later chapters and never uses them as input',async()=>{
 const id=await book();await repo.withProject(id,async()=>{const before=repo.readState(),target=before.assets.find(a=>a.type==='chapter'&&a.data.chapterNumber===2),later=before.assets.find(a=>a.type==='chapter'&&a.data.chapterNumber===3),seen=[];
  const r=await service.run({step:'chapter',assetId:target.id,chapterOperation:'rewrite',planning:true,maxCalls:3},model(seen,'整章重写的合成正文。'.repeat(75)),'rewrite-adoption');assert.ok(seen.every(p=>!p.user.includes(oldMark)));
  const adopted=service.accept(r.drafts[0]);assert.equal(adopted.id,target.id);assert.equal(adopted.revision,target.revision+1);assert.ok(adopted.versions.some(v=>v.data?.content===target.data.content));assert.equal(repo.readState().assets.find(a=>a.id===later.id).stale,true);
 });
});

test('local revision stores one whole native body without judging story completion and retains the existing asset lifecycle',async()=>{
 const id=await book();await repo.withProject(id,async()=>{const before=repo.readState(),target=before.assets.find(a=>a.type==='chapter'&&a.data.chapterNumber===2),first=before.assets.find(a=>a.type==='chapter'&&a.data.chapterNumber===1),later=before.assets.find(a=>a.type==='chapter'&&a.data.chapterNumber===3),seen=[],replacement=target.data.content.replace('沿前文行动','仅修订当前措辞');
  const result=await service.run({step:'chapter',assetId:target.id,chapterOperation:'revise',note:'仅修订开篇措辞，保留未改内容和原文仍开放的事情，不续写结局。',maxCalls:3},model(seen,replacement),'whole-revision');
  assert.equal(result.job.calls.length,2);assert.equal(seen.filter(p=>p.sys.startsWith('CHAPTER_WRITING_DRAFT')).length,1);assert.deepEqual((seen.find(p=>p.sys.startsWith('CHAPTER_WRITING_DRAFT')).schema.anyOf?.[0]||seen.find(p=>p.sys.startsWith('CHAPTER_WRITING_DRAFT')).schema).required,['content']);
  const candidate=result.drafts[0];assert.equal(candidate.data.content,replacement);assert.equal(candidate.generation.nativeChapterComplete,null);assert.equal(candidate.generation.completionContract,'whole-body-revision');assert.equal(Object.hasOwn(candidate.generation,'nativeNextScene'),false);assert.deepEqual(repo.readState().assets,before.assets);
  const adopted=service.accept(candidate);assert.equal(adopted.id,target.id);assert.equal(adopted.revision,target.revision+1);assert.equal(adopted.data.content,replacement);assert.ok(adopted.versions.some(v=>v.data?.content===target.data.content));assert.deepEqual(repo.readState().assets.find(a=>a.id===first.id),first);assert.equal(repo.readState().assets.find(a=>a.id===later.id).stale,true);
 });
});
test('invalid or foreign chapter operations spend no calls and create no job, and rewrite cannot carry revision content',async()=>{
 const id=await book();repo.withProject(id,()=>{const before=repo.readState(),target=before.assets.find(a=>a.type==='chapter'),count=service.view().chapters.length,jobs=require('./application/jobs').list();
  for(const b of [{chapterOperation:'unknown',assetId:target.id},{chapterOperation:'rewrite'},{chapterOperation:'rewrite',assetId:'foreign'},{chapterOperation:'rewrite',assetId:target.id,repairDraftId:'anything'}])assert.throws(()=>service.start({step:'chapter',...b},model(),'bad'));
  assert.deepEqual(require('./application/jobs').list(),jobs);assert.deepEqual(repo.readState(),before);assert.equal(service.view().chapters.length,count);
  const bad=build(before,1,{target,chapterOperation:'rewrite'}).spec;bad.revision={content:'不该进入重写的旧正文',instructions:'修订'};assert.throws(()=>D.prepare(bad),/操作与旧稿/);
 });
});
test.after(()=>{if(path.dirname(path.resolve(root))===path.resolve(os.tmpdir())&&path.basename(root).startsWith('chapter-operation-'))fs.rmSync(root,{recursive:true,force:true});});
