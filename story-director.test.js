// Synthetic project contracts only. Run through the npm isolation wrapper.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),{once}=require('node:events'),{spawn}=require('node:child_process');
const repo=require('./project-repository'),service=require('./application/chapter-service'),novel=require('./application/novel'),jobs=require('./application/jobs'),store=require('./wizard-store'),evaluation=require('./evaluation/project-writing'),cases=require('./evaluation/project-writing-cases').cases;
const {digest}=require('./story-domain/kernel/state');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'story-director-contract-'));repo.setDirectory(root);
const plans=data=>data.arcs.flatMap(a=>a.units.flatMap(u=>u.chapters));
const prose=n=>('纯合成第'+n+'章：两人已将值班错开，原来的同日冲突没有发生。程禾留在广播室，罗叔保管原带，缺口仍在。').repeat(15)+(n===1?'\n\n周三傍晚，罗叔说原带有一截缺口，并答应在周五00:35前把原带交给程禾。\n\n程禾读到修理票上的“已换磁头”。\n\n罗叔告诉程禾，多年前送走的那盒旧带下落不明。':n===2?'\n\n次日傍晚，原带仍锁在柜里，交接时间照旧。':'');
function fixture(enabled){if(arguments.length===0)enabled=true;const value=structuredClone(cases[0]);value.title='合成统筹合同';value.idea='合成材料：日期已经错开，保留人物实际选择，不重演未发生的同日冲突。';value.assets.find(a=>a.type==='outline').data.summary='旧的整篇方向：同日值班冲突。';const [generated,authored]=value.assets.filter(a=>a.type==='character');generated.source='ai';generated.data.secret=generated.fields.secrets='生成档案声称旧带仍在箱底。';authored.data.secret='作者档案保留未公开的旧钥匙。';if(enabled!==undefined)value.settings.storyDirection=enabled;return evaluation.createFixture(value);}
function direction(state){
 const outline=state.assets.find(a=>a.type==='outline');
 const prior=state.assets.filter(a=>a.type==='chapter').sort((a,b)=>a.data.chapterNumber-b.data.chapterNumber);
 const firstRef={sourceId:'chapter:'+prior[0].id,paragraph:2},lastRef={sourceId:'chapter:'+prior.at(-1).id,paragraph:2};
 const priorDeadline=prior.at(-1).storyDirection?.continuity?.deadlines[0];
 const [listener,keeper]=state.assets.filter(a=>a.type==='character').map(a=>a.id);
 return {
  progress:prior.slice(-2).map(a=>({sourceId:'chapter:'+a.id,paragraph:1,change:'已经错开日期；具体后果尚未发生。'})),
  adjustment:'不重演旧的同日冲突，后续处理人手交接的实际后果。',
  closure:{
   question:'原带的缺口究竟源于谁的决定？',
   choice:'程禾当面选择公开缺口并失去播出机会，或保住机会而失去罗叔的信任。',
   leaveOpen:['值班室墙上的旧合照是谁留下的？']
  },
  continuity:{
   timeline:{...lastRef,time:prior.length===1?'周三傍晚':'次日傍晚'},
   deadlines:[priorDeadline?.id?{id:priorDeadline.id}:{...firstRef,commitment:'罗叔须把原带交给程禾',agreedAt:'周三傍晚',dueAt:'周五00:35'}],
   promises:[{...firstRef,promise:'罗叔答应交给程禾原带，正文尚未交代交接结果。'}]
  },
  pivotal:{objects:[
   {...lastRef,key:'tape-current',label:'在柜原带',kind:'physical',scope:'current',custody:keeper,placement:prior.length===1?null:'柜里',condition:'一截缺口'},
   {...firstRef,paragraph:4,key:'tape-old',label:'多年前送走的旧带',kind:'physical',scope:'historical',custody:null,placement:null,condition:null},
   {...firstRef,paragraph:3,key:'repair-ticket',label:'修理票',kind:'record',scope:'current',custody:null,placement:null,condition:null}
  ],knowledge:[
   {...firstRef,personId:listener,kind:'claim',via:'told',claim:'罗叔说原带有一截缺口。'},
   {...firstRef,paragraph:3,personId:listener,kind:'verified',via:'read',claim:'修理票上写着“已换磁头”。'},
   {...firstRef,paragraph:4,personId:listener,kind:'claim',via:'told',claim:'罗叔说多年前送走的那盒旧带下落不明。'}
  ]},
  possibleOutcomes:prior.length+1===state.novelSettings.totalChapters?{question:'这次交接会留下怎样的后果？',options:['程禾得到原带。','交接失败，罗叔暂时仍保管原带。']}:null,
  outline:{
   summary:'新的整篇方向：日期已经错开，人物面对人手交接并作出有代价的选择。',
   chapters:plans(outline.data).filter(c=>c.number>prior.length).map(c=>({
    number:c.number,title:'调整后的第'+c.number+'章',goal:'更新的人手交接任务'+c.number,characterIds:c.characterIds,
    movement:{action:'程禾按已经错开的日期当面提出交接。',landing:'罗叔的回应改变程禾能够保住的播出机会。'}
   }))
  }
 };
}
function response(prompt,state){if(prompt.template?.id==='state-register'||prompt.system?.startsWith('CHAPTER_STATE_REGISTER'))return JSON.stringify({world:[],characters:[],chapter:[]});
 if(prompt.template?.id==='story-director')return JSON.stringify(direction(state));
 const body=JSON.parse(prompt.user),system=prompt.sys??prompt.system;
 if(system.startsWith('CHAPTER_CONTINUITY_READ'))return JSON.stringify({clock:{epochDate:null,deadlines:[]}});
 if(system.startsWith('CHAPTER_WRITING_PLAN'))return JSON.stringify({proposalId:body.catalog.proposals[0]?.id??null,barrierIds:[],responderId:body.catalog.proposals.length?body.material.narration.viewpointRef:null});
 return JSON.stringify({content:prose(body.task.chapter.number),...(body.operation==='revise'?{}:{nextScene:null})});
}
function model(seen=[]){const fn=async prompt=>{seen.push(structuredClone({system:prompt.sys??prompt.system,user:prompt.user,template:prompt.template}));prompt.onUsage?.({input:11,output:17});return response(prompt,repo.readState());};fn.story=fn;fn.draft=fn;fn.review=async()=>{throw Error('A writing job must not add a review pass');};return fn;}
async function first(id){return evaluation.runChapter(id,model(),{method:'direct',acceptForContinuity:true,maxCalls:3});}
function current(id){return repo.withProject(id,()=>repo.readState());}
function director(){return require('./application/story-director');}

