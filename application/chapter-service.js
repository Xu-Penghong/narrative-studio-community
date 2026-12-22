// The project-level boundary used by HTTP and project evaluation. It composes
// existing use cases and durable jobs; it is not another writing engine.
const novel=require('./novel'),jobs=require('./jobs'),repo=require('../project-repository'),store=require('../wizard-store');
const capabilities=require('./novel-capabilities');
function start(body,complete,signature){
 if(body.step!==undefined&&body.step!=='chapter')throw Object.assign(Error('章节入口只接受chapter。'),{status:400});
 const contract=capabilities.describe(repo.readState().chapterEngine||'legacy');
 if(body.chapterOperation!==undefined){
  if(!['revise','rewrite'].includes(body.chapterOperation)||contract.id!=='writing'||!body.assetId&&!body.rewriteDraftId||body.repairDraftId||body.reextractDraftId)throw Object.assign(Error('章节操作须为原文流程的局部修订或整章重写，并指定本项目来源。'),{status:400});
  const state=repo.readState();if(body.assetId&&!state.assets.some(a=>a.type==='chapter'&&a.id===body.assetId)||body.rewriteDraftId&&!state.drafts.chapter?.some(d=>d.id===body.rewriteDraftId))throw Object.assign(Error('章节操作的来源不属于当前项目。'),{status:404});
 }
 if(body.repairDraftId){const key={summary:'localSummaryRepair',state:'localStateRepair',threads:'localThreadRepair'}[body.repairScope];if(!key||!contract.features[key])throw Object.assign(Error('当前流程不支持该局部修复；可编辑正文或生成修订稿。'),{status:400});}
 return jobs.start({...body,step:'chapter'},novel,complete,signature);
}
function resume(id,maxCalls,complete,signature){
 if(jobs.get(id).step!=='chapter')throw Object.assign(Error('任务不属于章节入口。'),{status:400});
 return jobs.resume(id,maxCalls,novel,complete,signature);
}
function result(job){
 if(job.status!=='completed')throw Object.assign(Error(job.error||'章节任务尚未完成。'),{status:job.errorStatus||(job.status==='paused'?409:400),job});
 return {source:'ai',drafts:(repo.readState().drafts.chapter||[]).filter(d=>job.result.draftIds.includes(d.id)),job};
}
async function run(body,complete,signature){const job=start(body,complete,signature);return result(await jobs.wait(job.id));}
function accept(draft){
 const state=repo.readState(),candidate=typeof draft==='number'?state.drafts.chapter?.[draft]:draft;
 if(capabilities.isNovelProject(state)&&!candidate?.novel)throw Object.assign(Error('当前小说流程只采用本项目已保存的章节草稿。'),{status:409});
 return store.acceptDraft('chapter',draft);
}
module.exports={start,resume,run,result,accept,wait:id=>jobs.wait(id),get:id=>jobs.get(id),view:()=>novel.view(repo.readState())};
