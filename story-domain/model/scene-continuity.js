// A source-bound working record, not a second world simulator or model review.
// The program verifies identity and literal provenance; it does not infer facts.
const kinds=['time','deadline','knowledge','object','access'];
const states=['observed','reported','uncertain'];
const fields=['id','kind','knowerId','status','sourceId','quote','value','origin'];
const anchorSchema={type:'object',additionalProperties:false,required:fields,properties:{id:{type:'string'},kind:{type:'string',enum:kinds},knowerId:{type:['string','null'],description:'仅knowledge填写知情人物ID；time、deadline、object、access必须为null，不填写物品持有人。'},status:{type:'string',enum:states},value:{type:'string',description:'当前具体状态或该人物所知的命题。保留数量、所在位置、来源与不确定性；不是一句事件标题。'},sourceId:{type:'string'},quote:{type:'string'}}};
const {digest}=require('../kernel/state');
const selectionProperties=Object.fromEntries(['kind','knowerId','status','value'].map(k=>[k,anchorSchema.properties[k]]));
const sceneSchema={type:'object',additionalProperties:false,required:['content','chapterComplete'],properties:{content:{type:'string'},chapterComplete:{type:'boolean'}}};
const revisionSchema={type:'object',additionalProperties:false,required:['content'],properties:{content:{type:'string'}}};
// A project writer authorizes one specific successor, not an unbounded retry
// of the chapter. This replaces the boolean on the wire; it is not a planner.
const taskSceneSchema={type:'object',additionalProperties:false,required:['content','nextScene'],properties:{content:{type:'string'},nextScene:{type:['string','null'],maxLength:400,description:'本章紧接原文尚需写的一场具体行动或问题；只交接意图，不预定人物答复或结果。已有自然停章落点则null，未来待办可以留给后章。'}}};
const responseSchema={type:'object',additionalProperties:false,required:['content','pendingProposal','chapterComplete'],properties:{...sceneSchema.properties,pendingProposal:{type:['string','null'],description:'下一轮仍需回应的一个具体提议，逐字引用本轮content中的一段单行原文；可以有提议后的动作描写。没有则null；有待回应提议时chapterComplete必须false。'}}};
const fail=message=>{throw Error('场景交接：'+message);};
function sources(prepared){
 const a=prepared.material.authorContext;if(!a)return [];
 return [
  {id:'brief',kind:'author',timeBasis:'author-reference',content:prepared.material.setting},
  ...a.world.map(w=>({id:'world:'+w.assetId,kind:'author',timeBasis:'author-reference',content:JSON.stringify(w.data)})),
  ...(a.characters||[]).flatMap(c=>Object.entries(c.authorProfile).map(([field,value])=>({id:'character:'+c.assetId+'/'+field,kind:'dossier',timeBasis:'author-reference',ownerRef:c.assetId,field,scope:'作者已采用人物资料；owner是资料所属人物，不自动等于文中每个动作的执行者或他人的知情。叙述中明确的行为者、对象、原话及条件以本段为准。',content:typeof value==='string'?value:JSON.stringify(value)}))),
  ...a.acceptedChapters.map(c=>({id:'chapter:'+c.assetId,kind:'prose',chapterNumber:c.number,content:c.content}))
 ];
}
function validate(rows,sourceList,actors){
 if(!Array.isArray(rows)||rows.length>80)fail('记录须为至多80项的列表');
 const sourceMap=new Map(sourceList.map(s=>[s.id,s])),ids=new Set();
 for(const r of rows){
  if(!r||Object.keys(r).sort().join(',')!==[...fields].sort().join(','))fail('记录字段无效');
  if(typeof r.id!=='string'||!r.id.trim()||r.id.length>100||ids.has(r.id))fail('记录编号重复或无效');ids.add(r.id);
  if(typeof r.value!=='string'||!r.value.trim()||r.value.length>800)fail('当前状态须为明确且有界的命题');
  if(!kinds.includes(r.kind)||!states.includes(r.status))fail('记录类别或信息性质无效');
  if(r.knowerId!==null&&!actors.includes(r.knowerId))fail('知情人物不属于本项目');
  if(r.kind==='knowledge'&&!r.knowerId||r.kind!=='knowledge'&&r.knowerId!==null)fail('知情须归属一个人物，物品与时间不能冒充人物知情');
  const source=sourceMap.get(r.sourceId);
  if(!source||typeof r.quote!=='string'||!r.quote.trim()||r.quote.length>12000||!source.content.includes(r.quote))fail('记录缺少本项目逐字出处');
  if(r.kind==='deadline'){const o=r.origin,os=sourceMap.get(o?.sourceId);if(!o||Object.keys(o).sort().join(',')!=='quote,sourceId,value'||typeof o.value!=='string'||!o.value.trim()||typeof o.quote!=='string'||!o.quote.trim()||!os?.content.includes(o.quote))fail('期限缺少原始起算出处');}else if(r.origin!==null)fail('只有期限保存独立起算出处');
  if(r.kind==='knowledge'&&source.kind!=='prose')fail('作者设定不能直接成为人物已知');
 }
 return structuredClone(rows);
}

