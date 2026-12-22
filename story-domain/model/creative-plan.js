// Author-facing choices compile to the existing action language. No inference
// from intent prose, automatic prerequisites, new people or repaired references.
const {planningContract}=require('./events'),{references}=require('./references');
const {check}=require('../kernel/common'),V=require('./vocabulary');
const shapes={
 handover:{type:'transfer',fields:{actorId:'from',toId:'to',objectId:'object'}},
 take:{type:'take',fields:{actorId:'person',objectId:'object'}},
 place:{type:'store',fields:{actorId:'person',objectId:'object',locationId:'place'}},
 read:{type:'read',fields:{actorId:'person',objectId:'record'}},
 sign:{type:'sign',fields:{actorId:'person',documentId:'record'}},
 operate:{type:'operate-control',fields:{actorId:'person',objectId:'control'}},
 learn:{type:'learn',fields:{actorId:'person',factId:'fact'}},
 tell:{type:'communicate',fields:{actorId:'from',toIds:'listeners',factIds:'facts',channel:'via'}},
 'learn-and-tell':{type:'learn-and-report',fields:{actorId:'person',toIds:'listeners',factIds:'facts',channel:'via'}},
 lose:{type:'lose',fields:{actorId:'person',objectId:'object'}}
};
const object=properties=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
function choices(state){
 const base=planningContract(state,{allowNewReferences:true}),branches=base.schema.schema.properties.events.items.anyOf||[],byType=new Map(branches.map(branch=>[branch.properties.type.enum[0],branch])),available=[];
 for(const [kind,spec]of Object.entries(shapes)){const branch=byType.get(spec.type);if(!branch)continue;const properties={kind:{type:'string',enum:[kind]}};for(const [field,alias]of Object.entries(spec.fields))properties[alias]=structuredClone(branch.properties[field]);available.push({kind,spec,schema:object(properties),contract:base.contracts[spec.type]});}
 const depart=byType.get('depart');if(depart)available.push({kind:'move',schema:object({kind:{type:'string',enum:['move']},person:structuredClone(depart.properties.actorId),destination:structuredClone(depart.properties.destinationId),result:{type:'string',enum:['arrived','travelling']}}),contract:{effect:'明确选择出发及是否到达；到达时才获得新现场的接触范围。',preconditions:base.contracts.depart.preconditions}});
 return available;
}
function contract(state,goals){
 const actors=state.characters.map(p=>references(state).forward.get(p.id)),available=choices(state),changes={type:'array',maxItems:V.limits.planEvents,items:{anyOf:available.map(row=>row.schema)}},step=object({intent:{type:'string',minLength:1,maxLength:3000},participants:{type:'array',minItems:1,maxItems:state.characters.length,uniqueItems:true,items:{type:'string',enum:actors}},changes:{$ref:'#/$defs/creativeChanges'}});
 return {schema:object({decision:{type:'string',enum:['propose','needs_review']},title:{type:['string','null']},steps:object(Object.fromEntries(Object.keys(goals).map(key=>[key,structuredClone(step)])))}),definitions:{creativeChanges:changes},contracts:Object.fromEntries(available.map(row=>[row.kind,{effect:row.contract.effect,preconditions:row.contract.preconditions}]))};
}
function compile(plan,state){
 const keys=Object.keys(plan?.steps||{}),typed=keys.some(key=>Object.hasOwn(plan.steps[key]||{},'changes'));if(!typed)return {wire:plan,creativeSteps:[]};
 check(Object.keys(plan).sort().join(',')==='decision,steps,title','创作方案不能携带替代状态或额外字段','invalid_creative_plan');
 const {reverse}=references(state),available=new Map(choices(state).map(row=>[row.kind,row])),ordered=keys.map((_,index)=>'G'+(index+1)),events=[],creativeSteps=[];
 check(ordered.length>0&&ordered.every(key=>Object.hasOwn(plan.steps,key)),'创作情节点须完整连续','invalid_creative_plan');
 for(const key of ordered){const step=plan.steps[key];check(step&&Object.keys(step).sort().join(',')==='changes,intent,participants'&&typeof step.intent==='string'&&step.intent.trim()&&step.intent.length<=3000&&Array.isArray(step.participants)&&step.participants.length&&Array.isArray(step.changes),'情节须明确意图、参与人物和关键变化','invalid_creative_plan',{step:key});
  const people=step.participants.map(ref=>{const person=reverse.get(ref);check(person?.kind==='characters','参与人物须为已登记人物','invalid_creative_plan',{step:key,ref});return person.id;});check(new Set(people).size===people.length,'参与人物不能重复','invalid_creative_plan');
  const stepIds=[];for(const [index,change]of step.changes.entries()){
   const row=available.get(change?.kind);check(row,'未知关键变化类型','invalid_creative_plan',{step:key,kind:change?.kind});const expected=row.schema.required.slice().sort().join(',');check(Object.keys(change).sort().join(',')===expected,'关键变化字段不完整或越界','invalid_creative_plan',{step:key,kind:change.kind,required:row.schema.required});
   const roles=change.kind==='handover'?[change.from,change.to]:['tell','learn-and-tell'].includes(change.kind)?[change.from||change.person,...(Array.isArray(change.listeners)?change.listeners:[])]:[change.person];
   for(const person of roles)check(people.includes(reverse.get(person)?.id),'关键变化涉及未列入本情节的人物','invalid_creative_plan',{step:key,person});
   const id=key.toLowerCase()+'-change-'+(index+1);stepIds.push(id);
   if(change.kind==='move'){check(['arrived','travelling'].includes(change.result),'移动须明确到达或在途','invalid_creative_plan');events.push({id:id+'-depart',type:'depart',actorId:change.person,destinationId:change.destination});if(change.result==='arrived')events.push({id:id+'-arrive',type:'arrive',actorId:change.person,locationId:change.destination});}
   else{const event={id,type:row.spec.type};for(const [field,alias]of Object.entries(row.spec.fields))event[field]=change[alias];events.push(event);}
  }
  creativeSteps.push({id:key,intent:step.intent,participants:people.map(id=>state.characters.find(p=>p.id===id).name),changeIds:stepIds});
 }
 check(events.length<=V.limits.planEvents,'章节关键变化数量越界','invalid_creative_plan');return {wire:{decision:plan.decision,title:plan.title,events},creativeSteps};
}
module.exports={contract,compile};
