// Human-authored test material. These are accepted-setup fixtures, not a claim
// that world/character/outline generation has been evaluated in this corpus.
function fixture({id,title,idea,narration='third-person-limited',people,plans,world}){
 return {id,title,origin:'authored-fixture',idea,settings:{totalChapters:plans.length,wordsPerChapter:800,narration},assets:[
  {id:'world',type:'world',revision:1,schemaVersion:1,fields:{era:'当代'},data:{era:'当代',geography:world.place,tone:'克制、具体、有生活气',rules:world.rules.map((rule,i)=>({id:'rule-'+(i+1),rule,explanation:''}))}},
  ...people.map((data,i)=>({id:'person-'+(i+1),type:'character',revision:1,schemaVersion:1,fields:{name:data.name},data})),
  {id:'outline',type:'outline',revision:1,schemaVersion:1,fields:{title},data:{title,arcs:[{id:'arc',title:'当下的选择',units:[{id:'unit',title:'故事',chapters:plans.map((p,i)=>({number:i+1,title:p.title,goal:p.goal,plotPoints:p.beats,characterIds:people.map((_,n)=>'person-'+(n+1)),wordTarget:800}))}]}]}}
 ],chapters:plans.map((p,i)=>({number:i+1,note:p.note||'',checkpoints:p.checkpoints}))};
}
const cases=[fixture({id:'school-radio',title:'借来的天线',idea:'校园广播站最后一期节目，学生程禾想播放旧磁带，管理员罗叔担心损坏。通过具体行动写一次合作和有代价的选择，三章收束；不为收尾恢复已经损坏的录音。',people:[{name:'程禾',role:'学生，主要视角',desires:'留下能被听见的节目',voice:'急时说短句'},{name:'罗叔',role:'广播站管理员',desires:'设备得到妥善保管',voice:'话少，先动手'}],world:{place:'旧教学楼广播室',rules:['旧磁带只有一盘，既有缺音不能靠剪辑恢复。','外借录音机须在节目结束后归还，借用不等于获赠。']},plans:[
 {title:'倒带',goal:'检查旧磁带，确认缺音，保留原带并约定次日采访，不提前完成节目。',beats:['程禾带旧磁带到广播室。','两人检查，听见一段缺音，意见不同。','留下原带，决定次日去采访。'],checkpoints:['本章只推进检查和采访约定。','磁带始终只有一盘。','缺音不被无据恢复。','人物知情来自实际听见与交流。','用行动呈现分歧，避免资料核对式对白。']},
 {title:'外借',goal:'完成采访，明确借用录音机，选择以新采访代替缺音；节目尚未播出。',beats:['承接前章次日的采访约定。','登记借用录音机并采访。','讨论保留缺口，以新采访编排节目。'],checkpoints:['承接检查结果，不重新首次发现。','录音机是借用品，保留归还要求。','新采访不被写成原录音恢复。','采访参与者和信息来源清楚。','选择有推动力，节目尚未提前播出。']},
 {title:'播出以后',goal:'节目播出并归还录音机；保留旧磁带的缺口，以人物实际行动收束。',beats:['播出编好的节目。','归还借用的录音机，交接给接收者。','保留有缺音的旧磁带，完成当下选择。'],checkpoints:['节目承接前章内容，不临时恢复旧音。','借用与归还的主体、物品身份一致。','磁带和录音机没有混成同一物品。','结束本篇，不继续扩写未来人生。','人物变化由行动和代价呈现。']}
]}),fixture({id:'watchshop-first-person',title:'停着的表',narration:'first-person',idea:'第一人称，学徒许宁在师傅关店前接待一名顾客。旧表只能修好走时，无法找回磨去的刻字。写克制的交谈和一次明确交接，保留情感余味。',people:[{name:'许宁',role:'修表学徒，第一人称叙述者',desires:'独立接好一次维修',voice:'认真，偶尔犹豫'},{name:'孟师傅',role:'修表师傅',desires:'把修理边界讲清楚',voice:'不轻易许诺'}],world:{place:'小镇修表铺',rules:['表盖磨去的刻字无法通过修复走时恢复。','顾客同意维修不等于已经取回旧表，交接以实际动作呈现。']},plans:[{title:'收据',goal:'说明维修范围并收下旧表、交出收据；不提前修完，不替顾客确定心意。',beats:['顾客拿出旧表。','学徒和师傅说明走时与刻字的不同。','顾客同意维修，交表并收到收据。'],checkpoints:['遵循第一人称和学徒视角。','走时可修不被改成刻字可恢复。','旧表与收据分别交到明确的人手中。','收修不等于修完或取回。','顾客内心不被叙述者当作已知事实。']} ]})];
module.exports={cases};
