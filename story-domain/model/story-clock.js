const C=require('./scene-continuity');
const Clock=require('../kernel/clock');
const {digest}=require('../kernel/state');
const object=properties=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
const text={type:'string'},nullableInt={type:['integer','null']};
const pointSchema=object({day:{...nullableInt,description:'相对故事开端的日数，可正可负；年代不能定位则null。'},minute:{...nullableInt,description:'明确钟点用0..1439；未给钟点则null，日期未知时也为null。'},unitId:{...text,description:'支持此起算或到期时刻的原文段落编号。'}});
const deadlineSchema={oneOf:[
 object({kind:{const:'elapsed'},from:pointSchema,days:{type:'integer',minimum:0,description:'从from起算的原期限天数，不含后来延期。'}}),
 object({kind:{const:'fixed'},at:pointSchema})
]};
const postponementSchema=object({unitId:text,days:{type:'integer',minimum:1},status:{enum:['accepted','proposed']}});
const recordSchema=object({label:text,unitId:text,deadline:deadlineSchema,mutable:{type:'boolean'},postponements:{type:'array',maxItems:30,items:postponementSchema}});
// Read only dates that benefit from arithmetic. No global time cursor,
// obligation status, character timeline or inferred occurrence timestamp.
const seedSchema=object({epochDate:{type:['string','null'],description:'原文明示的日历起点YYYY-MM-DD；没有则null，不使用现实日期。'},deadlines:{type:'array',maxItems:30,items:recordSchema}});
function augment(prompt){
 const templates=require('./prompt-templates'),body=JSON.parse(prompt.user);
 const allowedKinds=body.allowedKinds.filter(k=>!['time','deadline'].includes(k));
 const anchors=structuredClone(prompt.schema.properties.anchors);
 anchors.items.properties.kind.enum=allowedKinds;
 return templates.build('read-clock',{...body,allowedKinds,anchorsTask:templates.instructions.readNonTemporal,clockTask:templates.instructions.readClock},
 {...prompt.schema,required:[...prompt.schema.required,'clock'],properties:{...prompt.schema.properties,anchors,clock:seedSchema}});
}
const exact=(row,schema,message)=>{if(!row||Array.isArray(row)||Object.keys(row).sort().join(',')!==Object.keys(schema.properties).sort().join(','))throw Error(message);};
// The workbench sends all adopted prose. An additional inventory/knowledge
// summary whose values are never consumed would be a competing state record.
function readingUnits(prepared){
 const catalog=C.units(prepared).filter(u=>u.kind!=='dossier');
 const project=prepared.material.authorContext?.sourceProjection==='all-accepted-prose';
 // Short request-bound references avoid repeating a chapter UUID on every
 // paragraph. Only the wire label changes; the source and text remain exact.
 const prefix=project?'u'+digest([prepared.projectId,prepared.sourceDigest]).slice(0,8)+'-':null;
 return {catalog,refs:new Map(catalog.map((u,i)=>[project?prefix+(i+1):u.id,u]))};
}
function seedPrompt(prepared){
 const templates=require('./prompt-templates'),body=JSON.parse(C.seedPrompt(prepared).user);
 const {refs}=readingUnits(prepared),labels=new Map([...refs].map(([label,u])=>[u.id,label]));
 for(const document of body.documents)for(const passage of document.passages)passage.unitId=labels.get(passage.unitId);
 return templates.build('clock',{clockTask:templates.instructions.readClock,documents:body.documents},object({clock:seedSchema}),{compact:prepared.material.authorContext?.sourceProjection==='all-accepted-prose'});
}
function parseSeed(value,prepared){
 exact(value,seedSchema,'期限读取字段无效');
 if(!Array.isArray(value.deadlines)||value.deadlines.length>30)throw Error('期限读取列表无效');
 const {catalog,refs:units}=readingUnits(prepared);
 const source=unitId=>{const u=units.get(unitId);if(!u)throw Error('期限出处不属于本项目');return {sourceId:u.sourceId,quote:u.text};};
 const finalUnit=catalog.filter(u=>u.kind==='prose').at(-1)||catalog.at(-1);
 if(!finalUnit)throw Error('期限读取缺少本项目原文');
 const anchors=[{id:'unread-cursor',label:'本读取不维护当前时刻',day:null,minute:null,source:{sourceId:finalUnit.sourceId,quote:finalUnit.text}}];
 const point=(row,id,label)=>{
  exact(row,pointSchema,'期限时刻读取字段无效');
  anchors.push({id,label,day:row.day,minute:row.minute,source:source(row.unitId)});return id;
 };
 const records=value.deadlines.map((row,index)=>{
  exact(row,recordSchema,'期限条目字段无效');
  const occurrence=source(row.unitId),id='deadline-'+index,originId=id+':occurrence';
  // Occurrence evidence is not an arithmetic input. Null means not read,
  // rather than a guessed clock time for signing, reporting or learning.
  anchors.push({id:originId,label:row.label+'：原文约定出处',day:null,minute:null,source:occurrence});
  const definition=deadlineSchema.oneOf.find(s=>s.properties.kind.const===row.deadline?.kind);
  if(!definition)throw Error('期限依据无效');exact(row.deadline,definition,'期限依据字段无效');
  const deadline=row.deadline.kind==='elapsed'
   ?{kind:'elapsed',fromId:point(row.deadline.from,id+':start',row.label+'：期限起算'),days:row.deadline.days}
   :{kind:'fixed',atId:point(row.deadline.at,id+':due',row.label+'：明确到期')};
  if(!Array.isArray(row.postponements)||row.postponements.length>30)throw Error('期限延期历史无效');
  const changes=row.postponements.map(change=>{
   exact(change,postponementSchema,'期限延期字段无效');
   return {days:change.days,status:change.status,at:{day:null,minute:null},source:source(change.unitId),unitId:change.unitId};
  });
  if(new Set(changes.map(c=>JSON.stringify([c.unitId,c.days,c.status]))).size!==changes.length)throw Error('期限延期历史重复');
  return {original:{id,label:row.label,kind:'deadline',originId,deadline,mutable:row.mutable,source:occurrence},changes};
 });
 let clock=Clock.create({epochDate:value.epochDate,anchors,currentId:'unread-cursor',commitments:records.map(r=>r.original)},prepared.projectId);
 for(const {original,changes}of records)for(const {unitId,...change}of changes)clock=Clock.postpone(clock,{id:original.id,...change});
 return clock;
}
function writingContext(clock){
 const show=p=>Clock.displayPoint(clock,p).label||'日期未定',days=new Set();
 for(const a of clock.anchors)if(a.day!==null)days.add(a.day);
 for(const c of clock.commitments){if(c.due.day!==null)days.add(c.due.day);for(const r of c.revisions)for(const p of [r.previous,r.due])if(p?.day!==null&&p?.day!==undefined)days.add(p.day);}
 const basis=c=>{
  if(!c.deadline)return c.originalAfterDays===null?{kind:'unknown'}:{kind:'elapsed',from:show(c.origin),days:c.originalAfterDays};
  if(c.deadline.kind==='elapsed')return {kind:'elapsed',from:show(clock.anchors.find(a=>a.id===c.deadline.fromId)),days:c.deadline.days};
  return {kind:c.deadline.kind};
 };
 return {scope:'已有原文的期限算术参考，仅用于明确日期及延期的换算。约定发生的原文出处与期限起算是不同依据。这里不维护当前时刻或待履行清单；进展、完成动作、赴约、倒叙和未知背景均以原文为准。',
 calendar:[...days].sort((a,b)=>a-b).map(day=>({relativeDay:day,date:Clock.displayPoint(clock,{day,minute:null}).date||'故事第'+(day+1)+'天'})),
 agreements:clock.commitments.map(c=>({subject:c.label,deadline:basis(c),originalDue:show(Clock.originalDue(clock,c)),due:show(c.due),canChange:c.mutable,sourceId:c.source.sourceId,
 changes:c.revisions.filter(r=>r.type==='postpone'||r.type==='propose').map(r=>({status:r.type==='postpone'?'accepted':'proposed',previousDue:show(r.previous),due:show(r.due),sourceId:r.source.sourceId}))}))};
}
module.exports={augment,seedPrompt,parseSeed,writingContext};
