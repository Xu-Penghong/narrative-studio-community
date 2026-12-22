const {validateState,digest,makeBatch,projectBatch}=require('../kernel/state');
const {clone,sceneOf,indexes}=require('../kernel/common');
const {references,decodeEvents}=require('./references');
const A=require('../kernel/actions');
const sceneId=(state,id)=>sceneOf(id,indexes(state).locations);
function objectFrame(state,item){
 if(!item)return null;const person=id=>state.characters.find(p=>p.id===id)?.name,location=id=>state.locations.find(l=>l.id===id)?.name;
 return {object:item.name,responsibility:item.custody.status==='known'?person(item.custody.characterId):({unknown:'保管人未知',unassigned:'没有指定保管人',lost:'已遗失'})[item.custody.status],physicalPlacement:item.placement.kind==='carried'?person(item.placement.characterId)+'随身携带':item.placement.kind==='stored'?'存放在'+location(item.placement.locationId):'实际去向未知'};
}
function packet(state){
 validateState(state);const {forward}=references(state),ref=id=>id===null?null:forward.get(id),byId=(key,id)=>state[key].find(row=>row.id===id),name=(key,id)=>id===null?'未记录':byId(key,id)?.name;
 const facts=ids=>ids.map(id=>{const row=byId('facts',id);return {ref:ref(id),text:row.text,certainty:row.kind};});
 const object=row=>({ref:ref(row.id),name:row.name,kind:row.kind,custody:{status:row.custody.status,person:ref(row.custody.characterId),name:name('characters',row.custody.characterId)},placement:{kind:row.placement.kind,person:ref(row.placement.characterId),location:ref(row.placement.locationId),name:row.placement.kind==='carried'?name('characters',row.placement.characterId):name('locations',row.placement.locationId)}});
 const character=row=>{const visible=state.facts.filter(f=>A.inspectAction(state,{id:'available-observe',type:'observe',actorId:row.id,factId:f.id}).allowed).map(f=>f.id);return {ref:ref(row.id),name:row.name,destination:ref(row.destinationId),alreadyKnows:facts(row.knownFactIds),personalSources:facts(state.facts.filter(f=>f.sourceActorId===row.id).map(f=>f.id)),canObserveNow:visible.map(ref),reportSources:{canReportFromMemory:row.knownFactIds.map(ref),canReadThenReportHere:visible.filter(id=>!row.knownFactIds.includes(id)).map(ref)},canSignNow:state.objects.filter(o=>A.inspectAction(state,{id:'available-sign',type:'sign',actorId:row.id,documentId:o.id}).allowed).map(o=>ref(o.id)),carrying:state.objects.filter(o=>o.placement.kind==='carried'&&o.placement.characterId===row.id).map(object),storedUnderTheirCustody:state.objects.filter(o=>o.custody.characterId===row.id&&o.placement.kind==='stored').map(object)};};
 const ordered=state.characters.slice().sort((a,b)=>parseInt(ref(a.id).slice(1),10)-parseInt(ref(b.id).slice(1),10));
 return {source:digest(state),coverage:clone(state.coverage),cast:ordered.map(p=>({ref:ref(p.id),name:p.name,currentScene:p.locationId===null?'未知或途中':name('locations',p.locationId)})),
  scenes:state.locations.filter(l=>l.kind==='scene').map(l=>({ref:ref(l.id),name:l.name,peopleHere:ordered.filter(p=>p.locationId===l.id).map(character),observableHere:state.facts.filter(f=>f.locationId!==null&&sceneId(state,f.locationId)===l.id).map(f=>({ref:ref(f.id),text:f.text,certainty:f.kind})),objectsHere:state.objects.filter(o=>o.placement.kind==='stored'&&sceneId(state,o.placement.locationId)===l.id).map(object),storage:state.locations.filter(s=>s.kind==='storage'&&sceneId(state,s.id)===l.id).map(s=>({ref:ref(s.id),name:s.name}))})),
  peopleWithUnknownLocationOrInTransit:ordered.filter(p=>p.locationId===null).map(character),
  objectSources:state.facts.filter(f=>f.sourceObjectId!=null).map(f=>({ref:ref(f.id),text:f.text,certainty:f.kind,sourceObject:ref(f.sourceObjectId)})),
  factsWithoutScene:state.facts.filter(f=>f.locationId===null&&f.sourceActorId==null&&f.sourceObjectId==null).map(f=>({ref:ref(f.id),text:f.text,certainty:f.kind})),
  objectsWithUnknownLocation:state.objects.filter(o=>o.placement.kind==='unknown').map(object)};
}
function wireState(state){
 const {shortForward}=references(state),ref=id=>id===null?null:shortForward.get(id),s=clone(state);
 for(const key of ['characters','locations','objects','facts'])for(const row of s[key])row.id=ref(row.id);
 for(const p of s.characters){p.locationId=ref(p.locationId);p.destinationId=ref(p.destinationId);p.knownFactIds=p.knownFactIds.map(ref);}
 for(const l of s.locations)l.parentId=ref(l.parentId);
 for(const o of s.objects){o.custody.characterId=ref(o.custody.characterId);o.placement.characterId=ref(o.placement.characterId);o.placement.locationId=ref(o.placement.locationId);}
 for(const f of s.facts){f.locationId=ref(f.locationId);if(Object.hasOwn(f,'sourceActorId'))f.sourceActorId=ref(f.sourceActorId);if(Object.hasOwn(f,'sourceObjectId'))f.sourceObjectId=ref(f.sourceObjectId);}
 // Batch history remains authoritative in the canonical state, never mixed
 // with request-local handles or sent as additional actor knowledge.
 s.batches=[];return s;
}
function writingCards(state,events){
 validateState(state);const owner=(s,id)=>{const item=s.objects.find(o=>o.id===id);return item.custody.status==='known'?s.characters.find(p=>p.id===item.custody.characterId).name:({unknown:'保管人未知',unassigned:'没有指定保管人',lost:'已遗失'})[item.custody.status];};
 let previous=state;return events.map((e,index)=>{
   const next=projectBatch(state,makeBatch(state,'writing-preview-'+index,events.slice(0,index+1))),name=(key,id)=>next[key].find(row=>row.id===id)?.name,p=id=>name('characters',id),o=id=>name('objects',id),l=id=>name('locations',id),fn=id=>next.facts.find(f=>f.id===id);const {action,constraints=[]}=A.definitions[e.type].describe(A.context(next),e);
   const changedObjects=next.objects.filter(row=>!previous.objects.some(old=>old.id===row.id)||digest(row)!==digest(previous.objects.find(old=>old.id===row.id))).map(row=>({name:row.name,custodian:owner(next,row.id),placement:row.placement.kind==='carried'?p(row.placement.characterId)+'随身携带':row.placement.kind==='stored'?l(row.placement.locationId):'未知'}));
   const objectTransitions=next.objects.filter(row=>!previous.objects.some(old=>old.id===row.id)||digest(row)!==digest(previous.objects.find(old=>old.id===row.id))).map((changed,index)=>{const row=changedObjects[index],old=previous.objects.find(o=>o.id===changed.id);return {object:row.name,before:old?{custodian:owner(previous,old.id),placement:old.placement.kind==='carried'?previous.characters.find(p=>p.id===old.placement.characterId).name+'随身携带':old.placement.kind==='stored'?previous.locations.find(l=>l.id===old.placement.locationId).name:'未知'}:null,after:{custodian:row.custodian,placement:row.placement}};});
   const involved=A.definitions[e.type].fields.filter(key=>A.fields[key]?.group==='objects').map(key=>e[key]),contactObjects=[...new Set(involved)].map(id=>({before:objectFrame(previous,previous.objects.find(o=>o.id===id)),after:objectFrame(next,next.objects.find(o=>o.id===id))}));
   const refs=group=>A.definitions[e.type].fields.filter(key=>A.fields[key]?.group===group).flatMap(key=>Array.isArray(e[key])?e[key]:[e[key]]),people=[...new Set(refs('characters'))],facts=[...new Set(refs('facts'))],position=(s,id)=>{const person=s.characters.find(p=>p.id===id);return person.locationId===null?(person.destinationId?'途中，目的地'+s.locations.find(l=>l.id===person.destinationId).name:'位置未记录'):s.locations.find(l=>l.id===person.locationId).name;};
   const participantPositions=people.map(id=>({person:p(id),before:position(previous,id),after:position(next,id)})),knowledgeEffects=facts.flatMap(factId=>people.map(id=>{const had=previous.characters.find(p=>p.id===id).knownFactIds.includes(factId),has=next.characters.find(p=>p.id===id).knownFactIds.includes(factId);return {person:p(id),statement:next.facts.find(f=>f.id===factId).text,before:had?'此前已确认知晓':'此前未记录获知，不得补写成早已知道',after:has?'动作后已确认知晓':'动作后仍未记录获知',acquiresHere:!had&&has};}));
   previous=next;return {id:e.id,action,constraints,contactObjects,participantPositions,knowledgeEffects,objectTransitions,resultingObjectChanges:changedObjects};
 });
}

