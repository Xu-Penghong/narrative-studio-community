const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const novel=require('./application/novel'),repo=require('./project-repository'),store=require('./wizard-store'),evaluation=require('./evaluation/project-writing'),cases=require('./evaluation/project-writing-cases').cases,{structureSchema}=require('./novel-structure');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'outline-continuation-'));repo.setDirectory(root);
const plans=d=>d.arcs.flatMap(a=>a.units.flatMap(u=>u.chapters));
function material(){const state={project:{id:'outline-fixture',idea:'合成值班室交接，已经错开值班日期，未定的后果继续发展。'},novelSettings:{totalChapters:3,wordsPerChapter:800},assets:[{id:'person',type:'character',revision:1,fields:{name:'孟宁'},data:{name:'孟宁'}},{id:'outline',type:'outline',revision:4,fields:{title:'交接'},data:{schemaVersion:1,title:'交接',summary:'原计划同日值班冲突。',arcs:[{id:'arc',title:'卷',units:[{id:'unit',title:'单元',chapters:[1,2,3].map(number=>({number,title:'第'+number+'章',goal:'原任务'+number,plotPoints:['原方向'+number],characterIds:['person'],wordTarget:800}))}]}]}},{id:'first',type:'chapter',revision:2,fields:{content:'完整合成前文：双方已经将值班排为五月二号与五月四号，旧计划的同日冲突没有实际发生。末尾保留。'},data:{chapterNumber:1,content:'完整合成前文：双方已经将值班排为五月二号与五月四号，旧计划的同日冲突没有实际发生。末尾保留。'}}]};return state;}
const nativeFuture=()=>({summary:'值班日期已经错开，后续面对人手交接而非重新制造同日冲突。',chapters:[2,3].map(number=>({number,title:'调整'+number,goal:'呈现本章人手交接带来的局面变化'+number,characterIds:['person'],plotPoints:['已定日期保持，具体取舍由实际行动形成。']}))});
async function prepared(state=material(),targetId='outline'){return novel.worker({action:'prepare',step:'outline',state,chapterNumber:2,targetId,note:'根据已采用正文协调未写章节方向。'});}
function parseFuture(p,data=nativeFuture()){const scope={...p.context.outlineContinuation,originalOutline:material().assets.find(a=>a.id==='outline').data};return novel.worker({action:'parse',step:'outline',raw:JSON.stringify({candidates:[{label:'后续方向',data}]}),settings:p.settings,characterIds:['person'],outlineContinuation:scope});}

test('explicit future outline remake receives full accepted prose and requests only unwritten tasks',async()=>{
 const state=material(),before=structuredClone(state),p=await prepared(state),scope=p.context.outlineContinuation;assert.equal(scope.throughChapter,1);assert.deepEqual(scope.acceptedChapters,[{assetId:'first',revision:2,number:1}]);assert.equal(p.context.confirmedChapters[0].content,state.assets.at(-1).fields.content);assert.match(p.prompt.user,/已发生的完整正文，优先于旧大纲/);assert.equal(p.context.revisionTarget,undefined);
 const shape=structureSchema('outline',p).schema.properties.candidates.items.properties.data;assert.deepEqual(shape.required,['summary','chapters']);assert.deepEqual(shape.properties.chapters.items.properties.number.enum,[2,3]);assert.equal(shape.properties.chapters.minItems,2);assert.equal(shape.properties.chapters.items.properties.wordTarget,undefined);assert.deepEqual(state,before);
 for(const changed of [undefined,'stale-outline','stale-chapter']){const copy=material();if(changed==='stale-outline')copy.assets[1].stale=true;if(changed==='stale-chapter')copy.assets[2].stale=true;const q=await prepared(copy,changed===undefined?null:'outline');assert.equal(q.context.outlineContinuation,undefined);assert.ok(structureSchema('outline',q).schema.properties.candidates.items.properties.data.properties.arcs);}
});

test('old outline is reference material while author constraints and accepted prose retain their roles',async()=>{
 const state=material();state.project.idea='作者明确要求：主角最后保留原岗位，过程由创作发展。';state.assets.unshift({id:'world',type:'world',revision:3,fields:{era:'合成当代'},data:{era:'合成当代',rules:[{id:'w1',rule:'交通每日一班'}]}});
 const before=structuredClone(state),old=state.assets.find(a=>a.type==='outline'),p=await prepared(state);
 assert.deepEqual(p.context.confirmedAssets.map(a=>a.type),['world','character']);
 assert.deepEqual(p.context.confirmedAssets.map(a=>a.data),state.assets.filter(a=>['world','character'].includes(a.type)).map(a=>a.data));
 assert.equal(p.context.project.idea,state.project.idea);assert.equal(p.context.creatorNote,'根据已采用正文协调未写章节方向。');assert.equal(p.context.confirmedChapters[0].content,state.assets.at(-1).fields.content);
 assert.equal(p.context.proposedOutlines.length,1);const reference=p.context.proposedOutlines[0];assert.equal(reference.assetId,old.id);assert.equal(reference.revision,old.revision);assert.deepEqual(reference.fields,old.fields);assert.deepEqual(reference.data,old.data);assert.match(reference.scope,/旧计划参考/);assert.match(reference.scope,/不是已发生事实/);
 assert.equal(p.context.revisionTarget,undefined);assert.equal(p.prompt.user.split(old.data.summary).length-1,1,'old future claims have one reference slot, not a second canonical/revision copy');assert.match(p.prompt.user,/按职责组织的创作资料/);assert.deepEqual(state,before);
});

