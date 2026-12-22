// One existing structured-model call coordinates future directions with the
// accepted manuscript. Its proposal is adopted with the next chapter, never
// written into canonical state while generation is still running.
const protocol=require('../story-domain/model/story-director');
const {digest}=require('../story-domain/kernel/state');
const {fingerprint}=require('./source-identity');
const {runWorker}=require('../infrastructure/novel-worker');
const {structureSchema,checkPlanningContent}=require('../novel-structure');
const {decodeObject}=require('../model-adapters/json');
const jobs=require('./jobs');
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===[...keys].sort().join(',');
function check(ok,message){if(!ok)throw Error('故事统筹：'+message);}
function seal(bundle){const {proposalDigest,...body}=bundle;return digest(body);}
function validate(bundle,state){
 const keys=['schemaVersion','projectId','sourceFingerprint','outlineId','baseRevision','throughChapter','sourceChapters','progress','adjustment','outline','proposalDigest'];
 const version=bundle?.schemaVersion;
 check([1,2,3,4,5,6].includes(version)&&exact(bundle,[...keys,...(version>=2?['closure']:[]),...(version>=3?['continuity']:[]),...(version>=4?['pivotal','possibleOutcomes','chapterLandings']:[])]),'方案格式无效');
 check(bundle.projectId===state.project.id&&bundle.sourceFingerprint===fingerprint(state),'作品或来源资料已经变化，请重新生成方向');
 const source=protocol.sources(state);check(source,'没有正式前文可绑定');
 check(bundle.outlineId===source.outline.id&&bundle.baseRevision===(source.outline.revision||1)&&bundle.throughChapter===source.throughChapter&&digest(bundle.sourceChapters)===digest(source.sourceChapters),'大纲或前文版本已经变化');
 check(bundle.proposalDigest===seal(bundle),'方向草稿记录被修改');
 protocol.progress(bundle.progress,source);check(typeof bundle.adjustment==='string'&&bundle.adjustment.trim()&&bundle.adjustment.length<=120000,'缺少方向说明');
 if(version>=2)protocol.closure(bundle.closure);
 if(version>=3)protocol.continuity(bundle.continuity,source,{version});
 protocol.compiled(bundle.outline,source);
 if(version>=4){
  protocol.pivotal(bundle.pivotal,source,{version});
  protocol.possibleOutcomes(bundle.possibleOutcomes,source);
  protocol.chapterLandings(bundle.chapterLandings,bundle.outline,source);
 }
 return bundle;
}
function virtualState(state,bundle){
 validate(bundle,state);const result=structuredClone(state),outline=result.assets.find(a=>a.id===bundle.outlineId);
 outline.revision=bundle.baseRevision+(digest(outline.data)===digest(bundle.outline.data)?0:1);outline.data=structuredClone(bundle.outline.data);outline.fields=structuredClone(bundle.outline.fields);
 return result;
}
async function plan(state,complete,{invoke=jobs.invoke,invokeWorker=jobs.invokeWorker,unchanged=()=>{},note=''}={}){
 const source=protocol.sources(state);if(!source)return null;
 check(typeof complete==='function','缺少结构化模型连接');
 const base=fingerprint(state),projectId=state.project.id;
 const current=()=>{unchanged();check(state.project.id===projectId&&fingerprint(state)===base,'统筹输入已变化');};
 const worker=async(payload,processor=()=>runWorker(payload))=>{current();const result=await invokeWorker(processor,payload);current();return result;};
 const prepared=await worker({action:'prepare',step:'outline',contextProjection:'story-direction',state,chapterNumber:source.throughChapter+1,targetId:source.outline.id,note,authorityMode:'author-led'});
 check(digest(prepared.context?.outlineContinuation)===digest(protocol.continuation(source)),'既有大纲编译器未确认相同的未写范围');
 const outlineSchema=structureSchema('outline',prepared).schema.properties.candidates.items.properties.data;
 const archiveProtocol=require('../story-domain/model/source-archive');
 const archive=archiveProtocol.create({projectId,sourceDigest:base,material:{authorContext:{acceptedChapters:source.chapters.map(a=>({assetId:a.id,revision:a.revision||1,number:a.data.chapterNumber,title:a.data.title,content:a.data.content}))}}});
 const lookups=[];let offered=0;
 const build=(allocation={}, {replay=false}={})=>{
  const provider=replay?{}:complete.allocation?.('story-direction')||{},limits={};
  for(const key of ['callsRemaining','maxTokens','outputTokensRemaining']){
   const values=[provider[key],allocation[key],key==='maxTokens'?(complete.settings?.maxTokens??4096):undefined].filter(v=>v!==undefined);
   check(values.every(v=>Number.isSafeInteger(v)&&v>=0),'模型调用预算无效');if(values.length)limits[key]=Math.min(...values);
  }
  // Leave a prose response and its independent memory registration.
  if(limits.callsRemaining!==undefined&&limits.callsRemaining<3||limits.maxTokens<256||limits.outputTokensRemaining!==undefined&&limits.outputTokensRemaining<768)throw Object.assign(Error('本轮预算不足以统筹、正文和状态登记，未追加调用。'),{budgetExceeded:true,jobControl:true,status:409});
  let prompt=protocol.prompt(state,prepared,source,{note,outlineSchema});
  offered=Math.min(2-lookups.length,Math.max(0,(limits.callsRemaining??5)-3));
  const offeredPrompt=archiveProtocol.offer({...prompt,schema:prompt.schema.schema},archive,lookups,offered);
  prompt={...offeredPrompt,schema:{...prompt.schema,schema:offeredPrompt.schema}};
  check(prompt.sys.length+prompt.user.length+JSON.stringify(prompt.schema).length<=100000,'完整统筹输入超过100000字符预算，未截断资料');
  const maxTokens=Math.min(limits.maxTokens,limits.outputTokensRemaining===undefined?Infinity:limits.outputTokensRemaining-512);
  return {...prompt,maxTokens,allocation:{...limits,maxTokens}};
 };
 current();
 let raw;
 for(;;){
  raw=await invoke(value=>complete(typeof value==='function'?value({}):value),build,'story-direction'+(lookups.length?'-lookup-'+lookups.length:''));
  current();const response=decodeObject(raw);
  if(!archiveProtocol.isRequest(response))break;
  check(offered>0,'查阅额度已用完');
  lookups.push({request:response,result:archive.execute(response,{projectId,sourceDigest:base})});
 }
 current();
 check(typeof raw==='string','模型须返回原始JSON文本');
 // Keep the provider's exact raw response as the checkpoint dependency. The
 // worker's deterministic candidate envelope is not the provider response;
 // hashing that envelope would make a rejected compilation replay forever.
 const payload={action:'compile-story-direction',step:'outline',raw,projectId,sourceFingerprint:base,settings:prepared.settings,characterIds:source.characterIds,outlineContinuation:{...protocol.continuation(source),originalOutline:source.outline.data}};
 const {native,outline}=await worker(payload,async()=>{
  try{
   const native=protocol.parse(decodeObject(raw),source);
   const parsed=await runWorker({action:'parse',step:'outline',raw:JSON.stringify({candidates:[{label:'后续故事方向',data:native.outline}]}),settings:payload.settings,characterIds:payload.characterIds,outlineContinuation:payload.outlineContinuation});
   check(parsed.candidates?.length===1,'后续方向编译数量无效');checkPlanningContent('outline',parsed.candidates);
   const {data,fields,review,outlineContinuation}=parsed.candidates[0],outline={data,fields,review,outlineContinuation};
   protocol.compiled(outline,source);return {native,outline};
  }catch(error){
   // A processor outage retries that processor. A semantic rejection must
   // re-ask the model owning this exact raw response, within the same budget.
   if(!error.workerFailure)error.workerValidation=true;
   throw error;
  }
 });
 const {progress,adjustment,closure,continuity,pivotal,possibleOutcomes,chapterLandings}=native;
 const bundle={schemaVersion:native.patch?6:5,projectId,sourceFingerprint:base,outlineId:source.outline.id,baseRevision:source.outline.revision||1,throughChapter:source.throughChapter,sourceChapters:source.sourceChapters,progress,adjustment,closure,continuity,pivotal,possibleOutcomes,chapterLandings,outline};
 bundle.proposalDigest=seal(bundle);current();return validate(bundle,state);
}
module.exports={plan,validate,virtualState};
