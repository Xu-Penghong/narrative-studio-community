const {digest}=require('../kernel/state'),{compileDeclarations}=require('./declarations');
const V=require('./vocabulary');
const characterPlan=require('./characters');
const closed=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
function check(ok,message,details={}){try{require('../kernel/common').check(ok,message,'invalid_thread_change',details);}catch(error){throw error;}}
function registry(threads){return threads.slice().sort((a,b)=>a.id.localeCompare(b.id)).map((thread,i)=>({...thread,ref:'T'+(i+1)+':'+[...thread.description].slice(0,48).join('')}));}
function allowedActions(threads){return threads.some(t=>t.status==='open')?V.threadActions:['plant'];}
function schema(threads){const nullable={type:['string','null']},properties={action:{type:'string',enum:allowedActions(threads)},threadRef:{type:'string'},description:nullable,development:{type:'string'},resolution:nullable};return {type:'array',maxItems:V.limits.threads,items:{type:'object',additionalProperties:false,required:Object.keys(properties),properties}};}
function compileThreadActions(actions,threads,projectId,chapterNumber){
 check(Array.isArray(actions)&&actions.length<=V.limits.threads,'伏笔安排须为最多六项数组');const known=new Map();for(const row of registry(threads)){known.set(row.ref,row);known.set(row.ref.split(':')[0],row);}const seen=new Set();
 return actions.map(row=>{
   check(closed(row,schema(threads).items.required)&&V.threadActions.includes(row.action)&&typeof row.threadRef==='string'&&typeof row.development==='string'&&row.development.trim()&&row.development.length<=1500,'伏笔安排字段无效');
   let id,description;if(row.action==='plant'){check(new RegExp(V.identifiers.creationKey.pattern).test(row.threadRef)&&typeof row.description==='string'&&row.description.trim()&&row.description.length<=1000&&row.resolution===null,'新伏笔须有独立key与明确问题');id='thread-'+digest([projectId,chapterNumber,row.threadRef]).slice(0,28);description=row.description;check(!threads.some(t=>t.id===id||t.description===description),'旧伏笔不能重新埋设');}
   else{const old=known.get(row.threadRef);check(old&&old.status==='open'&&row.description===null,'只能推进或回收本项目未解伏笔，原描述不可重写',{threadRef:row.threadRef,availableRefs:registry(threads).filter(t=>t.status==='open').map(t=>t.ref)});id=old.id;description=old.description;}
   check(!seen.has(id),'同章伏笔不能重复安排');seen.add(id);check(row.action==='resolve'?typeof row.resolution==='string'&&row.resolution.trim()&&row.resolution.length<=2000:row.resolution===null,'只有明确回收可提供答案');
   return {id,action:row.action,description,development:row.development,resolution:row.resolution,cardId:'thread-card-'+id};
 });
}
function threadCards(operations,state){return operations.map(op=>{let development=op.development;if(Array.isArray(op.sourceFactIds)){check(state&&Array.isArray(state.facts),'编译伏笔证据卡须提供提案事实，不能把自由发展说明当作事实');development=op.sourceFactIds.length?'本场明确选取的依据：'+op.sourceFactIds.map(id=>{const fact=state.facts.find(f=>f.id===id);check(fact,'伏笔依据不在提案事实中');return fact.text+'（'+fact.kind+'）';}).join('；'):'本场围绕此问题展开，不增加未选择的证据';}return {id:op.cardId,action:({plant:'埋设新的悬念，暂不回答：',develop:'推进原有悬念，仍未解答：',resolve:'明确回答原有悬念：'})[op.action]+op.description+'；'+development+(op.resolution?'；明确答案：'+op.resolution:'')+'。问题本身不是角色已经获得的证据。'};});}