test('enabled first chapters write once then register state within the same budget without a hard scene word quota',async()=>{
 const id=fixture();await repo.withProject(id,async()=>{const state=repo.readState();assert.equal(await director().plan(state,async()=>{throw Error('no accepted chapter to coordinate');}),null);const seen=[],result=await service.run({step:'chapter',planning:false,maxCalls:2},model(seen),'direction-first');assert.deepEqual(result.job.calls.map(call=>call.stage),['chapter-scene-1','chapter-state']);assert.equal(result.drafts[0].storyDirection,undefined);const body=JSON.parse(seen[0].user);assert.equal(body.task.storyDirection.summary,undefined);assert.equal(body.task.chapter.approximateCharacters,800);assert.equal(body.scene.targetCharacters,undefined);assert.equal(body.scene.maximumCharacters,undefined);assert.equal(body.material.authorContext.storyDirection,undefined,'planning direction has one explicit task slot');});
});

test('director compiles native future plans and exact prose evidence without changing the source',async()=>{
 const id=fixture(),other=fixture();await first(id);const state=current(id),before=structuredClone(state),seen=[],stages=[],raw=JSON.stringify(direction(state));
 const bundle=await director().plan(state,async p=>{seen.push(p);return raw;},{invoke:async(fn,prompt,stage)=>{stages.push(stage);return fn(typeof prompt==='function'?prompt({callsRemaining:4}):prompt);}});
 assert.deepEqual(stages,['story-direction']);assert.equal(seen.length,1);assert.deepEqual(seen[0].template,{id:'story-director',version:9});assert.equal(bundle.outlineId,'outline');assert.equal(bundle.baseRevision,1);assert.equal(bundle.throughChapter,1);const priorChapter=state.assets.find(a=>a.type==='chapter'),paragraphs=priorChapter.data.content.split(/\n\n/);assert.deepEqual(bundle.progress,[{chapterNumber:1,quote:paragraphs[0],change:direction(state).progress[0].change}]);assert.equal(bundle.sourceChapters[0].assetId,priorChapter.id);
 assert.equal(bundle.schemaVersion,5);
 assert.deepEqual(bundle.closure,direction(state).closure);
 assert.ok((seen[0].schema.schema.anyOf?.[0]||seen[0].schema.schema).required.includes('closure'));
 const evidence={chapterNumber:1,quote:paragraphs[1]};
 const deadlineId='cutoff-'+digest([1,2,paragraphs[1],'罗叔须把原带交给程禾']).slice(0,20);
 assert.deepEqual(bundle.continuity,{
  timeline:{...evidence,time:'周三傍晚'},deadlines:[{...evidence,id:deadlineId,paragraph:2,commitment:'罗叔须把原带交给程禾',agreedAt:'周三傍晚',dueAt:'周五00:35'}],
  promises:[{...evidence,promise:'罗叔答应交给程禾原带，正文尚未交代交接结果。'}]
 });
 assert.equal((seen[0].schema.schema.anyOf?.[0]||seen[0].schema.schema).properties.continuity,undefined,'new director does not produce competing state');
 const expected=direction(state);
 assert.deepEqual(bundle.possibleOutcomes,expected.possibleOutcomes);
 assert.deepEqual(bundle.chapterLandings,Object.fromEntries(expected.outline.chapters.map(row=>[row.number,row.movement.landing])));
 assert.deepEqual(bundle.pivotal.objects.map(({key,scope,custody})=>({key,scope,custody})),expected.pivotal.objects.map(({key,scope,custody})=>({key,scope,custody})));
 assert.ok([...bundle.pivotal.objects,...bundle.pivotal.knowledge].every(row=>row.chapterNumber===1&&row.quote===paragraphs[row.paragraph-1]));
 assert.deepEqual(bundle.pivotal.knowledge.map(row=>row.objectKey),['tape-current','repair-ticket','tape-old']);
 assert.equal((seen[0].schema.schema.anyOf?.[0]||seen[0].schema.schema).properties.pivotal,undefined);
 const promptTask=JSON.parse(seen[0].user).task;
 const written=[...priorChapter.data.content.replace(/\s/gu,'')].length;
 assert.equal(promptTask.length.targetCharacters,2400);assert.equal(promptTask.length.writtenCharacters,written);assert.equal(promptTask.length.remainingReferenceCharacters,2400-written);assert.equal(promptTask.length.remainingChapters,2);assert.deepEqual(promptTask.length.chapterReferences.map(c=>c.number),[2,3]);
 const nativeChapterSchema=(seen[0].schema.schema.anyOf?.[0]||seen[0].schema.schema).properties.outline.properties.chapters.items;
 assert.ok(nativeChapterSchema.required.includes('movement'));
 assert.deepEqual([...nativeChapterSchema.properties.movement.required].sort(),['action','landing']);
 assert.equal(nativeChapterSchema.properties.movement.additionalProperties,false);
 assert.equal(nativeChapterSchema.properties.plotPoints,undefined);
 const {closure,continuity,pivotal,possibleOutcomes,chapterLandings,proposalDigest,...legacyBody}=bundle;
 const v1={...legacyBody,schemaVersion:1};
 const legacy={...v1,proposalDigest:digest(v1)};
 assert.deepEqual(director().validate(legacy,state),legacy,'already stored proposals keep their original contract');
 const v2={...legacyBody,schemaVersion:2,closure};
 const legacyClosure={...v2,proposalDigest:digest(v2)};
 assert.deepEqual(director().validate(legacyClosure,state),legacyClosure);
 const oldContinuity={...continuity,deadlines:continuity.deadlines.map(({id,paragraph,...row})=>row)};
 const v3={...legacyBody,schemaVersion:3,closure,continuity:oldContinuity};
 const legacyContinuity={...v3,proposalDigest:digest(v3)};
 assert.deepEqual(director().validate(legacyContinuity,state),legacyContinuity);
 const v4={...v3,schemaVersion:4,chapterLandings,possibleOutcomes,pivotal:Object.fromEntries(Object.entries(pivotal).map(([key,rows])=>[key,rows.map(({paragraph,...row})=>row)]))};
 const legacyPivotal={...v4,proposalDigest:digest(v4)};
 assert.deepEqual(director().validate(legacyPivotal,state),legacyPivotal);
 assert.throws(()=>director().validate({...bundle,closure:{...closure,choice:'替换封存的结局责任'}},state),/记录被修改/);
 assert.equal(bundle.outline.data.summary,direction(state).outline.summary);assert.deepEqual(plans(bundle.outline.data)[0],plans(state.assets.find(a=>a.type==='outline').data)[0]);assert.equal(plans(bundle.outline.data)[1].goal,'更新的人手交接任务2');assert.equal(plans(bundle.outline.data)[1].wordTarget,800);
 const {action,landing}=direction(state).outline.chapters[0].movement;
 const proposedChapter=plans(bundle.outline.data)[1];
 assert.deepEqual(proposedChapter.plotPoints,[action,landing]);
 assert.equal(proposedChapter.movement,undefined,'the new provider contract compiles into the established outline asset shape');
 const overlay=director().virtualState(state,bundle);assert.equal(overlay.assets.find(a=>a.type==='outline').revision,2);assert.deepEqual(overlay.assets.find(a=>a.type==='chapter'),state.assets.find(a=>a.type==='chapter'));assert.deepEqual(state,before);assert.deepEqual(current(id),before);
 const context=require('./application/chapter-context').build(overlay,2,{storyDirection:bundle});
 const kernel=context.spec.state;
 const tape=kernel.objects.find(row=>row.name==='在柜原带'),ticket=kernel.objects.find(row=>row.name==='修理票');
 assert.deepEqual(kernel.objects.map(row=>row.name),['在柜原带','修理票'],'historical objects do not appear in the current inventory');
 assert.deepEqual(tape.custody,{status:'known',characterId:expected.pivotal.objects[0].custody});
 assert.deepEqual(ticket.custody,{status:'unknown',characterId:null});
 assert.deepEqual(ticket.placement,{kind:'unknown',characterId:null,locationId:null});
 assert.equal(kernel.facts.find(row=>row.kind==='claim').sourceObjectId,undefined,'being told about a tape is not direct reading');
 assert.equal(kernel.facts.find(row=>row.kind==='verified').sourceObjectId,ticket.id);
 assert.deepEqual(kernel.characters.find(row=>row.id===expected.pivotal.knowledge[0].personId).knownFactIds,kernel.facts.map(row=>row.id));
 assert.deepEqual(kernel.characters.find(row=>row.id!==expected.pivotal.knowledge[0].personId).knownFactIds,[]);
 assert.throws(()=>director().validate(bundle,current(other)),/来源|版本|资料|项目|前文/);
 const stale=structuredClone(state);stale.assets.find(a=>a.type==='chapter').revision++;assert.throws(()=>director().validate(bundle,stale),/来源|版本|资料|前文/);
 const changedBody=structuredClone(state);changedBody.assets.find(a=>a.type==='chapter').data.content+='另一个结尾。';assert.throws(()=>director().validate(bundle,changedBody),/来源|版本|资料|前文/);
 const editedProposal=structuredClone(bundle);editedProposal.outline.data.summary+='篡改提案';assert.throws(()=>director().validate(editedProposal,state),/记录被修改/);
 // Recompute the public integrity digest so these exercise domain guards,
 // rather than all stopping at a generic changed-record check.
 for(const mutate of [b=>b.progress[0].quote='正文中从未出现的伪造句子',b=>b.continuity.timeline.quote='周三傍晚',b=>b.pivotal.knowledge[0].quote='罗叔说原带有一截缺口。',b=>b.pivotal.knowledge[2].objectKey='tape-current',b=>b.chapterLandings[2]='另写结果',b=>plans(b.outline.data)[0].goal='篡改已经采用章的计划',b=>b.outline.data.arcs[0].id='另一个卷']){const bad=structuredClone(bundle);mutate(bad);const {proposalDigest,...body}=bad;bad.proposalDigest=digest(body);assert.throws(()=>director().validate(bad,state),/来源|版本|资料|前文|引用|引文|已采用|结构|不同步|落点|绑定/);}
});

