// Read-only access to the prepared project's accepted prose. No generated
// summaries, inferred state, filesystem paths, or writes are exposed here.
const {digest}=require('../kernel/state');
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const paragraphs=content=>content.split(/\n\s*\n/);
function documents(prepared){
 const chapters=prepared.material.authorContext?.acceptedChapters||[];
 const docs=chapters.map(c=>({sourceId:'chapter:'+c.assetId,number:c.number,title:c.title||'',revision:c.revision||1,content:c.content,contentHash:digest(c.content),paragraphs:paragraphs(c.content)}));
 if(new Set(docs.map(d=>d.sourceId)).size!==docs.length)throw Error('原文档案编号重复');
 return docs;
}
function create(prepared){
 const scope={projectId:prepared.projectId,sourceDigest:prepared.sourceDigest};
 const docs=documents(prepared);
 const catalog=docs.map(({paragraphs,content,...d})=>({...d,paragraphs:paragraphs.length,characters:content.length}));
 const window=(doc,start,end)=>({sourceId:doc.sourceId,chapterNumber:doc.number,revision:doc.revision,contentHash:doc.contentHash,paragraphs:doc.paragraphs.slice(start,end).map((text,i)=>({number:start+i+1,text}))});
 return {scope:structuredClone(scope),catalog:structuredClone(catalog),execute(command,providedScope){
  if(!exact(providedScope,['projectId','sourceDigest'])||providedScope.projectId!==scope.projectId||providedScope.sourceDigest!==scope.sourceDigest)throw Error('原文查阅项目或版本不符');
  if(exact(command,['read'])&&exact(command.read,['sourceId','paragraph'])){
   const doc=docs.find(d=>d.sourceId===command.read.sourceId),start=command.read.paragraph-1;
   if(!doc||!Number.isInteger(start)||start<0||start>=doc.paragraphs.length)throw Error('原文章节或段落不存在');
   let end=start,size=0;
   while(end<doc.paragraphs.length&&end-start<12&&size+doc.paragraphs[end].length<=12000){size+=doc.paragraphs[end].length;end++;}
   if(end===start)throw Error('原文单段超出查阅预算，未截断或改写');
   return {kind:'read',passage:window(doc,start,end),nextParagraph:end<doc.paragraphs.length?end+1:null};
  }
  if(exact(command,['search'])&&typeof command.search==='string'&&command.search.trim()&&command.search.length<=120){
   const terms=[...new Set(command.search.trim().toLocaleLowerCase().split(/\s+/u))];
   if(terms.length>6)throw Error('查阅关键词过多');
   const hits=docs.flatMap(doc=>doc.paragraphs.map((text,i)=>({doc,i,score:terms.filter(t=>text.toLocaleLowerCase().includes(t)).length}))).filter(h=>h.score>0).sort((a,b)=>b.score-a.score||b.doc.number-a.doc.number||a.i-b.i);
   const selected=[],seen=new Set();let size=0;
   for(const h of hits){if(selected.length>=6)break;const start=Math.max(0,h.i-1),end=Math.min(h.doc.paragraphs.length,h.i+2),key=h.doc.sourceId+':'+h.i;if(seen.has(key))continue;const length=h.doc.paragraphs.slice(start,end).join('\n\n').length;if(size+length>12000)continue;size+=length;seen.add(key);selected.push({matchedParagraph:h.i+1,...window(h.doc,start,end)});}
   return {kind:'search',query:command.search,hits:selected,scope:'关键词命中的原段及相邻段落；相关性排序不是事实新旧或真伪判定。未命中不表示故事中不存在。'};
  }
  throw Error('原文查阅请求格式无效');
 }};
}
const readSchema={type:'object',additionalProperties:false,required:['read'],properties:{read:{type:'object',additionalProperties:false,required:['sourceId','paragraph'],properties:{sourceId:{type:'string'},paragraph:{type:'integer',minimum:1}}}}};
const searchSchema={type:'object',additionalProperties:false,required:['search'],properties:{search:{type:'string',minLength:1,maxLength:120}}};
function offer(prompt,archive,history,remaining){
 if(!archive.catalog.length)return prompt;
 const body=JSON.parse(prompt.user);
 body.sourceArchive={catalog:archive.catalog,remainingLookups:remaining,
  instruction:remaining?'写作时如需确认前章，可先返回{"read":{"sourceId":"目录编号","paragraph":1}}读取原文，或返回{"search":"空格分隔的原文关键词"}查找邻近段落；每次只选一个查阅动作，本次不同时输出正文。资料足够时直接按原格式写正文。':'查阅额度已用完，按原格式返回正文。',
  results:history,authority:'只读的已采用原文，人物言论仍属于原说话者；查阅不改变人物知情、故事事件或作品资料。'};
 return {...prompt,sys:prompt.sys+(remaining?'写正文前也可按sourceArchive约定请求查阅已采用原文。':''),user:JSON.stringify(body),schema:remaining?{anyOf:[prompt.schema,readSchema,searchSchema]}:prompt.schema};
}
const isRequest=v=>!!v&&typeof v==='object'&&(Object.hasOwn(v,'read')||Object.hasOwn(v,'search'));
module.exports={documents,create,offer,isRequest,paragraphs};
