// Evaluation uses the very same project/job/draft/adoption boundary as HTTP.
// Seed data is explicitly authored fixture material, never model output.
const repo=require('../project-repository'),chapters=require('../application/chapter-service');
const {hash}=require('./writing-evaluation');
// The product no longer has distinct direct/selector strategies. Keep the old
// names readable for callers and archived reports, never as new A/B conditions.
const methods=Object.freeze(['project']);
const historicalMethods=Object.freeze(['direct','light-plan']);
function createFixture(example){
 if(!example||example.origin!=='authored-fixture'||!example.idea||!example.settings||!Array.isArray(example.assets)||!Array.isArray(example.chapters))throw Error('项目评测须提供明确的已采用资料夹具');
 const state=repo.createProject(example.title,example.idea),id=state.project.id;
 repo.withProject(id,()=>{
  const initial=repo.readState();initial.chapterEngine='writing';initial.novelSettings=structuredClone(example.settings);initial.assets=structuredClone(example.assets);initial.currentStep=4;
  if(initial.assets.some(a=>a.type==='chapter')||new Set(initial.assets.map(a=>a.id)).size!==initial.assets.length)throw Error('评测初始资料不能含预写章节或重复资产');
  repo.writeState(initial);
 });return id;
}
async function runChapter(projectId,complete,{method='project',maxCalls=5,signature='project-evaluation',note='',acceptForContinuity=false}={}){
 if(![...methods,...historicalMethods].includes(method))throw Error('评测写作方式无效');
 return repo.withProject(projectId,async()=>{
  const result=await chapters.run({step:'chapter',planning:false,note,maxCalls},complete,signature);
  if(result.drafts.length!==1)throw Error('章节入口未返回唯一待审稿');
  const draft=result.drafts[0],row={status:'completed',effectiveStrategy:'project-scenes',projectId,chapterNumber:draft.data.chapterNumber,content:draft.data.content,bodyHash:hash(draft.data.content),candidateId:draft.id,job:result.job,sourceChapters:draft.data.continuity.sourceChapters,acceptedForContinuity:false,semanticStatus:'ungraded'};
  if(acceptForContinuity){const asset=chapters.accept(draft);row.assetId=asset.id;row.revision=asset.revision;row.acceptedForContinuity=true;}
  return row;
 });
}
module.exports={createFixture,runChapter,methods,historicalMethods};