test('an unlisted or ambiguous historical object leaves its witnessed claim unassociated',async()=>{
 const id=fixture();await first(id);const state=current(id),native=direction(state),protocol=require('./story-domain/model/story-director');
 const {objects,knowledge}=native.pivotal,source=protocol.sources(state);
 const omitted=protocol.pivotal({objects:objects.filter(row=>row.scope==='current'),knowledge},source,{version:5,native:true});
 assert.deepEqual(omitted.knowledge.map(row=>row.objectKey),['tape-current','repair-ticket',null]);
 assert.match(omitted.knowledge[2].quote,/多年前送走的那盒旧带/);
 const ambiguous=protocol.pivotal({objects:[...objects,{...objects[0],key:'other-tape'}],knowledge},source,{version:5,native:true});
 assert.equal(ambiguous.knowledge[0].objectKey,null);
});

test('paragraph selection binds a complete original paragraph without asking the model to recopy or repair prose',async()=>{
 const id=fixture();await first(id);const state=current(id),chapter=state.assets.find(a=>a.type==='chapter');const paragraphs=['  合成前文：甲说：“九点前只决定是否排练。”\n这仍是同一个段落。  ','乙没有答应。她将蓝袋放回原柜，钥匙仍由自己保管。','第三段：丙只知道双方还未达成约定。'];chapter.data.content=paragraphs.join('\n\n');chapter.fields.content=chapter.data.content;delete chapter.data.continuity.snapshotCommit;const before=structuredClone(state),native=direction(state);native.progress=[{sourceId:'chapter:'+chapter.id,paragraph:2,change:'一方的提议尚未获对方同意，物品仍由原持有人控制。'}];native.pivotal={objects:[],knowledge:[]};let prompt;
 const bundle=await director().plan(state,async p=>{prompt=p;return JSON.stringify(native);});const body=JSON.parse(prompt.user),doc=body.acceptedChapters[0];assert.equal(doc.sourceId,'chapter:'+chapter.id);assert.equal(doc.content,undefined,'full prose is represented once by its original paragraphs');assert.deepEqual(doc.paragraphs,paragraphs.map((text,i)=>({number:i+1,text})));assert.deepEqual(bundle.progress,[{chapterNumber:1,quote:paragraphs[1],change:native.progress[0].change}]);assert.equal(bundle.progress[0].quote.includes('乙同意了'),false);assert.deepEqual(state,before);
 const oldMisquote='乙答应了，并将蓝袋交出。';assert.equal(chapter.data.content.includes(oldMisquote),false);const bad=structuredClone(native);bad.progress=[{chapterNumber:1,quote:oldMisquote,change:native.progress[0].change}];await assert.rejects(director().plan(state,async()=>JSON.stringify(bad)),/字段|进展|引用|来源/);const again=await director().plan(state,async()=>JSON.stringify(native));assert.deepEqual(again.progress,bundle.progress,'only selecting the existing paragraph resolves copying failure; no body or quote is supplemented');
 const schema=(prompt.schema.schema.anyOf?.[0]||prompt.schema.schema).properties.progress.items;assert.deepEqual(schema.required,['sourceId','paragraph','change']);assert.deepEqual(schema.properties.sourceId.enum,['chapter:'+chapter.id]);assert.equal(schema.properties.paragraph.minimum,1);assert.equal(schema.properties.quote,undefined);assert.equal(schema.properties.chapterNumber,undefined);
 const paired=structuredClone(state),short=structuredClone(chapter);short.id='synthetic-short-source';short.data.chapterNumber=2;short.data.content='第二章只有一个合成短段。';short.fields.content=short.data.content;paired.assets.push(short);const outOfRange=direction(paired);outOfRange.progress=[{sourceId:'chapter:'+short.id,paragraph:2,change:'不能借第一章的段数索引第二章。'}];await assert.rejects(director().plan(paired,async p=>{assert.equal((p.schema.schema.anyOf?.[0]||p.schema.schema).properties.progress.items.properties.paragraph.minimum,1);return JSON.stringify(outOfRange);}),/进展|原文章节|段落/);
});

