const {createHash}=require('node:crypto');
const hash=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const BUDGET=Object.freeze({calls:5,outputTokens:12288,inputCharacters:100000,timeoutMs:180000,proseTemperature:0.3,topP:1,proseTokens:4096,structuredTokens:2048,automaticCorrections:0});
const methods=Object.freeze(['direct','light-plan']);

function inputFor(example){
 if(!example?.draft)throw Error('评测材料须提供章节写作输入');
 return require('../story-domain/model/chapter-draft').prepare(example.draft).material;
}

function budgeted(client,profile,onChange,budget=BUDGET){
 const calls=[];let outputCharged=0,inputCharged=0;
 const allocation=stage=>({callsRemaining:Math.max(0,budget.calls-calls.length),outputTokensRemaining:Math.max(0,budget.outputTokens-outputCharged),maxTokens:Math.max(0,Math.min(/^chapter-scene-/.test(stage||'')||String(stage||'').startsWith('CHAPTER_WRITING_DRAFT')?budget.proseTokens:budget.structuredTokens,budget.outputTokens-outputCharged))});
 return {calls,allocation,get accounting(){return {calls:calls.length,outputCharged,inputCharacters:inputCharged,usage:calls.reduce((a,c)=>({input:a.input+(c.usage?.input||0),output:a.output+(c.usage?.output||0),unknown:a.unknown+(c.usage?0:1)}),{input:0,output:0,unknown:0})};},async chatCompletion(request){
  if(request.maxTokens!==undefined&&(!Number.isSafeInteger(request.maxTokens)||request.maxTokens<=0))throw Error('本次输出预算无效');
  const prose=request.system?.startsWith('CHAPTER_WRITING_DRAFT'),available=allocation(request.system),limit=Math.min(available.maxTokens,request.maxTokens??available.maxTokens),input=(request.system||'').length+(request.user||'').length+JSON.stringify(request.jsonSchema||'').length;
  if(calls.length>=budget.calls||limit<256||inputCharged+input>budget.inputCharacters)throw Object.assign(new Error('共同预算已到，未追加调用或修正文'),{budgetExceeded:true});
  const row={stage:request.system.split('。')[0],inputHash:hash([request.system,request.user]),system:request.system,user:request.user,schema:request.jsonSchema,jsonObject:Boolean(request.jsonObject),maxTokens:limit,temperature:prose?budget.proseTemperature:0,status:'running',startedAt:new Date().toISOString(),usage:null};
  calls.push(row);inputCharged+=input;outputCharged+=limit;onChange?.();const start=Date.now();
  try{
   row.raw=await client.chatCompletion({...request,model:profile.model,maxTokens:limit,temperature:row.temperature,timeoutMs:budget.timeoutMs,topP:budget.topP,frequencyPenalty:0,presencePenalty:0,...(profile.provider==='deepseek'?{thinking:{type:'disabled'}}:{}),onUsage:usage=>{
    if(Number.isFinite(usage.input)&&usage.input>=0&&Number.isFinite(usage.output)&&usage.output>=0){row.usage=usage;request.onUsage?.(usage);}
   }});
   row.status='completed';return row.raw;
  }catch(error){
   row.status='failed';row.error=String(error.message||error).replace(/\s*\(\s*request[\s_-]*id\s*:[^)]*\)/ig,'').slice(0,700);throw error;
  }finally{
   if(row.usage)outputCharged+=row.usage.output-limit;
   row.elapsedMs=Date.now()-start;onChange?.();
  }
 }};
}

function grade(example,row,annotation){
 const content=typeof row.content==='string'?row.content:'',bodyHash=hash(content),length=[...content].filter(c=>!/\s/u.test(c)).length;
 if(!content)return {generated:false,passed:false,bodyHash,length};
 if(!annotation)return {generated:true,bodyHash,length,manualPending:true,passed:false};
 if(annotation.bodyHash!==bodyHash||!Array.isArray(annotation.checkedCheckpoints)||JSON.stringify([...annotation.checkedCheckpoints].sort())!==JSON.stringify(example.checkpoints.map((_,i)=>i+1).sort()))throw Error('读稿须绑定原文并覆盖全部检查点');
 for(const key of ['omissions','contradictions','unsupportedFacts']){
  if(!Array.isArray(annotation[key]))throw Error('缺少读稿分类');
  for(const issue of annotation[key])if(!issue.reason||key!=='omissions'&&(!issue.quote||!content.includes(issue.quote)))throw Error('问题须有逐字引文及理由');
 }
 const dimensions=['character','conflict','prose','pacing'];
 for(const key of dimensions){const d=annotation.literature?.[key];if(!Number.isInteger(d?.score)||d.score<0||d.score>4||!d.reason||!d.quote||!content.includes(d.quote))throw Error('文学评分须为0至4并绑定原文证据');}
 const continuity=!annotation.omissions.length&&!annotation.contradictions.length&&!annotation.unsupportedFacts.length,literaryScore=dimensions.reduce((sum,key)=>sum+annotation.literature[key].score,0),minimumCharacters=example.draft.minimumCharacters??1200;
 const literaturePassed=literaryScore>=10&&dimensions.every(key=>annotation.literature[key].score>=2);
 const protocolPassed=row.status===undefined?null:row.status==='completed';
 return {generated:true,bodyHash,length,manualPending:false,protocolPassed,continuity,literaturePassed,lengthPassed:length>=minimumCharacters,literaryScore,literature:annotation.literature,passed:protocolPassed!==false&&continuity&&length>=minimumCharacters&&literaturePassed,issues:{omissions:annotation.omissions,contradictions:annotation.contradictions,unsupportedFacts:annotation.unsupportedFacts}};
}

module.exports={BUDGET,methods,inputFor,budgeted,grade,hash};
