// Provider-facing JSON shapes for planning documents. These schemas constrain
// structure and existing references; they never supply authored story values.
const {createHash}=require('node:crypto');
function object(properties){return {type:'object',additionalProperties:false,required:Object.keys(properties),properties};}
// Match the already supported chapter schema dialect. Some compatible
// constrained decoders misread pattern:\S as a whole-string one-character rule.
// Required/nonblank/length checks remain in the worker.
function text(){return {type:'string'};}
function array(items,minItems=0,maxItems=500){return {type:'array',items,minItems,maxItems};}
function authorBriefSpans(text){
  if(typeof text!=='string')return [];
  const spans=[];
  for(const part of text.matchAll(/[^。！？\r\n]*[。！？]|[^。！？\r\n]+/gu)){
    if(/[^ \t\f\v\u3000]/u.test(part[0]))spans.push({id:`brief-${spans.length+1}`,start:part.index,end:part.index+part[0].length});
  }
  return spans;
}
function authorActionRefs(project,world){
  const authority=world.data?.authorActionAuthority;
  if(!authority||world.stale||authority.projectId!==project.id||authority.sourceId!=='brief'||typeof project.idea!=='string')return undefined;
  if(createHash('sha256').update(project.idea).digest('hex')!==authority.sourceHash||!Array.isArray(authority.spans))return undefined;
  const catalog=new Map(authorBriefSpans(project.idea).map(span=>[span.id,span]));
  const ids=new Set();
  for(const span of authority.spans){
    const original=catalog.get(span?.id);
    if(!original||original.start!==span.start||original.end!==span.end||ids.has(span.id))return undefined;
    ids.add(span.id);
  }
  return {sourceId:'brief',assetId:world.id,revision:world.revision||1,spans:authority.spans.map(span=>catalog.get(span.id))};
}
function registryIds(prepared){
  const registry=prepared.context?.characterRegistry||[];
  if(!Array.isArray(registry)||registry.some(c=>!c||typeof c.assetId!=='string'||!c.assetId.trim()))throw new Error('人物注册表必须包含有效assetId。');
  const ids=registry.map(c=>c.assetId);
  if(new Set(ids).size!==ids.length)throw new Error('人物注册表assetId不能重复。');
  return ids;
}
function structureSchema(step,prepared={}){
  let data;
  if(step==='world'){
    const base={era:text(),geography:text(),tone:text(),conflict:text()};
    const factions=array(object({name:text(),goal:text()}));
    const catalog=prepared.context?.authorActionCatalog;
    if(Array.isArray(catalog)){
      const ids=catalog.map(entry=>entry.id);
      const condition=object({id:text(),condition:{...text(),description:'某处设施、资源或组织流程适用的条件，保留适用场合。'},consequence:{...text(),description:'该条件成立或不成立时的流程结果。人物决定权沿用作者引用。'}});
      data=object({...base,operationalConditions:array(condition,1),authorActionRefs:{...array(ids.length?{type:'string',enum:ids}:text(),0,ids.length),uniqueItems:true,description:'只选明确规定行为主体、许可或禁止的作者原句编号。'},factions});
    }else data=object({...base,rules:array(object({id:text(),rule:text(),explanation:text()}),1),factions});
  }else if(step==='character'){
    const ids=registryIds(prepared);
    const properties=Object.fromEntries(['name','role','appearance','voice','personality','values','desires','fears','blindSpot','nonNegotiable','sacrifice','startBelief','endBelief','secret','backstory','arc'].map(k=>[k,text()]));
    // An empty registry permits no references. Do not emit invalid enum:[] or
    // invent a placeholder person simply to make the schema nonempty.
    properties.relationships=array(object({characterId:ids.length?{type:'string',enum:ids}:text(),description:text()}),0,Math.min(500,ids.length));
    data=object(properties);
  }else if(step==='outline'){
    const ids=registryIds(prepared),{totalChapters,wordsPerChapter}=prepared.settings||{};
    if(!ids.length)throw new Error('生成大纲前需要已确认的人物注册表。');
    if(!Number.isInteger(totalChapters)||totalChapters<1||totalChapters>100||!Number.isInteger(wordsPerChapter)||wordsPerChapter<400||wordsPerChapter>6000)throw new Error('大纲章数需为1–100，每章目标字数需为400–6000。');
    const first=(prepared.context?.outlineContinuation?.throughChapter??0)+1;
    if(!Number.isInteger(first)||first<1||first>totalChapters)throw new Error('后续大纲的已采用章节范围无效。');
    const chapter=object({number:{type:'integer',enum:Array.from({length:totalChapters-first+1},(_,i)=>i+first)},title:text(),goal:{...text(),description:'本章要面对的问题或冲突，不预定人物的具体回答和结果。'},
      characterIds:array({type:'string',enum:ids},0,Math.min(500,ids.length)),plotPoints:array({...text(),description:'可调整的阻力、代价或可能方向，包括关键解法需要铺垫、查证或争取的条件；未确定的条件不是已成立事实，不预写人物答复和成功结果。'})});
    const unit=object({id:text(),title:text(),chapters:array(chapter,1,totalChapters)});
    const arc=object({id:text(),title:text(),units:array(unit,1,totalChapters)});
    if(prepared.outlineFormat!==undefined&&prepared.outlineFormat!=='linked-tables-v1')throw new Error('未知大纲生成协议。');
    data=prepared.outlineFormat==='linked-tables-v1'?object({title:text(),summary:text(),
      arcs:array(object({id:text(),title:text()}),1,totalChapters),
      units:array(object({id:text(),arcId:{...text(),description:'所属卷的id'},title:text()}),1,totalChapters),
      chapters:array(object({...chapter.properties,unitId:{...text(),description:'所属单元的id'}}),totalChapters,totalChapters)
    }):first>1?object({summary:text(),chapters:array(chapter,totalChapters-first+1,totalChapters-first+1)}):object({title:text(),summary:text(),arcs:array(arc,1,totalChapters)});
    // Total count, flattened ordering and duplicate chapter/person IDs require
    // the existing whole-document worker check; arbitrary arc partitions stay
    // available rather than being replaced with one fixed outline template.
    data.description=prepared.outlineFormat?'卷、单元、章节三张平表，归属由arcId和unitId明确引用，禁止递归嵌套；章节按1至'+totalChapters+'排列。':first>1?'只返回第'+first+'至'+totalChapters+'章的任务方向，不重复章号；已采用章计划和卷单元结构由程序原样保留。':'全部卷和单元合并后恰好'+totalChapters+'章，按1至'+totalChapters+'连续排列，不重复章号；每章人物ID不能重复。服务还会核验这些跨容器约束。';
  }else throw new Error('结构化规划Schema仅支持world、character、outline。');
  const count=prepared.candidateCount;
  if(count!==undefined&&(!Number.isInteger(count)||count<1||count>3))throw new Error('候选数量需为1–3的整数。');
  return {name:'novel_'+step+'_candidates',strict:true,schema:object({candidates:array(object({label:text(),data}),count??1,count??3)})};
}
function checkPlanningContent(step,candidates){
  for(const c of candidates){const d=c.data;let values=[];
    if(step==='outline')values=[d.summary,...d.arcs.flatMap(a=>a.units.flatMap(u=>u.chapters.flatMap(ch=>[ch.goal,...ch.plotPoints])))];
    else if(step==='world')values=[d.conflict,...d.rules.map(r=>r.explanation)];
    else if(step==='character')values=[d.role,d.personality,d.values,d.backstory,d.arc];
    if(values.length>=3&&values.every(v=>[...v.replace(/\s/gu,'')].length<=1))throw new Error('规划说明字段全部退化为单字，不能作为完整创作资料；请重新生成完整语句，检查供应商结构化输出兼容性。');
  }
}
module.exports={structureSchema,checkPlanningContent,authorActionRefs};
