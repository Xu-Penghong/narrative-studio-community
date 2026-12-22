// Product capabilities, not model quality claims. Compatibility with an old
// asset format does not grant the new writing path that format's features.
const common={draftEditing:true,explicitAdoption:true,chapterRevision:true,projectIsolation:true,durableJobs:true};
const contracts={
 legacy:{id:'legacy',label:'原有作品流程',schemaVersion:1,quality:'unverified',continuity:'snapshots',features:{...common,storySnapshots:true,characterState:true,cumulativeThreads:true,localStateRepair:true,localThreadRepair:true,localSummaryRepair:true}},
 'events-v2':{id:'events-v2',label:'事件写作（试用）',schemaVersion:2,quality:'unverified',continuity:'events',features:{...common,storySnapshots:false,characterState:true,cumulativeThreads:true,localStateRepair:false,localThreadRepair:false,localSummaryRepair:true}},
 writing:{id:'writing',label:'原文写作（试用）',schemaVersion:3,quality:'unverified',continuity:'accepted-prose',features:{...common,characterChoice:true,storySnapshots:true,characterState:true,cumulativeThreads:true,localStateRepair:false,localThreadRepair:false,localSummaryRepair:false}}
};
function describe(engine='legacy'){
 if(!Object.hasOwn(contracts,engine))throw Object.assign(Error('写作流程无效。'),{status:400});
 return structuredClone(contracts[engine]);
}
function isNovelProject(state){return Boolean(state.chapterEngine)||state.assets.some(a=>['world','character','outline','chapter'].includes(a.type)&&a.data);}
// A writing mode belongs to a single generation, never the project format.
function checkWritingMode(body,engine){
 if(body.writingMode===undefined)return;
 if(!['classic','choice'].includes(body.writingMode))throw Object.assign(Error('请选择原有模式或人物选择驱动模式。'),{status:400});
 const create=body.chapterOperation===undefined&&!body.assetId&&!body.rewriteDraftId;
 const rewrite=body.chapterOperation==='rewrite'&&(body.assetId||body.rewriteDraftId);
 if(engine!=='writing'||body.step!=='chapter'||body.repairDraftId||body.reextractDraftId||!(create||rewrite)){
  throw Object.assign(Error('写作模式仅用于原文写作项目的新章和整章重写。'),{status:400});
 }
}
module.exports={describe,isNovelProject,checkWritingMode};
