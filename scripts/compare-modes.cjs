// Compare two workbench modes from one immutable release. No edits, adoption or retries.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {verify}=require('./freeze-baseline.cjs');
const {cases}=require('../evaluation/choice-genre-cases');
const {hash}=require('../evaluation/writing-evaluation');
const modes=['classic','choice'];
function planFor(directory){
 if(!path.isAbsolute(directory))throw Error('请指定冻结版完整路径');
 const body={
  version:1,directory,releaseId:verify(directory).releaseId,runnerHash:hash(fs.readFileSync(__filename,'utf8')),
  provider:'deepseek',model:'deepseek-flash',cases,corpusHash:hash(cases),
  order:cases.flatMap((c,i)=>(i%2?[...modes].reverse():modes).map(mode=>({id:c.id,mode}))),
  limits:{calls:4,maxTokens:4096,inputCharacters:30000,timeoutMs:180000},
  parameters:{temperature:.3,structuredTemperature:0,topP:1,frequencyPenalty:0,presencePenalty:0,thinking:'disabled'},
  rubric:['人物自主性','因果推进','情节意外性','连续性','结局质量'],
  grading:'每维0至4分，0缺失，1明显失效，2部分成立，3成立，4突出。隐藏模式与登记结果后按正文评阅，独立报告交付和篇幅。未收章片段不与完整作品合计排名。',
  policy:'每格一次，生成与登记合计最多4次。失败保留现场并继续其他格，不重抽、补齐、自动采用或追加预算。'
 };
 return {...body,planId:hash(body)};
}
function prepare(directory,file){
 const plan=planFor(directory);
 fs.mkdirSync(path.dirname(file),{recursive:true});
 fs.writeFileSync(file,JSON.stringify(plan,null,2),{flag:'wx'});
 return plan;
}
const count=text=>[...text.replace(/\s/gu,'')].length;
function redacted(e){
 return String(e.message).replace(/(?:Bearer\s+|sk-)[a-zA-Z0-9._-]+/gi,'[removed]').replace(/\s*\(\s*request[\s_-]*id\s*:[^)]*\)/ig,'').slice(0,450);
}
function readPlan(file){
 const plan=JSON.parse(fs.readFileSync(file,'utf8'));
 if(hash(plan)!==hash(planFor(plan.directory)))throw Error('计划、材料、预算、执行脚本或冻结版本有变化');
 return plan;
}
async function run(file,client){
 const plan=readPlan(file),profile=client.profile(),limits=plan.limits;
 if(!profile.configured||!profile.signature||profile.provider!==plan.provider||profile.model!==plan.model)throw Error('需要计划指定的模型连接');
 const output=path.join(path.dirname(file),'live');
 fs.mkdirSync(output); // Refuse to repeat an interrupted or completed plan.
 const load=name=>require(path.join(plan.directory,'source',name));
 const repo=load('project-repository'),evaluation=load('evaluation/project-writing'),service=load('application/chapter-service');
 const {budgeted,BUDGET}=load('evaluation/writing-evaluation'),{createNovelModel}=load('model-adapters/novel');
 repo.setDirectory(path.join(output,'data'),path.join(output,'data'));
 const report={planId:plan.planId,releaseId:plan.releaseId,model:profile.model,profileHash:profile.signature,startedAt:new Date().toISOString(),cells:[]};
 function save(){
  const all=report.cells.flatMap(cell=>cell.requests);
  report.cost=all.reduce((sum,r)=>({calls:sum.calls+1,input:sum.input+(r.usage?.input||0),output:sum.output+(r.usage?.output||0),unknown:sum.unknown+Number(!r.usage)}),{calls:0,input:0,output:0,unknown:0});
  const name=path.join(output,'report.json');
  fs.writeFileSync(name+'.tmp',JSON.stringify(report,null,2));
  fs.renameSync(name+'.tmp',name);
 }
 const check=()=>{const p=client.profile();if(!p.configured||p.signature!==profile.signature||p.model!==plan.model||p.provider!==plan.provider)throw Error('连接已经改变，停止对照');};
 const parameters={temperature:plan.parameters.temperature,maxTokens:limits.maxTokens,timeoutMs:limits.timeoutMs};
 for(const {id,mode} of plan.order){
  check();
  const example=plan.cases.find(c=>c.id===id),projectId=evaluation.createFixture(example);
  const row={id,mode,projectId,materialHash:hash(example),status:'running',requests:[]};
  report.cells.push(row);save();
  const meter=budgeted({chatCompletion:r=>{check();return client.chatCompletion(r);}},profile,()=>{row.requests=meter.calls;save();},{
   ...BUDGET,calls:limits.calls,outputTokens:limits.calls*limits.maxTokens,inputCharacters:limits.calls*limits.inputCharacters,
   proseTokens:limits.maxTokens,structuredTokens:limits.maxTokens,timeoutMs:limits.timeoutMs,
   topP:plan.parameters.topP,proseTemperature:plan.parameters.temperature
  });
  const adapter=createNovelModel({profile:()=>profile,allocation:meter.allocation,parameters:()=>parameters,chatCompletion:r=>{
   const size=r.system.length+r.user.length+JSON.stringify(r.jsonSchema||'').length;
   if(size>limits.inputCharacters)throw Error('单次输入超过上限');
   const b=JSON.parse(r.user);
   if(r.system.startsWith('CHAPTER_WRITING_DRAFT')){
    if((mode==='choice'?b.task.writingMode!=='choice'||!!b.task.outline:!!b.task.writingMode||!b.task.outline)||
       b.task.authorBrief.text!==example.idea||b.task.chapterRequest!==example.chapters[0].note)throw Error('模式或作者材料不符，未调用');
   }else if(!r.system.startsWith('CHAPTER_STATE_REGISTER'))throw Error('意外调用阶段');
   return meter.chatCompletion(r);
  }});
  await repo.withProject(projectId,async()=>{
   const original=hash(repo.readState().assets);
   const j=service.start({step:'chapter',writingMode:mode,planning:false,maxCalls:limits.calls,note:example.chapters[0].note},adapter,hash([profile.signature,parameters]));
   row.jobId=j.id;
   const done=await service.wait(j.id);
   row.status=done.status;row.stages=done.calls.map(c=>c.template?.id);
   if(done.writingMode!==mode||hash(repo.readState().assets)!==original)throw Error('模式或正式资料改变');
   if(done.status==='completed'){
    const [draft]=service.result(done).drafts;
    if(draft.generation.writingMode!==mode||draft.generation.nativeNextScene!==null)throw Error('待审稿与模式或收章原文不符');
    row.candidateId=draft.id;row.content=draft.data.content;
   }else row.error=redacted({message:done.error});
  });
  const native=[];
  for(const r of row.requests.filter(r=>r.stage==='CHAPTER_WRITING_DRAFT'&&r.raw)){
   try{const v=load('model-adapters/json').decodeObject(r.raw);if(typeof v.content==='string')native.push(v);}catch{}
  }
  const content=native.map(v=>v.content).join('\n\n');
  if(row.candidateId&&row.content!==content)throw Error('候选与原生正文不一致');
  row.scenes=native.map(v=>count(v.content));row.nativeStop=native.at(-1)?.nextScene===null;
  row.content=content;row.characters=count(content);row.bodyHash=hash(content);row.accounting=meter.accounting;
  save();
  console.log(JSON.stringify({id,mode,status:row.status,scenes:row.scenes,calls:row.requests.length,error:row.error}));
 }
 const blind=path.join(output,'blind');fs.mkdirSync(blind);
 for(const c of plan.cases){
  const pair=report.cells.filter(r=>r.id===c.id);
  if(crypto.randomInt(2))pair.reverse();
  pair.forEach((row,i)=>{
   row.readerId=c.id+'-'+(i?'B':'A');
   if(row.content)fs.writeFileSync(path.join(blind,row.readerId+'.txt'),row.content,{flag:'wx'});
  });
 }
 report.finishedAt=new Date().toISOString();
 if(verify(plan.directory).releaseId!==plan.releaseId)throw Error('源码变更');
 save();return report;
}
if(require.main===module)(async()=>{
 const [op,dir,file,...extra]=process.argv.slice(2);
 if(extra.length||!file||![dir,file].every(path.isAbsolute))throw Error('需指定完整路径');
 if(op==='--prepare')console.log(prepare(dir,file).planId);
 else if(op==='--run')console.log((await run(file,require(path.join(dir,'text-model.js')))).cost);
 else throw Error('使用 --prepare 或 --run');
})().catch(e=>{console.error(redacted(e));process.exitCode=1;});
module.exports={prepare,readPlan,run};