test('director rejects foreign sources, out-of-range paragraphs and incomplete or past chapter proposals',async()=>{
 const id=fixture();await first(id);const state=current(id),before=structuredClone(state),valid=direction(state);
 const row=valid.progress[0];for(const progress of [[{chapterNumber:1,quote:'作者没有写过的句子',change:'旧协议误抄原文'}],[{...row,sourceId:'chapter:foreign'}],[{...row,sourceId:'world'}],[{...row,paragraph:0}],[{...row,paragraph:5}],[{...row,paragraph:1.5}],[{...row,quote:'额外补写一句'}]])await assert.rejects(director().plan(state,async()=>JSON.stringify({...valid,progress})),/进展|引用|引文|前文|章节|来源|段落|字段/);
 const continuity=valid.continuity,deadline=continuity.deadlines[0],promise=continuity.promises[0];
 for(const invalid of [undefined,{...continuity,timeline:{...continuity.timeline,paragraph:5}},{...continuity,deadlines:[{...deadline,sourceId:'chapter:foreign'}]},{...continuity,deadlines:[{...deadline,dueAt:null}]},{...continuity,promises:[promise,promise]}]){
  await assert.rejects(director().plan(state,async()=>JSON.stringify({...valid,continuity:invalid})),/字段|时刻|期限|承诺/);
 }
 const {objects,knowledge}=valid.pivotal;
 for(const invalid of [
  {...valid,pivotal:{objects:[{...objects[0],custody:'foreign'}],knowledge:[]}},
  {...valid,pivotal:{objects:[objects[0],objects[0]],knowledge:[]}},
  {...valid,pivotal:{objects,knowledge:[{...knowledge[0],personId:'foreign'}]}},
  {...valid,pivotal:{objects,knowledge:[{...knowledge[0],objectKey:'unknown'}]}},
  {...valid,pivotal:{objects,knowledge:[{...knowledge[0],via:'assume'}]}},
  {...valid,possibleOutcomes:{question:'还未到终章？',options:['一。','二。']}}
 ])await assert.rejects(director().plan(state,async()=>JSON.stringify(invalid)),/物件|保管|知情|阅读|走向/);
 const unknown={...valid,continuity:{timeline:null,deadlines:[{...deadline,agreedAt:null}],promises:[]}};
 const withUnknown=await director().plan(state,async()=>JSON.stringify(unknown));
 assert.equal(withUnknown.continuity.timeline,null);
 assert.equal(withUnknown.continuity.deadlines[0].agreedAt,null);
 assert.deepEqual(withUnknown.continuity.promises,[]);
 for(const native of [{...valid,outline:{...valid.outline,chapters:valid.outline.chapters.slice(1)}},{...valid,outline:{...valid.outline,chapters:[{...valid.outline.chapters[0],number:1},valid.outline.chapters[1]]}}])await assert.rejects(director().plan(state,async()=>JSON.stringify(native)),/未写|已采用|章节/);
 for(const closure of [undefined,{...valid.closure,question:' '},{...valid.closure,choice:null},{...valid.closure,leaveOpen:['甲','乙','丙','丁']}]){
  await assert.rejects(director().plan(state,async()=>JSON.stringify({...valid,closure})),/收束|疑点|取舍|留白|字段/);
 }
 const movement=valid.outline.chapters[0].movement;
 for(const invalidMovement of [undefined,{action:movement.action},{...movement,action:' '},{...movement,detour:'另外查一件旧事'}]){
  const native=structuredClone(valid);
  native.outline.chapters[0].movement=invalidMovement;
  await assert.rejects(director().plan(state,async()=>JSON.stringify(native)),error=>error.workerValidation===true&&/故事统筹/.test(error.message));
 }
 await assert.rejects(director().plan(state,async()=>'{"progress":['),/JSON|格式|结构/);assert.deepEqual(state,before);assert.deepEqual(current(id),before);
});

