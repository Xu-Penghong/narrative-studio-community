const V=require('./vocabulary');
const {clone,check,plain,keys,id,text,sourceProse,rows,canonical,digest,entityId,indexes,sceneOf}=require('./common');
const actions=require('./actions');
const CUSTODY=V.custody,EVENT_CONTRACTS=actions.contracts;
function validateState(state,projectId=state?.projectId){
  keys(state,['schemaVersion','projectId','revision','coverage','characters','locations','objects','facts','batches'],[],'故事状态');
  check(state.schemaVersion===1,'不支持的故事状态版本');id(state.projectId,'项目');check(state.projectId===projectId,'故事状态不属于当前项目');
  check(Number.isInteger(state.revision)&&state.revision>=0,'故事状态版本无效');
  check(JSON.stringify(canonical(state.coverage))===JSON.stringify(canonical(V.coverage)),'状态只声明已跟踪对象和已记录知识，不声明完整世界库存');
  const allIds=new Set();for(const key of ['characters','locations','objects','facts']){rows(state[key],key);for(const row of state[key]){plain(row,key);id(row.id,key);check(!allIds.has(row.id),'实体编号未知类型重复：'+row.id);allIds.add(row.id);}}
  const ix=indexes(state),loc=ix.locations,people=ix.characters;
  for(const location of state.locations){keys(location,V.entities.locations.required,V.entities.locations.optional,'地点');text(location.name,'地点名称');check(V.locationKinds.includes(location.kind),'地点类型无效');if(location.kind==='scene')check(location.parentId===null||loc.get(location.parentId)?.kind==='scene','场景父级须为已登记场景，不能位于存放点内');else check(typeof location.parentId==='string'&&loc.has(location.parentId),'存放地点父级未知');const ancestors=new Set();let current=location;while(current){check(!ancestors.has(current.id),'地点层级不能循环');ancestors.add(current.id);current=loc.get(current.parentId);}sceneOf(location.id,loc);}
  for(const fact of state.facts){keys(fact,V.entities.facts.required,V.entities.facts.optional,'事实');text(fact.text,'事实内容');check(V.factKinds.includes(fact.kind),'事实不能混淆已验证、记录说法和假说');check(fact.locationId===null||loc.has(fact.locationId),'事实来源地点未知');if(fact.sourceActorId!=null)check(people.has(fact.sourceActorId)&&fact.locationId===null&&fact.sourceObjectId==null,'个人认识来源须属于当前项目，不能同时声明其他来源');if(fact.sourceObjectId!=null)check(state.objects.some(o=>o.id===fact.sourceObjectId&&V.readableKinds.includes(o.kind))&&fact.locationId===null&&fact.sourceActorId==null,'文书来源须为本项目可阅读对象，且不能同时声明其他来源');}
  for(const person of state.characters){
    keys(person,V.entities.characters.required,V.entities.characters.optional,'人物');text(person.name,'人物名称');
    check(person.locationId===null||loc.get(person.locationId)?.kind==='scene','人物所在场景未知');check(person.destinationId===null||loc.get(person.destinationId)?.kind==='scene','人物目的场景未知');check(person.destinationId===null||person.locationId===null,'出发途中不能同时声明已经到达');
    rows(person.knownFactIds,'已记录知情');check(new Set(person.knownFactIds).size===person.knownFactIds.length&&person.knownFactIds.every(key=>ix.facts.has(key)),'人物知情引用未知或重复事实');
  }
  for(const object of state.objects){
    keys(object,V.entities.objects.required,V.entities.objects.optional,'关键对象');text(object.name,'对象名称');check(V.objectKinds.includes(object.kind),'对象类型无效');
    keys(object.custody,['status','characterId'],[],'保管状态');check(Object.hasOwn(CUSTODY,object.custody.status),'保管状态无效');
    if(object.custody.status==='known')check(people.has(object.custody.characterId),'保管人物不属于当前项目');else check(object.custody.characterId===null,'未知、无人保管或遗失不能偷偷指定保管人');
    keys(object.placement,['kind','characterId','locationId'],[],'放置状态');check(V.placementKinds.includes(object.placement.kind),'放置状态无效');
    if(object.placement.kind==='carried')check(object.custody.status==='known'&&object.placement.characterId===object.custody.characterId&&object.placement.locationId===null,'携带者必须与实际保管人一致，地点由人物当前位置派生');
    else if(object.placement.kind==='stored')check(object.placement.characterId===null&&loc.has(object.placement.locationId),'存放地点无效');
    else check(object.placement.characterId===null&&object.placement.locationId===null,'未知位置不能补写携带者或地点');
    if(object.custody.status==='lost')check(object.placement.kind==='unknown','遗失位置必须明确未知');
    if(object.kind==='interface')check(object.placement.kind!=='carried','操作界面不是人物新取得的独立器物');
  }
  rows(state.batches,'已应用批次');const seen=new Set();for(const batch of state.batches){keys(batch,['id','digest','revision','events'],[],'事件历史');id(batch.id,'批次');check(!seen.has(batch.id),'历史批次重复');seen.add(batch.id);check(/^[a-f0-9]{64}$/.test(batch.digest)&&Number.isInteger(batch.revision)&&batch.revision>0&&batch.revision<=state.revision,'历史批次版本或指纹无效');rows(batch.events,'历史事件');}
  return state;
}
function createState(input){
  keys(input,['projectId','characters','locations','objects','facts'],[],'初始故事状态');
  const state={schemaVersion:1,projectId:input.projectId,revision:0,coverage:clone(V.coverage),characters:clone(input.characters),locations:clone(input.locations),objects:clone(input.objects),facts:clone(input.facts),batches:[]};
  validateState(state,input.projectId);return state;
}
const EVENT_FIELDS=V.freeze(Object.fromEntries(Object.entries(actions.definitions).map(([key,value])=>[key,value.fields])));
function projectBatch(base,batch,{projectId=base?.projectId,sourceText}={}){
  validateState(base,projectId);keys(batch,['id','projectId','baseRevision','baseDigest','events'],[],'事件批次');id(batch.id,'批次');check(batch.projectId===projectId,'事件批次不属于当前项目');rows(batch.events,'事件');
  if(sourceText!==undefined){sourceProse(sourceText);for(const event of batch.events)check(typeof event?.evidence==='string'&&event.evidence.trim()&&sourceText.includes(event.evidence),'事件凭据必须逐字来自当前正文');}
  const hash=digest(batch),previous=base.batches.find(b=>b.id===batch.id);
  if(previous){check(previous.digest===hash,'同号事件批次内容冲突');return clone(base);}
  check(batch.baseRevision===base.revision&&batch.baseDigest===digest(base),'事件来源状态已变化');
  if(sourceText!==undefined)sourceProse(sourceText);
  const next=clone(base),seen=new Set();
  for(const [index,event] of batch.events.entries()){
    try{
      plain(event,'事件');const {definition,context}=actions.validateEvent(next,event);check(!seen.has(event.id),'同批事件编号重复');seen.add(event.id);
      if(sourceText!==undefined)check(typeof event.evidence==='string'&&event.evidence.trim()&&sourceText.includes(event.evidence),'事件凭据必须逐字来自当前正文');else if(event.evidence!==undefined)text(event.evidence,'事件凭据');
      definition.apply(context,event);if(definition.internal)validateState(next,projectId);
    }catch(error){if(error.domainIssue)error.domainIssue.step={index,eventId:event?.id||null,type:event?.type||null};throw error;}
  }
  next.revision++;next.batches.push({id:batch.id,digest:hash,revision:next.revision,events:clone(batch.events)});validateState(next,projectId);return next;
}
function makeBatch(state,idValue,events){validateState(state);return {id:idValue,projectId:state.projectId,baseRevision:state.revision,baseDigest:digest(state),events:clone(events)};}
function semanticState(state){validateState(state);return canonical({projectId:state.projectId,characters:state.characters.map(c=>({...c,knownFactIds:[...c.knownFactIds].sort()})).sort((a,b)=>a.id.localeCompare(b.id)),objects:state.objects.slice().sort((a,b)=>a.id.localeCompare(b.id)),facts:state.facts.slice().sort((a,b)=>a.id.localeCompare(b.id)),locations:state.locations.slice().sort((a,b)=>a.id.localeCompare(b.id))});}
module.exports={createState,validateState,projectBatch,makeBatch,entityId,digest,semanticState,EVENT_FIELDS,EVENT_CONTRACTS,CUSTODY};
