// Evaluation-only prototype. No production routing, post-generation rendering,
// state commit, repair, or reviewer. The model must return the original prose.
const Clock=require('../story-domain/kernel/clock');
const Writer=require('../story-domain/model/chapter-draft');
const Continuity=require('../story-domain/model/scene-continuity');
const {digest}=require('../story-domain/kernel/state');
function chinese(n){
 if(!Number.isInteger(n)||n<0||n>99)throw Error('数词超出表达范围');
 const d='零一二三四五六七八九';
 return n<10?d[n]:(n<20?'十':d[Math.floor(n/10)]+'十')+(n%10?d[n%10]:'');
}
function phrase(clock,point,frame){
 if(point.day===null)return null;
 const value=Clock.displayPoint(clock,point),now=Clock.displayPoint(clock,frame);
 let date;
 if(value.date){const [year,month,day]=value.date.split('-').map(Number);
  const yearText=now.date?.slice(0,4)===String(year)?'':String(year).split('').map(n=>'零一二三四五六七八九'[Number(n)]).join('')+'年';
  date=yearText+chinese(month)+'月'+chinese(day)+'日';
 }else date='故事第'+(point.day+1)+'天';
 if(point.minute===null)return date;
 const hour=Math.floor(point.minute/60),minute=point.minute%60;
 const hourText=hour===0?'零点':hour<6?'凌晨'+chinese(hour)+'点':hour<12?'上午'+chinese(hour)+'点':hour===12?'中午十二点':hour<18?'下午'+chinese(hour-12)+'点':'夜里'+chinese(hour-12)+'点';
 return date+hourText+(minute===0?'整':chinese(minute)+'分');
}
function reference(input,projectId,frame,proposal=null){
 const clock=Clock.validate(input,projectId),at=Clock.shift(frame,{});
 const agreements=clock.commitments.map(c=>({id:c.id,subject:c.label,kind:c.kind,origin:Clock.displayPoint(clock,c.origin).label,due:Clock.displayPoint(clock,c.due).label,canChange:c.mutable,sourceId:c.source.sourceId,phrase:phrase(clock,c.due,at)}));
 let possible=null;
 if(proposal){const c=clock.commitments.find(c=>c.id===proposal.id);
  if(!c||!c.mutable||c.status!=='open'||!Number.isSafeInteger(proposal.days)||proposal.days<=0)throw Error('延期提议无效');
  const due=Clock.shift(c.due,{days:proposal.days});
  possible={id:c.id,condition:'只有正文实际写出双方同意才成立；本卡不代表已经同意。',days:proposal.days,due:Clock.displayPoint(clock,due).label,phrase:phrase(clock,due,at)};
 }
 return {scope:'本次叙述位置；原约定按原起算点计算。回忆位置不改写主线约定，提议不等于已发生。',current:Clock.displayPoint(clock,at).label??null,agreements,proposal:possible};
}
function prompt({spec,anchors,clock,frame,proposal,request,targetCharacters=600,mode}){
 if(!['free','controlled'].includes(mode))throw Error('未知对照方式');
 const prepared=Writer.prepare(spec),base=Writer.draftPrompt(prepared,null,{anchors,maxTokens:8192});
 const body=JSON.parse(base.user),card=reference(clock,prepared.projectId,frame,proposal);
 const fixed=card.agreements.map(r=>({id:r.id,phrase:r.phrase})).concat(card.proposal?[{id:card.proposal.id+':if-agreed',phrase:card.proposal.phrase}]:[]).filter(r=>r.phrase!==null);
 // Both groups receive the same numeric dates, source evidence and task.
 for(const r of card.agreements)delete r.phrase;if(card.proposal)delete card.proposal.phrase;
 body.storyTime=card;
 body.continuation={afterSourceId:null,charactersWritten:0,targetCharacters,remainingCharacters:targetCharacters};
 body.scene={index:1,maxScenes:1,targetCharacters,purpose:'完成本次给定范围'};
 body.task={chapterRequest:request,creativeScope:prepared.material.creativeScope,length:'约'+targetCharacters+'字。',ending:'完成本次范围后结束，返回chapterComplete=true。',authority:'人物对白中的日期对应其说话时刻；提议是否成立以实际正文为准。'};
 body.deadlineExpression=mode==='controlled'?{mode,phrases:fixed,rule:'涉及这些约定的具体截止时间时，原样使用对应短语，句子其余部分自由写。不要求每项都重复；条件期限是否生效仍由正文决定。'}:{mode,rule:'涉及约定截止时间时，自由选择自然的时间表达。'};
 return {...base,user:JSON.stringify(body)};
}
function read(raw,request){
 const value=require('../model-adapters/json').decodeObject(raw);
 const scene=Continuity.compileScene(value,'prototype');
 const body=JSON.parse(request.user);
 return {content:scene.content,chapterComplete:scene.chapterComplete,contentHash:digest(scene.content),literalUse:(body.deadlineExpression.phrases||[]).map(r=>({id:r.id,phrase:r.phrase,present:scene.content.includes(r.phrase)})),qualityPassed:null};
}
module.exports={reference,prompt,read};
