const {check}=require('../kernel/common');
const GOALS=['satisfied','uncertain','not_satisfied'],STATUSES=['supported','uncertain','contradicts','not_written'];
const object=properties=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
const closed=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===fields.slice().sort().join(',');
function invalid(message){check(false,message,'invalid_alignment');}
function sources(content){const result=[];for(const match of content.matchAll(/\S[\s\S]*?(?=\r?\n[ \t]*\r?\n|$)/g))result.push({id:'Q'+(result.length+1),text:match[0],start:match.index,end:match.index+match[0].length});return result;}
function schema(cards,content=''){
 const ids=sources(content).map(row=>row.id),reference=object({from:{type:'string',enum:ids},to:{type:'string',enum:ids}}),evidence={anyOf:[reference,{type:'null'}]};
 const row=object({status:{type:'string',enum:STATUSES},evidence:{$ref:'#/$defs/citation'}});
 return {name:'story_chapter_alignment',strict:true,schema:{...object({goalStatus:{type:'string',enum:GOALS},summary:{type:'string'},events:{type:'object',additionalProperties:false,required:cards.map(c=>c.id),properties:Object.fromEntries(cards.map(c=>[c.id,{$ref:'#/$defs/eventEvidence'}]))},unplannedChanges:{type:'array',items:object({description:{type:'string'},evidence:{$ref:'#/$defs/sourceRange'}})},notes:{type:'array',items:{type:'string'}}}),$defs:{sourceRange:reference,citation:evidence,eventEvidence:row}}};
}
function bindEvidence(reply,content){
 const spans=sources(content),byId=new Map(spans.map(row=>[row.id,row])),resolve=value=>{if(value===null||typeof value==='string')return value;if(!closed(value,['from','to']))invalid('证据须为原文段落编号');const first=byId.get(value.from),last=byId.get(value.to);if(!first||!last||first.start>last.start)invalid('证据引用未在本次正文或顺序无效');return content.slice(first.start,last.end);};
 if(!reply||typeof reply!=='object')return reply;const result=structuredClone(reply);if(result.events&&typeof result.events==='object'&&!Array.isArray(result.events)){result.events=Object.entries(result.events).map(([id,row])=>{if(!closed(row,['status','evidence']))invalid('逐事件证据对象字段无效');return {id,...row};});}if(Array.isArray(result.events))for(const row of result.events)if(row&&Object.hasOwn(row,'evidence'))row.evidence=resolve(row.evidence);if(Array.isArray(result.unplannedChanges))for(const row of result.unplannedChanges)if(row&&Object.hasOwn(row,'evidence'))row.evidence=resolve(row.evidence);return result;
}
function readAlignment(reply,plan,content){
 const rawEvidence=new Map(Array.isArray(reply?.events)?reply.events.map(row=>[row.id,row.evidence]):Object.entries(reply?.events||{}).map(([id,row])=>[id,row.evidence])),paragraphs=new Map(sources(content).map(row=>[row.id,row]));
 reply=bindEvidence(reply,content);
 const cards=[...plan.events,...(plan.narrativeCards||[])];
 if(!closed(reply,['goalStatus','summary','events','unplannedChanges','notes'])||!GOALS.includes(reply.goalStatus)||typeof reply.summary!=='string'||!reply.summary.trim()||reply.summary.length>10000||!Array.isArray(reply.events)||reply.events.length!==cards.length||!Array.isArray(reply.unplannedChanges)||reply.unplannedChanges.length>40||!Array.isArray(reply.notes)||reply.notes.length>10||reply.notes.some(n=>typeof n!=='string'||n.length>500))invalid('关键事件对齐协议无效');
 const ids=new Set(cards.map(e=>e.id)),seen=new Set();for(const row of reply.events){if(!closed(row,['id','status','evidence'])||!ids.has(row.id)||seen.has(row.id)||!STATUSES.includes(row.status)||row.evidence!==null&&(typeof row.evidence!=='string'||!row.evidence.trim()||!content.includes(row.evidence))||row.status==='supported'&&row.evidence===null)invalid('对齐须完整引用唯一事件及真实正文证据');seen.add(row.id);}
 for(const row of reply.unplannedChanges)if(!closed(row,['description','evidence'])||typeof row.description!=='string'||!row.description.trim()||typeof row.evidence!=='string'||!row.evidence.trim()||!content.includes(row.evidence))invalid('计划外关键变更须有真实正文证据');
 const ordered=[],sequenceIssues=[];for(const event of plan.events.slice(plan.openingEventCount||0)){const row=reply.events.find(r=>r.id===event.id);if(row.status!=='supported')continue;const raw=rawEvidence.get(event.id);let span=null;
  if(raw&&typeof raw==='object'){const first=paragraphs.get(raw.from),last=paragraphs.get(raw.to);if(first&&last)span={start:first.start,end:last.end};}
  else if(typeof raw==='string'){const start=content.indexOf(raw);if(start>=0&&content.indexOf(raw,start+1)<0)span={start,end:start+raw.length};}
  if(!span)continue;for(const previous of ordered)if(span.end<=previous.span.start)sequenceIssues.push({earlierEventId:previous.id,laterEventId:event.id,reason:'明确分离的正文证据次序与已选择事件顺序相反'});ordered.push({id:event.id,span});
 }
 return sequenceIssues.length?{...reply,sequenceIssues}:reply;
}

module.exports={schema,readAlignment,sources};
