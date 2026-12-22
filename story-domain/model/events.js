const V=require('./vocabulary'),A=require('../kernel/actions');
const {validateState,projectBatch,makeBatch}=require('../kernel/state'),{clone,check}=require('../kernel/common'),{references,decodeEvents}=require('./references');
const shape=properties=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
const idSchema={type:'string',minLength:1,...V.identifiers.entity};
const dialects={};
for(const [type,d]of Object.entries(A.definitions))if(!d.internal&&type!=='use')dialects[type]={canonical:type,fields:d.fields.map(f=>f==='fromId'?'actorId':f),canonicalField:field=>field==='actorId'&&d.fields.includes('fromId')?'fromId':field,effect:d.effect,preconditions:d.preconditions};
for(const type of V.useModes)dialects[type]={canonical:'use',fields:A.definitions.use.fields.filter(f=>f!=='mode'),bind:{mode:type},canonicalField:f=>f,effect:A.definitions.use.effect,preconditions:A.definitions.use.preconditions};
dialects.think={canonical:'observe',fields:A.definitions.observe.fields,canonicalField:f=>f,effect:'形成本人来源的个人认识，不改变事实类别。',preconditions:['factId必须来自该执行者的个人命题，不能以思考获取他人或未见的现场认识']};
dialects['observe-and-report']={canonical:'communicate',fields:['actorId','toIds','factIds','channel'],canonicalField:f=>f==='actorId'?'fromId':f,effect:'显式先获取来源命题再传达；不默认发送者已知。',preconditions:[...A.definitions.observe.preconditions,...A.definitions.communicate.preconditions]};
dialects.learn={...dialects.observe};
dialects['learn-and-report']={...dialects['observe-and-report']};
dialects['operate-control']={...dialects.operate,objectKinds:['interface'],effect:'操作原地固定控制界面，不转移物品、改变位置或授予知情；物品实际放置使用store。'};
for(const type of ['observe','think','observe-and-report','operate'])dialects[type].modelHidden=true;
V.freeze(dialects);
function fieldSchema(state,name,spec,reference,allowNewReferences=false){
 if(spec.enum)return {type:'string',enum:spec.enum};
 const eligible=state[spec.group].filter(row=>!spec.kinds||spec.kinds.includes(row.kind)),values=eligible.map(row=>reference(row.id));
 if(allowNewReferences&&spec.group!=='characters'){const item={anyOf:[...(values.length?[{type:'string',enum:values}]:[]),{type:'string',...V.identifiers.creationKey,description:'仅使用本次'+spec.group+'中显式新增实体的key'}]};return spec.array?{type:'array',minItems:spec.minItems,maxItems:spec.maxItems,uniqueItems:spec.uniqueItems,items:item}:item;}
 if(!values.length)return null;const item={type:'string',enum:values};
 return spec.array?{type:'array',minItems:spec.minItems,maxItems:spec.maxItems,uniqueItems:spec.uniqueItems,items:item}:item;
}
function proposalSchema(state,{evidence=true,title=false,reference=id=>id,planning=false,allowNewReferences=false}={}){
 validateState(state);const branches=[],source=planning?dialects:Object.fromEntries(Object.entries(A.definitions).filter(([,d])=>!d.internal));
 for(const [type,d]of Object.entries(source)){
  if(planning&&d.modelHidden)continue;
  if(type==='think'&&!state.facts.some(f=>f.sourceActorId!=null&&!state.characters.find(p=>p.id===f.sourceActorId).knownFactIds.includes(f.id)))continue;
  const properties={id:clone(idSchema),type:{type:'string',enum:[type]}};let possible=true;
  for(const field of d.fields){const key=planning?d.canonicalField(field):field,spec={...A.fields[key]};if(type==='read'&&key==='objectId')spec.kinds=V.readableKinds;if(d.objectKinds&&key==='objectId')spec.kinds=d.objectKinds;const property=fieldSchema(state,field,spec,reference,allowNewReferences);if(!property){possible=false;break;}properties[field]=property;}
  if(possible){const branch=shape({...properties,...(evidence?{evidence:{type:'string'}}:{})});if(['learn','learn-and-report'].includes(type)){const conditions=state.facts.filter(f=>f.sourceActorId!=null).map(f=>({if:{properties:type==='learn'?{factId:{const:reference(f.id)}}:{factIds:{contains:{const:reference(f.id)}}},required:[type==='learn'?'factId':'factIds']},then:{properties:{actorId:{const:reference(f.sourceActorId)}}}}));if(conditions.length)branch.allOf=conditions;}branches.push(branch);}
 }
 return {name:'story_event_proposal',strict:false,schema:shape({decision:{type:'string',enum:['propose','needs_review']},...(!planning?{reason:{type:'string'}}:{}),...(title?{title:{type:['string','null']}}:{}),events:{type:'array',maxItems:V.limits.planEvents,...(branches.length?{items:{anyOf:branches}}:{maxItems:0,items:{type:'object'}})}})};
}
function planningSchema(state,options={}){const {forward}=references(state);return proposalSchema(state,{evidence:false,title:true,planning:true,reference:id=>forward.get(id),...options});}
function contract(type,d){return {fields:d.fields,fieldRules:Object.fromEntries(d.fields.map(f=>{const spec=A.fields[d.canonicalField?d.canonicalField(f):f];return [f,{type:spec.array?'array':'string',...(spec.group?{reference:spec.group}:{}),...(spec.enum?{choices:spec.enum}:{}),...(spec.array?{minItems:spec.minItems,uniqueItems:spec.uniqueItems}:{})}];})),effect:d.effect,preconditions:d.preconditions};}
const planningContracts=V.freeze(Object.fromEntries(Object.entries(dialects).map(([type,d])=>[type,contract(type,d)])));
function planningContract(state,options={}){const schema=planningSchema(state,options),types=(schema.schema.properties.events.items.anyOf||[]).map(b=>b.properties.type.enum[0]);return {schema,contracts:Object.fromEntries(types.map(type=>[type,planningContracts[type]]))};}
function decodePlanningEvents(state,events,declared=new Map(),sourceState=state){
 check(Array.isArray(events),'事件须为数组');return events.flatMap(event=>{
  check(event&&typeof event==='object'&&!Array.isArray(event),'事件须为对象');
  const decode=events=>decodeEvents(state,events,declared,sourceState),d=dialects[event.type];if(!d)return decode([event]);
  if(['transfer','communicate'].includes(event.type)&&Object.hasOwn(event,'fromId')&&!Object.hasOwn(event,'actorId'))return decode([event]);
  if(Object.hasOwn(event,'actorId')&&Object.hasOwn(event,'fromId'))check(false,'方案使用唯一actorId，不同时提供fromId');
  const keys=Object.keys(event).sort().join(',');check(keys===['id','type',...d.fields].sort().join(','),['read','operate'].includes(event.type)?'阅读或操作须明确执行者及对象，不另设mode':'事件字段不完整或越界','invalid_action_fields',{type:event.type,required:['id','type',...d.fields]});
  if(['observe-and-report','learn-and-report'].includes(event.type)){
   check(typeof event.id==='string'&&event.id.length<=100&&Array.isArray(event.factIds)&&event.factIds.length>0&&event.factIds.length<=V.limits.facts,'现场获知并报告须明确全部角色、事实和渠道');
   return decode([...event.factIds.map((factId,i)=>({id:event.id+'-observe-'+(i+1),type:'observe',actorId:event.actorId,factId})),{id:event.id+'-report',type:'communicate',fromId:event.actorId,toIds:event.toIds,factIds:event.factIds,channel:event.channel}]);
  }
  const canonical=Object.fromEntries(Object.entries(event).map(([key,value])=>[key==='type'?key:d.canonicalField(key),key==='type'?d.canonical:value]));Object.assign(canonical,d.bind||{});const decoded=decode([canonical]);
  if(d.objectKinds){const object=state.objects.find(o=>o.id===decoded[0].objectId);check(d.objectKinds.includes(object.kind),'该操作须为固定控制界面；物品放置须显式安排位置变化','control_interface_required',{objectId:object.id,kind:object.kind});}
  if(event.type==='think'){const e=decoded[0],fact=state.facts.find(f=>f.id===e.factId);check(fact.sourceActorId===e.actorId,'只能形成本人来源的个人认识，不能靠思考获取未见现场事实','personal_source_required',{actorId:e.actorId,factId:e.factId,sourceActorId:fact.sourceActorId||null});}
  return decoded;
 });
}
function inspectSequence(state,events,{planning=false}={}){
 validateState(state);
 try{if(planning)check(Array.isArray(events)&&events.length<=V.limits.planEvents,'事件方案协议无效','invalid_event_proposal');const expanded=planning?decodePlanningEvents(state,events):clone(events);let probe='domain-inspect';while(state.batches.some(b=>b.id===probe))probe+='x';projectBatch(state,makeBatch(state,probe,expanded));return {allowed:true,issues:[]};}
 catch(error){if(!error.domainIssue)throw error;return {allowed:false,issues:[clone(error.domainIssue)]};}
}
function diagnosticView(state,issue){const {forward}=references(state),map=value=>Array.isArray(value)?value.map(map):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,map(v)])):forward.get(value)||value;return map(issue);}
// Diagnostics only: invalid actions never advance the tentative prefix. Return
// no state or repaired plan; callers must reject the entire original proposal.
function sequenceProblems(state,events){
 validateState(state);const accepted=[],issues=[],skipped=[];let probe='domain-diagnostic';while(state.batches.some(b=>b.id===probe))probe+='x';
 for(const event of events){try{projectBatch(state,makeBatch(state,probe,[...accepted,event]));accepted.push(event);}catch(error){if(!error.domainIssue)throw error;issues.push({...clone(error.domainIssue),eventId:event.id,precedingInvalidEvents:skipped.slice()});skipped.push(event.id);}}
 return issues;
}
const closed=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===fields.slice().sort().join(',');
function invalid(message){check(false,message,'invalid_event_proposal');}
function readPlan(reply,state,batchId,{declared=new Map(),sourceState=state}={}){
 if(closed(reply,['decision','title','steps'])){check(reply.steps&&typeof reply.steps==='object'&&!Array.isArray(reply.steps),'分步创作方案无效','invalid_event_proposal');const keys=Object.keys(reply.steps),ordered=keys.map((_,index)=>'G'+(index+1));check(keys.length>0&&keys.length<=40&&ordered.every(key=>Object.hasOwn(reply.steps,key)),'情节点编号须完整连续','invalid_event_proposal');for(const key of ordered){const step=reply.steps[key];check(closed(step,['intent','events'])&&typeof step.intent==='string'&&step.intent.trim()&&step.intent.length<=3000&&Array.isArray(step.events),'情节点须有明确意图和事件数组','invalid_event_proposal',{step:key});}reply={decision:reply.decision,title:reply.title,events:ordered.flatMap(key=>reply.steps[key].events)};}
 if(!(closed(reply,['decision','title','dramaticBeats','events'])&&Array.isArray(reply.dramaticBeats)&&reply.dramaticBeats.length<=3&&reply.dramaticBeats.every(beat=>typeof beat==='string'&&beat.trim()&&beat.length<=200)||closed(reply,['decision','title','events'])||closed(reply,['decision','reason','title','events'])&&typeof reply.reason==='string'&&reply.reason.trim()&&reply.reason.length<=160)||!['propose','needs_review'].includes(reply.decision)||!Array.isArray(reply.events)||reply.events.length>V.limits.planEvents)invalid('事件方案协议无效');
 if(reply.decision==='needs_review'){if(reply.events.length||reply.title!==null||reply.dramaticBeats?.length)invalid('待审方案不能同时执行事件');return reply;}
 if(typeof reply.title!=='string'||!reply.title.trim()||reply.title.length>200||reply.events.some(e=>Object.hasOwn(e,'evidence')))invalid('方案必须有标题，不预造正文证据');
 if(reply.events.some(e=>!Object.hasOwn(planningContracts,e.type)))invalid('关键动作不能绕过实体登记阶段');
 const decoded={...reply,events:[]},decodeFailures=[];for(const event of reply.events){try{decoded.events.push(...decodePlanningEvents(state,[event],declared,sourceState));}catch(error){if(!error.domainIssue)throw error;decodeFailures.push({error,eventId:event.id});}}
 if(decodeFailures.length){const first=decodeFailures[0].error;first.domainIssue={...first.domainIssue,sequenceProblems:[...decodeFailures.map(({error,eventId})=>({...clone(error.domainIssue),eventId})),...sequenceProblems(state,decoded.events).map(issue=>({...issue,invalidReferenceEvents:decodeFailures.map(f=>f.eventId)}))]};throw first;}
 try{projectBatch(state,makeBatch(state,batchId,decoded.events));}catch(error){if(error.domainIssue)error.domainIssue={...error.domainIssue,sequenceProblems:sequenceProblems(state,decoded.events)};throw error;}return decoded;
}

module.exports={readPlan,proposalSchema,planningSchema,planningContracts,planningContract,decodePlanningEvents,inspectSequence,sequenceProblems,diagnosticView,dialects};