test('candidate owns an uncommitted proposal; adoption updates the same outline atomically and the next chapter reads it',async()=>{
 const id=fixture(),other=fixture();await first(id);const before=current(id),otherBefore=current(other),outline=before.assets.find(a=>a.type==='outline'),accepted=before.assets.find(a=>a.type==='chapter'),seen=[];
 await repo.withProject(id,async()=>{
  const result=await service.run({step:'chapter',planning:false,maxCalls:4},model(seen),'direction-adopt'),candidate=result.drafts[0];
  assert.ok(candidate.storyDirection);assert.deepEqual(result.job.calls.map(call=>call.stage),['story-direction','chapter-scene-1','chapter-state']);assert.deepEqual(repo.readState().assets,before.assets);
  const writer=seen.find(p=>p.system.startsWith('CHAPTER_WRITING_DRAFT'));assert.match(writer.user,/更新的人手交接任务2/);assert.doesNotMatch(writer.user,/新的整篇方向/);assert.match(writer.user,/已经错开日期/);
  const continuing=JSON.parse(writer.user);
  assert.equal(continuing.task.storyDirection.closure,undefined);
  assert.equal(continuing.task.storyDirection.possibleOutcomes,undefined);
  assert.deepEqual(continuing.task.storyDirection.continuity,candidate.storyDirection.continuity);
  assert.deepEqual(continuing.task.storyDirection.pivotal,candidate.storyDirection.pivotal);
  const sentToDirector=JSON.parse(seen.find(p=>p.template?.id==='story-director').user);
  assert.equal(sentToDirector.storyMaterials.characters.find(row=>row.assetId==='person-1').data.secret,undefined);
  assert.equal(sentToDirector.storyMaterials.characters.find(row=>row.assetId==='person-2').data.secret,'作者档案保留未公开的旧钥匙。');
  assert.equal(continuing.material.canon.characters.find(row=>row.ref==='person-1').authorProfile.secret,undefined);
  assert.equal(continuing.material.canon.characters.find(row=>row.ref==='person-2').authorProfile.secret,'作者档案保留未公开的旧钥匙。');
  assert.equal(before.assets.find(row=>row.id==='person-1').data.secret,'生成档案声称旧带仍在箱底。');
  assert.match(continuing.scene.opening,/跨日/);
  assert.match(continuing.scene.opening,/改期|逾期/);
  const movement=direction(before).outline.chapters[0].movement;
  assert.deepEqual(continuing.task.outline.possibilities,[movement.action,movement.landing]);
  assert.equal(continuing.task.chapter.landing,movement.landing);
  assert.equal(continuing.scene.phase,'development');
  assert.equal(continuing.material.authorContext.storyDirection,undefined);
  const edited=await novel.editDraft({step:'chapter',id:candidate.id,data:{...candidate.data,title:'编辑标题'}});assert.deepEqual(edited.storyDirection,candidate.storyDirection);
  const tampered=structuredClone(edited);tampered.storyDirection.adjustment='手工替换统筹记录';assert.throws(()=>service.accept(tampered),/保存草稿|生成|候选|修改/);assert.deepEqual(repo.readState().assets,before.assets);
  const apply=novel.applyAsset;try{novel.applyAsset=(state,asset,...args)=>{if(asset.type==='chapter')throw Error('synthetic chapter commit failure');return apply(state,asset,...args);};assert.throws(()=>service.accept(edited),/synthetic chapter commit failure/);}finally{novel.applyAsset=apply;}assert.deepEqual(repo.readState().assets,before.assets,'failure after preparing the outline must not commit half an adoption');
  const chapter=service.accept(edited),state=repo.readState(),updated=state.assets.find(a=>a.id===outline.id);
  assert.equal(chapter.data.chapterNumber,2);assert.equal(updated.id,outline.id);assert.equal(updated.revision,outline.revision+1);assert.deepEqual(plans(updated.data)[0],plans(outline.data)[0]);assert.deepEqual(state.assets.find(a=>a.id===accepted.id),accepted);assert.equal(updated.data.summary,candidate.storyDirection.outline.data.summary);assert.ok(updated.versions.some(v=>JSON.stringify(v.data)===JSON.stringify(outline.data)));assert.ok(state.history.some(h=>h.assetId===outline.id));assert.ok(chapter.sourceRefs.some(r=>r.assetId===outline.id&&r.revision===updated.revision));
  const following=[],finish=model(following),lastScenes=[];
  const optionalDetour='另去查值班室合照的来历，明早再回应播出取舍。';
  const finishedProse=['  程禾播放了切除片段，罗叔认出了自己按下暂停的声音。\n'+prose(3),'  程禾在罗叔面前公开停播并退还预付款。她把播出单翻过来，留出一格给他签名。  '];
  finish.draft=async prompt=>{
   lastScenes.push(JSON.parse(prompt.user));
   const scene=lastScenes.length-1;
   assert.ok(scene<finishedProse.length,'the native ending must not trigger another call');
   return JSON.stringify({content:finishedProse[scene],nextScene:scene===0?optionalDetour:null});
  };
  const final=await service.run({step:'chapter',planning:false,maxCalls:4},finish,'direction-next');
  const nextDirector=following.find(p=>p.template?.id==='story-director');assert.ok(nextDirector);assert.match(nextDirector.user,/新的整篇方向/);
  const directorInput=JSON.parse(nextDirector.user);
  assert.equal(directorInput.currentOutline.priorContinuity,undefined);assert.deepEqual(directorInput.currentOutline.snapshots.coverage.covered,[1,2]);assert.deepEqual(directorInput.acceptedChapters.map(c=>c.number),[2]);
  const finalDraft=final.drafts[0];
  assert.deepEqual(final.job.calls.map(call=>call.stage),['story-direction','chapter-scene-1','chapter-scene-2','chapter-state']);
  assert.equal(lastScenes.length,2);
  for(const body of lastScenes){
   assert.equal(body.task.chapter.position,'final');
   assert.equal(body.scene.phase,'terminal');
   assert.deepEqual(body.task.storyDirection.closure,finalDraft.storyDirection.closure);
   assert.deepEqual(body.task.storyDirection.continuity,finalDraft.storyDirection.continuity);
   assert.deepEqual(body.task.storyDirection.pivotal,finalDraft.storyDirection.pivotal);
   assert.deepEqual(body.task.storyDirection.possibleOutcomes,finalDraft.storyDirection.possibleOutcomes);
   assert.equal(body.task.storyDirection.continuity.timeline.time,'次日傍晚');
   assert.equal(body.task.storyDirection.continuity.deadlines[0].agreedAt,'周三傍晚');
   assert.equal(body.task.storyDirection.continuity.deadlines[0].dueAt,'周五00:35');
   assert.match(body.scene.purpose,/task\.storyDirection\.closure/);
   assert.match(body.scene.purpose,/possibleOutcomes/);
   assert.notEqual(body.scene.purpose,optionalDetour);
   assert.equal(body.scene.proposedContinuation,undefined);
   assert.ok(Number.isSafeInteger(body.scene.approximateCharacters)&&body.scene.approximateCharacters>0);
   assert.equal(body.scene.targetCharacters,undefined);
   assert.equal(body.scene.maximumCharacters,undefined);
   assert.match(body.scene.completion,/疑点/);
   assert.match(body.scene.completion,/取舍|选择/);
   assert.match(body.scene.completion,/承诺/);
  }
  assert.equal(lastScenes[1].continuity.liveScene.content,finishedProse[0]);
  assert.equal(finalDraft.data.content,finishedProse.join('\n\n'));
  assert.equal(finalDraft.generation.nativeNextScene,null);
  assert.equal(repo.readState().assets.find(a=>a.id===outline.id).revision,2,'saving the next candidate does not commit its next outline proposal');
  const cutoff=candidate.storyDirection.continuity.deadlines[0];
  assert.deepEqual(finalDraft.storyDirection.continuity.deadlines,[cutoff]);
  const protocol=require('./story-domain/model/story-director'),source=protocol.sources(repo.readState()),native=direction(repo.readState());
  const cutoffRef={sourceId:'chapter:'+accepted.id,paragraph:2};
  const repeated={...cutoffRef,commitment:cutoff.commitment,agreedAt:cutoff.agreedAt,dueAt:'周四23:35'};
  assert.deepEqual(protocol.continuity({...native.continuity,deadlines:[repeated]},source,{version:5,native:true}).deadlines,[cutoff]);
  const {proposalDigest:discarded,...changedCutoff}=structuredClone(finalDraft.storyDirection);
  changedCutoff.continuity.deadlines[0].dueAt='周四23:35';
  assert.throws(()=>director().validate({...changedCutoff,proposalDigest:digest(changedCutoff)},repo.readState()),/期限编号|原文来源/);
  const amend={id:cutoff.id,...cutoffRef,dueAt:'周六00:35'};
  assert.throws(()=>protocol.continuity({...native.continuity,deadlines:[amend]},source,{version:5,native:true}),/变更|新采用/);
  const revised=repo.readState(),last=revised.assets.find(a=>a.id===chapter.id);
  last.fields.content=last.data.content+='\n\n罗叔说广播室停电，他改约到周六00:35，程禾答应了。';
  delete last.data.continuity.snapshotCommit;
  const amended=protocol.continuity({...native.continuity,deadlines:[{...amend,sourceId:'chapter:'+chapter.id,paragraph:3}]},protocol.sources(revised),{version:5,native:true}).deadlines[0];
  assert.equal(amended.id,cutoff.id);
  assert.equal(amended.dueAt,'周六00:35');
  assert.equal(amended.quote,'罗叔说广播室停电，他改约到周六00:35，程禾答应了。');
  const changedSource=repo.readState();changedSource.assets.find(a=>a.id===accepted.id).revision++;for(const a of changedSource.assets.filter(a=>a.type==='chapter'))delete a.data.continuity.snapshotCommit;
  await director().plan(changedSource,async prompt=>{
   const {currentOutline}=JSON.parse(prompt.user);
   assert.equal(currentOutline.priorContinuity,undefined,'a prior handoff cannot be reused after its source revision changes');
   assert.equal(currentOutline.priorPivotal,undefined);
   const fresh=direction(changedSource);
   fresh.continuity.deadlines=[];
   return JSON.stringify(fresh);
  });
  const invalid=direction(repo.readState());
  invalid.possibleOutcomes.action='两种结果共用同一行动';
  await assert.rejects(director().plan(repo.readState(),async()=>JSON.stringify(invalid)),/走向/);
 });assert.deepEqual(current(other),otherBefore);
});

