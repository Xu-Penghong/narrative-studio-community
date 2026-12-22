// Story direction is a proposed interpretation and future outline, never a
// character's knowledge, an event log, or permission to rewrite accepted prose.
const {createState,digest,entityId}=require('../kernel/state');
const vocabulary=require('../kernel/vocabulary');
const templates=require('./prompt-templates');
const archive=require('./source-archive');
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===[...keys].sort().join(',');
function check(ok,message){if(!ok)throw Error('故事统筹：'+message);}
function text(value,label){check(typeof value==='string'&&value.trim()&&value.length<=120000,label+'须为完整非空文本');}
function plans(data){return data?.arcs?.flatMap(a=>a.units?.flatMap(u=>u.chapters||[])||[])||[];}
const closureSchema={type:'object',additionalProperties:false,required:['question','choice','leaveOpen'],properties:{
 question:{type:'string',description:'本篇必须在正文中回答的一项核心疑点。'},
 choice:{type:'string',description:'主人公必须实际面对的一个两难及其代价，不预定选择。'},
 leaveOpen:{type:'array',maxItems:3,items:{type:'string'},description:'无需在本篇解决、可以省略或留白的次要线索。'}
}};
const movementSchema={type:'object',additionalProperties:false,required:['action','landing'],properties:{
 action:{type:'string',description:'一个直接推动本章目标的主要行动。'},
 landing:{type:'string',description:'这个行动需要改变的处境，实际回应和代价留给正文。'}
}};
const brief=entry=>typeof entry==='string'&&entry.trim()&&entry.length<=500;
const continuityFields={
 timeline:{time:{type:'string',description:'上章接续所处的已发生时刻，保留原文可确认的时间精度。'}},
 deadlines:{
  commitment:{type:'string',description:'关乎主线的期限及适用事项，保留明确的约定人和条件。'},
  agreedAt:{type:['string','null'],description:'作出有效约定或改约的时间，原文不明则null。'},
  dueAt:{type:'string',description:'原文约定的到期时间或相对期限，保留起算依据，不重新起算。'}
 },
 promises:{promise:{type:'string',description:'谁向谁承诺了什么，以及正文尚欠的结果或后果。'}}
};
const listLimits={deadlines:3,promises:3};
const objectLimits={objects:4,knowledge:6};
const objectKeyPattern=new RegExp(vocabulary.identifiers.entity.pattern);
const knowledgeChannels=['read','observed','told'];
const knowledgeFields={
 personId:{type:'string'},kind:{enum:vocabulary.factKinds},via:{enum:knowledgeChannels},
 claim:{type:'string',description:'此人实际读到、观察到或听到的内容，保留说法、推测和未获证实的性质。'}
};
const pivotalFields={
 objects:{
  key:{type:'string',pattern:vocabulary.identifiers.entity.pattern,description:'稳定的作品内物件键；重现同一物件时复用priorPivotal的键，区分同名的不同原件。'},
  label:{type:'string',description:'可以区分原件的简短名称。'},kind:{enum:vocabulary.objectKinds},scope:{enum:['current','historical']},
  custody:{type:['string','null'],description:'实际保管人的已登记人物编号。原文不明或人物未登记时为null。'},
  placement:{type:['string','null'],description:'原文最后能确认的存放或携带位置；不明则null。'},
  condition:{type:['string','null'],description:'原文最后能确认的外观或状态，如是否封口；不明则null。'}
 },
 knowledge:{objectKey:{type:'string'},...knowledgeFields}
};
const possibleOutcomeFields={question:{type:'string'},options:{type:'array',minItems:2,maxItems:3,items:{type:'string'}}};
function closure(value){
 check(exact(value,['question','choice','leaveOpen']),'全篇收束须明确疑点、取舍与留白');
 check(brief(value.question)&&brief(value.choice),'核心疑点与取舍须各用一项简明文字表达');
 check(Array.isArray(value.leaveOpen)&&value.leaveOpen.length<=3&&value.leaveOpen.every(brief),'次要留白最多三项');
 return value;
}
function sources(state){
 check(state?.project&&typeof state.project.id==='string'&&Array.isArray(state.assets),'作品来源无效');
 check(new Set(state.assets.map(a=>a.id)).size===state.assets.length,'作品资产编号重复');
 const chapters=state.assets.filter(a=>a.type==='chapter').sort((a,b)=>a.data?.chapterNumber-b.data?.chapterNumber);
 if(!chapters.length)return null;
 check(chapters.every((a,i)=>a.data?.chapterNumber===i+1&&!a.stale),'正式前文章号不连续或待修订');
 for(const chapter of chapters){text(chapter.data.content,'正式章节正文');check(chapter.fields?.content===chapter.data.content,'正式章节正文与字段不同步');}
 const outlines=state.assets.filter(a=>a.type==='outline');
 check(outlines.length===1&&outlines[0].data&&!outlines[0].stale,'需要唯一且有效的正式大纲');
 const outline=outlines[0],total=state.novelSettings?.totalChapters,words=state.novelSettings?.wordsPerChapter;
 check(Number.isSafeInteger(total)&&total>=1&&total<=100&&Number.isSafeInteger(words)&&words>=400&&words<=6000,'章数或篇幅目标无效');
 check(plans(outline.data).length===total&&plans(outline.data).every((p,i)=>p.number===i+1),'正式大纲章号与写作设置不同步');
 check(chapters.length<total,'全部计划章节已经采用，没有未写章可统筹');
 const people=state.assets.filter(a=>a.type==='character');
 check(people.length>0&&people.every(a=>typeof a.id==='string'&&a.id.trim()),'缺少正式人物注册表');
 const documents=archive.documents({material:{authorContext:{acceptedChapters:chapters.map(a=>({assetId:a.id,revision:a.revision||1,number:a.data.chapterNumber,title:a.data.title,content:a.data.content}))}}});
 return {outline,chapters,documents,total,words,characterIds:people.map(a=>a.id),throughChapter:chapters.length,
  snapshotContext:require('./story-snapshots').context(state,chapters,{people:plans(outline.data)[chapters.length]?.characterIds||[],query:plans(outline.data)[chapters.length]?.goal||''}),
  sourceChapters:chapters.map(a=>({assetId:a.id,revision:a.revision||1,number:a.data.chapterNumber,contentHash:digest(a.data.content)}))};
}
function future(data,source){
 check(exact(data,['summary','chapters']),'后续大纲只能含summary和chapters');text(data.summary,'全篇方向');
 check(Array.isArray(data.chapters)&&data.chapters.length===source.total-source.throughChapter,'未写章数不完整');
 for(const [index,chapter] of data.chapters.entries()){
  check(exact(chapter,['number','title','goal','characterIds','plotPoints']),'未写章节点字段越界或缺失');
  check(chapter.number===source.throughChapter+index+1,'未写章号须连续完整且不能改写已采用章');
  text(chapter.title,'章节标题');text(chapter.goal,'章节方向');
  check(Array.isArray(chapter.characterIds)&&new Set(chapter.characterIds).size===chapter.characterIds.length&&chapter.characterIds.every(id=>source.characterIds.includes(id)),'大纲人物引用不属于当前项目或重复');
  check(Array.isArray(chapter.plotPoints),'章节方向须为文本列表');for(const point of chapter.plotPoints)text(point,'章节方向');
 }
 return data;
}
function progress(rows,source){
 check(Array.isArray(rows)&&rows.length>=1&&rows.length<=6,'进展须为1–6项有原文依据的解释');
 const seen=new Set();
 for(const row of rows){
  check(exact(row,['chapterNumber','quote','change']),'进展字段越界或缺失');
  const chapter=source.chapters.find(a=>a.data.chapterNumber===row.chapterNumber);
  check(chapter,'进展引用了非正式前文章号');text(row.quote,'进展引文');text(row.change,'进展解释');
  check(chapter.data.content.includes(row.quote),'进展引文须逐字存在于对应章正式正文');
  const key=digest([row.chapterNumber,row.quote,row.change]);check(!seen.has(key),'进展条目重复');seen.add(key);
 }
 return rows;
}
function bindParagraph(row,source,label){
 const doc=source.documents.find(d=>d.sourceId===row.sourceId);
 const quote=doc&&Number.isSafeInteger(row.paragraph)?doc.paragraphs[row.paragraph-1]:undefined;
 check(typeof quote==='string'&&quote.trim(),label+'引用的原文章节或段落不存在');
 return {chapterNumber:doc.number,quote};
}
function boundParagraph(row,source,label){
 check(typeof row.quote==='string'&&row.quote.trim()&&source.documents.some(doc=>doc.number===row.chapterNumber&&doc.paragraphs.includes(row.quote)),label+'须引用对应章的完整原文段落');
 return row;
}
function knownDeadlines(source){
 const previous=previousBundle(source);
 return previous?.schemaVersion>=5?previous.continuity.deadlines:[];
}
function deadlineId(row){
 return 'cutoff-'+digest([row.chapterNumber,row.paragraph,row.quote,row.commitment]).slice(0,20);
}
function newerDeadlineEvidence(row,previous,source){
 return row.chapterNumber===source.throughChapter&&row.chapterNumber>previous.chapterNumber;
}
function stableDeadlines(entries,source,native,bind){
 const known=knownDeadlines(source);
 const byId=new Map(known.map(item=>[item.id,item]));
 const rows=entries.map(entry=>{
  if(!native){
   check(entry&&typeof entry.id==='string','期限缺少稳定编号');
   const {id,...fields}=entry;
   const row=bind(fields);
   const previous=byId.get(id);
   const valid=previous
    ?digest(previous)===digest(entry)||newerDeadlineEvidence(row,previous,source)&&row.commitment===previous.commitment&&row.agreedAt===previous.agreedAt
    :id===deadlineId(row);
   check(valid,'期限编号与原文来源不符');
   return {id,...row};
  }
  if(exact(entry,['id'])){
   const prior=byId.get(entry.id);
   check(prior,'只能沿用已登记的期限编号');
   return prior;
  }
  if(exact(entry,['id','sourceId','paragraph','dueAt'])){
   const prior=byId.get(entry.id);
   check(prior,'只能修改已登记的期限');
   const row=bind({sourceId:entry.sourceId,paragraph:entry.paragraph,commitment:prior.commitment,agreedAt:prior.agreedAt,dueAt:entry.dueAt});
   check(newerDeadlineEvidence(row,prior,source),'变更期限须引用新采用正文中的依据');
   return {id:prior.id,...row};
  }
  const row=bind(entry);
  const sameSource=known.filter(prior=>prior.chapterNumber===row.chapterNumber&&prior.paragraph===row.paragraph);
  const sameTerms=sameSource.find(prior=>prior.commitment===row.commitment);
  if(sameTerms||sameSource.length===1)return sameTerms||sameSource[0];
  check(!known.length||row.chapterNumber===source.throughChapter&&!sameSource.length,'旧出处的期限请引用已登记编号');
  return {id:deadlineId(row),...row};
 });
 check(new Set(rows.map(row=>row.id)).size===rows.length,'同一期限只能保留一条记录');
 return rows;
}
function continuity(value,source,{native=false,version=4}={}){
 check(exact(value,Object.keys(continuityFields)),'跨章接续须区分已发生时刻、期限与待交代承诺');
 const row=(entry,key,label)=>{
  const fields=Object.keys(continuityFields[key]);
  const indexed=key==='deadlines'&&version>=5;
  const reference=native?['sourceId','paragraph']:indexed?['chapterNumber','paragraph','quote']:['chapterNumber','quote'];
  check(exact(entry,[...reference,...fields]),label+'字段越界或缺失');
  for(const field of fields)check(brief(entry[field])||field==='agreedAt'&&entry[field]===null,label+'须保留原文支持的简明表达');
  if(native)return {...bindParagraph(entry,source,label),...(indexed?{paragraph:entry.paragraph}:{}),...Object.fromEntries(fields.map(field=>[field,entry[field]]))};
  if(indexed)check(Number.isSafeInteger(entry.paragraph)&&entry.paragraph>=1&&source.documents.some(doc=>doc.number===entry.chapterNumber&&doc.paragraphs[entry.paragraph-1]===entry.quote),'关键期限须引用对应章的原文段落及其编号');
  return boundParagraph(entry,source,label);
 };
 const list=(key,label)=>{
  const entries=value[key];
  check(Array.isArray(entries)&&entries.length<=listLimits[key],label+'须为至多三项的列表');
  const bound=key==='deadlines'&&version>=5
   ?stableDeadlines(entries,source,native,entry=>row(entry,key,label))
   :entries.map(entry=>row(entry,key,label));
  const texts=bound.map(entry=>(entry.commitment??entry.promise).trim());
  check(new Set(texts).size===texts.length,label+'条目重复');
  return bound;
 };
 return {
  timeline:value.timeline===null?null:row(value.timeline,'timeline','已发生时刻'),
  deadlines:list('deadlines','关键期限'),
  promises:list('promises','待交代承诺')
 };
}
function pivotal(value,source,{version=4,native=false}={}){
 check(exact(value,Object.keys(pivotalFields)),'关键物件与人物知情须分开表达');
 const indexed=version>=5;
 const reference=native?['sourceId','paragraph']:indexed?['chapterNumber','paragraph','quote']:['chapterNumber','quote'];
 const evidenceKey=row=>`${row.chapterNumber}:${row.paragraph}`;
 const rows=(key,label)=>{
  check(Array.isArray(value[key])&&value[key].length<=objectLimits[key],label+'条目过多或格式无效');
  return value[key].map(entry=>{
   const fields=Object.keys(indexed&&native&&key==='knowledge'?knowledgeFields:pivotalFields[key]);
   check(exact(entry,[...reference,...fields]),label+'字段越界或缺失');
   if(native)return {...bindParagraph(entry,source,label),...(indexed?{paragraph:entry.paragraph}:{}),...Object.fromEntries(fields.map(field=>[field,entry[field]]))};
   if(!indexed)return boundParagraph(entry,source,label);
   check(Number.isSafeInteger(entry.paragraph)&&entry.paragraph>=1&&typeof entry.quote==='string'&&entry.quote.trim()&&source.documents.some(doc=>doc.number===entry.chapterNumber&&doc.paragraphs[entry.paragraph-1]===entry.quote),label+'须引用对应章的原文段落及其编号');
   return entry;
  });
 };
 const objects=rows('objects','关键物件'),byKey=new Map(),byEvidence=new Map();
 for(const row of objects){
  check(typeof row.key==='string'&&objectKeyPattern.test(row.key)&&!byKey.has(row.key),'关键物件编号无效或重复');
  check(brief(row.label)&&vocabulary.objectKinds.includes(row.kind)&&['current','historical'].includes(row.scope),'关键物件名称、类型或时代范围无效');
  check(row.custody===null||source.characterIds.includes(row.custody),'关键物件保管人不属于当前项目');
  check([row.placement,row.condition].every(value=>value===null||brief(value)),'关键物件位置或状态须为简明原文解释或未知');
  byKey.set(row.key,row);
  if(indexed){
   const evidence=evidenceKey(row);
   byEvidence.set(evidence,byEvidence.has(evidence)?null:row);
  }
 }
 const claims=new Set();
 const knowledge=rows('knowledge','人物知情').map(row=>{
  check(source.characterIds.includes(row.personId),'人物知情须引用本项目人物');
  check(vocabulary.factKinds.includes(row.kind)&&knowledgeChannels.includes(row.via)&&brief(row.claim),'人物知情内容、来源方式或确定性无效');
  const citedObject=byEvidence.get(evidenceKey(row));
  const associate=citedObject&&(row.via!=='read'||vocabulary.readableKinds.includes(citedObject.kind));
  const objectKey=indexed?(associate?citedObject.key:null):row.objectKey;
  if(indexed)check(native||row.objectKey===objectKey,'人物知情与物件须以同一原文段落绑定');
  else{
   check(byKey.has(objectKey),'人物知情须引用本次关键物件');
   check(row.via!=='read'||vocabulary.readableKinds.includes(byKey.get(objectKey).kind),'阅读须引用可读文书或记录');
  }
  const key=digest([objectKey,row.personId,row.claim.trim()]);
  check(!claims.has(key),'人物知情条目重复');claims.add(key);
  return indexed&&native?{...row,objectKey}:row;
 });
 return {objects,knowledge};
}
function possibleOutcomes(value,source){
 if(value===null)return value;
 check(source.throughChapter+1===source.total,'未发生走向只用于终章的开放问题');
 check(exact(value,Object.keys(possibleOutcomeFields))&&brief(value.question),'未发生走向须列出一个仍开放的问题');
 check(Array.isArray(value.options)&&value.options.length>=2&&value.options.length<=3&&value.options.every(brief)&&new Set(value.options.map(option=>option.trim())).size===value.options.length,'未发生走向须列出两至三个不同的可能结果');
 return value;
}
// Project only the selected continuity facts. Source-bound wording and old
// objects stay in the handoff, while the kernel receives project identities.
function projectPivotal(state,packet,characters,{version=4}={}){
 const projectId=state.project.id;
 if(!packet)return createState({projectId,characters,locations:[],objects:[],facts:[]});
 const selected=pivotal(packet,sources(state),{version});
 const objectsByKey=new Map(selected.objects.filter(row=>row.scope==='current').map(row=>[row.key,{
  id:entityId(projectId,'object',row.key),name:row.label,kind:row.kind,
  custody:row.custody===null?{status:'unknown',characterId:null}:{status:'known',characterId:row.custody},
  placement:{kind:'unknown',characterId:null,locationId:null}
 }]));
 const knownBy=new Map(characters.map(row=>[row.id,new Set(row.knownFactIds)]));
 const factsById=new Map();
 for(const row of selected.knowledge){
  const id=entityId(projectId,'fact',digest([row.objectKey,row.kind,row.via,row.claim]));
  const readObject=row.via==='read'?objectsByKey.get(row.objectKey):undefined;
  factsById.set(id,{id,text:row.claim,kind:row.kind,locationId:null,...(readObject?{sourceObjectId:readObject.id}:{})});
  knownBy.get(row.personId).add(id);
 }
 return createState({projectId,characters:characters.map(row=>({...row,knownFactIds:[...knownBy.get(row.id)]})),locations:[],objects:[...objectsByKey.values()],facts:[...factsById.values()]});
}
function parse(data,source){
 if(exact(data,['progress','adjustment','outline','closure','possibleOutcomes']))return parsePatch(data,source);
 check(exact(data,['progress','adjustment','outline','closure','continuity','pivotal','possibleOutcomes']),'统筹返回字段越界或缺失');
 check(Array.isArray(data.progress)&&data.progress.length>=1&&data.progress.length<=6,'进展须为1–6项有原文依据的解释');
 const bound=data.progress.map(row=>{
  check(exact(row,['sourceId','paragraph','change']),'进展只选择sourceId和paragraph并说明change');
  text(row.change,'进展解释');
  return {...bindParagraph(row,source,'进展'),change:row.change};
 });
 progress(bound,source);text(data.adjustment,'方向说明');closure(data.closure);
 check(exact(data.outline,['summary','chapters'])&&Array.isArray(data.outline.chapters),'后续大纲格式不符');
 const chapters=data.outline.chapters.map(chapter=>{
  check(exact(chapter,['number','title','goal','characterIds','movement']),'未写章须以movement提交一次行动和落点');
  const {movement,...chapterPlan}=chapter;
  check(exact(movement,['action','landing']),'章内推进须明确行动和落点');
  return {...chapterPlan,plotPoints:[movement.action,movement.landing]};
 });
 const outline=future({summary:data.outline.summary,chapters},source);
 const chapterLandings=Object.fromEntries(chapters.map(chapter=>[chapter.number,chapter.plotPoints[1]]));
 return {...data,outline,chapterLandings,progress:bound,continuity:continuity(data.continuity,source,{native:true,version:5}),
  pivotal:pivotal(data.pivotal,source,{native:true,version:5}),possibleOutcomes:possibleOutcomes(data.possibleOutcomes,source)};
}
function schema(outline,source){
 check(outline&&outline.type==='object'&&outline.properties?.summary&&outline.properties?.chapters,'缺少应用层提供的未写大纲协议');
 const scopedOutline=structuredClone(outline);
 const chapter=scopedOutline.properties.chapters.items;
 delete chapter.properties.plotPoints;
 chapter.properties.movement=movementSchema;
 chapter.required=chapter.required.map(key=>key==='plotPoints'?'movement':key);
 const object=properties=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
 const paragraphRef={sourceId:{type:'string',enum:source.documents.map(d=>d.sourceId)},paragraph:{type:'integer',minimum:1,maximum:Math.max(...source.documents.map(d=>d.paragraphs.length))}};
 const scopedRow=fields=>object({...paragraphRef,...fields});
 const scopedList=key=>({type:'array',maxItems:listLimits[key],items:scopedRow(continuityFields[key])});
 const deadlineRecords=scopedList('deadlines');
 const known=knownDeadlines(source);
 if(known.length){
  const id={type:'string',enum:known.map(row=>row.id)};
  deadlineRecords.items={anyOf:[object({id}),object({id,...paragraphRef,dueAt:continuityFields.deadlines.dueAt}),deadlineRecords.items]};
 }
 return {name:'novel_story_direction',strict:true,schema:object({
  progress:{type:'array',minItems:1,maxItems:6,items:scopedRow({change:{type:'string'}})},
  adjustment:{type:'string'},outline:scopedOutline,closure:closureSchema,
  continuity:object({timeline:{anyOf:[scopedRow(continuityFields.timeline),{type:'null'}]},deadlines:deadlineRecords,promises:scopedList('promises')}),
  pivotal:object({
   objects:{type:'array',maxItems:objectLimits.objects,items:scopedRow({...pivotalFields.objects,custody:{...pivotalFields.objects.custody,enum:[null,...source.characterIds]}})},
   knowledge:{type:'array',maxItems:objectLimits.knowledge,items:scopedRow({...knowledgeFields,personId:{type:'string',enum:source.characterIds}})}
  }),
  possibleOutcomes:source.throughChapter+1===source.total?{anyOf:[object(possibleOutcomeFields),{type:'null'}]}:{type:'null'}
 })};
}
function previousBundle(source){
 const prior=source.chapters.at(-1).storyDirection;
 const sameOutline=prior?.schemaVersion===6
  ?[prior.baseRevision,prior.baseRevision+1].includes(source.outline.revision)&&digest(prior.outline.data)===digest(source.outline.data)
  :prior?.baseRevision+1===source.outline.revision;
 if(!prior||prior.outlineId!==source.outline.id||!sameOutline||prior.throughChapter!==source.throughChapter-1||!Array.isArray(prior.sourceChapters))return null;
 if(digest(prior.sourceChapters)!==digest(source.sourceChapters.slice(0,-1)))return null;
 return prior;
}
function previousDirection(source){
 const prior=previousBundle(source);
 if(!prior)return {};
 const carry=prior.continuity;
 const reference=({quote,...row})=>row;
 return {
  ...(prior.closure?{closure:prior.closure}:{}),
  ...(carry?{priorContinuity:{timeline:carry.timeline&&reference(carry.timeline),deadlines:carry.deadlines.map(reference),promises:carry.promises.map(reference)}}:{}),
  ...(prior.pivotal?{priorPivotal:{objects:prior.pivotal.objects.map(reference),knowledge:prior.pivotal.knowledge.map(reference)}}:{})
 };
}
function prompt(state,prepared,source,{note='',outlineSchema}={}){
 check(typeof note==='string'&&note.length<=8000,'本轮作者要求无效或过长');
 const context=prepared.context;
 const length=require('../kernel/writing-budget').allocate({totalChapters:source.total,charactersPerChapter:source.words,priorCharacters:source.chapters.map(chapter=>[...chapter.data.content.replace(/\s/gu,'')].length)});
 const chapterDirections=plans(source.outline.data).map(chapter=>({
  chapter:chapter.number,title:chapter.title,goal:chapter.goal,considerations:chapter.plotPoints
 }));
 return templates.build('story-director',{
  authorIntent:{brief:state.project.idea,request:note,...(context.authorActionRefs?{actionRefs:context.authorActionRefs}:{})},
  storyMaterials:{world:context.confirmedAssets.filter(a=>a.type==='world'),characters:context.confirmedAssets.filter(a=>a.type==='character'),characterRegistry:context.characterRegistry},
  acceptedChapters:source.documents.map(({content,paragraphs,...doc})=>({...doc,paragraphs:source.snapshotContext.passages.filter(p=>p.sourceId===doc.sourceId).map(p=>({number:p.paragraph,text:p.text}))})).filter(doc=>doc.paragraphs.length),
  currentOutline:{assetId:source.outline.id,revision:source.outline.revision||1,title:source.outline.data.title,summary:source.outline.data.summary,chapterDirections:chapterDirections.filter(c=>c.chapter>source.throughChapter),...(previousBundle(source)?.closure?{closure:previousBundle(source).closure}:{}),snapshots:((({passages,...memory})=>memory)(source.snapshotContext))},
  task:{throughChapter:source.throughChapter,totalChapters:source.total,wordsPerChapter:source.words,
   length,
   progress:'从acceptedChapters选择至多六项sourceId与paragraph编号，并用change说明原段中已写情节带来的主要阻力、关系、选择或关键支线变化。只选编号，不抄写或改写引文；是叙事解释，不把猜测和作者秘密变为人物已知。',
   adjustment:'对照实际进度说明哪些安排保留、合并、前移或舍弃。',
   closure:'明确本篇的一项核心疑点和一个需要承担代价的人物取舍，让答案推动选择。已写完的核心回答或选择标明已完成，后文只承接其结果，保留原有主线。留白用于次要线索。',
   state:'currentOutline.snapshots来自已采用章。这里只解释进展和调整方向，不重写世界、人物或章节状态。coverage.uncovered标明旧章尚无快照；有疑问可查阅sourceArchive原文，不能据缺失认定不存在。',
   possibleOutcomes:'只在即将写终章且有一个仍开放的关键问题时，列出两到三个可能结果，否则用null。各结果独立成立，由正文选择，不列共用行动方案。',
   outline:'本次仅可调整第'+(source.throughChapter+1)+'至第'+Math.min(source.total,source.throughChapter+6)+'章，窗口以外由程序原样保留，后续统筹再调整。只返回确实需要改变的节点，没有调整则chapters=[]、summary=null。根据length.chapterReferences分配行动与落点；前文超长时合并或舍弃次要安排，把篇幅留给核心回答、选择与直接后果，不把整书交付反复延后。movement不预定实际结果，终章仍承担closure，全篇其余支线允许留白。'}
 },patchSchema(source),{compact:true});
}
function patchSchema(source){
 const object=properties=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
 return {name:'novel_story_direction',strict:true,schema:object({
  progress:{type:'array',minItems:1,maxItems:6,items:object({sourceId:{type:'string',enum:[...new Set(source.snapshotContext.passages.map(p=>p.sourceId))]},paragraph:{type:'integer',minimum:1},change:{type:'string',maxLength:600}})},
  adjustment:{type:'string',maxLength:1000},closure:closureSchema,
  outline:object({summary:{type:['string','null'],maxLength:1600},chapters:{type:'array',maxItems:6,items:object({number:{type:'integer',minimum:source.throughChapter+1,maximum:Math.min(source.total,source.throughChapter+6)},title:{type:'string',maxLength:100},goal:{type:'string',maxLength:600},characterIds:{type:'array',items:{type:'string',enum:source.characterIds}},movement:movementSchema})}}),
  possibleOutcomes:source.throughChapter+1===source.total?{anyOf:[object(possibleOutcomeFields),{type:'null'}]}:{type:'null'}
 })};
}
function parsePatch(data,source){
 check(exact(data.outline,['summary','chapters'])&&Array.isArray(data.outline.chapters)&&data.outline.chapters.length<=6,'大纲差量格式无效');
 const changes=new Map();
 for(const row of data.outline.chapters){
  check(exact(row,['number','title','goal','characterIds','movement'])&&Number.isInteger(row.number)&&row.number>source.throughChapter&&row.number<=Math.min(source.total,source.throughChapter+6)&&!changes.has(row.number),'差量章号越界或重复');
  check(exact(row.movement,['action','landing']),'差量须给出行动和落点');
  const {movement,...rest}=row;changes.set(row.number,{...rest,plotPoints:[movement.action,movement.landing]});
 }
 check(data.outline.summary===null||typeof data.outline.summary==='string'&&data.outline.summary.trim(),'大纲摘要差量无效');
 const chapters=plans(source.outline.data).slice(source.throughChapter).map(({wordTarget,...row})=>changes.get(row.number)||row);
 // Reuse the established outline compiler and its prefix/version checks.
 const compiled=parse({...data,outline:{summary:data.outline.summary??source.outline.data.summary,chapters:chapters.map(({plotPoints,...row})=>({...row,movement:{action:plotPoints[0]||row.goal,landing:plotPoints[1]||row.goal}}))},continuity:{timeline:null,deadlines:[],promises:[]},pivotal:{objects:[],knowledge:[]}},source);
 // Unchanged nodes retain every original plot point, including more than two.
 compiled.outline=future({summary:data.outline.summary??source.outline.data.summary,chapters},source);
 compiled.chapterLandings=Object.fromEntries(chapters.map(c=>[c.number,c.plotPoints[1]||c.goal]));
 return {...compiled,patch:true};
}
function chapterLandings(value,outline,source){
 const chapters=plans(outline.data).slice(source.throughChapter);
 check(exact(value,chapters.map(chapter=>String(chapter.number)))&&chapters.every(chapter=>value[chapter.number]===(chapter.plotPoints[1]||chapter.goal)),'后续章落点必须来自本次同章编译结果');
 return value;
}
function continuation(source){return {assetId:source.outline.id,revision:source.outline.revision||1,throughChapter:source.throughChapter,acceptedChapters:source.sourceChapters.map(({contentHash,...row})=>row)};}
function compiled(candidate,source){
 check(exact(candidate,['data','fields','review','outlineContinuation']),'编译后大纲字段无效');
 const data=candidate.data,original=source.outline.data;
 check(data&&Array.isArray(data.arcs),'编译后大纲无效');
 const all=plans(data);check(all.length===source.total,'编译后大纲章数无效');
 const futurePlans=all.slice(source.throughChapter).map(chapter=>{
  check(exact(chapter,['number','title','goal','characterIds','plotPoints','wordTarget']),'编译后未写章字段无效');
  check(chapter.wordTarget===source.words,'编译后篇幅与写作目标不一致');
  const {wordTarget,...rest}=chapter;return rest;
 });
 future({summary:data.summary,chapters:futurePlans},source);
 const expected=structuredClone(original);expected.summary=data.summary;expected.schemaVersion=1;
 const updated=new Map(all.slice(source.throughChapter).map(c=>[c.number,c]));
 for(const arc of expected.arcs)for(const unit of arc.units)unit.chapters=unit.chapters.map(c=>updated.get(c.number)||c);
 check(digest(data)===digest(expected),'卷单元结构或已采用章计划被改写');
 check(digest(candidate.outlineContinuation)===digest(continuation(source)),'后续方向来源范围已变化');
 const fields=candidate.fields;check(exact(fields,['title','summary','chapters'])&&fields.title===data.title&&fields.summary===data.summary&&typeof fields.chapters==='string','编译后大纲字段不同步');
 let arcs;try{arcs=JSON.parse(fields.chapters);}catch{throw Error('故事统筹：编译后大纲字段不是JSON');}
 check(digest(arcs)===digest(data.arcs),'编译后章节字段不同步');
 check(exact(candidate.review,['kind','warnings','note'])&&candidate.review.kind==='structural'&&Array.isArray(candidate.review.warnings)&&candidate.review.warnings.every(v=>typeof v==='string')&&typeof candidate.review.note==='string','编译后的结构检查记录无效');
 return candidate;
}
module.exports={sources,parse,prompt,progress,compiled,continuation,closure,continuity,pivotal,possibleOutcomes,chapterLandings,projectPivotal};
