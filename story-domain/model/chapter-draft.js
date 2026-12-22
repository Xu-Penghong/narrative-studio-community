// Discovery writing: canon constrains continuity, not every unwritten detail.
// A tentative plan is not an event log. Same-response introductions remain
// author declarations in a draft, never verified facts or formal state updates.
const {validateState,digest}=require('../kernel/state');
const continuity=require('./scene-continuity');
const choiceScene=require('./choice-scene');
const templates=require('./prompt-templates');
const kinds=['worldFact','characterClaim','hypothesis'];
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
function check(ok,message){if(!ok)throw Error('开放写作：'+message);}
function strings(v,label){check(Array.isArray(v)&&v.every(s=>typeof s==='string'),label+'须为文本列表');return v;}
function freeze(v){if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}return v;}
const textArray={type:'array',items:{type:'string'}};
const focus=require('./writing-focus');
const direction=require('./scene-direction');
const draftSchema={type:'object',additionalProperties:false,required:['content'],properties:{content:{type:'string'},draftIntroductions:{type:'array',items:{type:'object',additionalProperties:false,required:['key','statement','kind','subjectRefs','sourceRefs','evidence'],properties:{key:{type:'string'},statement:{type:'string'},kind:{type:'string',enum:kinds},subjectRefs:textArray,sourceRefs:textArray,evidence:{type:'string'}}}},openQuestions:textArray}};
function prepare(spec){
 check(spec?.version===1,'缺少章节资料格式版本');
 check(['writingVersion','writingFrames','publicConflict'].every(key=>!Object.hasOwn(spec,key)),'旧实验写作字段已退役，请使用章节方向与创作空间');
 if(spec.revision!==undefined)check(exact(spec.revision,['content','instructions'])&&typeof spec.revision.content==='string'&&spec.revision.content.trim()&&typeof spec.revision.instructions==='string'&&spec.revision.instructions.trim(),'正文修订须有原稿和修改要求');
 const operation=spec.operation||(spec.revision?'revise':'create');check(['create','revise','rewrite'].includes(operation)&&(operation==='revise')===Boolean(spec.revision),'章节操作与旧稿输入不符');
 const state=spec.state;validateState(state,spec.projectId||state?.projectId);
 const people=new Map(state.characters.map(p=>[p.id,p])),facts=new Map(state.facts.map(f=>[f.id,f])),objects=new Map(state.objects.map(o=>[o.id,o])),focal=people.get(spec.viewpointId);
 check(focal,'视角人物不属于当前项目');check(typeof spec.setting==='string','场景背景须为文本');
 const opening=new Set(focal.knownFactIds),available=strings(spec.availableFactIds||[],'发现机会'),visible=new Set([...opening,...available]);
 check(new Set(available).size===available.length&&available.every(id=>facts.has(id)),'发现机会引用未知或重复命题');
 for(const id of available){const f=facts.get(id);check(opening.has(id)||f.sourceActorId||f.sourceObjectId||f.locationId,'尚未知的已有命题须有角色、文书或地点来源');}
 const profiles=spec.profiles||[],profileMap=new Map();check(Array.isArray(profiles),'人物资料须为列表');
 for(const p of profiles){check(people.has(p.id)&&!profileMap.has(p.id),'人物资料引用未知或重复');for(const field of ['role','voice','relationship','desire'])if(p[field]!==undefined)check(typeof p[field]==='string','人物资料须为文本');profileMap.set(p.id,Object.fromEntries(['role','voice','relationship','desire'].filter(k=>p[k]!==undefined).map(k=>[k,p[k]])));}
 const history=spec.history||[];check(Array.isArray(history),'已有章节片段须为列表');
 const rememberedHistory=history.filter(row=>{check(typeof row.text==='string'&&Array.isArray(row.audience)&&Array.isArray(row.factIds),'历史须标明读者与已有事实引用');check(row.audience.every(id=>people.has(id)),'历史读者未知');for(const id of row.factIds)check(facts.has(id)&&row.audience.every(p=>people.get(p).knownFactIds.includes(id)),'历史不能绕过既有知情');return row.audience.includes(focal.id);}).map(row=>row.text);
 const chapterIntent=spec.chapterIntent??'',creativeScope=spec.creativeScope??'允许创造与已确认设定相容的生活背景、环境、当下动作和对白，也允许问题继续开放。';
 check(typeof chapterIntent==='string'&&typeof creativeScope==='string'&&(spec.authorRequest===undefined||typeof spec.authorRequest==='string'),'章节方向与创作空间须为文本');
 const protectedConstraints=strings(spec.protectedConstraints||[],'作者硬边界'),openQuestions=strings(spec.openQuestions||[],'未定问题');
 const minimumCharacters=spec.minimumCharacters??1200,targetCharacters=spec.targetCharacters??1600;
 check(Number.isInteger(minimumCharacters)&&minimumCharacters>0&&Number.isInteger(targetCharacters)&&targetCharacters>=minimumCharacters,'篇幅目标无效');
 if(spec.maximumCharacters!==undefined)check(Number.isSafeInteger(spec.maximumCharacters)&&spec.maximumCharacters>=targetCharacters,'篇幅上限无效');
 const modes={'author-directed':'遵循作者明确指定的人称与视角；未指定时采用第三人称限知。作者资料不因此授予人物知识。','first-person':'第一人称；叙述者是给定视角人物，其他人物通过可感知的言行呈现。','third-person-limited':'第三人称限知；作者掌握的连续性资料不等于视角人物已经知情。其他人物通过可见言行呈现。','omniscient':'第三人称全知；叙述者可呈现多人的内心，但叙述者知道不等于故事人物知道。'};
 const narration=spec.narration??'third-person-limited';check(Object.hasOwn(modes,narration),'叙述约定无效');
 const material={
  narration:{mode:narration,viewpointRef:focal.id,viewpointName:focal.name,scope:modes[narration]},setting:spec.setting,
  canon:{coverage:'这里记录需要保持的身份与事实，不是完整世界。未记载的相容内容可按创作空间自然生长。',
   characters:state.characters.map(p=>({ref:p.id,name:p.name,at:p.locationId,destination:p.destinationId,knownFactRefs:p.knownFactIds.filter(id=>visible.has(id)),...profileMap.get(p.id),scope:'作者人物资料；他人未公开的欲求或关系信息不因此成为视角人物已知的内心或事实'})),
   locations:state.locations.map(l=>({ref:l.id,name:l.name,kind:l.kind,parentRef:l.parentId})),
   objects:state.objects.map(o=>({ref:o.id,name:o.name,kind:o.kind,custody:structuredClone(o.custody),placement:structuredClone(o.placement),scope:'章初作者连续性资料；不因此授予人物对远处物品的知识，也不锁死本章实际写出的移动'})),
   facts:state.facts.filter(f=>visible.has(f.id)).map(f=>({ref:f.id,statement:f.text,kind:f.kind,source:f.sourceActorId?{characterRef:f.sourceActorId}:f.sourceObjectId?{documentRef:f.sourceObjectId}:f.locationId?{locationRef:f.locationId}:null,initiallyKnownBy:state.characters.filter(p=>p.knownFactIds.includes(f.id)).map(p=>p.id),availability:opening.has(f.id)?'视角开章已知':'只是可发现的已有来源；须由正文实际写出接触，不是已经获知'}))},
  rememberedHistory,chapterIntent,authorRequest:spec.authorRequest||'',creativeScope,protectedConstraints,openQuestions,minimumCharacters,targetCharacters,
  drafting:'可以随写作调整情节、人物选择和结尾；计划仅是起点，不是已发生历史。普通表现不用逐项登记；影响后续的重要首次创作与正文同次声明，仍只是草稿，不会自动并入已采用设定。'};
 if(spec.authorContext!==undefined){check(spec.authorContext&&typeof spec.authorContext==='object'&&!Array.isArray(spec.authorContext),'作者资料格式无效');material.authorContext=structuredClone(spec.authorContext);}
 if(spec.chapterScope!==undefined){
  const c=spec.chapterScope;check(c&&Number.isInteger(c.number)&&Number.isInteger(c.totalChapters)&&c.number>0&&c.number<=c.totalChapters&&typeof c.goal==='string'&&typeof c.title==='string'&&typeof c.policy==='string'&&(c.landing===undefined||typeof c.landing==='string'),'章节范围无效');strings(c.plotPoints,'本章情节点');
  material.chapterScope=structuredClone(c);
 }
 if(spec.maximumCharacters!==undefined)material.maximumCharacters=spec.maximumCharacters;
 if(spec.writingMode!==undefined){
  check(['choice','classic'].includes(spec.writingMode),'写作模式无效');
  if(spec.writingMode==='choice'){
   check(operation!=='revise'&&material.authorContext?.sourceProjection==='all-accepted-prose'&&material.chapterScope,'人物选择驱动仅用于项目新章和整章重写');
   material.writingMode='choice';
  }
 }
 const subjectRefs=[...state.characters,...state.locations,...state.objects].map(r=>r.id),sourceRefs=[...people.keys(),...visible];
 // The kernel owns which kinds are readable; do not create a second vocabulary.
 const readable=require('../kernel/vocabulary').readableKinds;
 for(const o of objects.values())if(readable.includes(o.kind)&&!sourceRefs.includes(o.id))sourceRefs.push(o.id);
 return freeze(structuredClone({projectId:state.projectId,operation,...(spec.revision?{revision:spec.revision}:{}),sourceDigest:digest(spec),material,subjectRefs,sourceRefs,existingIds:[...subjectRefs,...facts.keys()],audit:{viewpointId:focal.id,openingFactIds:[...opening],availableFactIds:available,withheldFactIds:state.facts.filter(f=>!visible.has(f.id)).map(f=>f.id),historyFragmentsSent:rememberedHistory.length,formalStateChanged:false}}));
}
function writingMaterial(prepared,compact=false){
 const {minimumCharacters,targetCharacters,maximumCharacters,chapterScope,authorRequest,chapterIntent,creativeScope,...base}=prepared.material;
 const material=structuredClone(base);
 if(material.authorContext){
  material.setting='见continuity中的原文资料。';
  const rows=material.authorContext.characters??[],profiles=new Map(),people=new Set(material.canon.characters.map(person=>person.ref));
  check(Array.isArray(rows),'作者人物资料须为列表');
  for(const row of rows){check(row&&people.has(row.assetId)&&!profiles.has(row.assetId),'作者人物资料引用未知或重复');profiles.set(row.assetId,row);}
  for(const person of material.canon.characters){
   const profile=profiles.get(person.ref);if(!profile)continue;
   person.authorProfile=compact?Object.fromEntries(Object.entries(profile.authorProfile).filter(([key])=>direction.actingFields.has(key))):profile.authorProfile;person.assetRevision=profile.revision;
   if(profile.scope!==undefined)person.authorProfileScope=profile.scope;
  }
  delete material.authorContext.characters;
  delete material.authorContext.currentChapter;delete material.authorContext.acceptedChapters;delete material.authorContext.world;
  delete material.authorContext.storyDirection;
  delete material.authorContext.authority;
  delete material.authorContext.authorActionRefs;
  if(material.authorContext.snapshotContext)delete material.authorContext.snapshotContext.passages;
  if(!Object.keys(material.authorContext).length)delete material.authorContext;
 }
 delete material.drafting;
 for(const field of ['rememberedHistory','protectedConstraints','openQuestions'])if(!material[field]?.length)delete material[field];
 for(const field of ['locations','objects','facts'])if(!material.canon[field].length)delete material.canon[field];
 return material;
}
function taskFor(prepared){
 const {authorRequest,chapterIntent,creativeScope}=prepared.material;
 if(direction.enabled(prepared)){
  const c=prepared.material.chapterScope;
  const {storyDirection,authority,authorActionRefs}=prepared.material.authorContext;
  const {deadlineOwner,...directionMaterial}=storyDirection||{};
  const final=c&&c.number===c.totalChapters;
  return {authorBrief:{sourceId:'brief',text:prepared.material.setting},chapterRequest:direction.request(prepared),creativeScope,
   ...(authority?{authority:structuredClone(authority)}:{}),...(authorActionRefs?{authorActionRefs:structuredClone(authorActionRefs)}:{}),
   ...(storyDirection?{storyDirection:structuredClone(directionMaterial)}:{}),
   ...(c?{chapter:{number:c.number,totalChapters:c.totalChapters,title:c.title,position:final?'final':'continuing',
    ...(storyDirection?{approximateCharacters:prepared.material.targetCharacters,...(c.lengthBudget?{lengthBudget:structuredClone(c.lengthBudget)}:{})}:{}),
    completion:final?'本章是全篇末章。回应authorBrief及本轮作者要求，面对已有阻力写出实际决定及其代价；少推进事情也可以完成选择，不必把受阻方案实施成功，未来可以留白。':'本章推进task.outline对应的局面变化；authorBrief是全篇要求，不要求本章完成全篇的取舍与结局。',
    policy:'具体选择与条件由场景内行动形成；未满足的条件不因期望收尾而自动满足。'}}:{})};
 }
 const chapterRequest=prepared.revision?.instructions||authorRequest||chapterIntent;
 return {chapterRequest,...(chapterIntent&&chapterIntent!==chapterRequest?{direction:chapterIntent}:{}),creativeScope,...(prepared.material.chapterScope?{chapter:prepared.material.chapterScope}:{})};
}
function contextFor(prepared,anchors,storyClock,segments=[],compact=false){
 const projected=continuity.project(anchors,prepared,segments,storyClock);
 // The unchanged author brief has a single authoritative task slot. It is
 // still available by source ID in the planner catalog and source archive.
 if(direction.enabled(prepared))projected.startingEvidence.passages=projected.startingEvidence.passages.filter(p=>p.sourceId!=='brief');
 const material=writingMaterial(prepared,compact);
 if(material.authorContext?.snapshotContext&&segments.length&&segments.every(s=>s.stateChanges)){
  const memory=require('./story-snapshots'),base=material.authorContext.snapshotContext.snapshots;
  const delta=memory.compile(base,segments,prepared.material.canon.characters.map(c=>c.ref));
  material.authorContext.snapshotContext.snapshots=memory.merge(base,delta,{currentDraft:true});
 }
 return {material,continuity:projected,storyTime:storyClock?require('./story-clock').writingContext(storyClock):null};
}
function roundFor(prepared,{segments=[],index=1,maxScenes=12,maxTokens=4096,callsRemaining,responsePlanning=false,allowOverlength=false}={}){
 check(Number.isInteger(maxTokens)&&maxTokens>0,'本轮输出预算无效');
 check(callsRemaining===undefined||Number.isInteger(callsRemaining)&&callsRemaining>0,'本轮调用预算无效');
 const written=segments.map(s=>s.content).join('\n\n'),characters=[...written.replace(/\s/gu,'')].length;
 const remaining=Math.max(0,prepared.material.targetCharacters-characters);
 const maximum=prepared.material.maximumCharacters,room=maximum===undefined?undefined:Math.max(0,maximum-characters);
 // Token capacity is a transport allowance, never permission to turn this
 // scene into a whole-chapter assignment. Recompute from actual prose.
 const plannedScenes=Math.max(2,Math.ceil(prepared.material.targetCharacters/(responsePlanning?600:800)));
 // A transport pause must not turn the first scene into a whole chapter.
 // The project scene pace depends on prose progress, not today's call cap.
 const slots=direction.enabled(prepared)&&!responsePlanning?Math.max(1,plannedScenes-index+1):Math.max(1,Math.min(maxScenes-index+1,plannedScenes-index+1));
 const project=direction.enabled(prepared)&&!responsePlanning;
 const closing=project?remaining===0||slots===1:remaining===0||slots===1||index===maxScenes||callsRemaining===1;
 // A single closing response has its own small writing allowance even when
 // a native scene overshot the nominal chapter range. Save policy is separate.
 const sceneRoom=project&&closing?undefined:room;
 const sceneTarget=Math.min(sceneRoom??Infinity,800,Math.max(1,Math.ceil(Math.max(remaining,200)/slots)));
 const sceneMaximum=Math.min(sceneRoom??Infinity,Math.ceil(sceneTarget*1.25));
 return {index,maxScenes,charactersWritten:characters,targetCharacters:prepared.material.targetCharacters,remainingCharacters:remaining,...(room===undefined?{}:{maximumRemainingCharacters:room}),sceneTarget,sceneMaximum,maxTokens,...(callsRemaining===undefined?{}:{callsRemaining}),closing};
}
function planPrompt(prepared,anchors=[],storyClock=null,options={}){
 writingMaterial(prepared); // Validate project identity joins before selection.
 // The planner's token cap describes its own short response, not the capacity
 // of the subsequent prose request. Only chapter progress goes into its task.
 const {maxTokens,...round}=roundFor(prepared,options);
 const project=direction.enabled(prepared);
 return templates.build(project?'scene-plan':'plan',{task:taskFor(prepared),material:writingMaterial(prepared,project),storyTime:storyClock?require('./story-clock').writingContext(storyClock):null,catalog:project?direction.catalog(prepared,options):focus.catalog(prepared,options.segments||[]),written:(options.segments||[]).map(s=>({content:s.content})),...(prepared.revision?{sourceDraft:prepared.revision.content}:{}),round},project?direction.schema(prepared,options):focus.schema(prepared,options.segments||[]));
}
function parsePlan(value,prepared,options={}){return direction.enabled(prepared)?direction.parse(value,prepared,options):focus.parse(value);}
function directedScene(task,round,hasProse,landing){
 const terminal=task.chapter?.position==='final';
 const handoff=task.storyDirection.continuity;
 // Book-level drafts and replanning rationales are not a second scene task.
 delete task.storyDirection.summary;
 delete task.storyDirection.adjustment;
 if(task.storyDirection.pivotal)task.storyDirection.scope='pivotal是有原文出处的章初状态与分人知情；接续本章已写的变化。possibleOutcomes只列还未发生的走向。';
 if(landing)task.chapter.landing=landing;
 if(terminal){
  const obligation=task.storyDirection.closure?'task.storyDirection.closure':'作者要求中的核心疑点与人物取舍';
  if(task.storyDirection.possibleOutcomes)delete task.outline.possibilities;
  task.scope='从终章第一轮起承担全篇收束。正文可以用简短转场抵达决定现场，集中展开答案、选择及代价。';
  task.chapter.completion='本章交付全篇尚缺的核心回答、实际取舍及直接后果。前文已经完成的部分直接承接，次要支线可以留白。';
  return {phase:'terminal',approximateCharacters:Math.max(Math.ceil(round.targetCharacters*.25),round.remainingCharacters),
   purpose:(hasProse?'从本章已写原文接续，':'从正式前文落点直达决定性处境，')+'完成'+obligation+'中尚未交付的部分。让已有线索通向答案，人物当场作出选择，写出后果。'+(task.storyDirection.possibleOutcomes?'possibleOutcomes是互斥的备选结果；以本场实际形成的一项为准，让具体行动对应这项结果。':'')+'已经写过的答案或选择承接其后果即可。',
   completion:'核心疑点的回答、人物实际选择及其直接后果都已落在正文中'+(handoff?.promises.length?'，且交接中的核心承诺已有交代（履行、放弃或变更及其后果均可）':'')+'时返回nextScene=null。仍缺核心交付时，nextScene只交出直接兑现这一项的下一场。'};
 }
 delete task.storyDirection.closure;
 delete task.storyDirection.possibleOutcomes;
 task.scope='本章只有一个落点，见task.chapter.landing；其余本章方向是可选写法。每场沿已写原文朝这个落点推进。';
 task.chapter.completion='本章抵达当前章落点，未完成的全篇问题留给后章。';
 const scale=hasProse?Math.max(Math.ceil(round.targetCharacters*.25),round.remainingCharacters):Math.ceil(round.targetCharacters*.65);
 return {phase:round.closing?'closing':'development',approximateCharacters:scale,
  purpose:(round.closing?'承接实际行动，简洁写出尚缺的章内变化。':'从原文现状推进到本章落点，详写促成这次变化的行动。')+'抵达task.chapter.landing便停笔，把落点之后的决定和结果留给后章。',
  completion:'task.chapter.landing写到即返回nextScene=null。若仍未抵达，只用nextScene指出落点前尚缺的行动。已经写出的变化直接承接，不重演。'};
}
function draftPrompt(prepared,plan,options={}){
 const {segments=[],index=1,maxScenes=12,anchors=[],storyClock=null}=options,round=roundFor(prepared,options);
 if(prepared.material.writingMode==='choice'){
  check(!plan&&!options.responsePlanning,'人物选择驱动不接收预设场面计划');
  return choiceScene.prompt(prepared,round,contextFor(prepared,anchors,storyClock,segments),options.previousChoice);
 }
 if(plan)parsePlan(plan,prepared,options);
 const project=direction.enabled(prepared),directed=!!plan&&project,task=taskFor(prepared),responsePlanning=!!options.responsePlanning;
 // Selection is a focus, not an outline replacement. Both routes receive the
 // same literal current-chapter directions once, separately from past prose
 // and author requirements. Never infer fulfilled conditions from this packet.
 if(direction.enabled(prepared))task.outline=direction.outline(prepared);
 const {minimumCharacters,targetCharacters}=prepared.material,{sceneTarget,remainingCharacters:remaining,charactersWritten:characters,closing}=round;
 const length={minimumCharacters,targetCharacters,...(prepared.material.maximumCharacters===undefined?{}:{maximumCharacters:prepared.material.maximumCharacters})};
 // Adaptive story direction carries a soft chapter reference; a natural
 // dramatic scene is not reduced to the nominal characters still unfilled.
 // Whole-body revision is the exception: it replaces a complete chapter.
 if(direction.enabled(prepared)&&prepared.revision){if(task.chapter)task.chapter={...task.chapter,length};else task.length=length;}
 const wholeRevision=project&&!!prepared.revision&&!responsePlanning;
 const naturalScene=project&&!!prepared.material.authorContext?.storyDirection&&!prepared.revision;
 const taskContinuation=project&&!responsePlanning&&!wholeRevision;
 const settling=taskContinuation&&!prepared.revision&&closing;
 if(wholeRevision){
  check(segments.length===0,'完整章修订只接收一次完整正文，不能拼接重复修订章');
  task.scope='完整本章修订；只按task.chapterRequest修改sourceDraft，未涉及的原文完整保留，不另行推进剧情。';
  if(task.chapter)task.chapter.completion='一次返回含未修改部分的完整本章修订正文，不只返回修改片段；这是编辑任务交付，不是故事结束判断。';
 }
 if(taskContinuation){
  task.scope='章级背景与作者约束；本轮只执行scene.purpose。大纲是可调整方向，不是每轮重新完成的清单。';
  if(segments.length)check(typeof options.nextScene==='string'&&options.nextScene.trim()&&options.nextScene.length<=400,'继续写作须有上一场明确交出的下一场任务');
 }
 const chapter=prepared.material.chapterScope;
 const scope=naturalScene&&chapter&&prepared.operation==='create'&&taskContinuation?directedScene(task,round,segments.length>0,chapter.landing||chapter.goal):null;
 // A proposal binds who answers what; it does not replace the chapter's
 // dramatic task or forbid the viewpoint character's subsequent action.
 const purpose=responsePlanning?(directed?'承接focus.responder对focus.source的回应，让已有阻力影响答复；继续写视角人物面对这一回应作出的选择与当下后果，推进task.chapter。需要另一人的新决定时交接新提议，不替其接受。':prepared.revision?'按原修改要求处理待修原稿，保留未涉及的内容；需要新回应时写到实际提议，留待下一轮。':segments.length?'从已写处境继续人物的选择及其后果，推进task.chapter；需要他人新决定时交接实际提议，不必另起协商。':'从当前矛盾写出人物本轮真正想提出的一项请求、方案或明确放弃。若需要他人回应，停在这项具体提议之后；不预写其答复，由下一轮针对这项提议继续。'):project?(segments.length?options.nextScene:prepared.revision?'按修改要求修订sourceDraft，按原文顺序返回含未修改部分的完整本章正文，不只返回改动片段。':'从正式前文的落点展开本章首场，围绕当前矛盾写一次具体行动及人物应对，局面发生变化后停下。'):'只写当前一个连续场面的行动与回应，到自然停点停止；换地点或跳到另一时段留待下一轮。';
 const closingPurpose=(task.chapter?.position==='final'?'承接已写行动，集中写人物面对全篇主要阻力的实际取舍及直接后果，回应作者要求，形成全篇的当下落点。':'承接已写行动，集中写它对人物处境的当下结果、人物取舍及直接反应，为本章的局部变化形成自然落点。')+'尚未解决的未来事务可以留下，不为继续展开另起行动。scene.proposedContinuation只是上一场建议，不是本轮必须执行的任务。';
 const handoff=scope&&task.storyDirection.continuity;
 const opening=(wholeRevision?'以sourceDraft完整原文为待修改文本，按原文顺序保留未修改部分。'
  :segments.length?'接续continuity.liveScene实际落点；上一场的意图不是已发生事实，过程与结果在本场写作中形成。'
  :'从已采用前文的落点展开当前场面；如需转场，先交代到达本场的过渡。')+(handoff?'以原文实际时点接续；跨日时，用场内动作或简短转场交代经过和缘由。'+(handoff.deadlines.length?'到期点沿原约定；改期或逾期须有正文中的过程或后果。':''):'');
 const legacyPhase=wholeRevision?{phase:'revision'}:taskContinuation?{
  phase:settling?'closing':'development',...(settling&&segments.length?{proposedContinuation:options.nextScene}:{})
 }:{maxScenes,maxTokens:round.maxTokens,...(round.callsRemaining===undefined?{}:{callsRemaining:round.callsRemaining})};
 let legacyCompletion='本场结束不等于整章完成；只有task中的整章要求已实际完成才标记chapterComplete=true。';
 if(wholeRevision)legacyCompletion='按Schema只返回content，包含修改后的完整本章正文；这是一次完整编辑交付，不判断剧情是否结束，也不输出额外接续字段。';
 else if(responsePlanning)legacyCompletion='chapterComplete按task.chapter的整章要求判断，答复完一项提议不等于完成本章。仍有待回应提议或整章未完则false；调用不足只暂停，不替人物决定。';
 else if(settling)legacyCompletion='本轮是本章收束，已形成当下落点则nextScene=null；未来仍有事情要做不表示本章未完。确实无法收束时保留原生下一意图，应用层暂停，不续开新场面或补完成标记。';
 else if(taskContinuation)legacyCompletion='本场正文写完后，本章若仍需接续，只用nextScene交出紧接原文的一场尚未写出的具体行动或问题，不预定答复或结果；本章已有自然落点则nextScene=null，未来待办可留给后章。';
 else if(closing)legacyCompletion='这是当前预算内最后可用场面，收束已有矛盾的当下选择；条件未满足时可放弃或暂缓方案并承担后果，不另起行程或让阻力自动消失。整章要求尚未完成则chapterComplete=false，保留未完稿。';
 const baseSchema=wholeRevision?continuity.revisionSchema:responsePlanning?continuity.responseSchema:taskContinuation?continuity.taskSceneSchema:continuity.sceneSchema;
 const responseSchema=baseSchema;
 return templates.build(prepared.revision?'revision':'draft',{
 operation:prepared.operation,
 task:direction.enabled(prepared)?task:{...task,minimumCharacters,...(prepared.material.maximumCharacters===undefined?{}:{maximumCharacters:prepared.material.maximumCharacters})},
 ...contextFor(prepared,anchors,storyClock,segments,directed),
 ...(directed?{background:direction.background(prepared,plan,options)}:{}),
 ...(prepared.revision?{sourceDraft:prepared.revision.content}:{}),
 tentativePlan:plan?(directed?direction.compile(plan,prepared,options):focus.compile(plan,prepared,segments)):null,
 continuation:{afterSourceId:segments.length?'scene:'+segments.length:null,charactersWritten:characters,...(project?{}:{targetCharacters,remainingCharacters:remaining,...(round.maximumRemainingCharacters===undefined?{}:{maximumRemainingCharacters:round.maximumRemainingCharacters})})},
 scene:scope?{index,...scope,opening,sourceId:'scene:'+index}:{
  index,...legacyPhase,
  ...(naturalScene?{}:{
   targetCharacters:project&&prepared.revision?targetCharacters:sceneTarget,
   ...(project?{maximumCharacters:prepared.revision?(prepared.material.maximumCharacters??targetCharacters):round.sceneMaximum}:{})
  }),
  purpose:settling?closingPurpose:purpose,opening,completion:legacyCompletion,sourceId:'scene:'+index
 }
 },responseSchema);
}