test('full or unscoped outline rebuilding keeps old plans referenced without duplicating a canonical revision body',async()=>{
 for(const mode of ['new-outline','full-target']){const state=material();state.assets.find(a=>a.type==='outline').stale=true;const old=state.assets.find(a=>a.type==='outline'),p=await prepared(state,mode==='full-target'?old.id:null);
  assert.equal(p.context.outlineContinuation,undefined);assert.equal(p.context.confirmedAssets.some(a=>a.type==='outline'),false);assert.equal(p.context.proposedOutlines[0].stale,true);assert.deepEqual(p.context.proposedOutlines[0].data,old.data);assert.equal(p.context.confirmedChapters[0].content,state.assets.at(-1).fields.content);
  assert.equal(p.prompt.user.split(old.data.summary).length-1,1);if(mode==='full-target')assert.deepEqual(p.context.revisionTarget,{assetId:old.id,revision:old.revision,reference:'proposedOutlines'});else assert.equal(p.context.revisionTarget,undefined);
  assert.ok(structureSchema('outline',p).schema.properties.candidates.items.properties.data.properties.arcs,'ordinary full-outline output contract stays unchanged');
 }
});

test('native future nodes compile into the old hierarchy without regenerating any accepted plan',async()=>{
 const p=await prepared(),native=nativeFuture(),before=structuredClone(native),result=await parseFuture(p,native),candidate=result.candidates[0],old=material().assets[1].data;
 assert.equal(candidate.data.title,old.title);assert.deepEqual(candidate.data.arcs[0].id,old.arcs[0].id);assert.deepEqual(plans(candidate.data)[0],plans(old)[0]);for(const [i,c]of plans(candidate.data).slice(1).entries())assert.deepEqual(c,{...native.chapters[i],wordTarget:800});assert.equal(candidate.data.summary,native.summary);assert.equal(candidate.outlineContinuation.assetId,'outline');assert.deepEqual(native,before);
 const bad=[{...native,chapters:[{...native.chapters[0],number:1},native.chapters[1]]},{...native,chapters:[native.chapters[0]]},{...native,chapters:[native.chapters[1],native.chapters[0]]},{...native,chapters:[native.chapters[0],native.chapters[0]]},{...native,title:'不能改书名'},old];for(const value of bad)await assert.rejects(parseFuture(p,value),/未写|已采用|summary|chapters/);
});

test('adopting a future-only outline preserves accepted chapters, versions and isolation while ordinary upstream edits still invalidate',async()=>{
 const id=evaluation.createFixture(cases[0]),other=evaluation.createFixture(cases[1]),otherBefore=repo.withProject(other,()=>repo.readState()),complete={story:async p=>JSON.stringify(p.template?.id==='state-register'?{world:[],characters:[],chapter:[]}:{clock:{epochDate:null,deadlines:[]}}),draft:async()=>JSON.stringify({content:'合成前文，检查磁带并约定采访，缺音保留。'.repeat(45),nextScene:null})};
 await evaluation.runChapter(id,complete,{acceptForContinuity:true});
 await repo.withProject(id,async()=>{
  const state=repo.readState();state.assets.push({id:'screen',type:'screenplay',fields:{content:'合成下游'},revision:1});repo.writeState(state);const before=repo.readState(),outline=before.assets.find(a=>a.type==='outline'),first=before.assets.find(a=>a.type==='chapter'),calls=[];
  const generate=async p=>{calls.push(p);const data={summary:'基于已采用缺音和采访约定，后续推进归还与播出。',chapters:plans(outline.data).slice(1).map(c=>{const next={...c,goal:'更新后的局面变化'+c.number};delete next.wordTarget;return next;})};assert.deepEqual(p.schema.schema.properties.candidates.items.properties.data.required,['summary','chapters']);return JSON.stringify({candidates:[{label:'未写章节调整',data}]});};
  const candidate=(await novel.generate({step:'outline',assetId:outline.id,note:'依据完整前文协调后续任务，保留已发生事实。'},generate)).drafts[0];assert.equal(calls.length,1);assert.deepEqual(repo.readState().assets,before.assets);assert.equal(candidate.outlineContinuation.throughChapter,1);
  const damaged=structuredClone(candidate.data);plans(damaged)[0].goal='试图改写已采用章计划';await assert.rejects(novel.editDraft({step:'outline',id:candidate.id,data:damaged}),/不可修改已采用/);assert.equal(repo.readState().drafts.outline[0].id,candidate.id);
  const updated=store.acceptDraft('outline',candidate);assert.equal(updated.id,outline.id);assert.equal(updated.revision,outline.revision+1);assert.deepEqual(updated.versions.at(-2).data,outline.data);assert.deepEqual(repo.readState().assets.find(a=>a.id===first.id),first);assert.equal(repo.readState().assets.find(a=>a.id==='screen').stale,true);
  const world=repo.readState().assets.find(a=>a.type==='world');store.upsertAsset('world',{...world.fields,era:'新的合成时代'},'合成上游修改',world.id);assert.equal(repo.readState().assets.find(a=>a.id===first.id).stale,true);assert.equal(repo.readState().assets.find(a=>a.id===outline.id).stale,true);
 });assert.deepEqual(repo.withProject(other,()=>repo.readState()),otherBefore);
});
