// Deterministic reference allocation. It never invents events or a completion
// flag, raises provider allowances, or trims an existing manuscript.
function allocate({totalChapters,charactersPerChapter,priorCharacters}){
 if(!Number.isSafeInteger(totalChapters)||totalChapters<1||!Number.isSafeInteger(charactersPerChapter)||charactersPerChapter<1||!Array.isArray(priorCharacters)||priorCharacters.length>=totalChapters||priorCharacters.some(n=>!Number.isSafeInteger(n)||n<0))throw Error('全篇参考篇幅输入无效。');
 const targetCharacters=totalChapters*charactersPerChapter,writtenCharacters=priorCharacters.reduce((n,value)=>n+value,0);
 if(!Number.isSafeInteger(targetCharacters)||!Number.isSafeInteger(writtenCharacters))throw Error('全篇参考篇幅超出计算范围。');
 const remainingChapters=totalChapters-priorCharacters.length,remainingReferenceCharacters=Math.max(0,targetCharacters-writtenCharacters);
 // Short early chapters do not authorize padding later chapters. If the
 // reference is exhausted, leave a small explicit closing reference instead
 // of pretending the story is complete or giving a zero-length assignment.
 const minimumReference=Math.min(200,charactersPerChapter);
 const ordinary=Math.min(charactersPerChapter,Math.floor(remainingReferenceCharacters/remainingChapters));
 const chapterReferences=Array.from({length:remainingChapters},(_,i)=>({number:priorCharacters.length+i+1,referenceCharacters:Math.max(minimumReference,ordinary)}));
 return {targetCharacters,writtenCharacters,remainingReferenceCharacters,remainingChapters,referenceExhausted:remainingReferenceCharacters<remainingChapters*minimumReference,chapterReferences,policy:'参考篇幅，不是传输额度或已完成声明。前文超长后缩减未写章，不为填满余额扩写。参考不足时仍须交付核心取舍与后果；无法完成就保留原生失败，不裁正文或补收章标记。'};
}
module.exports={allocate};