function units(prepared,segments=[]){return [...sources(prepared),...segments.map((s,i)=>({id:'scene:'+(i+1),kind:'prose',currentDraft:true,content:s.content}))].flatMap(s=>{
 const texts=s.id.startsWith('world:')
  ?Object.entries(JSON.parse(s.content)).map(([key,value])=>JSON.stringify({[key]:value}).slice(1,-1))
  :s.content.split(/\n\s*\n/).filter(t=>t.trim());
 return texts.map((text,i)=>({id:s.id+'#'+(i+1),sourceId:s.id,kind:s.kind,timeBasis:s.timeBasis,chapterNumber:s.chapterNumber,...(s.currentDraft?{currentDraft:true}:{}),...(s.ownerRef?{ownerRef:s.ownerRef,field:s.field,scope:s.scope}:{}),text}));
});}
function seedPrompt(prepared){
 const sourceList=sources(prepared),catalog=units(prepared);
 const allowedKinds=sourceList.some(s=>s.kind==='prose')?kinds:kinds.filter(k=>k!=='knowledge');
 const documents=sourceList.filter(s=>s.kind!=='dossier').map(s=>({sourceId:s.id,kind:s.kind,...(s.chapterNumber!==undefined?{chapterNumber:s.chapterNumber}:{}),...(s.timeBasis?{timeBasis:s.timeBasis}:{}),passages:catalog.filter(u=>u.sourceId===s.id).map(u=>({unitId:u.id,text:u.text}))}));
 const templates=require('./prompt-templates');
 return templates.build('read',{documents,allowedKinds,actors:prepared.material.canon.characters.map(p=>({id:p.ref,name:p.name})),anchorsTask:templates.instructions.readSelection},{type:'object',additionalProperties:false,required:['anchors'],properties:{anchors:{type:'array',maxItems:80,items:{type:'object',additionalProperties:false,required:['kind','knowerId','status','value','unitId'],properties:{...Object.fromEntries(['kind','knowerId','status','value'].map(k=>[k,selectionProperties[k]])),kind:{enum:allowedKinds},unitId:{type:'string'}}}}}});
}
function parseSeed(value,prepared){if(!value||Object.keys(value).join(',')!=='anchors'||!Array.isArray(value.anchors))fail('资料读取格式无效');const catalog=new Map(units(prepared).map(u=>[u.id,u]));return validate(value.anchors.map(row=>{if(!row||Object.keys(row).sort().join(',')!=='kind,knowerId,status,unitId,value')fail('资料选择字段无效');const {unitId,...r}=row,u=catalog.get(unitId);if(!u)fail('选择的原文段落不存在');return {...r,id:'record-'+digest([unitId,r.kind,r.knowerId,r.value]).slice(0,16),sourceId:u.sourceId,quote:u.text,origin:r.kind==='deadline'?{sourceId:u.sourceId,quote:u.text,value:r.value}:null};}),sources(prepared),prepared.material.canon.characters.map(p=>p.ref));}
function compileScene(value,sourceId,{responsePlanning=false,taskContinuation=false,wholeRevision=false}={}){
 if(wholeRevision){
  if(!value||Object.keys(value).join(',')!=='content'||typeof value.content!=='string'||!value.content.trim())fail('完整章修订只返回content正文，不返回场面接续或故事完成标记');
  const content=value.content;
  return {content,chapterComplete:true,completionContract:'whole-body-revision',handoff:{sourceId,content,contentHash:digest(content)},draftIntroductions:[],openQuestions:[]};
 }
 if(taskContinuation&&!responsePlanning){
  if(!value||Object.keys(value).sort().join(',')!=='content,nextScene'||typeof value.content!=='string'||!value.content.trim()||!(value.nextScene===null||typeof value.nextScene==='string'&&value.nextScene.trim()&&value.nextScene.length<=400))fail('正文与下一场任务格式无效；自然停章须明确返回nextScene=null');
  const content=value.content;
  return {content,nextScene:value.nextScene,chapterComplete:value.nextScene===null,handoff:{sourceId,content,contentHash:digest(content)},draftIntroductions:[],openQuestions:[]};
 }
 if(!value||Object.keys(value).sort().join(',')!==(responsePlanning?'chapterComplete,content,pendingProposal':'chapterComplete,content')||typeof value.content!=='string'||!value.content.trim()||typeof value.chapterComplete!=='boolean')fail('正文或完成标记格式无效');
 if(responsePlanning&&value.pendingProposal!==null&&(typeof value.pendingProposal!=='string'||!value.pendingProposal.trim()||value.pendingProposal.includes('\n')||!value.content.includes(value.pendingProposal)||value.chapterComplete))fail('待回应提议须为本轮正文中的逐字单行，且本章尚未完成；不补造或改写提议');
 const content=value.content;
 return {content,chapterComplete:value.chapterComplete,...(responsePlanning?{pendingProposal:value.pendingProposal}:{}),handoff:{sourceId,content,contentHash:digest(content)},draftIntroductions:[],openQuestions:[]};
}
// Select literal evidence once, including every source used by the date aid.
// Preserve the author's narrative order, including flashbacks, rather than the
// reader's classification order or a chronological sort of inferred dates.
function project(anchors,prepared,segments=[],storyClock=null){
 const snapshotContext=prepared.material.authorContext?.snapshotContext;
 if(snapshotContext){
  const recent=segments.at(-1);
  return {
   startingEvidence:{asOf:prepared.material.authorContext.acceptedChapters.at(-1)?.assetId||'story-opening',scope:snapshotContext.scope,coverage:snapshotContext.coverage,passages:snapshotContext.passages.map(p=>({sourceId:p.sourceId,chapterNumber:p.number,paragraph:p.paragraph,revision:p.revision,quote:p.text}))},
   world:sources(prepared).filter(s=>s.kind==='author'&&s.id!=='brief'),
   history:{scope:'本章已写原文，不是后续计划。',sources:segments.slice(0,-1)},
   liveScene:recent?{sourceId:'scene:'+segments.length,content:recent.content,contentHash:digest(recent.content)}:null
  };
 }
 const catalog=sources(prepared),world=catalog.filter(s=>s.kind==='author'&&s.id!=='brief');
  const fullProse=prepared.material.authorContext?.sourceProjection==='all-accepted-prose';
 const sourceMap=new Map(catalog.map(s=>[s.id,s])),sourceOrder=new Map(catalog.map((s,i)=>[s.id,i]));
 const unitCatalog=units(prepared),selected=new Map(),paragraphPositions=new Map(),unitPositions=new Map();
 for(const source of catalog.filter(s=>s.kind==='prose')){
  let cursor=0;
  for(const unit of unitCatalog.filter(u=>u.sourceId===source.id)){
   const offset=source.content.indexOf(unit.text,cursor),key=JSON.stringify([source.id,unit.text]);cursor=offset+unit.text.length;
   const position={unitId:unit.id,offset};unitPositions.set(unit.id,position);
   if(!paragraphPositions.has(key))paragraphPositions.set(key,position);
  }
 }
 const add=(source,quote,position=null)=>{
  const paragraph=position||paragraphPositions.get(JSON.stringify([source.id,quote])),unit=unitCatalog.find(u=>u.sourceId===source.id&&u.text===quote);
  const offset=paragraph?.offset??source.content.indexOf(quote);
  const key=JSON.stringify([source.id,offset,quote]);if(selected.has(key))return;
  const unitId=paragraph?.unitId||unit?.id;
  selected.set(key,{sourceId:source.id,...(unitId?{unitId}:{}),offset,kind:source.kind,timeBasis:source.timeBasis,chapterNumber:source.chapterNumber,quote});
 };
 const include=reference=>{
  const source=sourceMap.get(reference?.sourceId),quote=reference?.quote;
  if(!source||typeof quote!=='string'||!quote.trim()||!source.content.includes(quote))fail('章初阅读记录与本项目原文资料不符');
  if(source.kind==='prose'&&!fullProse){
   const opening=unitCatalog.find(u=>u.sourceId===source.id);if(opening)add(source,opening.text);
   add(source,quote);
  }
  // Author documents are already present in full, including their field names.
 };
 const contains=(v,text)=>typeof v==='string'?v===text:!!v&&typeof v==='object'&&Object.values(v).some(x=>contains(x,text));
 const brief=catalog.find(s=>s.id==='brief');
 if(brief&&!world.some(w=>contains(JSON.parse(w.content),brief.content)))add(brief,brief.content);
 for(const r of anchors){include(r);if(r.origin)include(r.origin);}
 if(storyClock){
  if(prepared.projectId&&storyClock.projectId!==prepared.projectId)fail('故事时钟不属于本项目');
  // Explicit clocks in source-less synthetic/direct tasks remain valid. With
  // an author archive present, no absent or altered evidence can be ignored.
  if(catalog.length){
   for(const a of storyClock.anchors)include(a.source);
   for(const c of storyClock.commitments){include(c.origin.source);include(c.source);for(const r of c.revisions)include(r.source);}
  }
 }
 const pastScenes=segments.slice(0,-1).map((s,i)=>({id:'scene:'+(i+1),kind:'prose',currentDraft:true,content:s.content}));
 const recent=segments.at(-1),lastChapter=catalog.filter(s=>s.kind==='prose').at(-1);
  // Active project writers already read every accepted chapter. Preserve its
  // exact full text once instead of repeating source metadata per paragraph.
  // Reader unit IDs and reference validation remain independent of this view.
  if(fullProse){
   for(const source of catalog.filter(s=>s.kind==='prose'))selected.set(JSON.stringify([source.id,0,source.content]),{sourceId:source.id,offset:0,kind:source.kind,chapterNumber:source.chapterNumber,quote:source.content});
  }else{
   // Generic compatibility retains selected older evidence and the latest
   // chapter's complete paragraph projection, including stable unit IDs.
   for(const unit of unitCatalog.filter(u=>u.kind==='prose'&&u.sourceId===lastChapter?.id))add(sourceMap.get(unit.sourceId),unit.text,unitPositions.get(unit.id));
  }
 const passages=[...selected.values()].sort((a,b)=>sourceOrder.get(a.sourceId)-sourceOrder.get(b.sourceId)||a.offset-b.offset||a.quote.length-b.quote.length);
 return {
  startingEvidence:{asOf:lastChapter?.id||'story-opening',scope:'章初原文依据，保持原章节与段落叙述顺序；相对时间属于原段落语境，章号不是天数。人物说法仍是说法，后续实际动作以已写正文为准。',passages},
  history:{scope:'本章较早场景全文。',sources:pastScenes},world,
  liveScene:recent?{sourceId:'scene:'+segments.length,content:recent.content,contentHash:digest(recent.content),scope:'刚完成的正文；含实际动作及其叙述时间，接续以此原文为准。'}:null
 };
}
module.exports={sources,validate,seedPrompt,parseSeed,project,units,compileScene,sceneSchema,taskSceneSchema,revisionSchema,responseSchema};
