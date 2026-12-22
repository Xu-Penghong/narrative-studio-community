// The model names its turn with two literal excerpts. These are navigational
// aids for this draft only. Formal snapshots still come from chapter prose.
const continuity=require('./scene-continuity');
const templates=require('./prompt-templates');
const quoteLimit=240;
const quote=description=>({type:'string',minLength:1,maxLength:quoteLimit,description});
const schema={
 type:'object',additionalProperties:false,required:['content','decision','consequence','nextScene'],
 properties:{
  content:{type:'string'},
  decision:quote('从本场content逐字摘取人物作出选择的原句。'),
  consequence:quote('从本场content逐字摘取因这一选择实际改变的处境。'),
  nextScene:{...continuity.taskSceneSchema.properties.nextScene,description:'由这个后果产生、本章还必须处理的具体问题。无需继续本章时返回null。'}
 }
};
function checkEvidence(content,turn){
 for(const [key,label] of [['decision','选择'],['consequence','后果']]){
  const value=turn?.[key];
  if(typeof value!=='string'||!value.trim()||[...value].length>quoteLimit||!content.includes(value)){
   throw Error('人物选择驱动：'+label+'须为本场正文不超过'+quoteLimit+'字的逐字摘录。');
  }
 }
}
function parse(value,sourceId){
 const {decision,consequence,...body}=value||{};
 const scene=continuity.compileScene(body,sourceId,{taskContinuation:true});
 checkEvidence(scene.content,{decision,consequence});
 return {...scene,choice:{decision,consequence,nextScene:scene.nextScene}};
}

function prompt(prepared,round,context,previousChoice){
 const {chapterScope:c,authorContext,setting,authorRequest,creativeScope,targetCharacters,minimumCharacters}=prepared.material;
 const {authorActionRefs,authority}=authorContext;
 const final=c.number===c.totalChapters;
 // Only a new chapter with story direction enabled may stop below the normal
 // minimum. Rewrites retain the standard range even if direction is enabled.
 const strictLength=prepared.operation!=='create'||!authorContext.storyDirection;
 const needed=strictLength?Math.max(0,minimumCharacters-round.charactersWritten):0;
 const live=context.continuity.liveScene;
 if(live){
  checkEvidence(live.content,previousChoice);
  if(typeof previousChoice.nextScene!=='string'||!previousChoice.nextScene.trim())throw Error('人物选择驱动：缺少上一场尚未解决的问题。');
 }else if(previousChoice)throw Error('人物选择驱动：首场不可预填人物选择。');

 // Project a thin brief explicitly. Titles, future beats and proposed endings
 // remain on the project for the classic writer, outside this prompt.
 const task={
  writingMode:'choice',authorBrief:{sourceId:'brief',text:setting},chapterRequest:authorRequest,creativeScope,
  ...(authorActionRefs?{authorActionRefs}:{}),
  ...(authority?{authority:{authorRequest:authority.authorRequest,worldRules:authority.worldRules,
   characterDossiers:authority.characterDossiers,priorProse:authority.priorProse}}:{}),
  chapter:{number:c.number,totalChapters:c.totalChapters,position:final?'final':'continuing',
   approximateCharacters:targetCharacters,...(strictLength?{minimumCharacters}:{}),
   ...(c.lengthBudget?{lengthBudget:c.lengthBudget}:{})}
 };
 const scene={
  index:round.index,sourceId:'scene:'+round.index,phase:round.closing?'closing':'development',
  charactersWritten:round.charactersWritten,
  targetCharacters:round.closing?Math.max(needed,round.sceneTarget):round.sceneTarget,
  maximumCharacters:round.closing?Math.max(needed,round.sceneMaximum):round.sceneMaximum,
  ...(live?{previousChoice}:{}),
  purpose:(live?'沿上一场实际改变的处境，回应它留下的问题。':'承接正式前文或故事开端，从人物当前的目标与阻力写起。')+
   (round.closing?'集中处理眼前的取舍与直接后果，避免另起行动。':'让角色的行动决定接下来的可能性。'),
  completion:(final?'末章须回应全篇核心悬念和作者要求，让关键取舍及其代价落在正文中。次要问题可以留白。'
   :'一次选择已改变处境且本章直接后果清楚，便可收章。后续事务可留给下一章。')+
   (needed?'整章距最低篇幅还差'+needed+'字，优先展开选择造成的回应和代价。整章达到最低篇幅才可收章。':'')+
   '满足时返回nextScene=null，否则交出未解决的问题。'+(round.closing?'本轮仍未收束会暂停，不能虚报完成。':'')
 };
 return templates.build('choice-draft',{operation:prepared.operation,task,...context,scene},schema);
}
module.exports={prompt,parse};
