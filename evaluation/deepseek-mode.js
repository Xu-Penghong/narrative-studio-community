// Evaluation-only mode switch. Production defaults and saved settings stay intact.
const {createNovelModel}=require('../model-adapters/novel');
const {digest}=require('../story-domain/kernel/state');
function createMode(client,mode){
 if(!['off','low'].includes(mode)||client.profile?.().provider!=='deepseek')throw Error('仅支持DeepSeek的off/low配对评测');
 const wrapped={profile:()=>client.profile(),parameters:()=>client.parameters(),chatCompletion:request=>{
  const value={...request,thinking:{type:mode==='low'?'enabled':'disabled'}};
  delete value.reasoningEffort;
  if(mode==='low')value.reasoningEffort='low';
  return client.chatCompletion(value);
 }};
 const model=createNovelModel(wrapped);
 const fingerprint=digest({profile:client.profile(),parameters:model.settings,mode});
 return {model,mode,fingerprint};
}
module.exports={createMode};