test('rejection and provider failure leave the formal outline and accepted prose untouched',async()=>{
 const id=fixture();await first(id);await repo.withProject(id,async()=>{
  const before=repo.readState().assets,result=await service.run({step:'chapter',planning:false,maxCalls:4},model(),'direction-reject');store.rejectOption('chapter',0,'合成拒稿');assert.deepEqual(repo.readState().assets,before);
  const fn=model();fn.draft=async()=>{throw Error('synthetic provider outage');};await assert.rejects(service.run({step:'chapter',planning:false,maxCalls:4},fn,'direction-fail'),/synthetic provider outage/);assert.deepEqual(repo.readState().assets,before);assert.deepEqual(repo.readState().drafts.chapter,result.drafts,'a failed generation does not replace the previous candidate');
 });
});

test('director checkpoint survives a fresh process and shares the chapter call budget without another paid direction call',async()=>{
 const id=fixture();await first(id);const before=current(id).assets,seen=[];let paused;
 await repo.withProject(id,async()=>{let jobId;const base=model(seen),complete=async p=>{const value=await base(p);if(p.template?.id==='story-director')setImmediate(()=>jobs.control(jobId,'pause'));return value;};complete.story=base.story;complete.draft=base.draft;const start=service.start({step:'chapter',planning:false,maxCalls:3},complete,'direction-restart');jobId=start.id;paused=await service.wait(start.id);assert.equal(paused.status,'paused');assert.equal(paused.calls.length,1);assert.equal(paused.calls[0].stage,'story-direction');assert.equal(repo.readState().drafts.chapter.length,0);});
 const file=path.join(root,'restart-report.json'),script=`const fs=require('node:fs'),repo=require('./project-repository'),service=require('./application/chapter-service');repo.setDirectory(${JSON.stringify(root)});const prose=${prose.toString()};const response=${response.toString()};const calls=[];const fn=async p=>{calls.push({system:p.system,template:p.template});if(p.template?.id==='story-director')throw Error('director was called twice');return response(p,repo.readState());};fn.story=fn;fn.draft=fn;repo.withProject(${JSON.stringify(id)},async()=>{service.resume(${JSON.stringify(paused.id)},3,fn,'direction-restart');const job=await service.wait(${JSON.stringify(paused.id)});fs.writeFileSync(${JSON.stringify(file)},JSON.stringify({job,calls,drafts:repo.readState().drafts.chapter,assets:repo.readState().assets}));if(job.status!=='completed')process.exitCode=1;}).catch(e=>{console.error(e);process.exitCode=1;});`;
 const child=spawn(process.execPath,['-e',script],{cwd:__dirname,stdio:['ignore','pipe','pipe']}),chunks=[];child.stderr.on('data',c=>chunks.push(c));const [exit]=await once(child,'exit');assert.equal(exit,0,Buffer.concat(chunks).toString());
 const resumed=JSON.parse(fs.readFileSync(file));assert.equal(resumed.job.status,'completed');assert.equal(resumed.job.calls.length,3);assert.equal(resumed.job.calls.filter(c=>c.stage==='story-direction').length,1);assert.equal(resumed.calls.length,2);assert.ok(resumed.job.reused>=2);assert.equal(resumed.drafts.length,1);assert.ok(resumed.drafts[0].storyDirection);assert.deepEqual(resumed.assets,before);assert.equal(seen.length,1);
});

