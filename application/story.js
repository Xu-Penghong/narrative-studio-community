// Compatibility boundary for event-authored chapters; existing planning assets
// and the legacy chapter engine keep their own validators and data shapes.
const {createState,validateState,digest,projectBatch,makeBatch}=require('../story-domain/kernel/state'),{references}=require('../story-domain/model/references'),{setupPrompt,parseSetup,threadCards,projectThreads}=require('./story-plan'),{generateStoryChapter,reviewStoryChapter,approveStoryChapter}=require('./story-workflow');
const jobs=require('../novel-jobs');
const {characterCards,projectCharacterStates}=require('../story-domain/model/characters');
function error(message,status=400){throw Object.assign(new Error(message),{status});}
function definitionRegistry(events){return events.filter(event=>['register-location','register-object','register-fact'].includes(event.type)).map(event=>{const type=event.type.slice('register-'.length),value=event[type],prefix='declare-'+type+'-';if(!event.id.startsWith(prefix))error('实体定义缺少可核对的创建key');return {type,key:event.id.slice(prefix.length),id:value.id,kind:value.kind,...(type==='fact'?{text:value.text}:{name:value.name})};});}
function chapters(state){return state.assets.filter(a=>a.type==='chapter'&&a.data?.chapterNumber).sort((a,b)=>a.data.chapterNumber-b.data.chapterNumber);}
function stateBefore(state,number){
 const previous=chapters(state).filter(a=>a.data.chapterNumber<number).at(-1);if(previous){if(previous.stale||previous.data.schemaVersion!==2||!previous.data.storyState)error('请先依序修订前章，旧章节不能静默转换为事件状态。',409);validateState(previous.data.storyState,state.project.id);return structuredClone(previous.data.storyState);}
 return createState({projectId:state.project.id,characters:state.assets.filter(a=>a.type==='character').map(a=>({id:a.id,name:a.data.name,locationId:null,destinationId:null,knownFactIds:[]})),locations:[],objects:[],facts:[]});
}
function contextFor(state,body,number,target,base){
 const previous=chapters(state).filter(a=>a.data.chapterNumber<number),plan=state.assets.find(a=>a.type==='outline')?.data.arcs.flatMap(a=>a.units).flatMap(u=>u.chapters).find(c=>c.number===number);
 if(!plan)error('分章大纲缺少当前章号');
 const {forward}=references(base),bind=value=>Array.isArray(value)?value.map(bind):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,v])=>[key,['characterId','characterIds'].includes(key)?Array.isArray(v)?v.map(id=>forward.get(id)||id):forward.get(v)||v:bind(v)])):value;
 const rewrite=body.rewriteDraftId?state.drafts.chapter?.find(d=>d.id===body.rewriteDraftId):null,revisionData=target?.data||rewrite?.data,context={idea:state.project.idea,world:state.assets.filter(a=>a.type==='world').map(a=>a.data),characters:state.assets.filter(a=>a.type==='character').map(a=>({...bind(a.data),ref:forward.get(a.id)})).sort((a,b)=>parseInt(a.ref.slice(1),10)-parseInt(b.ref.slice(1),10)),fullOutline:bind(state.assets.find(a=>a.type==='outline').data),chapterPlan:bind(plan),confirmedChapters:previous.map(a=>({number:a.data.chapterNumber,title:a.data.title,summary:a.data.summary})),previousFullChapter:previous.at(-1)?.fields.content||null,priorThreads:previous.at(-1)?.data.threads||[],revisionSource:target?.fields.content||rewrite?.data.content||null,revisionMode:body.rewriteDraftId?'fresh-prose':'revise-asset',revisionEntityKeys:revisionData?.entityRegistry||definitionRegistry(revisionData?.workflow?.plan?.events||[]),creatorNote:String(body.note||'')};
 const characterStates=previous.at(-1)?.data.characterStates||[];context.previousCharacterStates=bind(characterStates);const serialized=JSON.stringify(context);if(serialized.length>100000)error('本章设定与历史超过上下文预算，未静默删减；请先整理资料。');return {text:serialized,plan:bind(plan),threads:context.priorThreads,characterStates};
}
function unpack(data){return {...structuredClone(data.workflow),content:data.content,proposedState:structuredClone(data.storyState)};}
function fromResult(result,number,priorThreads,operations,priorCharacterStates,characterOperations){
 const workflow=structuredClone(result);delete workflow.content;delete workflow.proposedState;
 return {schemaVersion:2,chapterNumber:number,title:result.plan.title,content:result.content,summary:result.alignment?.summary||'',entityRegistry:definitionRegistry(result.plan.events),storyState:result.proposedState,threads:result.status==='ready'?projectThreads(priorThreads,operations,number,result.alignment,result.content):structuredClone(priorThreads),threadPlan:structuredClone(operations),characterStates:result.status==='ready'?projectCharacterStates(priorCharacterStates,characterOperations,result.alignment,result.content):structuredClone(priorCharacterStates),characterPlan:structuredClone(characterOperations),workflow};
}
function fields(data){return {title:data.title,content:data.content,summary:data.summary};}
function review(data){return {kind:'event-projection',warnings:data.workflow.status==='ready'?[]:[data.workflow.reason,...(data.workflow.alignment?.notes||[])],consistency:{status:data.workflow.status==='ready'?'passed':'not-run',method:'one-alignment-to-declared-events'},note:'状态由事件计算；模型对齐和程序检查不能代替实际读稿。'};}
async function generate({state,body,target,chapterNumber,baseFingerprint,unchanged,commit},complete){
 const story=complete.story||complete.review;
 const base=stateBefore(state,chapterNumber),context=contextFor(state,body,chapterNumber,target,base),boundId=body.reextractDraftId||body.repairDraftId||body.rewriteDraftId,bound=boundId?state.drafts.chapter?.find(d=>d.id===boundId):null;
 if(boundId&&bound?.data?.schemaVersion!==2)error('该草稿使用旧格式，请按事件流程生成新的章节候选。');
 const cardsFor=setup=>{const projected=projectBatch(base,makeBatch(base,'narrative-card-sources',[...setup.openingEvents,...setup.preparedPlan.plan.events]));return [...threadCards(setup.threadOperations,projected),...characterCards(setup.characterOperations,base)];};
 const writeFromSetup=(setup,repairAlreadyUsed=false)=>generateStoryChapter({state:base,goal:JSON.stringify(context.plan)+(body.note?'\n创作者要求：'+body.note:''),minCharacters:state.novelSettings.wordsPerChapter,batchId:'chapter-'+chapterNumber,openingEvents:setup.openingEvents,additionalCards:cardsFor(setup),context:context.text,repairAlreadyUsed,preparedPlan:setup.preparedPlan},{plan:story,prose:complete.prose,align:story},{unchanged});
 let result,operations,characterOperations;
 if(body.reextractDraftId||body.repairDraftId){
   if(body.repairDraftId&&!['summary','state','threads'].includes(body.repairScope))error('修复范围无效');if(body.repairDraftId&&bound.data.workflow.status!=='ready')error('修改后或未对齐的正文请先保留正文重核，不能只确认一块过期状态。');operations=bound.data.threadPlan;characterOperations=bound.data.characterPlan||[];
   result=await reviewStoryChapter(base,unpack(bound.data),{align:story},{context:context.text,goal:JSON.stringify(context.plan),unchanged});
   if(body.repairDraftId&&result.status!=='ready')error('原事件与固定正文仍有分歧，未覆盖原候选；请生成正文修订稿。');
 }else if(body.rewriteDraftId){const setup=require('../story-domain/model/threads').reopenSetup(base,bound.data);operations=setup.threadOperations;characterOperations=setup.characterOperations;result=await writeFromSetup(setup);
 }else{
   let raw='',setup,setupRepaired=false,problem='';for(let attempt=0;attempt<2;attempt++){const prompt=setupPrompt(base,context.text,chapterNumber,context.threads,{issue:problem||null,previousReply:raw});raw=await jobs.invoke(story,prompt,attempt?'story-declarations-revision':'story-declarations');unchanged();try{setup=await parseSetup(raw,base,chapterNumber,context.threads,{expectedSteps:context.plan.plotPoints?.length||0,protocol:'scene-v4'});if(!setup.preparedPlan)error('本章创作安排缺少eventPlan，须同时设计必要实体与事件。');break;}catch(failure){if(failure.jobControl||failure.workerFailure||failure.status===409||attempt)throw failure;problem=failure.domainIssue||failure.message;setupRepaired=true;}}operations=setup.threadOperations;characterOperations=setup.characterOperations;
   const original=target?.data||bound?.data,oldDeclarations=original?.entityRegistry||definitionRegistry(original?.workflow?.plan?.events||[]);for(const entry of definitionRegistry(setup.openingEvents)){const old=oldDeclarations.find(row=>row.type===entry.type&&(row.name||row.text)===(entry.name||entry.text)),sameId=oldDeclarations.find(row=>row.id===entry.id);if(old&&old.id!==entry.id)error('修订中的同名已登记实体须复用原key，未自动猜测或改写身份。');if(sameId&&sameId.kind!==entry.kind)error('不能复用同一key更换实体类型。');}
   result=await writeFromSetup(setup,setupRepaired);
 }
 if(!result.content||!result.plan)error('尚未获得完整正文，原候选保持；'+result.reason);
 let data=fromResult(result,chapterNumber,context.threads,operations,context.characterStates,characterOperations);if(body.repairDraftId){data=structuredClone(bound.data);if(body.repairScope==='summary')data.summary=result.alignment.summary;}
 const metrics=jobs.metrics(),generation={pipeline:'events-first',attempts:1,modelCalls:result.modelCalls,normalizations:[],automaticRepairs:result.repairUsed?1:0,...metrics};
 if(body.repairDraftId){generation.localRepairs=[{scope:body.repairScope,changedPaths:body.repairScope==='summary'&&data.summary!==bound.data.summary?['summary']:[],threadIds:operations.map(o=>o.id)}];generation.reusedDraftId=bound.id;}
 const candidate={label:'第'+chapterNumber+'章 · '+data.title,fields:fields(data),data,review:review(data),generation};if(body.repairDraftId)validateCandidate(state,candidate);unchanged();return commit([candidate]);
}
function validateCandidate(state,candidate){const data=candidate.data;if(data.schemaVersion!==2)return;const base=stateBefore(state,data.chapterNumber);if(data.workflow?.status!=='ready')error('候选尚未完成正文对齐，不能采用。',409);if(candidate.fields.content!==data.content||candidate.fields.title!==data.title||candidate.fields.summary!==data.summary)error('候选正文与显示字段不一致');approveStoryChapter(base,unpack(data),{authorReviewed:true});if(digest(definitionRegistry(data.workflow.plan.events))!==digest(data.entityRegistry||[]))error('实体身份登记不等于其来源事件');const previous=chapters(state).filter(a=>a.data.chapterNumber<data.chapterNumber).at(-1)?.data,prior=previous?.threads||[];if(digest(projectThreads(prior,data.threadPlan,data.chapterNumber,data.workflow.alignment,data.content))!==digest(data.threads))error('伏笔状态不等于其已对齐方案');if(digest(projectCharacterStates(previous?.characterStates||[],data.characterPlan||[],data.workflow.alignment,data.content))!==digest(data.characterStates||[]))error('人物心理状态不等于其已对齐安排');}
function editData(stored,incoming){
 const clean=structuredClone(incoming),allowed=['title','content','summary'];for(const key of Object.keys(clean))if(!allowed.includes(key)&&(!Object.hasOwn(stored.data,key)||digest(clean[key])!==digest(stored.data[key])))error('事件、状态与伏笔为只读计算结果，请通过生成或重核修改。');
 if(Object.keys(clean).sort().join(',')!==Object.keys(stored.data).sort().join(','))error('不能增加或删去章节资料字段');
 for(const key of allowed)if(typeof clean[key]!=='string'||!clean[key].trim()||clean[key].length>(key==='content'?120000:10000))error('标题、正文或摘要无效');
 if(clean.content!==stored.data.content){clean.workflow.status='needs_review';clean.workflow.reason='正文已编辑，需固定正文重核';clean.workflow.contentHash=digest(clean.content);clean.workflow.alignment=null;delete clean.workflow.groundedEvents;delete clean.workflow.proseSegments;clean.storyState=null;}
 return {...stored,data:clean,fields:fields(clean),review:review(clean)};
}
module.exports={generate,validateCandidate,editData,stateBefore,definitionRegistry};