function parseScene(value,prepared,sourceId='scene:1',options={}){
 if(prepared.material.writingMode==='choice')return choiceScene.parse(value,sourceId);
 let stateChanges;
 if(prepared.material.authorContext?.snapshotContext&&options.inlineSnapshots){
  stateChanges=require('./story-snapshots').changes(value?.stateChanges,value?.content,prepared.material.canon.characters.map(c=>c.ref));
  const {stateChanges:ignored,...body}=value;value=body;
 }
 const {inlineSnapshots,...sceneOptions}=options;
 const scene=continuity.compileScene(value,sourceId,{taskContinuation:direction.enabled(prepared),wholeRevision:direction.enabled(prepared)&&!!prepared.revision&&!options.responsePlanning,...sceneOptions});
 // Full transition validation needs the incoming snapshot; the application owns it.
 return stateChanges?{...scene,stateChanges}:scene;
}
function parseDraft(value,prepared){
 if(value&&typeof value.content==='string'&&(!Object.hasOwn(value,'draftIntroductions')||!Object.hasOwn(value,'openQuestions')))value={draftIntroductions:[],openQuestions:[],...value};
 check(exact(value,['content','draftIntroductions','openQuestions'])&&typeof value.content==='string'&&value.content.trim(),'正文响应格式无效');strings(value.openQuestions,'未定问题');check(Array.isArray(value.draftIntroductions),'新增声明须为列表');
 const keys=new Set(),subjects=new Set(prepared.subjectRefs),sources=new Set(prepared.sourceRefs),existing=new Set(prepared.existingIds);
 for(const row of value.draftIntroductions){
  check(exact(row,['key','statement','kind','subjectRefs','sourceRefs','evidence']),'新增声明字段无效');
  check(typeof row.key==='string'&&/^[a-z][a-z0-9-]{0,95}$/.test(row.key)&&!keys.has(row.key)&&!existing.has(row.key),'新增key重复或试图覆盖已有编号');keys.add(row.key);
  check(typeof row.statement==='string'&&row.statement.trim()&&kinds.includes(row.kind),'新增内容或性质无效');
  strings(row.subjectRefs,'主体引用');strings(row.sourceRefs,'来源引用');
  check(new Set(row.subjectRefs).size===row.subjectRefs.length&&row.subjectRefs.every(id=>subjects.has(id)),'主体引用未知或重复');
  check(new Set(row.sourceRefs).size===row.sourceRefs.length&&row.sourceRefs.every(id=>sources.has(id)),'来源引用未知、未提供或重复');
  check(typeof row.evidence==='string','新增引用说明须为文本');
 }
 return value;
}
function introductionBindings(draft){return draft.draftIntroductions.map(row=>({key:row.key,evidenceStatus:row.evidence.trim()&&draft.content.includes(row.evidence)?'literal':'unbound',semanticStatus:'unverified'}));}
module.exports={prepare,planPrompt,parsePlan,draftPrompt,parseDraft,parseScene,introductionBindings,roundFor};