test('insufficient director budgets stop before spending a call and preserve canonical assets',async()=>{
 const id=fixture();await first(id);const state=current(id),before=structuredClone(state);let calls=0;
 for(const allocation of [{callsRemaining:1,maxTokens:4096},{callsRemaining:2,maxTokens:4096,outputTokensRemaining:511}])await assert.rejects(director().plan(state,async()=>{calls++;throw Error('budget should stop before the provider');},{invoke:async(fn,factory)=>fn(factory(allocation))}),/预算不足|未追加调用/);
 assert.equal(calls,0);assert.deepEqual(state,before);assert.deepEqual(current(id),before);
 await repo.withProject(id,async()=>{const seen=[],initial=service.start({step:'chapter',planning:false,maxCalls:1},model(seen),'direction-insufficient'),job=await service.wait(initial.id);assert.equal(job.status,'paused');assert.equal(job.calls.length,0);assert.equal(seen.length,0);assert.deepEqual(repo.readState().assets,before.assets);});
});

test('a rejected future outline retries its original director response within the same bounded job',async()=>{
 const id=fixture();await first(id);await repo.withProject(id,async()=>{const before=repo.readState().assets,seen=[],base=model(seen);let directions=0;const complete=async p=>{if(p.template?.id==='story-director'){directions++;const native=direction(repo.readState());if(directions===1){const chapter=native.outline.chapters[0];delete chapter.movement;chapter.plotPoints=['推进必须完成的条件','面对本章阻力','额外增加无关查访'];}seen.push({template:p.template});return JSON.stringify(native);}return base(p);};complete.story=base.story;complete.draft=base.draft;
  const initial=service.start({step:'chapter',planning:false,maxCalls:4},complete,'direction-rejected-compile'),failed=await service.wait(initial.id);assert.equal(failed.status,'failed');assert.equal(failed.calls.length,1);assert.equal(directions,1);assert.deepEqual(repo.readState().assets,before);
  service.resume(initial.id,4,complete,'direction-rejected-compile');const done=await service.wait(initial.id);assert.equal(done.status,'completed',done.error);assert.equal(done.calls.length,4);assert.equal(done.calls.filter(c=>c.stage==='story-direction').length,2);assert.equal(directions,2);assert.equal(done.restartFrom.stage,'story-direction');assert.equal(service.result(done).drafts[0].storyDirection.outline.data.summary,direction(repo.readState()).outline.summary);assert.deepEqual(repo.readState().assets,before);
 });
});

test('a failed direction compiler replays processing and never asks the model to repeat a successful direction',async()=>{
 const id=fixture();await first(id);await repo.withProject(id,async()=>{const before=repo.readState().assets,seen=[],invoke=jobs.invokeWorker;let outage=true;
  jobs.invokeWorker=(fn,payload)=>invoke(async value=>{if(payload.action==='compile-story-direction'&&outage){outage=false;throw Object.assign(Error('synthetic direction processor outage'),{workerFailure:true,status:502});}return fn(value);},payload);
  try{const complete=model(seen),initial=service.start({step:'chapter',planning:false,maxCalls:3},complete,'direction-processor-outage'),failed=await service.wait(initial.id);assert.equal(failed.status,'failed');assert.match(failed.error,/synthetic direction processor outage/);assert.equal(failed.calls.length,1);service.resume(initial.id,3,complete,'direction-processor-outage');const done=await service.wait(initial.id);assert.equal(done.status,'completed',done.error);assert.equal(done.calls.length,3);assert.equal(done.calls.filter(c=>c.stage==='story-direction').length,1);assert.equal(seen.filter(p=>p.template?.id==='story-director').length,1);assert.equal(service.result(done).drafts.length,1);assert.deepEqual(repo.readState().assets,before);}finally{jobs.invokeWorker=invoke;}
 });
});

test('opt-in compatibility and revision routes spend no automatic direction call',async()=>{
 for(const enabled of [undefined,false]){const id=fixture(enabled);await first(id);await repo.withProject(id,async()=>{const seen=[],result=await service.run({step:'chapter',planning:false,maxCalls:3},model(seen),'direction-off');assert.equal(seen.some(p=>p.template?.id==='story-director'),false);assert.equal(result.job.calls.length,2);assert.equal(result.drafts[0].storyDirection,undefined);});}
 const id=fixture();await first(id);await repo.withProject(id,async()=>{const state=repo.readState(),target=state.assets.find(a=>a.type==='chapter');for(const chapterOperation of ['revise','rewrite']){const seen=[],result=await service.run({step:'chapter',assetId:target.id,chapterOperation,planning:false,maxCalls:3},model(seen),'direction-'+chapterOperation);assert.equal(result.drafts[0].storyDirection,undefined);assert.equal(seen.some(p=>p.template?.id==='story-director'),false);assert.equal(result.job.calls.filter(c=>c.stage==='story-direction').length,0);}const old=repo.readState().novelSettings;novel.configure({totalChapters:old.totalChapters,wordsPerChapter:old.wordsPerChapter,narration:old.narration});assert.equal(repo.readState().novelSettings.storyDirection,true);assert.throws(()=>novel.configure({...old,storyDirection:'yes'}),/统筹|方向|无效|boolean|布尔/);});
});

