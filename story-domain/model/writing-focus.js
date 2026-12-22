const continuity=require('./scene-continuity');
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
function catalog(prepared,segments=[]){
 const request=prepared.revision?.instructions||prepared.material.authorRequest||prepared.material.chapterIntent;
 // Keep sentence delimiters and every source character. This is segmentation,
 // never extraction of inferred obligations or a rewritten plot.
 const parts=request.match(/[^。！？\n]+[。！？\n]*|[。！？\n]+/gu)||[request];
 return {tasks:parts.filter(t=>t.trim()).map((text,i)=>({id:'request:'+(i+1),text})),sources:continuity.units(prepared,segments).map(u=>({id:u.id,sourceId:u.sourceId,kind:u.kind,...(u.currentDraft?{currentDraft:true}:{}),...(u.ownerRef?{ownerRef:u.ownerRef,field:u.field}:{}),text:u.text}))};
}
function parse(value){
 if(!exact(value,['taskIds','sourceIds'])||!Array.isArray(value.taskIds)||!Array.isArray(value.sourceIds)||[...value.taskIds,...value.sourceIds].some(id=>typeof id!=='string')||new Set(value.taskIds).size!==value.taskIds.length||new Set(value.sourceIds).size!==value.sourceIds.length)throw Error('本轮选择只能包含不重复的任务及来源编号');
 return value;
}
function compile(value,prepared,segments=[]){
 parse(value);const c=catalog(prepared,segments);
 const select=(rows,ids)=>{if(ids.some(id=>!rows.some(r=>r.id===id)))throw Error('本轮选择引用当前项目不存在的任务或原文');return rows.filter(r=>ids.includes(r.id));};
 if(c.tasks.length&&!value.taskIds.length)throw Error('必须选择当前作者原句');
 return {tasks:select(c.tasks,value.taskIds),sources:select(c.sources,value.sourceIds)};
}
function schema(prepared,segments=[]){const c=catalog(prepared,segments);return {type:'object',additionalProperties:false,required:['taskIds','sourceIds'],properties:{taskIds:{type:'array',minItems:c.tasks.length?1:0,uniqueItems:true,items:c.tasks.length?{type:'string',enum:c.tasks.map(r=>r.id)}:{type:'string'},...(c.tasks.length?{}:{maxItems:0})},sourceIds:{type:'array',uniqueItems:true,items:c.sources.length?{type:'string',enum:c.sources.map(r=>r.id)}:{type:'string'},...(c.sources.length?{}:{maxItems:0})}}};}
module.exports={catalog,parse,compile,schema};
