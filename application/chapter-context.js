// Application projection: project assets become a chapter task.
// Project assets are author material. Prose is the continuity record; reading
// it does not confer its knowledge on every character in the next chapter.
const {createState,digest}=require('../story-domain/kernel/state');
const {authorActionRefs}=require('../novel-structure');
function naturalChapter({operation,authorContext}){
 return operation==='create'&&authorContext?.sourceProjection==='all-accepted-prose'&&Boolean(authorContext.storyDirection);
}
function projectWorld(asset){
 const {conflict,authorActionAuthority,...data}=asset.data;
 if(authorActionAuthority&&Array.isArray(data.rules)){
  data.operationalConditions=data.rules.map(({id,rule,explanation})=>({id,condition:rule,consequence:explanation}));
  delete data.rules;
 }
 return {assetId:asset.id,revision:asset.revision||1,data};
}
function build(state,chapterNumber,{note='',target=null,rewrite=null,viewpointId,chapterOperation,storyDirection=null,writingMode='classic'}={}){
 const operation=chapterOperation||(target||rewrite?'revise':'create');
 if(!['create','revise','rewrite'].includes(operation)||operation!=='create'&&!target&&!rewrite||operation==='create'&&(target||rewrite))throw Error('章节操作与来源不符。');
 const people=state.assets.filter(a=>a.type==='character');
 const outlineAsset=state.assets.find(a=>a.type==='outline'),outline=outlineAsset.data;
 const node=outline.arcs?.flatMap(a=>a.units||[]).flatMap(u=>u.chapters||[]).find(c=>c.number===chapterNumber);
 if(!node)throw Error('分章大纲中没有当前章，请先调整写作目标与大纲。');
 const prior=state.assets.filter(a=>a.type==='chapter'&&a.data.chapterNumber<chapterNumber).sort((a,b)=>a.data.chapterNumber-b.data.chapterNumber);
 if(prior.some((a,i)=>a.data.chapterNumber!==i+1||a.stale)||prior.length!==chapterNumber-1)throw Error('前文章节不连续或待修订。');
 const focal=viewpointId||prior.at(-1)?.data.viewpointId||node.characterIds?.[0]||people[0]?.id;
 if(!people.some(a=>a.id===focal))throw Error('视角人物不属于当前项目。');
 const worlds=state.assets.filter(a=>a.type==='world');
 const actions=worlds.map(world=>authorActionRefs(state.project,world)).find(Boolean);
 const hideUnboundSecrets=operation==='create'&&state.novelSettings?.storyDirection===true&&prior.length>0;
 const characters=people.map(a=>({id:a.id,name:a.data.name,locationId:null,destinationId:null,knownFactIds:[]}));
 const memory=require('../story-domain/model/story-snapshots');
 // Rank prior evidence by the author's current request in choice mode. Future
 // beats may contradict an earlier choice and must not bias the evidence.
 const snapshotContext=memory.context(state,prior,writingMode==='choice'
  ?{people:[focal],query:note||''}
  :{people:[focal,...(node.characterIds||[])],query:[node.goal,...(node.plotPoints||[])].join(' ')});
 const pivotalKernel=storyDirection?.pivotal
  ?require('../story-domain/model/story-director').projectPivotal(state,storyDirection.pivotal,characters,{version:storyDirection.schemaVersion})
  :createState({projectId:state.project.id,characters,locations:[],objects:[],facts:[]});
 const kernel=memory.projectKnowledge(pivotalKernel,snapshotContext.snapshots);
 const authorContext={
  sourceProjection:'all-accepted-prose',
  snapshotContext,
  scope:'以下是作者资料，不是任何人物的全知记忆。已采用正文优先于大纲建议；人物只能沿正文实际经历、接触和交流获知信息。说法和推测不自动变为事实。未登记位置表示未结构化记录，不表示人物或物品离开原处。',
  authority:{
   authorRequest:'task.authorBrief.text和task.chapterRequest承载作者要求。明确的条件、行为主体和行动权限沿用原文。',
   worldRules:'已采用的世界规则补充场所、制度和条件。与作者明确要求相容时适用。',
   characterDossiers:'人物档案写身份、经历、动机和本人底线。人物自身限制的适用范围只归于该人物。',
   priorProse:'已采用正文记录实际叙述经过。人物说法、猜测和秘密保持各自的来源与知情范围。',
   outline:'大纲和统筹描述将要尝试的方向。具体行动、答复和结果由正文建立。',
  },
  ...(actions?{authorActionRefs:actions}:{}),
  // The imported conflict field is a book proposal and can contain its entire
  // ending. It remains stored for outline creation, never a continuity fact.
  world:worlds.map(projectWorld),
  characters:people.map(a=>({assetId:a.id,revision:a.revision||1,
   authorProfile:Object.fromEntries(Object.entries(a.data).filter(([key])=>!['arc','endBelief'].includes(key)&&
    (a.source!=='ai'||key!=='nonNegotiable'&&!(hideUnboundSecrets&&key==='secret')))),
   scope:'身份和经历为人物资料。动机、价值观和本人底线只归该人物，秘密与内心按实际披露使用。'})),
  // Preserve old outline records literally; the model protocol exposes their
  // content as optional direction, never as author commands or past events.
  currentChapter:{scope:'当前章方向建议，尚未发生，可随写作调整。',number:chapterNumber,title:node.title||'',direction:node.goal||'',participantIds:node.characterIds||[]},
  acceptedChapters:prior.map(a=>({assetId:a.id,revision:a.revision||1,number:a.data.chapterNumber,title:a.data.title,content:a.data.content}))
 };
 if(state.novelSettings?.storyDirection===true)authorContext.storyDirection={
  scope:'故事规划，不是已发生事实或人物知情。进展记录是对前文的规划解读；未来方向仍可随人物行动发展。',
  summary:outline.summary||'',progress:structuredClone(storyDirection?.progress||[]),adjustment:storyDirection?.adjustment||'',
  ...(storyDirection?.schemaVersion>=5?{deadlineOwner:'director'}:{}),
  ...(storyDirection?.closure?{closure:structuredClone(storyDirection.closure)}:{}),
  ...(storyDirection?.continuity?{continuity:structuredClone(storyDirection.continuity)}:{}),
  ...(storyDirection?.pivotal?{pivotal:structuredClone(storyDirection.pivotal)}:{}),
  ...(storyDirection?.possibleOutcomes===undefined?{}:{possibleOutcomes:structuredClone(storyDirection.possibleOutcomes)})
 };
 // A rewrite retains the target identity for adoption, never its old body as
 // writing input. Only earlier accepted chapters are continuity sources.
 const revisionSource=operation==='revise'?(rewrite?.data?.content||target?.data?.content):null;
 const configuredCharacters=state.novelSettings?.wordsPerChapter||1200;
 const lengthBudget=state.novelSettings?.storyDirection===true&&operation==='create'?require('../story-domain/kernel/writing-budget').allocate({totalChapters:state.novelSettings.totalChapters,charactersPerChapter:configuredCharacters,priorCharacters:prior.map(a=>[...a.data.content.replace(/\s/gu,'')].length)}):null;
 const targetCharacters=lengthBudget?.chapterReferences[0].referenceCharacters??configuredCharacters;
 const spec={version:1,operation,state:kernel,viewpointId:focal,setting:state.project.idea,chapterIntent:node.goal||'',authorRequest:revisionSource?'':note,creativeScope:'与已采用正文和设定相容的背景、细节与情节可在写作中生长；本章推进范围以当前章大纲为起点，具体发展可调整；既有结果不重演，不提前写后章。',protectedConstraints:[],availableFactIds:[],openQuestions:[],minimumCharacters:targetCharacters,targetCharacters,authorContext,...(revisionSource?{revision:{content:revisionSource,instructions:note||'依据作者要求局部修订本章，保留未涉及的原文。'}}:{})};
 spec.chapterScope={source:{assetId:outlineAsset.id,revision:outlineAsset.revision||1},number:chapterNumber,totalChapters:state.novelSettings?.totalChapters||3,title:node.title||'',goal:node.goal||'',landing:storyDirection?.chapterLandings?.[chapterNumber]??node.goal??'',plotPoints:structuredClone(node.plotPoints||[]),policy:'这是可调整的本章方向，不是必演事件清单或已发生事实。作者明确要求优先；具体承诺、条件和结果由场景内行动形成，既有事实保持，变化有过程。前文已完成的内容直接承接，不重新演出。'};
 if(lengthBudget)spec.chapterScope.lengthBudget=lengthBudget;
 if(writingMode==='choice'){
  spec.writingMode='choice';
  spec.creativeScope='从作者给出的目标、失败代价与悬念出发。依照已采用的前文、人物动机和实际条件展开，具体选择与结果留给正文。';
 }
 spec.narration=state.novelSettings?.narration||'author-directed';
 // A target is a range, not an invitation to keep adding plot until a strict
 // minimum is filled. The upper allowance also bounds subsequent calls.
 spec.minimumCharacters=Math.ceil(targetCharacters*0.8);
 spec.maximumCharacters=Math.ceil(targetCharacters*1.5);
 // Full prose is a local read-only archive. Only its selected evidence is
 // transported; the provider guard checks the actual constructed request.
 return {spec,title:node.title||'第'+chapterNumber+'章',sourceChapters:prior.map(a=>({assetId:a.id,revision:a.revision||1,contentHash:digest(a.data.content)}))};
}
module.exports={build,naturalChapter};