test('legacy chapter generation keeps its original call stages even when the new setting is present',async()=>{
 const id=fixture();await repo.withProject(id,async()=>{
  const state=repo.readState();state.chapterEngine='legacy';repo.writeState(state);const seen=[];
  const complete=async p=>{seen.push(p.template?.id||'metadata');assert.notEqual(p.template?.id,'story-director');const s=repo.readState(),number=s.assets.filter(a=>a.type==='chapter').length+1;return JSON.stringify({candidates:[{label:'合成兼容章',data:{chapterNumber:number,title:'合成兼容章'+number,summary:'两人已将值班错开，保留原带的缺口。',scenes:['广播室'],plotBeats:['两人已将值班错开'],snapshots:{world:{setting:'广播室',time:'当日',facts:['两人已将值班错开']},chapter:{majorEvents:['两人已将值班错开'],openQuestions:['交接的后果仍待发生']},characters:['person-1','person-2'].map(characterId=>({characterId,emotion:'谨慎',goal:'完成交接',relationships:{},knownFacts:['两人已将值班错开'],inventoryDecisions:[],newPossessions:[]}))},threadUpdates:[],newThreads:[]}}]});};
  complete.prose=async()=>{const number=repo.readState().assets.filter(a=>a.type==='chapter').length+1;return (number===1?'程禾抬起窗边的帆布，灯光照出机器边缘的灰尘。他俯身整理旧磁带，等罗叔把空白登记簿翻到当日。':'罗叔沿楼梯走向楼下，程禾抱着包装盒跟在后面。走廊的广播停止，两人在门口重新清点线缆，检查借用设备。').repeat(19)+'两人已将值班错开。';};complete.review=async()=>'{"issues":[]}';
  const first=await service.run({step:'chapter',maxCalls:10},complete,'legacy-direction');service.accept(first.drafts[0]);const second=await service.run({step:'chapter',maxCalls:10},complete,'legacy-direction');const without=repo.readState();without.novelSettings.storyDirection=false;repo.writeState(without);const disabled=await service.run({step:'chapter',maxCalls:10},complete,'legacy-direction-off');assert.deepEqual(second.job.calls.map(c=>c.stage),disabled.job.calls.map(c=>c.stage));assert.equal(second.drafts[0].storyDirection,undefined);assert.equal(second.job.calls.some(c=>c.stage==='story-direction'),false);assert.ok(seen.length>=2);
 });
});

test('HTTP and direct application chapter entries both use the director future task and only adoption commits it',async t=>{
 assert.ok(process.env.TEST_PORT,'Use npm run test:unit so HTTP never reaches a user service');repo.setDirectory(path.join(__dirname,'data'));
 const id=fixture();await first(id);const before=current(id),requests=[];
 const provider=http.createServer((req,res)=>{let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{try{const body=JSON.parse(raw),prompt={system:body.messages[0].content,user:body.messages[1].content};if(prompt.system.startsWith('STORY_DIRECTION'))prompt.template={id:'story-director'};requests.push(prompt);const content=response(prompt,current(id));res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}],usage:{prompt_tokens:11,completion_tokens:17}}));}catch(e){res.statusCode=500;res.end(JSON.stringify({error:e.message}));}});});
 provider.listen(0,'127.0.0.1');await once(provider,'listening');const base='http://127.0.0.1:'+process.env.TEST_PORT;
 const call=async(route,projectId,body)=>{const r=await fetch(base+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(projectId?{'X-Project-Id':projectId}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};
 t.after(async()=>{await fetch(base+'/api/config',{method:'DELETE'});provider.close();repo.setDirectory(root);});
 assert.equal((await call('/api/config',null,{provider:'deepseek',openaiBaseUrl:'http://127.0.0.1:'+provider.address().port+'/v1',openaiApiKey:'test-only',openaiModel:'fixture',temperature:.3,maxTokens:4096})).status,200);
 const generated=await call('/api/novel/generate',id,{step:'chapter',planning:false,maxCalls:4});assert.equal(generated.status,200,JSON.stringify(generated.data));const split=requests.length;assert.ok(generated.data.drafts[0].storyDirection);assert.deepEqual(current(id).assets,before.assets);
 const direct=await repo.withProject(id,()=>service.run({step:'chapter',planning:false,maxCalls:4},require('./model-adapters/novel').createNovelModel(require('./text-model')),'direction-http'));
 assert.equal(requests.length,2*split);
 for(let index=0;index<split;index++){
  const firstRequest=requests[index],nextRequest=requests[index+split],firstBody=JSON.parse(firstRequest.user),nextBody=JSON.parse(nextRequest.user);
  const changedSections=Object.keys(firstBody).filter(key=>digest(firstBody[key])!==digest(nextBody[key]??null));
  assert.deepEqual(changedSections,[],'HTTP and direct route request '+(index+1)+' must send the same sections');
  assert.equal(digest(firstRequest),digest(nextRequest),'HTTP and direct route requests must match exactly');
 }
 assert.deepEqual(direct.job.calls.map(call=>call.stage),['story-direction','chapter-scene-1','chapter-state']);
 const writtenTask=JSON.parse(requests.find(p=>p.system.startsWith('CHAPTER_WRITING_DRAFT')).user).task;
 assert.equal(writtenTask.outline.direction,'更新的人手交接任务2');assert.equal(writtenTask.storyDirection.summary,undefined);
 assert.deepEqual(writtenTask.storyDirection.pivotal,direct.drafts[0].storyDirection.pivotal);
 const accepted=await call('/api/wizard/accept',id,{step:'chapter',draft:direct.drafts[0]});assert.equal(accepted.status,200,JSON.stringify(accepted.data));assert.equal(current(id).assets.find(a=>a.type==='outline').revision,2);assert.equal(current(id).assets.filter(a=>a.type==='chapter').length,2);
});

test.after(()=>{const target=path.resolve(root);if(path.dirname(target)===path.resolve(os.tmpdir())&&path.basename(target).startsWith('story-director-contract-'))fs.rmSync(target,{recursive:true,force:true});});