function projectThreads(prior,operations,chapterNumber,alignment,content){
 const result=structuredClone(prior),quotes=new Map(alignment.events.map(row=>[row.id,row]));for(const op of operations){const row=quotes.get(op.cardId);check(row?.status==='supported'&&typeof row.evidence==='string'&&row.evidence.trim()&&content.includes(row.evidence),'伏笔安排尚无正文支持，不能确认回收或发展');let thread=result.find(t=>t.id===op.id);
   if(op.action==='plant'){check(!thread,'新伏笔ID已存在');thread={id:op.id,description:op.description,status:'open',plantedChapter:chapterNumber,resolvedChapter:null,resolutionEvidence:'',developments:[]};result.push(thread);}else check(thread?.status==='open'&&thread.description===op.description,'旧伏笔历史已变化');
   thread.developments=[...(thread.developments||[]),{chapterNumber,evidence:row.evidence}];if(op.action==='resolve'){thread.status='resolved';thread.resolvedChapter=chapterNumber;thread.resolutionEvidence=row.evidence;}
 }return result;
}
function compileSetup(decoded,state,chapterNumber,threads,{expectedSteps=0,protocol='compatible'}={}){
 const isScenes=['scene-v2','scene-v4'].includes(protocol)||decoded?.eventPlan&&Object.hasOwn(decoded.eventPlan,'scenes'),scoped=protocol==='scene-v4'||isScenes&&decoded&&!Object.hasOwn(decoded,'threadActions')&&!Object.hasOwn(decoded,'characterChanges'),names={newLocations:'locations',initialAppearances:'positions',newObjects:'objects',[isScenes?'evidenceStatements':'newFacts']:'facts'};
 if(protocol==='creative-v1'||isScenes||decoded&&Object.hasOwn(decoded,'newLocations')){
  check(closed(decoded,[...Object.keys(names),...(scoped?[]:['threadActions','characterChanges']),'eventPlan']),'新创作方案须明确新增实体与初次出场；内心变化与伏笔归入各视角场景');
  if(isScenes)check(closed(decoded.eventPlan,['decision','title','scenes']),'新创作方案须使用明确的场景计划');else check(closed(decoded.eventPlan,['decision','title','steps'])&&decoded.eventPlan.steps&&Object.values(decoded.eventPlan.steps).every(step=>closed(step,['intent','participants','changes'])),'新创作方案须使用意图、参与人物和关键变化协议');
  decoded=Object.fromEntries(Object.entries(decoded).map(([key,value])=>[names[key]||key,value]));if(scoped)decoded={...decoded,threadActions:[],characterChanges:[]};
 }
 const hasPlan=decoded&&Object.hasOwn(decoded,'eventPlan'),fields=['locations','positions','objects','facts','threadActions'];if(decoded&&Object.hasOwn(decoded,'characterChanges'))fields.push('characterChanges');if(hasPlan)fields.push('eventPlan');
 check(closed(decoded,fields),'本章安排须有明确登记与创作方案');
 if(expectedSteps&&!isScenes)check(decoded.eventPlan?.steps&&Object.keys(decoded.eventPlan.steps).length===expectedSteps,'本章方案须逐项覆盖已确认大纲情节点',{expectedSteps});
 const {threadActions,characterChanges=[],eventPlan,...declarations}=decoded,openingEvents=compileDeclarations(declarations,state,chapterNumber),result={openingEvents,threadOperations:compileThreadActions(threadActions,threads,state.projectId,chapterNumber),characterOperations:characterPlan.compileCharacterChanges(characterChanges,state)};
 if(hasPlan){
  const {projectBatch,makeBatch}=require('../kernel/state'),{readPlan}=require('./events'),plannedState=openingEvents.length?projectBatch(state,makeBatch(state,'opening-preview',openingEvents)):state,declared=new Map();
  for(const event of openingEvents)if(event.type.startsWith('register-')){const type=event.type.slice(9),field=event[type],key=event.id.slice(('declare-'+type+'-').length);declared.set(key,{id:field.id,kind:{location:'locations',object:'objects',fact:'facts'}[type]});}
  let plan;try{if(isScenes)plan=require('./scene-plan').compile(eventPlan,plannedState,{declared,sourceState:state,expectedGoals:Array.from({length:expectedSteps||1},(_,i)=>'G'+(i+1))});else{const compiled=require('./creative-plan').compile(eventPlan,plannedState);plan=readPlan(compiled.wire,plannedState,'creative-plan-proof',{declared,sourceState:state});if(compiled.creativeSteps.length)plan.creativeSteps=compiled.creativeSteps;}}catch(error){if(error.domainIssue){const bound=require('./references').references(state).forward;for(const [key,row]of declared)bound.set(row.id,key);const display=v=>Array.isArray(v)?v.map(display):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,value])=>[k,display(value)])):bound.get(v)||v;error.domainIssue=display(error.domainIssue);}throw error;}check(plan.decision==='propose','创作方案尚未包含可执行事件，请在同一方案中补齐必要实体及合法动作');
  if(scoped){
   const bindings=require('./references').references(state).forward,statuses=new Map(threads.map(t=>[t.id,t.status]));
   for(const segment of plan.sceneSegments){const {innerChange,threadActions}=segment.narrative,ids=[];delete segment.narrative;
    if(innerChange){const {sourceFactIds=[],...change}=innerChange,rows=characterPlan.compileCharacterChanges([{person:bindings.get(segment.viewpointId),...change}],state);for(const row of rows){row.cardId+='-'+segment.id;row.sceneId=segment.id;row.sourceFactIds=sourceFactIds;segment.viewpointInnerChange={emotion:row.emotion,goal:row.goal,relationships:structuredClone(row.relationships)};result.characterOperations.push(row);ids.push(row.cardId);}}
    for(const selected of threadActions){const {sourceFactIds,...choice}=selected;check(closed(choice,['action','threadRef','description','resolution']),'本场伏笔只选择问题、证据及是否解答，不另写发展事实');const wire={...choice,development:sourceFactIds.length?'采用所选证据推进问题':'围绕所选问题展开'};for(const row of compileThreadActions([wire],threads,state.projectId,chapterNumber)){check(row.action==='plant'?!statuses.has(row.id):statuses.get(row.id)==='open','同章伏笔动作顺序不符，不能重复埋设或处理已回收问题');statuses.set(row.id,row.action==='resolve'?'resolved':'open');row.cardId+='-'+segment.id;row.sceneId=segment.id;row.sourceFactIds=sourceFactIds;result.threadOperations.push(row);ids.push(row.cardId);}}
    segment.narrativeCardIds=ids;
   }
  }
