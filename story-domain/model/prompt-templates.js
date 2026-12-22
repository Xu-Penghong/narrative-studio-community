// Active writing templates live here. Protocol schemas stay beside their
// parsers; project facts are supplied by deterministic projections, never
// interpolated into system instructions. Callers use registered templates.
const instructions=Object.freeze({
 readSelection:'按原文先后读取当前落点：每项用value明确当前值并选unitId为依据。time只保留最后时刻；deadline的value说明约定由何时开始，保持原文有无明确截止的区别，不能把作品第几天当作承诺经过几天。物品写最后实际去向与数量；未落实的话仍是reported。knowledge的value是人物获悉的具体内容，听见或抄下转述不等于核实内容。历史旧值不列入当前值，但全文仍保存在档案。返回anchors，不创作缺失的动作。',
 readNonTemporal:'选择仍影响后续的物品实际去向、使用权限及各人物获悉内容，以输入unitId给出原文依据。物品保留数量和最后实际位置，未落实的话保持reported；知情只属于实际接触它的人，听见转述不等于核实。时间和约定全部由clock读取，此处不再重复。不要创作原文缺失的动作。',
 readClock:{
  scope:'只为原文中需要日历换算的明确期限提供算术依据。不维护全局当前时间、人物活动状态或全部待办；赴约、一般承诺、已经履行的动作和未定背景保留在原文中。',
  deadlines:'每项期限给label及原约定unitId，deadline只选择elapsed或fixed。elapsed保留实际起算from和原天数days；fixed保留原文明示的到期at。约定何时作出、被重述或被知悉不参与这项计算，不需要输出发生时刻。无法确定期限的安排不列入日期表。',
  postponements:'同一项明确延期按原文事实先后记录unitId、days和accepted或proposed。days从当时旧到期点增加；accepted生效，proposed只保留建议。没有则空列表；mutable表示原文是否允许变更。',
  coordinates:'仅期限起算和到期需要day、minute、unitId。day相对故事开端，可正可负；day与minute各自保留已知部分；日期无法定位可day=null而保留原文明示的钟点，不据此补推日期。不用章号或现实日期补推。epochDate有原文明示日历依据才填写。'
 }
});
const narrationRule='按照material.narration叙述。限知或第一人称的镜头跟随视角人物；其他人的经历、内心和远处动作，通过其当场可感知的言行或实际接触呈现。';
const sourceRule='task.authorBrief是作者要求，task.outline是可调整方向；已写正文优先。task.storyDirection是对已写进展与后续方向的创作解释，不是人物知情或已发生的未来情节。background、continuity和evidence是原文资料，保留说法、猜测、秘密与未知的性质，不自动授予人物知情。';
const timeRule='时间表达参照其所在场面或说话时刻，引用旧话保留原语境；倒叙与返回可自然发生。同一已确定约定的日期、相对说法和书写内容指向同一个时刻。';
const writingContract=[
 'operation=revise时按修改要求局部修订sourceDraft，保留未涉及的原文；operation=rewrite时从设定与此前正式章节重新写本章。每轮只返回本轮场面正文，应用层将各场原文顺序汇成整章。',
 narrationRule,
 sourceRule,
 'task.authorActionRefs索引task.authorBrief.text的原句，按其主体和行动权限写。世界中的途径条件只决定该途径是否可用。task.chapter.landing是本章收笔点。pivotal中知情只属于指定的人，分清各个原件、转述和新消息。',
 'scene.purpose是本轮任务，task是章级背景与约束。对话、回应和人物行动可以在同一场面内发生；不把单方面的安排写成另一人已同意。',
 timeRule,
 '围绕本轮选择自然写作，允许失败、放弃或保留分歧；关键条件通过当下实际行动和回应形成，不靠补叙既往安排消除阻力。',
 'task.chapter.approximateCharacters是整章参考，scene.approximateCharacters是本轮软篇幅参考。scene若提供targetCharacters与maximumCharacters，则按该场分配。用简洁转场略过过程，把篇幅给决定和后果。按scene.completion决定何时返回nextScene=null；非空nextScene只是下一场意图。operation=revise按完整修订章交付。',
 'task.chapter.lengthBudget若提供，则是扣除实际前文后的全篇余量。沿本章参考分配取舍次要行动；余量不足时压缩转场，把核心回答、实际选择和直接后果写在本篇。不要为填满余额扩写，也不要为了收尾伪造事实、许可或完成标记。'
].join('\n');
const choiceContract=[
 '每轮只写一场中文小说正文。整章重写从设定与此前正式章节重新出发。遵守task.authorBrief、task.chapterRequest和作者明确规定的行动主体、条件与权限。',
 narrationRule,
 timeRule,
 '从人物各自想保住什么、害怕失去什么出发。让对方依据自己的利益回应，可以拒绝、附加条件或同意。用动作和对白让选择改变局面，写出看得见的后果。不要为制造冲突强迫拒绝，也不要凭空安排便利消除阻力。',
 '以已采用原文及本章已写原文为准。说法、计划、秘密和猜测保持原有性质，人物须有获知途径。分清物件身份和去向，承诺或期限发生变化须写出经过。上一场的nextScene只是未决问题，先承接实际后果，不重演已完成的选择。',
 '先写content，再分别逐字摘取本场选择和后果的短句作为decision、consequence，保留原文标点，正文以外不补事实。若还需续写，nextScene只说明这项后果迫使谁面对什么具体问题，留给下一场自行决定如何回应。按scene.completion判断停章。',
 '按scene分配篇幅。整章和全书余量用于取舍，避免重复、填字或截断。目标可以落空，收束时要让读者看见关键取舍造成的实际变化。'
].join('\n');
const revisionContract=[
 'operation=revise是完整本章编辑任务：按task.chapterRequest修改sourceDraft，保留未涉及的原文、顺序与事实。一次返回含全部未改部分的完整修订正文，不只返回修改片段。',
 narrationRule,
 sourceRule,
 timeRule,
 '本次不另行推进剧情，不为篇幅补写新事件；原稿已经留下的未知、分歧与开放结局按修改范围保留。',
 'scene.targetCharacters与maximumCharacters对应完整修订章的篇幅。按Schema交付完整修订正文及该协议要求的字段，不附加编辑说明或新的剧情。'
].join('\n');
const entries={
 'state-register':{version:1,system:'CHAPTER_STATE_REGISTER。从固定正文登记增量记忆，只选择程序给出的原文段号，不重抄引文。正文是唯一的新事实来源，既有快照用于接续身份。不返回修改意见、评分或正文。只返回Schema规定的JSON。',sections:['chapter','people','prior','task']},
 'story-director':{version:9,system:'STORY_DIRECTION。依据已采用快照与相关原文调整故事方向。progress绑定原文段落；closure明确核心疑点和人物取舍。outline仅返回需要改变的未写章，未改节点由程序保留。状态归正文增量负责，不在此重写事实。未来行动和代价由正文形成。只返回Schema规定的JSON。',sections:['authorIntent','storyMaterials','acceptedChapters','currentOutline','task']},
 clock:{version:4,system:'CHAPTER_CONTINUITY_READ。只读取明确期限的算术依据，返回clock；正文连续性直接使用原文，不另写人物知情或物品状态摘要。',sections:['clockTask','documents']},
 read:{version:2,system:'CHAPTER_CONTINUITY_READ。读取正式资料的当前落点，不规划剧情，不审阅新正文。',sections:['anchorsTask','documents','allowedKinds','actors']},
 'read-clock':{version:5,system:'CHAPTER_CONTINUITY_READ。按各自任务读取anchors非时间资料与clock期限算术依据，不规划剧情，不审阅新正文。同次返回anchors与clock。',sections:['anchorsTask','clockTask','documents','allowedKinds','actors']},
 plan:{version:7,system:'CHAPTER_WRITING_PLAN。选择下一轮需要推进的作者原句taskIds及相关来源段sourceIds，只返回编号。catalog是原文目录，written是实际已写正文；选择不表示任务已完成。人物反应、解决办法和未定剧情交给正文。',sections:['task','material','storyTime','catalog','written','sourceDraft','round']},
 'scene-plan':{version:10,system:'CHAPTER_WRITING_PLAN。为下一轮准备回应，不规划未来情节也不审阅正文。catalog.proposals是正文末尾交出的唯一实际提议，不能改换目标。只返回responderId和barrierIds：指定当前项目回应人物，以及直接影响这一项提议可行性或接受的至多三条原句编号。不输出提议、答复、结果或共识。',sections:['task','material','storyTime','catalog','written','sourceDraft','round']},
 draft:{version:38,system:'CHAPTER_WRITING_DRAFT。创作中文小说章节。\n'+writingContract,sections:['operation','task','material','background','continuity','storyTime','tentativePlan','continuation','scene','sourceArchive']},
 'choice-draft':{version:1,system:'CHAPTER_WRITING_DRAFT。人物选择驱动。\n'+choiceContract,sections:['operation','task','material','continuity','storyTime','scene','sourceArchive']},
 revision:{version:34,system:'CHAPTER_WRITING_DRAFT。根据修改要求修订中文小说章节，sourceDraft是待改原稿，不是自动生效的新事实。\n'+revisionContract,sections:['operation','task','material','background','continuity','storyTime','sourceDraft','tentativePlan','continuation','scene','sourceArchive']}
};
for(const value of Object.values(entries)){Object.freeze(value.sections);Object.freeze(value);}
Object.freeze(entries);
function build(name,body,schema,{compact=false}={}){
 const template=entries[name];
 if(!template||!body||typeof body!=='object'||Array.isArray(body)||!schema)throw Error('写作提示模板或输入无效');
 const unknown=Object.keys(body).filter(key=>!template.sections.includes(key));
 if(unknown.length)throw Error('写作提示含未管理的区块：'+unknown.join(','));
 const missing=template.sections.filter(key=>!['sourceArchive','background'].includes(key)&&!(['plan','scene-plan'].includes(name)&&key==='sourceDraft')&&(!Object.hasOwn(body,key)||body[key]===undefined));
 if(missing.length)throw Error('写作提示缺少必要区块：'+missing.join(','));
 const ordered=Object.fromEntries(template.sections.filter(key=>Object.hasOwn(body,key)).map(key=>[key,body[key]]));
 // Compact JSON removes layout indentation, never whitespace inside text.
 return {sys:template.system,user:JSON.stringify(ordered,null,compact?undefined:2),schema,template:{id:name,version:template.version}};
}
module.exports={build,instructions,entries};

