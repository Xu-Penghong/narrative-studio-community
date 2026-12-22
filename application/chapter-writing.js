const protocol = require('../story-domain/model/chapter-draft');
const { digest } = require('../story-domain/kernel/state');
const continuity=require('../story-domain/model/scene-continuity');
const Clock=require('../story-domain/kernel/clock'),clockProtocol=require('../story-domain/model/story-clock');
const { decodeObject } = require('../model-adapters/json');
const {naturalChapter}=require('./chapter-context');

// Direct writing and a tentative plan share one draft lifecycle. Planning is
// an option, not another engine or a version-dispatched experimental chain.
async function generate(spec, complete, {
  planning = true,
  allowOverlength = false,
  sourceAccess = false,
  invoke = (fn, prompt) => fn(typeof prompt==='function'?prompt({}):prompt),
  invokeWorker = fn => fn(),
  unchanged = () => {},
  onSegment = () => {}
} = {}) {
  if (typeof planning !== 'boolean' || typeof allowOverlength !== 'boolean' || typeof sourceAccess !== 'boolean' || typeof complete.draft !== 'function' ||
      planning && typeof complete.story !== 'function') {
    throw Error('缺少章节写作连接或规划选项');
  }
  const prepared = protocol.prepare(spec);
  const snapshotProtocol=prepared.material.authorContext?.snapshotContext;
  if(snapshotProtocol&&typeof complete.story!=='function')throw Error('缺少章节状态登记连接');
  const projectWriting=prepared.material.authorContext?.sourceProjection==='all-accepted-prose';
  const wholeRevision=projectWriting&&!!prepared.revision;
  // A project chapter advances in complete scenes. Do not turn each line of
  // dialogue into a selector/writer pair. Generic callers keep their selector.
  const useSelector=planning&&!projectWriting;
  const sourceDigest = prepared.sourceDigest;
  const archiveProtocol=require('../story-domain/model/source-archive');
  const archive=sourceAccess||prepared.material.authorContext?.snapshotContext?archiveProtocol.create(prepared):null;
  const sourceLookups=[];
  let modelCalls=0,planCalls=0;
  const call = async (fn, prompt, stage) => {
    unchanged();
    if (digest(spec) !== sourceDigest) throw Error('章节写作输入已变化');
    const build=(allocation,{replay=false}={})=>{
      const provider=replay?{}:complete.allocation?.(stage)||{},limits={};
      for(const key of ['callsRemaining','maxTokens','outputTokensRemaining']){
        const values=[provider[key],allocation[key],key==='maxTokens'?(complete.settings?.maxTokens??4096):undefined].filter(v=>v!==undefined);
        if(values.some(v=>!Number.isSafeInteger(v)||v<0))throw Error('写作调用预算无效');
        if(values.length)limits[key]=Math.min(...values);
      }
      // Do not spend the final output allowance on a plan with no room for a
      // writer response. This reserves protocol space, not a finished story.
      if(/^chapter-plan(?:-|$)/.test(stage)&&limits.outputTokensRemaining!==undefined)limits.maxTokens=Math.min(limits.maxTokens,limits.outputTokensRemaining-256);
      if(snapshotProtocol&&/^chapter-scene-/.test(stage)&&limits.outputTokensRemaining!==undefined)limits.maxTokens=Math.min(limits.maxTokens,limits.outputTokensRemaining-256);
      if(limits.callsRemaining===0||limits.maxTokens<256)throw Object.assign(Error('本轮写作预算不足，已保存正文保留。'),{budgetExceeded:true,jobControl:true,status:409});
      const actual=typeof prompt==='function'?prompt(limits):prompt;
      if(actual.sys.length+actual.user.length+JSON.stringify(actual.schema||{}).length>100000)throw Error('完整章节输入超过100000字符预算，未截断资料。');
      const maxTokens=Math.min(limits.maxTokens,actual.maxTokens??limits.maxTokens);
      return {...actual,maxTokens,allocation:{...limits,maxTokens}};
    };
    // Old custom invokers may simply call fn(prompt); durable invokers resolve
    // the factory using the allocation saved with that exact checkpoint.
    const raw = await invoke(value=>fn(typeof value==='function'?value({}):value),build,stage);
    modelCalls++;
    unchanged();
    if (digest(spec) !== sourceDigest) throw Error('章节写作输入已变化');
    return raw;
  };

  const sourceList=continuity.sources(prepared);
  const directorOwnsTime=!!prepared.material.authorContext?.snapshotContext||naturalChapter(spec)&&(spec.chapterScope?.number===1||spec.authorContext.storyDirection.deadlineOwner==='director');
  let clock=!directorOwnsTime&&spec.storyClock?Clock.validate(spec.storyClock,prepared.projectId):null;
  const clockEnabled=!!prepared.material.authorContext||!!clock;
  let anchors=[],readCalls=0;
  if(sourceList.length&&!directorOwnsTime){
    if(typeof complete.story!=='function')throw Error('缺少读取前文的模型连接');
    const fullProse=prepared.material.authorContext?.sourceProjection==='all-accepted-prose';
    const prompt=fullProse?clockProtocol.seedPrompt(prepared):continuity.seedPrompt(prepared);
    const response=decodeObject(await call(complete.story,fullProse?prompt:clockEnabled?clockProtocol.augment(prompt):prompt,'chapter-context'));
    if(clockEnabled){clock=clockProtocol.parseSeed(response.clock,prepared);delete response.clock;}
    if(fullProse){if(Object.keys(response).length)throw Error('期限读取返回了多余状态字段。');}
    else anchors=continuity.parseSeed(response,prepared);
    readCalls++;
  }

  const segments = [], drafts = [];
  const maxScenes = 12;
  let plan=null;
  const roundOptions=(limits,index,selecting=false)=>{
    // Reserve one existing-budget call for memory registration after prose.
    const remaining=limits.callsRemaining===undefined?undefined:limits.callsRemaining-(snapshotProtocol?1:0);
    if(remaining!==undefined&&remaining<1)throw Object.assign(Error('剩余调用已预留给章节状态登记，未追加正文；已写场景保留。'),{budgetExceeded:true,jobControl:true,status:409});
    if(selecting&&remaining!==undefined&&remaining<2)throw Object.assign(Error('剩余调用不足以完成本轮场面计划与正文，已保存正文保留。'),{budgetExceeded:true,jobControl:true,status:409});
    const available=remaining===undefined?maxScenes:planning&&!projectWriting?(selecting?Math.floor(remaining/2):1+Math.floor((remaining-1)/2)):remaining;
    const last=drafts.at(-1);
    return {segments,index,maxScenes:Math.min(maxScenes,index+available-1),anchors,storyClock:clock,maxTokens:limits.maxTokens,allowOverlength,
      ...(projectWriting&&last?(last.choice?{previousChoice:last.choice}:{nextScene:last.nextScene}):{}),
      ...(remaining===undefined?{}:{callsRemaining:remaining})};
  };
  let completeChapter = false;
  for (let index = 1; index <= maxScenes; index++) {
    const closingRound=projectWriting&&!prepared.revision&&protocol.roundFor(prepared,{segments,index}).closing;
    // Bound production before the next request, rather than letting a large
    // provider cap decide chapter length and trimming its text afterwards.
    const writtenCharacters=[...segments.map(s=>s.content).join('').replace(/\s/gu,'')].length;
    // Saving an overlength native draft never authorizes more development.
    // One closing response may follow an overshooting scene, for either save
    // policy; it cannot become an open-ended chain of successor tasks.
    if(prepared.material.maximumCharacters!==undefined&&writtenCharacters>=prepared.material.maximumCharacters&&!closingRound)throw Error('已达到本章篇幅上限但模型未收章；原文已保留，未追加剧情或截断正文。');
    // Project prose owns dialogue, reactions and action within one scene.
    // Only generic compatibility tasks use the existing selector ordering.
    plan=null;
    if(useSelector){
      plan=protocol.parsePlan(decodeObject(await call(complete.story,limits=>protocol.planPrompt(prepared,anchors,clock,roundOptions(limits,index,true)),index===1?'chapter-plan':'chapter-plan-'+index)),prepared,{segments});
      planCalls++;
    }
    let response,compiledScene;
    for(;;){
      const remaining=2-sourceLookups.length;
      let offeredLookups=0;
      const raw=await call(complete.draft,limits=>{
        // Chapter/scene character targets guide writing, not transport stops.
        // Only real provider/user allocations may cap an output response.
        const basePrompt=protocol.draftPrompt(prepared,plan,roundOptions(limits,index));
        offeredLookups=Math.min(remaining,limits.callsRemaining===undefined?remaining:Math.max(0,limits.callsRemaining-1-(snapshotProtocol?1:0)));
        return archive?archiveProtocol.offer(basePrompt,archive,sourceLookups,offeredLookups):basePrompt;
      },'chapter-scene-'+index+(sourceLookups.length?'-lookup-'+sourceLookups.length:''));
      if(prepared.material.authorContext?.snapshotContext){
        const compiled=await invokeWorker(()=>{
          try{
            const value=decodeObject(raw);
            if(archive&&archiveProtocol.isRequest(value))return {lookup:value};
            const scene=protocol.parseScene(value,prepared,'scene:'+index);
            return {scene};
          }catch(error){error.workerValidation=true;throw error;}
        },{action:'compile-writing-scene',raw,projectId:prepared.projectId,sourceDigest,index,priorScenes:drafts.map(d=>digest(d))});
        compiledScene=compiled.scene;response=compiled.scene||compiled.lookup;
      }else response=decodeObject(raw);
      if(!archive||!archiveProtocol.isRequest(response))break;
      if(offeredLookups<=0)throw Error('原文查阅次数或剩余调用已达上限，未继续调用');
      const result=archive.execute(response,{projectId:prepared.projectId,sourceDigest});
      sourceLookups.push({request:response,result});
    }
    const prose=typeof response.content==='string'?response.content:null;
    if(prose?.trim()) {segments.push({id:'scene-'+index,content:prose,contentHash:digest(prose)});onSegment(structuredClone(segments));}
    const scene = compiledScene||protocol.parseScene(response, prepared,'scene:'+index);
    if (segments.slice(0,-1).some(s=>s.content===scene.content)) throw Error('场景正文与已保存场景完全重复，未拼成章节。');
    drafts.push(scene);
    if(scene.stateChanges)segments.at(-1).stateChanges=structuredClone(scene.stateChanges);
    // A successor must be an explicit native task, not merely a negative
    // completion flag. A native stop is never followed by a length-fill call.
    if (wholeRevision || (projectWriting ? scene.nextScene===null : scene.chapterComplete)) { completeChapter = true; break; }
    if(closingRound)throw Object.assign(Error('本章收束轮仍未完成；原生正文和下一任务已保留，未继续扩展本章。'),{jobControl:true,status:409});
  }
  if (!completeChapter) throw Error('场景数量达到本章上限，模型尚未结束本章；已保存场景保留，未伪装成完整章节。');
  const result=resultFromScenes(prepared,{segments,drafts,readCalls,planCalls,modelCalls,sourceLookups,plan,allowOverlength,deferSnapshots:!!snapshotProtocol});
  if(snapshotProtocol){
    const memory=require('../story-domain/model/story-snapshots');
    const raw=await call(complete.story,memory.registrationPrompt(prepared,result.content),'chapter-state');
    result.stateChanges=await invokeWorker(()=>{
      try{return memory.register(decodeObject(raw),prepared,result.content);}
      catch(error){error.workerValidation=true;throw error;}
    },{action:'compile-writing-state',raw,projectId:prepared.projectId,sourceDigest,contentHash:digest(result.content)});
    result.modelCalls=modelCalls;
  }
  return result;
}