projectBatch(state,makeBatch(state,'creative-validation',[...openingEvents,...plan.events]));if(isScenes)require('./scene-plan').assertCharacterScenes(plan,result.characterOperations);result.preparedPlan={sourceDigest:digest(plannedState),plan};
 }
 return result;
}
function reopenSetup(state,data){
 const {projectBatch,makeBatch,validateState}=require('../kernel/state');validateState(state);check(data?.workflow?.sourceDigest===digest(state)&&data.workflow.projectId===state.projectId,'修订方案来源已变化');const plan=structuredClone(data.workflow.plan);check(plan?.decision==='propose'&&Array.isArray(plan.events),'原候选没有可复用事件方案');
 let count=plan.openingEventCount;if(count===undefined){count=0;for(const event of plan.events){if(event.type.startsWith('register-')||event.type==='arrive'&&event.id==='initial-arrival-'+event.actorId&&state.characters.find(p=>p.id===event.actorId)?.locationId===null)count++;else break;}}
 check(Number.isInteger(count)&&count>=0&&count<=plan.events.length,'原候选开场边界无效');projectBatch(state,makeBatch(state,'revision-proof',plan.events));const openingEvents=plan.events.slice(0,count),initial=openingEvents.length?projectBatch(state,makeBatch(state,'opening-preview',openingEvents)):state;return {openingEvents,preparedPlan:{sourceDigest:digest(initial),plan:{...plan,events:plan.events.slice(count)}},threadOperations:structuredClone(data.threadPlan),characterOperations:structuredClone(data.characterPlan||[])};
}
module.exports={reopenSetup,registry,schema,allowedActions,compileSetup,compileThreadActions,threadCards,projectThreads};
