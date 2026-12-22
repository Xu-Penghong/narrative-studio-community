// Paid execution is separate from preparing a fixed, reviewable experiment.
const fs=require('node:fs'),path=require('node:path');
const baseline=require('./freeze-baseline.cjs'),{hash}=require('../evaluation/writing-evaluation');
const cases=require('../evaluation/new-writing-cases').cases;
function readPlan(file){
 const plan=JSON.parse(fs.readFileSync(file,'utf8')),{planId,...body}=plan;
 if(plan.version!==1||planId!==hash(body)||plan.corpusHash!==hash(plan.cases)||plan.variants.length!==2)throw Error('实验计划已变化或格式无效。');
 for(const variant of plan.variants)if(baseline.verify(variant.directory).releaseId!==variant.releaseId)throw Error('实验源码与计划不符。');
 return plan;
}
function prepare(first,second,output){
 if(![first,second,output].every(path.isAbsolute))throw Error('实验路径须为绝对路径。');
 const variants=[first,second].map((directory,i)=>({id:i?'candidate':'baseline',directory,releaseId:baseline.verify(directory).releaseId}));
 if(variants[0].releaseId===variants[1].releaseId)throw Error('两个源码版本相同，不能制造伪对照。');
 const maxCalls=variants.length*cases.reduce((n,c)=>n+c.chapters.length,0)*6;
 const body={version:1,variants,cases,corpusHash:hash(cases),budget:{callsPerChapter:6,maxTokensPerCall:4096,inputCharactersPerCall:100000,timeoutMs:180000,maxCalls,maxOutputTokens:maxCalls*4096,maxInputCharacters:maxCalls*100000},variable:'比较计划列出的两份冻结源码；结果归因于其完整差异，不据此声称某个单独提示词有效。',policy:'独立合成资料；无重抽、无自动审阅、无增额。章节协议失败停止该版本，另一版本仍独立执行，不是重抽。前两章仅在隔离评测项目诊断采用以续写；终章留作待审草稿。真实质量在工作台读稿与采用，生成完成不代表质量通过。'};
 const plan={...body,planId:hash(body)};fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(plan,null,2),{flag:'wx'});return plan;
}
async function run(planFile,client,output){
 const plan=readPlan(planFile);
 if(!path.isAbsolute(output)||fs.existsSync(output))throw Error('实验输出须为新的绝对目录，不覆盖旧结果。');
 const saved=client.profile();if(!saved.configured)throw Error('请先在工作台配置模型连接。');
 const profile={provider:saved.provider,model:saved.model,signature:saved.signature},parameters={temperature:.3,maxTokens:plan.budget.maxTokensPerCall,timeoutMs:plan.budget.timeoutMs};
 const report={version:1,planId:plan.planId,sourceVariants:plan.variants,corpusHash:plan.corpusHash,profile,budget:plan.budget,startedAt:new Date().toISOString(),qualityStatus:'manual-pending',cells:[],review:[],cost:{calls:0,input:0,output:0,unknown:0}};
 fs.mkdirSync(output,{recursive:true});
 const save=()=>{report.cost=report.cells.flatMap(c=>c.requests).reduce((s,r)=>({calls:s.calls+1,input:s.input+(r.usage?.input||0),output:s.output+(r.usage?.output||0),unknown:s.unknown+(r.usage?0:1)}),{calls:0,input:0,output:0,unknown:0});fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));};save();
 try{
  variants:for(const variant of plan.variants){
   const source=path.join(variant.directory,'source'),repo=require(path.join(source,'project-repository')),evaluation=require(path.join(source,'evaluation/project-writing'));
   const score=require(path.join(source,'evaluation/writing-evaluation')),adapter=require(path.join(source,'model-adapters/novel'));
   const dataDirectory=path.join(output,variant.id,'data');repo.setDirectory(dataDirectory,dataDirectory);
   for(const example of plan.cases){
    const projectId=evaluation.createFixture(example);report.review.push({variant:variant.id,projectId,sourceDirectory:source,dataDirectory,materialOrigin:'authored-fixture',acceptance:'diagnostic-prefix-only;final-draft-unaccepted'});
    for(const chapter of example.chapters){
     const row={variant:variant.id,caseId:example.id,chapterNumber:chapter.number,status:'running',requests:[],sourceRelease:variant.releaseId};report.cells.push(row);
     const observer={chatCompletion:async request=>{if(client.profile().signature!==saved.signature)throw Error('模型设置变化，停止对照。');return client.chatCompletion(request);}};
     const budget={...score.BUDGET,calls:plan.budget.callsPerChapter,proseTokens:parameters.maxTokens,structuredTokens:parameters.maxTokens,outputTokens:parameters.maxTokens*plan.budget.callsPerChapter,inputCharacters:plan.budget.inputCharactersPerCall*plan.budget.callsPerChapter,timeoutMs:parameters.timeoutMs};
     const meter=score.budgeted(observer,profile,()=>{row.requests=meter.calls;save();},budget);
     const complete=adapter.createNovelModel({chatCompletion:r=>{const size=(r.system||'').length+(r.user||'').length+JSON.stringify(r.jsonSchema||'').length;if(size>plan.budget.inputCharactersPerCall)throw Error('单次模型输入超过实验上限，未发送。');return meter.chatCompletion(r);},allocation:s=>meter.allocation(s),profile:()=>profile,parameters:()=>parameters});
     try{Object.assign(row,await evaluation.runChapter(projectId,complete,{method:'project',maxCalls:plan.budget.callsPerChapter,signature:hash([profile.signature,parameters]),note:chapter.note,acceptForContinuity:chapter.number<example.chapters.length}));}
     catch(error){row.status=error.job?.status||'failed';row.error=String(error.message).replace(/\s*\(\s*request[\s_-]*id\s*:[^)]*\)/ig,'').slice(0,700);}
     row.requests=meter.calls;row.bodyHash=hash(row.content||'');save();
     if(row.status!=='completed'){report.stoppedReason=row.error||'章节协议未完成';baseline.verify(variant.directory);continue variants;}
    }
   }
   baseline.verify(variant.directory);
  }
 }catch(error){report.stoppedReason=String(error.message).slice(0,700);throw error;}
 finally{report.finishedAt=new Date().toISOString();report.protocolStatus=report.stoppedReason?'failed':'completed';save();}
 return report;
}
if(require.main===module){
 (async()=>{
  const [mode,...args]=process.argv.slice(2),options={};
  for(let i=0;i<args.length;i+=2){if(!['--baseline','--candidate','--output','--plan','--runtime'].includes(args[i])||!args[i+1]||options[args[i]])throw Error('实验选项无效。');options[args[i]]=args[i+1];}
  if(mode==='--prepare'&&Object.keys(options).sort().join(',')==='--baseline,--candidate,--output'){const plan=prepare(options['--baseline'],options['--candidate'],options['--output']);console.log(JSON.stringify({planId:plan.planId,budget:plan.budget,paidCalls:0}));return;}
  if(mode!=='--run'||Object.keys(options).sort().join(',')!=='--output,--plan,--runtime'||!path.isAbsolute(options['--runtime']))throw Error('先用 --prepare 准备计划；付费执行须 --run --plan --runtime --output。');
  readPlan(options['--plan']);const result=await run(options['--plan'],require(path.join(options['--runtime'],'text-model.js')),options['--output']);console.log(JSON.stringify({protocolStatus:result.protocolStatus,qualityStatus:result.qualityStatus,cost:result.cost}));
 })().catch(error=>{console.error(error.message);process.exitCode=1;});
}
module.exports={prepare,readPlan,run};
