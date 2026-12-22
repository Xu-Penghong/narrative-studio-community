const {generate:writeChapter}=require('./chapter-writing');
const protocol=require('../story-domain/model/chapter-draft');
const {build,naturalChapter}=require('./chapter-context');
const {fingerprint}=require('./source-identity');
const {digest}=require('../story-domain/kernel/state');
const {checkLength}=require('../model-adapters/text-policy');
const jobs=require('./jobs');
function validate(state,candidate){
 const d=candidate.data;
 if(d?.schemaVersion!==3||!Number.isInteger(d.chapterNumber)||d.chapterNumber<1||typeof d.title!=='string'||!d.title.trim())throw Error('章节资料格式无效。');
 const direction=candidate.storyDirection;
 if(direction){
  if(state.novelSettings?.storyDirection!==true||direction.throughChapter!==d.chapterNumber-1||candidate.targetId||candidate.generation?.operation&&candidate.generation.operation!=='create')throw Error('故事统筹仅用于按正式前文创建下一章。');
  require('./story-director').validate(direction,state);
 }
 const writingState=direction?require('./story-director').virtualState(state,direction):state;
 const {spec,sourceChapters}=build(writingState,d.chapterNumber,{viewpointId:d.viewpointId,storyDirection:direction});
 if(JSON.stringify(d.continuity?.sourceChapters)!==JSON.stringify(sourceChapters)||d.continuity?.mode!=='accepted-prose'||d.continuity?.contentHash!==digest(d.content))throw Error('正文或前文版本已变化，请重新保存草稿。');
 if(d.content.length>120000)throw Error('正文超过保存上限。');
 const generation=candidate.generation;
 // Validation reconstructs sources through build's create path. Editing and
 // rewriting still use the configured chapter range, not the later new-chapter
 // allocation; otherwise a short edited draft could silently pass adoption.
 const minimumCharacters=['revise','rewrite'].includes(generation?.operation)?Math.ceil((state.novelSettings?.wordsPerChapter||1200)*.8):spec.minimumCharacters;
 if(d.continuity.stateChanges){
  const memory=require('../story-domain/model/story-snapshots');
  memory.validateDelta(d.continuity.stateChanges,d.content,state.assets.filter(a=>a.type==='character').map(a=>a.id));
  const prior=state.assets.filter(a=>a.type==='chapter'&&a.data.chapterNumber<d.chapterNumber).sort((a,b)=>a.data.chapterNumber-b.data.chapterNumber);
  memory.merge(memory.load(state,prior).snapshots,d.continuity.stateChanges,{contentHash:digest(d.content)});
 }
 if(candidate.targetId||generation?.lengthWarning?.policy!=='native-short-draft'||generation.nativeChapterComplete!==true||generation.nativeNextScene!==null||!naturalChapter({operation:generation.operation,authorContext:spec.authorContext}))checkLength(d.content,minimumCharacters);
 if(d.continuity.storyClock)require('../story-domain/kernel/clock').validate(d.continuity.storyClock,state.project.id);
 if(d.continuity.protocol===3){const last=d.continuity.lastScene;if(!last||typeof last.content!=='string'||!last.content.trim()||last.contentHash!==digest(last.content)||!d.content.endsWith(last.content))throw Error('场末原文与章节结尾不符。');}

 protocol.parseDraft({content:d.content,draftIntroductions:d.draftIntroductions,openQuestions:d.openQuestions},protocol.prepare(spec));
 if(JSON.stringify(d.introductionBindings)!==JSON.stringify(protocol.introductionBindings(d)))throw Error('新增说明的引文绑定已变化。');
 return candidate;
}
async function generate({state,body,target,chapterNumber,rewriteDraft,commit},complete){
 if(body.reextractDraftId||body.repairDraftId)throw Error('当前写作流程以已采用正文续写；没有需要重提或补造的状态表。可编辑草稿或修订正文。');
 if(body.planning!==undefined&&typeof body.planning!=='boolean')throw Error('写作方式无效。');
 if(body.allowOverlength!==undefined&&typeof body.allowOverlength!=='boolean')throw Error('超长初稿选项无效。');
 const options={note:body.note,target,rewrite:rewriteDraft,viewpointId:body.viewpointId,chapterOperation:body.chapterOperation,writingMode:body.writingMode};
 let context=build(state,chapterNumber,options),storyDirection=null;
 const base=fingerprint(state);
 const unchanged=()=>{jobs.check();if(fingerprint(require('../project-repository').readState())!==base)throw Object.assign(Error('生成期间作品资料已变化，未覆盖。'),{status:409});};
 if(body.writingMode!=='choice'&&state.novelSettings?.storyDirection===true&&context.spec.operation==='create'&&chapterNumber>1){
  const director=require('./story-director');
  storyDirection=await director.plan(state,complete,{invoke:jobs.invoke,invokeWorker:jobs.invokeWorker,unchanged,note:body.note||''});
  if(!storyDirection)throw Error('前文缺少故事统筹结果，未开始续写。');
  unchanged();context=build(director.virtualState(state,storyDirection),chapterNumber,{...options,storyDirection});
 }
 const {spec,title,sourceChapters}=context;
 const planning=spec.writingMode==='choice'?false:body.planning===undefined?spec.operation!=='revise':body.planning;
 const result=await writeChapter(spec,complete,{planning,allowOverlength:body.allowOverlength===true,invoke:jobs.invoke,invokeWorker:jobs.invokeWorker,unchanged});
 const candidate=candidateFromResult(state,{spec,title,sourceChapters,planning,storyDirection},result);
 unchanged();return commit([candidate],unchanged);
}
// One compiler for ordinary generation and explicit recovery of unchanged
// native checkpoints. Recovery never edits a failed job or claims new calls.
function candidateFromResult(state,{spec,title,sourceChapters,planning,storyDirection=null},result,generation=jobs.metrics()){
 const chapterNumber=spec.chapterScope.number;
 const data={schemaVersion:3,chapterNumber,title,content:result.content,viewpointId:spec.viewpointId,draftIntroductions:result.draftIntroductions,introductionBindings:result.introductionBindings,openQuestions:result.openQuestions,continuity:{protocol:3,mode:'accepted-prose',contentHash:digest(result.content),sourceChapters,lastScene:{content:result.lastScene.content,contentHash:result.lastScene.contentHash}}};
 const lengthNote=result.lengthWarning?.policy==='native-short-draft'?'低于参考篇幅，已原样保留模型收章的正文。':result.lengthWarning?'超出目标篇幅，按作者选择保留原生待编辑初稿。':'';
 if(result.stateChanges)data.continuity.stateChanges=structuredClone(result.stateChanges);
 const candidate={label:title,data,fields:{title,content:data.content},review:{warnings:['续写使用相关增量快照与原文档案；出处校验不等于语义无误，未覆盖旧章会明确标出。',...(lengthNote?[lengthNote]:[]),...(result.nativeChapterComplete===false?['模型尚未确认本章完成，按作者选择保留原生未完初稿。']:[])]},generation:{pipeline:'chapter-writing',operation:spec.operation,planning,modelCalls:result.modelCalls,contextReads:result.readCalls,planCalls:result.planCalls,sceneCount:result.segments.length,sceneHashes:result.segments.map(s=>s.contentHash),...(result.lengthWarning?{lengthWarning:result.lengthWarning}:{}),...generation,nativeChapterComplete:result.nativeChapterComplete,...(result.completionContract?{completionContract:result.completionContract}:{}),...(Object.hasOwn(result,'nativeNextScene')?{continuationProtocol:'scene-task',nativeNextScene:result.nativeNextScene}:{}),sourceDigest:result.sourceDigest,inputAudit:result.inputAudit}};
 if(spec.chapterScope.lengthBudget)candidate.generation.lengthBudget=structuredClone(spec.chapterScope.lengthBudget);
 if(spec.operation!=='revise')candidate.generation.writingMode=spec.writingMode||'classic';
 if(result.choiceTrail)candidate.generation.choiceTrail=structuredClone(result.choiceTrail);
 if(storyDirection){candidate.storyDirection=structuredClone(storyDirection);candidate.generation.directorCalls=1;}
 return validate(state,candidate);
}
function edit(state,stored,data){
 if(!data||Object.keys(data).some(k=>!Object.hasOwn(stored.data,k)))throw Error('未知章节字段。');
 const next=structuredClone(stored);for(const key of Object.keys(stored.data))if(!['title','content'].includes(key)&&JSON.stringify(data[key])!==JSON.stringify(stored.data[key]))throw Error('只可编辑标题和正文；生成记录不能手工补写。');
 next.data.title=data.title;next.data.content=data.content;
 if(data.content!==stored.data.content){next.data.draftIntroductions=[];next.data.introductionBindings=[];next.data.openQuestions=[];next.generation.notesInvalidatedByEdit=true;delete next.data.continuity.storyClock;delete next.data.continuity.anchors;delete next.data.continuity.lastScene;delete next.data.continuity.protocol;}
 if(data.content!==stored.data.content){delete next.data.continuity.stateChanges;delete next.data.continuity.snapshotCommit;delete next.generation.choiceTrail;}
 next.data.continuity.contentHash=digest(data.content);next.fields={title:data.title,content:data.content};
 return validate(state,next);
}
module.exports={generate,validate,edit,candidateFromResult};