function knowledgeFlow(state){validateState(state);const {forward}=references(state);return state.facts.map(f=>({factId:forward.get(f.id),certainty:f.kind,source:f.sourceObjectId!=null?{object:forward.get(f.sourceObjectId)}:f.sourceActorId!=null?{person:forward.get(f.sourceActorId)}:{location:f.locationId===null?null:forward.get(f.locationId)},alreadyKnownBy:state.characters.filter(p=>p.knownFactIds.includes(f.id)).map(p=>forward.get(p.id)),canLearnNow:state.characters.filter(p=>!p.knownFactIds.includes(f.id)&&A.inspectAction(state,{id:'knowledge-source',type:'observe',actorId:p.id,factId:f.id}).allowed).map(p=>forward.get(p.id))}));}
function writingView(state,plan){
 const count=plan.openingEventCount||0;if(!Number.isInteger(count)||count<0||count>plan.events.length)throw new Error('开场事件边界无效');const opening=plan.events.slice(0,count),start=count?projectBatch(state,makeBatch(state,'writing-opening',opening)):state;
 const final=projectBatch(state,makeBatch(state,'writing-ending',plan.events));return {...(plan.creativeSteps?{sceneIntentions:clone(plan.creativeSteps)}:{}),startingScenes:packet(start),expectedChapterEnd:packet(final),openingDefinitions:writingCards(state,opening),eventCards:[...writingCards(start,plan.events.slice(count)),...(plan.narrativeCards||[])]};
}
module.exports={packet,wireState,writingCards,knowledgeFlow,writingView,objectFrame};
