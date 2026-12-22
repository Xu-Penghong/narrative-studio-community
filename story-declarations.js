// Model output is decoded at the application boundary, then compiled purely.
const {compileDeclarations}=require('./story-domain/declarations');
const {declarationPrompt}=require('./story-domain/tasks');
async function parseDeclarations(raw,state,chapterNumber){return compileDeclarations(await require('./story-event-protocol').strictDecode(raw),state,chapterNumber);}
module.exports={declarationPrompt,compileDeclarations,parseDeclarations};
