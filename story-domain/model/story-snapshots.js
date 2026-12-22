// Source-bound incremental memory for the prose writer. No plot inference,
// review call, repository I/O, or conversion of plans into occurred events.
const {digest}=require('../kernel/state');
const {groups,empty,merge,projectKnowledge,keyLimit,isKey}=require('../kernel/snapshots');
const statuses=['established','reported','uncertain','planned','open','resolved'];
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const check=(ok,message)=>{if(!ok)throw Error('故事快照：'+message);};
const object=properties=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
const rowSchema=kind=>object({key:{type:'string',minLength:1,maxLength:keyLimit,pattern:'\\S'},kind:{enum:kind},subjectIds:{type:'array',maxItems:8,items:{type:'string'}},status:{enum:statuses},value:{type:'string',maxLength:600},quote:{type:'string',maxLength:1500}});
const schema=object(Object.fromEntries(Object.entries(groups).map(([key,kinds])=>[key,{type:'array',maxItems:16,items:rowSchema(kinds)}])));
function changes(value,content,people){
 check(exact(value,Object.keys(groups)),'变化须分为世界、人物和章节三类');
 const keys=new Set();
 for(const [group,kinds] of Object.entries(groups)){
  check(Array.isArray(value[group])&&value[group].length<=16,'单场变化过多');
  for(const row of value[group]){
   check(exact(row,['key','kind','subjectIds','status','value','quote']),'变化字段无效');
   check(isKey(row.key)&&!keys.has(row.key),'身份键无效或重复');keys.add(row.key);
   check(kinds.includes(row.kind)&&statuses.includes(row.status),'变化类别或状态无效');
   check(Array.isArray(row.subjectIds)&&row.subjectIds.length<=8&&new Set(row.subjectIds).size===row.subjectIds.length&&row.subjectIds.every(id=>people.includes(id)),'人物引用不属于本项目或重复');
   check(group!=='characters'||row.subjectIds.length>0,'人物状态须有所属人物');
   check(row.kind!=='knowledge'||row.subjectIds.length===1,'每条知情只属于一个人物');
   check(typeof row.value==='string'&&row.value.trim()&&row.value.length<=600,'状态表达无效');
   check(typeof row.quote==='string'&&row.quote.trim()&&row.quote.length<=120000&&content.includes(row.quote),'变化必须引用本轮实际正文');
  }
 }
 return structuredClone(value);
}
const ref=a=>({assetId:a.id,revision:a.revision||1,number:a.data.chapterNumber,contentHash:digest(a.data.content)});
function load(state,chapters){
 let snapshots=empty(),covered=[];
 for(const asset of chapters){
  check(!asset.stale,'前文待修订');
  const record=asset.data.continuity?.snapshotCommit;
  if(!record)continue; // Old manuscripts stay readable; never invent memory.
  const {hash,...body}=record;
  check(hash===digest(body)&&record.projectId===state.project.id&&digest(record.source)===digest(ref(asset)),'快照项目、版本或正文已变化');
  check(digest(record.baseChapters)===digest(chapters.filter(c=>c.data.chapterNumber<asset.data.chapterNumber).map(ref)),'快照前文版本已变化');
  check(digest(record.snapshots)===digest(merge(snapshots,record.delta,record.source)),'快照与增量不一致');
  snapshots=record.snapshots;covered.push(asset.data.chapterNumber);
 }
 return {snapshots,covered,uncovered:chapters.filter(a=>!covered.includes(a.data.chapterNumber)).map(a=>a.data.chapterNumber)};
}
function compile(base,scenes,people){
 let snapshots=structuredClone(base),delta=empty();
 for(const scene of scenes){
  const change=changes(scene.stateChanges,scene.content,people);
  snapshots=merge(snapshots,change,{sceneHash:digest(scene.content)});
  for(const group of Object.keys(groups))for(const row of change[group]){
   const index=delta[group].findIndex(r=>r.key===row.key);
   if(index<0)delta[group].push({...row,originQuote:row.quote});else delta[group][index]={...row,originQuote:delta[group][index].originQuote};
  }
 }
 return delta;
}
function commit(state,asset){
 const delta=asset.data.continuity?.stateChanges;if(!delta)return;
 const chapters=state.assets.filter(a=>a.type==='chapter'&&a.data.chapterNumber<asset.data.chapterNumber).sort((a,b)=>a.data.chapterNumber-b.data.chapterNumber);
 const base=load(state,chapters),source=ref(asset);
 // A chapter can contain several scenes, hence more than 16 total changes.
 validateDelta(delta,asset.data.content,state.assets.filter(a=>a.type==='character').map(a=>a.id));
 const record={version:1,projectId:state.project.id,source,baseChapters:chapters.map(ref),delta:structuredClone(delta),snapshots:merge(base.snapshots,delta,source),uncovered:base.uncovered};
 asset.data.continuity.snapshotCommit={...record,hash:digest(record)};
}
function select(memory,{people=[],query='',limit=18000}={}){
 const terms=[...new Set((query.match(/[\p{L}\p{N}]{2,}/gu)||[]).flatMap(t=>t.length>4?[t,...Array.from({length:t.length-1},(_,i)=>t.slice(i,i+2))]:[t]))];
 const rows=Object.entries(memory.snapshots).flatMap(([group,list])=>list.map(row=>({group,row,score:(row.subjectIds.some(id=>people.includes(id))?20:0)+(['deadline','thread','promise'].includes(row.kind)&&row.status!=='resolved'?15:0)+terms.filter(t=>row.value.includes(t)).length*3+(row.source.number||0)/100})));
 rows.sort((a,b)=>b.score-a.score||a.row.key.localeCompare(b.row.key));
 const snapshots=empty();let size=0,omitted=0;
 for(const {group,row} of rows){const n=JSON.stringify(row).length;if(size+n>limit){omitted++;continue;}snapshots[group].push(row);size+=n;}
 return {version:1,snapshots,coverage:{covered:memory.covered,uncovered:memory.uncovered,omitted},scope:'已采用章的增量状态。原文为依据；计划、说法与不确定性保留各自状态。未选入或未登记不表示不存在，必要时查阅原文档案。'};
}
function evidence(chapters,selection,{limit=14000}={}){
 check(Number.isSafeInteger(limit)&&limit>=0,'原文段落预算无效');
 const documents=new Map(chapters.map(a=>[a.id,{asset:a,paragraphs:require('./source-archive').paragraphs(a.data.content)}]));
 const selected=new Map(),required=new Map();let size=0;
 const add=(document,paragraph)=>{
  const a=document.asset,text=document.paragraphs[paragraph-1],key=a.id+':'+paragraph;
  if(!text||selected.has(key)||size+text.length>limit)return;
  selected.set(key,{sourceId:'chapter:'+a.id,number:a.data.chapterNumber,revision:a.revision||1,paragraph,text});size+=text.length;
 };
 for(const row of Object.values(selection.snapshots).flat())for(const origin of [row.source,row.origin]){
  const document=origin&&documents.get(origin.assetId);
  const paragraph=document?document.paragraphs.findIndex(text=>text.includes(origin.quote))+1:0;
  const key=origin?.assetId+':'+(paragraph||digest(origin?.quote||''));
  if(!required.has(key))required.set(key,{key:row.key,sourceId:'chapter:'+origin?.assetId,paragraph,document,
   reason:!document?'missing-source':origin.revision!==undefined&&origin.revision!==(document.asset.revision||1)?'source-version':!paragraph?'unlocated':null});
 }
 // Keep the immediate landing, then the selected facts' actual evidence,
 // before spending the remaining allowance on incidental recent prose.
 const last=chapters.at(-1),recent=last&&documents.get(last.id);
 if(recent){const landing=recent.paragraphs.findLastIndex(text=>text.trim());if(landing>=0)add(recent,landing+1);}
 for(const item of required.values())if(!item.reason)add(item.document,item.paragraph);
 if(recent)for(let i=recent.paragraphs.length;i>=1;i--)add(recent,i);
 const omitted=[...required.entries()].filter(([key,item])=>item.reason||!selected.has(key)).map(([,item])=>({key:item.key,sourceId:item.sourceId,paragraph:item.paragraph,reason:item.reason||'budget'}));
 return {passages:[...selected.values()].sort((a,b)=>a.number-b.number||a.paragraph-b.paragraph),coverage:{required:required.size,included:required.size-omitted.length,omitted}};
}
function passages(chapters,selection,options){return evidence(chapters,selection,options).passages;}
function context(state,chapters,options){const memory=load(state,chapters),selection=select(memory,options),original=evidence(chapters,selection);return {...selection,coverage:{...selection.coverage,evidence:original.coverage},passages:original.passages};}
const instruction='随本轮正文返回stateChanges三类增量；只登记影响后续的实际变化，未变化项不重复。world记录时间、物件、事实与期限，characters记录各人知情、关系、处境与目标，chapter记录重要事件、未解线索和承诺。key是同一事项的稳定身份；subjectIds是固定的事项所属人物（物件保管变化写value），沿用已有键，独立原件或独立约定另建键。status区分已发生、转述、推测、计划、未解和已交代；quote逐字引用本轮content，value保留具体去向、数量和时点及其依据。知情每条只归一人；解除或改期同一事项沿用key，用本轮事实更新，旧起算依据由程序保留。三类均无变化时返回空列表。';
function registrationPrompt(prepared,content){
 const paragraphs=require('./source-archive').paragraphs(content).map((text,i)=>({number:i+1,text}));
 const selectedSchema=object(Object.fromEntries(Object.entries(groups).map(([group,kinds])=>{
  const {quote,...fields}=rowSchema(kinds).properties;
  return [group,{type:'array',maxItems:192,items:object({...fields,paragraph:{type:'integer',minimum:1,maximum:paragraphs.length}})}];
 })));
 return require('./prompt-templates').build('state-register',{
  chapter:{number:prepared.material.chapterScope?.number??null,paragraphs},
  people:prepared.material.canon.characters.map(p=>({id:p.ref,name:p.name})),
  prior:prepared.material.authorContext.snapshotContext.snapshots,
  task:'登记本章原文对既有世界、人物、章节记忆的变化，三类无变化则空列表。paragraph只选本章已编号原段，程序绑定完整原文；value描述该段支持的变化，保留说法、猜测、计划与已发生的区别。知情只属于实际获悉的一个人物。沿用同一事项的key、kind和subjectIds；物件持有人变化写value，独立物件或约定另建key。同一事项在章内产生又改变时，可按其变化先后返回同键多条，最后一条表示章末状态；程序保留首次与最新依据。未变化的旧记录无需重复。这里只登记正文已写内容，不评判、修改、续写正文或规定未来剧情。'
 },selectedSchema);
}
function register(value,prepared,content){
 check(exact(value,Object.keys(groups)),'登记须分为世界、人物和章节三类');
 const paragraphs=require('./source-archive').paragraphs(content),people=prepared.material.canon.characters.map(p=>p.ref),base=prepared.material.authorContext.snapshotContext.snapshots;
 const entries=[];
 for(const [group,rows] of Object.entries(value)){
  check(Array.isArray(rows)&&rows.length<=192,'章节登记数量无效');
  for(const row of rows){
   check(exact(row,['key','kind','subjectIds','status','value','paragraph']),'登记字段无效');
   check(Number.isInteger(row.paragraph)&&row.paragraph>=1&&row.paragraph<=paragraphs.length,'登记原文段落不存在');
   const {paragraph,...fields}=row,quote=paragraphs[paragraph-1];
   entries.push({content,stateChanges:{...empty(),[group]:[{...fields,quote}]}});
  }
 }
 const delta=compile(base,entries,people);
 validateDelta(delta,content,people);
 return delta;
}
function validateDelta(delta,content,people){
 check(exact(delta,Object.keys(groups)),'章节增量分类无效');const keys=new Set();
 for(const group of Object.keys(groups)){
  check(Array.isArray(delta[group])&&delta[group].length<=192,'章节增量数量无效');
  for(const row of delta[group]){const {originQuote,...native}=row;check(typeof originQuote==='string'&&originQuote.trim()&&content.includes(originQuote)&&!keys.has(row.key),'初始依据缺失或身份重复');keys.add(row.key);changes({...empty(),[group]:[native]},content,people);}
 }
 return delta;
}
module.exports={schema,empty,changes,merge,load,compile,commit,select,passages,evidence,context,instruction,validateDelta,projectKnowledge,registrationPrompt,register};
