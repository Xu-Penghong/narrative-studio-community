// Prepare the next response to an actual draft proposal, never an unwritten
// event plan or a judgment about whether prior prose is correct.
const focus=require('./writing-focus');
const actingFields=new Set(['name','role','appearance','voice','personality','desires','fears','blindSpot','values','nonNegotiable']);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
function enabled(p){return p?.material.authorContext?.sourceProjection==='all-accepted-prose';}
function request(p){return p.revision?.instructions||p.material.authorRequest||'推进本章的当下局面，让人物形成选择；不预定答复与结果。';}
function outline(p){const c=p.material.chapterScope;return {status:'proposed-directions-not-required-events',...(c?.source?{source:structuredClone(c.source)}:{}),direction:c?.goal||p.material.chapterIntent,possibilities:structuredClone(c?.plotPoints||[])};}
function catalog(p,{segments=[]}={}){
 const base=focus.catalog(p,segments),last='scene:'+segments.length;
 const pending=segments.at(-1)?.pendingProposal,content=segments.at(-1)?.content;
 const offset=typeof pending==='string'&&typeof content==='string'?content.lastIndexOf(pending):-1;
 const proposals=typeof pending==='string'&&pending.trim()&&offset>=0?[{id:last+'@'+offset+':'+(offset+pending.length),sourceId:last,kind:'prose',currentDraft:true,text:pending,context:base.sources.filter(s=>s.currentDraft&&s.sourceId===last&&s.text.includes(pending)).at(-1)?.text||pending}]:[];
 const parts=request(p).match(/[^。！？\n]+[。！？\n]*|[。！？\n]+/gu)||[request(p)];
 return {...base,tasks:parts.filter(t=>t.trim()).map((text,i)=>({id:'request:'+(i+1),text})),proposals,outline:outline(p),sourcePolicy:{proposal:'本轮正文实际交出的唯一待回应提议，目标固定，不能另选同段的别句。context是所在原段落，不授予额外授权。',barrier:'只为这一项提议选择影响可行性或接受的原句；拒绝和未满足条件仍保持原性质。',response:'指定人物只针对这一句作答，不替其他提议形成同意。'}};
}
const keys=['barrierIds','responderId'];
function parse(value,p,options={}){
 const c=catalog(p,options);if(!options.segments?.length)throw Error('回应选择须先有本任务实际正文，不预选尚未写出的方案');
 if(!exact(value,keys)||!Array.isArray(value.barrierIds)||value.barrierIds.length>3||new Set(value.barrierIds).size!==value.barrierIds.length||value.barrierIds.some(id=>typeof id!=='string'||!c.sources.some(s=>s.id===id)))throw Error('回应准备只能包含提议、阻力原句与回应人物编号');
 if(c.proposals.length!==1||!p.material.canon.characters.some(s=>s.ref===value.responderId))throw Error('回应目标由本轮逐字原句固定；只选择当前项目的回应人物，不能另换提议');
 return value;
}
function schema(p,options={}){
 if(!options.segments?.length)throw Error('回应选择须先有本任务实际正文，不预选尚未写出的方案');
 const c=catalog(p,options);if(c.proposals.length!==1)throw Error('没有本轮实际交出的待回应原句，不调用回应选择器');return {type:'object',additionalProperties:false,required:keys,properties:{barrierIds:{type:'array',minItems:0,maxItems:3,uniqueItems:true,items:{type:'string',enum:c.sources.map(s=>s.id)}},responderId:{enum:p.material.canon.characters.map(s=>s.ref)}}};
}
function compile(value,p,options={}){
 parse(value,p,options);const c=catalog(p,options),responder=p.material.canon.characters.find(s=>s.ref===value.responderId);
 return {status:'response-target-not-an-agreement',scenes:[{staging:{viewpoint:p.material.narration},focus:{source:c.proposals[0],responder:{ref:responder.ref,name:responder.name}},evidence:value.barrierIds.map(id=>c.sources.find(s=>s.id===id))}]};
}
function background(p,plan,options={}){
 const selected=new Set(plan.barrierIds);return {scope:'未选为这项提议的阻力不表示可以抛弃；所有底稿仍有效，也不自动成为人物知情。',records:catalog(p,options).sources.filter(s=>s.kind==='dossier'&&!actingFields.has(s.field)&&!selected.has(s.id))};
}
module.exports={enabled,catalog,parse,schema,compile,background,actingFields,request,outline};