// Native scene compilation is shared with explicit author-directed draft
// recovery. Incomplete prose keeps its original completion flag.
function resultFromScenes(prepared,{segments,drafts,readCalls=0,planCalls=0,modelCalls=0,sourceLookups=[],plan=null,allowOverlength=false,allowIncomplete=false,deferSnapshots=false}){
  if(!segments.length||segments.length!==drafts.length)throw Error('原生场面记录不完整。');
  const sourceDigest=prepared.sourceDigest,projectWriting=prepared.material.authorContext?.sourceProjection==='all-accepted-prose';
  const completionContract=drafts.at(-1).completionContract;
  if(completionContract&&(completionContract!=='whole-body-revision'||!projectWriting||!prepared.revision||drafts.length!==1))throw Error('完整章修订记录与编辑任务不符。');
  const nativeChapterComplete=completionContract?null:drafts.at(-1).chapterComplete;
  if(!completionContract&&!nativeChapterComplete&&!allowIncomplete)throw Error('原生章节尚未完成，需作者明确选择保留未完初稿。');
  const content = segments.map(s=>s.content).join('\n\n');
  const actualCharacters=[...content.replace(/\s/gu,'')].length;
  const short=actualCharacters<prepared.material.minimumCharacters;
  if(short&&!(nativeChapterComplete&&naturalChapter({operation:prepared.operation,authorContext:prepared.material.authorContext})))throw Error('模型结束本章时正文未达到篇幅目标；已保存场景保留。');
  const overlength=prepared.material.maximumCharacters!==undefined&&actualCharacters>prepared.material.maximumCharacters;
  if(overlength&&!allowOverlength)throw Error('正文超过本章篇幅上限；原文已保留，未裁剪或伪装完成。');
  const draft = protocol.parseDraft({content,
    draftIntroductions:drafts.flatMap((d,i)=>d.draftIntroductions.map(row=>({...row,key:drafts.length===1?row.key:'scene-'+(i+1)+'-'+digest(row.key).slice(0,16)}))),
    openQuestions:[...new Set(drafts.flatMap(d=>d.openQuestions))]}, prepared);

  return {
    content: draft.content,
    ...(prepared.material.writingMode==='choice'?{choiceTrail:drafts.map(scene=>scene.choice)}:{}),
    ...(prepared.material.authorContext?.snapshotContext&&!deferSnapshots?{stateChanges:require('../story-domain/model/story-snapshots').compile(prepared.material.authorContext.snapshotContext.snapshots,drafts,prepared.material.canon.characters.map(c=>c.ref))}:{}),
    nativeChapterComplete,
    ...(completionContract?{completionContract}:{}),
    ...(projectWriting&&Object.hasOwn(drafts.at(-1),'nextScene')?{nativeNextScene:drafts.at(-1).nextScene}:{}),
    ...(overlength?{lengthWarning:{actualCharacters,maximumCharacters:prepared.material.maximumCharacters,policy:'author-approved-overlength-draft'}}:short?{lengthWarning:{actualCharacters,minimumCharacters:prepared.material.minimumCharacters,policy:'native-short-draft'}}:{}),
    lastScene:drafts.at(-1).handoff,
    readCalls,
    planCalls,
    modelCalls,
    sourceLookups,
    plan,
    segments,
    draftIntroductions: structuredClone(draft.draftIntroductions),
    introductionBindings: protocol.introductionBindings(draft),
    openQuestions: [...draft.openQuestions],
    introductionStatus: 'draft-only',
    projectId: prepared.projectId,
    sourceDigest,
    inputAudit: prepared.audit,
    contextPolicy: projectWriting?'chapter-task;complete-scenes;exact-prose-continuation;no-canon-promotion':'tentative-plan;sequential-scenes;exact-prose-continuation;no-canon-promotion',
    applicationStatus: 'experimental-prose-only',
    note: '按自然场景顺序写作，原文拼接为整章草稿；只有整章确认采用才进入正式书稿。完整场景原文就是下一场的交接依据。'
  };
}

module.exports = { generate, resultFromScenes };
