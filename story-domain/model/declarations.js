// Creative declarations precede prose, and remain proposed events until the
// chapter is adopted. No extraction of a supposedly complete initial inventory.
const {entityId,validateState,makeBatch,projectBatch}=require('../kernel/state');
const {references}=require('./references');
const V=require('./vocabulary');
const object=properties=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties}),text={type:'string'},nullable={type:['string','null']};
const schema={name:'story_chapter_declarations',strict:true,schema:object({locations:{type:'array',maxItems:V.limits.locations,items:object({key:{type:'string',...V.identifiers.creationKey},name:text,kind:{type:'string',enum:V.locationKinds},parent:nullable})},positions:{type:'array',maxItems:V.limits.positions,items:object({person:text,location:text})},objects:{type:'array',maxItems:V.limits.objects,items:object({key:{type:'string',...V.identifiers.creationKey},name:text,kind:{type:'string',enum:V.objectKinds.filter(k=>k!=='unspecified')},custodian:text,at:text})},facts:{type:'array',maxItems:V.limits.facts,items:object({key:{type:'string',...V.identifiers.creationKey},text:text,kind:{type:'string',enum:V.factKinds},source:text})}})};
function schemaFor(state){validateState(state);const result=structuredClone(schema),{forward}=references(state),unknown=state.characters.filter(person=>person.locationId===null&&person.destinationId===null).map(person=>forward.get(person.id));result.schema.properties.positions=unknown.length?{...result.schema.properties.positions,maxItems:Math.min(V.limits.positions,unknown.length),items:object({person:{type:'string',enum:unknown},location:text})}:{type:'array',maxItems:0,items:object({})};return result;}
function check(ok,message,details={}){try{require('../kernel/common').check(ok,message,'invalid_declaration',details);}catch(error){error.declarationValidation=true;throw error;}}
function closed(value,fields){return value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===fields.slice().sort().join(',');}
function compileDeclarations(reply,state,chapterNumber){
 validateState(state);check(Number.isInteger(chapterNumber)&&chapterNumber>=1&&chapterNumber<=100,'章号无效');
 check(closed(reply,['locations','positions','objects','facts']),'登记必须包含四个明确数组');
 for(const [kind,max]of Object.entries(V.limits).filter(([key])=>['locations','positions','objects','facts'].includes(key)))check(Array.isArray(reply[kind])&&reply[kind].length<=max,'登记数组越界：'+kind);
 const {reverse}=references(state),newRefs=new Map(),seen=new Set(),events=[],keys={locations:['key','name','kind','parent'],objects:['key','name','kind','custody','placement'],facts:['key','text','kind','location']},kindNames={locations:'location',objects:'object',facts:'fact'};
 for(const group of ['locations','objects','facts'])for(const row of reply[group]){
   check(closed(row,keys[group])||group==='objects'&&closed(row,['key','name','kind','custodian','at'])||group==='facts'&&closed(row,['key','text','kind','source']),'新增'+group+'字段不完整或越界');check(typeof row.key==='string'&&new RegExp(V.identifiers.creationKey.pattern).test(row.key)&&!['unknown','unassigned'].includes(row.key)&&!seen.has(row.key)&&!reverse.has(row.key),'登记key无效或重复');seen.add(row.key);
   const label=group==='facts'?row.text:row.name;check(typeof label==='string'&&label.trim()&&label.length<=(group==='facts'?1000:120),'登记名称或事实内容无效');
   check(!state[group].some(existing=>(group==='facts'?existing.text:existing.name)===label)&&reply[group].filter(other=>(group==='facts'?other.text:other.name)===label).length===1,'既有或新增同名实体不能重复登记');
   newRefs.set(row.key,{kind:group,id:entityId(state.projectId,kindNames[group],'chapter-'+chapterNumber+':'+row.key)});
 }
 const resolve=(value,kind,allowNull=false)=>{if(value===null&&allowNull)return null;const bound=newRefs.get(value)||reverse.get(value);check(bound?.kind===kind,'登记引用未声明或类型不符：'+value);return bound.id;};
 // Topological registration preserves explicitly declared parent references.
 const pending=reply.locations.slice(),done=new Set(state.locations.map(l=>l.id));while(pending.length){let moved=false;for(let i=pending.length-1;i>=0;i--){const row=pending[i],id=resolve(row.key,'locations'),parentId=resolve(row.parent,'locations',true);if(parentId!==null&&!done.has(parentId))continue;events.push({id:'declare-location-'+row.key,type:'register-location',location:{id,name:row.name,kind:row.kind,parentId}});done.add(id);pending.splice(i,1);moved=true;}check(moved,'地点声明循环或缺少父级');}
 const positioned=new Set();for(const row of reply.positions){check(closed(row,['person','location']),'初次出场位置字段无效');const actorId=resolve(row.person,'characters'),locationId=resolve(row.location,'locations');check(!positioned.has(actorId),'人物位置不能重复安排');positioned.add(actorId);const actor=state.characters.find(p=>p.id===actorId);check(actor.locationId===null&&actor.destinationId===null,'已知位置不能以登记代替实际移动');events.push({id:'initial-arrival-'+actorId,type:'arrive',actorId,locationId});}
 for(const row of reply.objects){let custody,placement;if(Object.hasOwn(row,'custodian')){
   check(typeof row.custodian==='string'&&typeof row.at==='string','保管人和位置须明确给出');custody=['unknown','unassigned'].includes(row.custodian)?{status:row.custodian,characterId:null}:{status:'known',characterId:resolve(row.custodian,'characters')};
   if(row.at==='unknown')placement={kind:'unknown',characterId:null,locationId:null};else{const at=newRefs.get(row.at)||reverse.get(row.at);check(at&&['characters','locations'].includes(at.kind),'位置须为登记的人物、地点或unknown');placement=at.kind==='characters'?{kind:'carried',characterId:at.id,locationId:null}:{kind:'stored',characterId:null,locationId:at.id};}
  }else{check(closed(row.custody,['status','person'])&&closed(row.placement,['kind','person','location']),'物品保管或位置字段无效');custody={status:row.custody.status,characterId:resolve(row.custody.person,'characters',true)};placement={kind:row.placement.kind,characterId:resolve(row.placement.person,'characters',true),locationId:resolve(row.placement.location,'locations',true)};}
  events.push({id:'declare-object-'+row.key,type:'register-object',object:{id:resolve(row.key,'objects'),name:row.name,kind:row.kind,custody,placement}});}
 for(const row of reply.facts){let source;if(Object.hasOwn(row,'source')){const bound=newRefs.get(row.source)||reverse.get(row.source);check(bound&&['characters','locations','objects'].includes(bound.kind),'认识、现场或文书事实须明确给出本项目来源');source={locationId:bound.kind==='locations'?bound.id:null,sourceActorId:bound.kind==='characters'?bound.id:null,...(bound.kind==='objects'?{sourceObjectId:bound.id}:{})};}else source={locationId:resolve(row.location,'locations',true)};events.push({id:'declare-fact-'+row.key,type:'register-fact',fact:{id:resolve(row.key,'facts'),text:row.text,kind:row.kind,...source}});}
 // The same kernel validates declarations, projection, later prose grounding
 // and final adoption. No temporary side database or manual starting state.
 if(events.length)projectBatch(state,makeBatch(state,'declaration-preview',events));return events;
}
V.freeze(schema);
module.exports={schema,schemaFor,compileDeclarations};
