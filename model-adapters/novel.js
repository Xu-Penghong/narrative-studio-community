// Shared by HTTP workbench and explicit evaluation. This is the only place
// that chooses provider format, stage parameters and content-call limits.
const LIMITS=Object.freeze({contentCalls:7,automaticCorrections:1,contextCharacters:100000});
function createNovelModel(client,{parameters={},capabilities={}}={}){
 if(typeof client.chatCompletion!=='function')throw new Error('缺少文本模型连接');
 const profile=client.profile?.()||{},settings={temperature:0.8,maxTokens:4096,timeoutMs:120000,...client.parameters?.(),...parameters};
 for(const key of ['maxTokens','timeoutMs'])if(!Number.isFinite(settings[key])||settings[key]<=0)throw new Error('模型预算无效：'+key);
 // M3's official endpoint does not provide response_format JSON mode. Use the
 // same strict local parser with a prompt contract, rather than send an
 // unsupported transport parameter. Text-01 and explicit capability overrides
 // retain their existing behavior.
 const promptContract=profile.provider==='anthropic'||profile.provider==='minimax'&&/^MiniMax-M3(?:$|[.-])/i.test(profile.model||'');
 const format=capabilities.structuredFormat||(promptContract?'prompt-contract':profile.provider==='deepseek'?'json_object':'json_schema');
 if(!['json_schema','json_object','prompt-contract'].includes(format))throw new Error('模型格式能力无效');
 const request=(prompt,role)=>{
  const prose=role==='prose',writing=prose||role==='draft',review=role==='review',structured=!prose;
  if(prompt.maxTokens!==undefined&&(!Number.isSafeInteger(prompt.maxTokens)||prompt.maxTokens<=0))throw new Error('本次输出预算无效');
  const roleTokens=review?Math.max(4096,Math.min(16384,settings.maxTokens)):settings.maxTokens;
  const maxTokens=prompt.maxTokens===undefined?roleTokens:Math.min(roleTokens,settings.maxTokens,prompt.maxTokens);
  return client.chatCompletion({...settings,...(profile.provider==='deepseek'?{thinking:{type:'disabled'}}:{}),signal:prompt.signal,onUsage:prompt.onUsage,onDiagnostics:prompt.onDiagnostics,system:prompt.sys+(structured&&format!=='json_schema'?'\nReturn one valid JSON object.'+(prompt.schema?' Response JSON schema: '+JSON.stringify(prompt.schema):''):''),user:prompt.user,
   ...(role==='normal'||writing?{}:{temperature:0}),maxTokens,
   requireComplete:true,jsonObject:structured&&format!=='prompt-contract',jsonSchema:structured&&format==='json_schema'?prompt.schema:undefined});
 };
 const complete=prompt=>request(prompt,'normal');complete.prose=prompt=>request(prompt,'prose');complete.draft=prompt=>request(prompt,'draft');complete.story=prompt=>request(prompt,'story');complete.review=prompt=>request(prompt,'review');complete.metadata=complete.review;
 // Only the compatibility engine uses these legacy role names.
 for(const key of ['stateReview','consequenceReview','auditVerification','threadReview','threadSelect','newThreadSelect','localRepair','discovery','inventoryDiscovery','newThreadDiscovery','inventoryRepair','inventoryReview','inventoryEventReview','inventoryVerification','stateVerdicts','stateVerification'])complete[key]=complete.review;
 complete.allocation=stage=>{
  const allocation=client.allocation?.(stage)||{},result={};
  for(const key of ['callsRemaining','maxTokens','outputTokensRemaining'])if(allocation[key]!==undefined){
   if(!Number.isSafeInteger(allocation[key])||allocation[key]<0)throw new Error('本次调用预算无效：'+key);
   result[key]=key==='maxTokens'?Math.min(settings.maxTokens,allocation[key]):allocation[key];
  }
  return result;
 };
 complete.settings=Object.freeze({...settings});complete.capabilities=Object.freeze({structuredFormat:format});complete.limits=LIMITS;
 return complete;
}
module.exports={createNovelModel,LIMITS};
