const threads=require('../story-domain/model/threads'),{setupPrompt}=require('../story-domain/model/tasks'),{strictDecode}=require('./story-codec');
async function parseSetup(raw,state,chapterNumber,prior,options){return threads.compileSetup(await strictDecode(raw),state,chapterNumber,prior,options);}
module.exports={...threads,setupPrompt,parseSetup};
