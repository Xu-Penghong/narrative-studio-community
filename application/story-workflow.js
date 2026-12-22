// Event-first orchestration. A checker can attach evidence or request review;
// it cannot rewrite the event plan, identities or projected story state.
const {validateState,makeBatch,projectBatch,digest}=require('../story-domain/kernel/state');
const {strictDecode}=require('./story-codec');
const {readPlan}=require('../story-domain/model/events');
const {readAlignment}=require('../story-domain/model/alignment');
const {planPrompt,writerPrompt,alignmentPrompt}=require('../story-domain/model/tasks');
const {LIMITS}=require('../model-adapters/novel');
const count=text=>[...text].filter(c=>! /\s/u.test(c)).length;
const validProse=(text,target)=>typeof text==='string'&&text.trim()&&text.length<=120000&&!/^\s*(?:```|\{|\[)/.test(text)&&count(text)>=target;
const closed=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===fields.slice().sort().join(',');
function invalid(message){throw Object.assign(new Error(message),{workflowValidation:true});}
async function parsePlan(raw,state,batchId){return readPlan(await strictDecode(raw),state,batchId);}
async function generateStoryChapter(input,complete,{invoke=(fn,prompt,stage)=>require('../novel-jobs').invoke(fn,prompt,stage),unchanged=()=>{}}={}){
 if(!input||!['state','goal','minCharacters','batchId'].every(key=>Object.hasOwn(input,key))||Object.keys(input).some(key=>!['state','goal','minCharacters','batchId','openingEvents','context','additionalCards','repairAlreadyUsed','preparedPlan'].includes(key)))invalid('章节请求须有起点状态、目标、篇幅和批次');validateState(input.state);if(input.repairAlreadyUsed!==undefined&&typeof input.repairAlreadyUsed!=='boolean')invalid('修正额度标记无效');if(typeof input.goal!=='string'||!input.goal.trim()||input.goal.length>8000||!Number.isInteger(input.minCharacters)||input.minCharacters<50||input.minCharacters>6000)invalid('章节目标或篇幅无效');
 const openingEvents=structuredClone(input.openingEvents||[]),additionalCards=structuredClone(input.additionalCards||[]),context=input.context||'';if(!Array.isArray(openingEvents)||openingEvents.length>40||typeof context!=='string'||context.length>100000||!Array.isArray(additionalCards)||additionalCards.length>12||additionalCards.some(card=>!closed(card,['id','action'])||typeof card.id!=='string'||typeof card.action!=='string'||!card.action.trim()||card.action.length>3000))invalid('开场事件、叙事卡或上下文无效');
 for(const key of (input.preparedPlan?['prose','align']:['plan','prose','align']))if(typeof complete[key]!=='function')invalid('缺少生成阶段：'+key);
 const base=structuredClone(input.state),sourceDigest=digest(base),planningState=openingEvents.length?projectBatch(base,makeBatch(base,'opening-preview',openingEvents)):base,trace=[];let calls=0,repairUsed=input.repairAlreadyUsed===true,plan,content='',alignment=null,segments=[];
 const check=()=>{unchanged();if(digest(input.state)!==sourceDigest)throw Object.assign(new Error('生成起点已变化，不能覆盖新状态'),{status:409});};
 const call=async(fn,prompt,stage)=>{check();if(calls>=LIMITS.contentCalls)invalid('本流程内容调用预算已到');calls++;trace.push({stage});const result=await invoke(fn,prompt,stage);check();return result;};
 const decode=async raw=>{try{return await strictDecode(raw);}catch(error){if(error.jobControl||error.workerFailure||error.status===409)throw error;invalid(error.message);}};
 const pending=(stage,reason)=>({schemaVersion:1,projectId:base.projectId,batchId:input.batchId,status:'needs_review',stage,reason,sourceDigest,contentHash:digest(content),plan:plan||null,content,alignment,...(segments.length?{proseSegments:segments.map(s=>({...s,contentHash:digest(s.content)}))}:{}),proposedState:plan?.decision==='propose'?projectBatch(base,makeBatch(base,input.batchId,plan.events)):null,modelCalls:calls,repairUsed,trace});
 let raw='',problem='';
 if(input.preparedPlan){check();if(input.preparedPlan.sourceDigest!==digest(planningState)||input.preparedPlan.plan?.decision!=='propose')invalid('创作方案来源已变化');plan={...structuredClone(input.preparedPlan.plan),openingEventCount:openingEvents.length,events:[...openingEvents,...input.preparedPlan.plan.events],...(additionalCards.length?{narrativeCards:additionalCards}:{})};projectBatch(base,makeBatch(base,input.batchId,plan.events));const ids=[...plan.events,...additionalCards].map(row=>row.id);if(new Set(ids).size!==ids.length)invalid('写作卡编号重复');}
 else for(;;){raw=await call(complete.plan,planPrompt(planningState,input.goal,raw,problem,context),'story-plan');try{let proposed=readPlan(await decode(raw),planningState,input.batchId);if(proposed.decision==='propose'){proposed={...proposed,openingEventCount:openingEvents.length,events:[...openingEvents,...proposed.events],...(additionalCards.length?{narrativeCards:additionalCards}:{})};projectBatch(base,makeBatch(base,input.batchId,proposed.events));const ids=[...proposed.events,...additionalCards].map(row=>row.id);if(new Set(ids).size!==ids.length)invalid('写作卡编号重复');}plan=proposed;break;}catch(error){if(error.jobControl||error.workerFailure||error.status===409)throw error;if(repairUsed)return pending('plan',error.message);repairUsed=true;problem=error.domainIssue||error.message;}}
 if(plan.decision==='needs_review')return pending('plan',plan.reason||'模型未提出可执行事件方案');
 const sceneWriter=require('../story-domain/model/scene-writing'),scenePackets=plan.sceneSegments?.length?sceneWriter.packets(base,plan,input.goal,input.minCharacters,context):null;
 const writeScene=async(index,problem='',revision=false,target)=>{const packet=target?{...scenePackets[index],minimumCharacters:target}:scenePackets[index],old=segments[index]?.content||'',previous=scenePackets.slice(0,index).findLastIndex(p=>p.data.viewpoint===packet.data.viewpoint),lead=previous>=0?segments[previous].content:'';return call(complete.prose,sceneWriter.prompt(packet,old,problem,lead),'story-prose-'+packet.sceneId+(revision?'-revision':''));};
 if(scenePackets){
  for(let i=0;i<scenePackets.length;i++){
   let text=await writeScene(i);segments.push({id:scenePackets[i].sceneId,content:typeof text==='string'?text:''});
   if(!validProse(text,1)){
    if(repairUsed){content=segments.map(s=>s.content).join('\n\n');return pending('prose','本场正文格式或篇幅未达目标');}
    repairUsed=true;text=await writeScene(i,'本场须完整纯文本，达到所列最低篇幅，不拼接追加片段。',true);segments[i].content=typeof text==='string'?text:'';
    if(!validProse(text,1)){content=segments.map(s=>s.content).join('\n\n');return pending('prose','一次修正后本场正文仍不合格');}
   }
  }
  content=segments.map(s=>s.content).join('\n\n');
  if(content.length>120000)return pending('prose','正文超过长度上限');
  if(count(content)<input.minCharacters){
   if(repairUsed)return pending('prose','完整章节篇幅未达目标，唯一修正已使用');
   const deficits=segments.map((s,i)=>scenePackets[i].minimumCharacters-count(s.content)),index=deficits.indexOf(Math.max(...deficits)),target=Math.max(scenePackets[index].minimumCharacters,count(segments[index].content)+input.minCharacters-count(content));repairUsed=true;
   const expanded=await writeScene(index,'全章篇幅不足，只展开本场既有动作、对白与感受，不增加关键事实或动作。',true,target);segments[index].content=typeof expanded==='string'?expanded:'';content=segments.map(s=>s.content).join('\n\n');
   if(!validProse(expanded,1)||!validProse(content,input.minCharacters))return pending('prose','一次场景展开后全章仍未达到目标');
  }
 }else{
  let writerProblem='';
  for(;;){content=await call(complete.prose,writerPrompt(base,plan,input.goal,input.minCharacters,content,writerProblem,context),'story-prose');
   if(validProse(content,input.minCharacters))break;
   if(repairUsed){content=typeof content==='string'?content:'';return pending('prose','正文格式或篇幅未达目标');}repairUsed=true;writerProblem='正文需完整纯文本，至少'+input.minCharacters+'个非空白字符，不返回JSON或追加片段';
  }
 }
 let alignmentError='';
 for(;;){raw=await call(complete.align,alignmentPrompt(base,plan,input.goal,content,alignmentError,context),'story-alignment');
   try{alignment=readAlignment(await decode(raw),plan,content);}catch(error){if(error.jobControl||error.workerFailure||error.status===409)throw error;if(repairUsed)return pending('alignment',error.message);repairUsed=true;alignmentError=error.message;continue;}
   const ready=alignment.goalStatus==='satisfied'&&!alignment.sequenceIssues?.length&&!alignment.unplannedChanges.length&&alignment.events.every(e=>e.status==='supported');
   if(ready){const quotes=new Map(alignment.events.map(e=>[e.id,e.evidence])),groundedEvents=plan.events.map(e=>({...e,evidence:quotes.get(e.id)}));return {...pending('complete','关键事件已对齐，仍须作者确认采用'),status:'ready',groundedEvents,proposedState:projectBatch(base,makeBatch(base,input.batchId,groundedEvents),{sourceText:content})};}
   const confirmed=alignment.sequenceIssues?.length||alignment.goalStatus==='not_satisfied'||alignment.unplannedChanges.length||alignment.events.some(e=>['contradicts','not_written'].includes(e.status));
   if(!confirmed||repairUsed)return pending('alignment','关键事件尚需作者核对，未改变正式状态');
   if(scenePackets){
    const id=sceneWriter.affectedScene(alignment,plan,segments);if(!id)return pending('alignment','问题跨场景或定位不明确，保留正文与方案，未整章重写');
    const index=segments.findIndex(s=>s.id===id);repairUsed=true;const revised=await writeScene(index,JSON.stringify(alignment),true);segments[index].content=typeof revised==='string'?revised:'';content=segments.map(s=>s.content).join('\n\n');
    if(!validProse(revised,1)||!validProse(content,input.minCharacters))return pending('prose','一次场景修订后正文仍不合格，已停止');
   }else{
    repairUsed=true;content=await call(complete.prose,writerPrompt(base,plan,input.goal,input.minCharacters,content,JSON.stringify(alignment),context),'story-prose-revision');
    if(!validProse(content,input.minCharacters)){content=typeof content==='string'?content:'';return pending('prose','一次修订后正文仍不合格，已停止');}
   }
   alignmentError='';
 }
}
function approveStoryChapter(current,candidate,{authorReviewed=false}={}){
 validateState(current);if(candidate?.projectId!==current.projectId||candidate.status!=='ready'||authorReviewed!==true)invalid('须为当前项目已对齐的候选，并由作者明确确认');
 if(digest(candidate.content)!==candidate.contentHash||!Array.isArray(candidate.groundedEvents))invalid('正文已变化，请重新对齐');
 const declared=candidate.groundedEvents.map(({evidence,...event})=>event);if(digest(declared)!==digest(candidate.plan?.events))invalid('正文对齐证据不能替换原事件方案');
 if(digest(current)!==candidate.sourceDigest)throw Object.assign(new Error('正式起点状态已变化，请重新生成'),{status:409});
 const result=projectBatch(current,makeBatch(current,candidate.batchId,candidate.groundedEvents),{projectId:current.projectId,sourceText:candidate.content});if(digest(result)!==digest(candidate.proposedState))invalid('候选状态不等于其事件计算结果');return result;
}
async function reviewStoryChapter(state,candidate,complete,{context='',goal='',unchanged=()=>{}}={}){
 validateState(state);const sourceDigest=digest(state);if(candidate.projectId!==state.projectId||candidate.sourceDigest!==sourceDigest||!candidate.plan||!validProse(candidate.content,50))invalid('重核草稿的来源、方案或正文无效');
 projectBatch(state,makeBatch(state,candidate.batchId,candidate.plan.events));let alignment,problem='',calls=0;const check=()=>{unchanged();if(digest(state)!==sourceDigest)throw Object.assign(new Error('重核起点已变化'),{status:409});};
 for(let attempt=0;attempt<2;attempt++){check();calls++;const raw=await require('../novel-jobs').invoke(complete.align,alignmentPrompt(state,candidate.plan,goal,candidate.content,problem,context),'story-alignment-recheck');check();try{alignment=readAlignment(await strictDecode(raw),candidate.plan,candidate.content);break;}catch(error){if(error.jobControl||error.workerFailure||error.status===409)throw error;problem=error.domainIssue||error.message;}}
 const ready=alignment?.goalStatus==='satisfied'&&!alignment.sequenceIssues?.length&&!alignment.unplannedChanges.length&&alignment.events.every(e=>e.status==='supported'),result={...candidate,contentHash:digest(candidate.content),alignment:alignment||null,status:ready?'ready':'needs_review',stage:'alignment',reason:ready?'固定正文已对齐，仍须作者确认采用':problem||'正文与原方案仍有分歧',modelCalls:calls,repairUsed:calls>1,trace:Array.from({length:calls},()=>({stage:'story-alignment-recheck'}))};
 delete result.groundedEvents;if(ready){const quotes=new Map(alignment.events.map(e=>[e.id,e.evidence]));result.groundedEvents=candidate.plan.events.map(e=>({...e,evidence:quotes.get(e.id)}));result.proposedState=projectBatch(state,makeBatch(state,candidate.batchId,result.groundedEvents),{sourceText:candidate.content});}else result.proposedState=projectBatch(state,makeBatch(state,candidate.batchId,candidate.plan.events));return result;
}
module.exports={generateStoryChapter,reviewStoryChapter,approveStoryChapter,planPrompt,writerPrompt,alignmentPrompt,parsePlan};
