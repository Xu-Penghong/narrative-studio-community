// Low-level writer probe retained for protocol diagnostics and historical assessments.
// This is not the project/workbench quality gate.
// Explicit chapter comparison through the canonical writing application.
// Source snapshots contain no runtime configuration, credentials, or projects.
const fs=require('node:fs'),path=require('node:path');
const {evaluationSourceFiles,snapshot}=require('./source-snapshot.cjs');
const score=require('../evaluation/writing-evaluation');
const scrub=error=>String(error.message||error).replace(/\s*\(\s*request[\s_-]*id\s*:[^)]*\)/ig,'').slice(0,700);

function options(args){
 const result={},valued=new Set(['runtime','output','assess','annotations','assessment-output']);
 for(let i=0;i<args.length;i++){
  const key=args[i].replace(/^--/,'');
  if(args[i]==='--live'){if(result.live)throw Error('选项重复：--live');result.live=true;continue;}
  if(!args[i].startsWith('--')||!valued.has(key))throw Error('未知选项：'+args[i]);
  if(Object.hasOwn(result,key)||!args[i+1]||args[i+1].startsWith('--'))throw Error('选项缺少值或重复：'+args[i]);
  result[key]=args[++i];
 }
 return result;
}

function assess(opts){
 if(opts.live||opts.runtime||opts.output||!opts.annotations)throw Error('读稿须指定 --assess 和 --annotations');
 const raw=fs.readFileSync(opts.assess,'utf8'),report=JSON.parse(raw),annotations=JSON.parse(fs.readFileSync(opts.annotations,'utf8')),cases=require('../evaluation/discovery-writing-cases').cases;
 if(report.manifest?.kind!=='chapter-writing-evaluation'||report.manifest.corpusHash!==score.hash(cases))throw Error('评分材料与当前冻结语料不一致');
 if(!Array.isArray(report.cells)||!Array.isArray(report.manifest.methods)||report.manifest.methods.some(method=>!score.methods.includes(method)))throw Error('评测方式无效');
 const results=report.cells.map(row=>{
  const example=cases.find(c=>c.id===row.caseId);
  if(!example||!score.methods.includes(row.method))throw Error('评测单元不属于当前材料或方式');
  return {id:row.id,caseId:row.caseId,method:row.method,...score.grade(example,row,annotations[row.id])};
 });
 const result={at:new Date().toISOString(),reportHash:score.hash(raw),rubricHash:score.hash(fs.readFileSync(path.join(__dirname,'../evaluation/writing-evaluation.js'),'utf8')),results};
 fs.writeFileSync(opts['assessment-output']||opts.assess+'.assessment.json',JSON.stringify(result,null,2),{flag:'wx'});
 console.log(JSON.stringify(results.map(row=>({id:row.id,passed:row.passed,continuity:row.continuity,literaryScore:row.literaryScore,manualPending:row.manualPending}))));
}

async function main(){
 const opts=options(process.argv.slice(2));
 if(opts.assess){assess(opts);return;}
 if(!opts.live)throw Error('须显式指定 --live、--runtime 和新的 --output，普通测试不调用供应商');
 if(opts.annotations||opts['assessment-output']||!opts.runtime||!opts.output||!path.isAbsolute(opts.runtime)||!path.isAbsolute(opts.output))throw Error('运行配置和输出须为绝对路径');
 const root=path.resolve(__dirname,'..'),files=evaluationSourceFiles(root),sourceHash=score.hash(files.map(file=>file+'\n'+fs.readFileSync(path.join(root,file),'utf8')).join('\n')),sourceDirectory=path.join(path.dirname(opts.output),'writing-source-'+sourceHash.slice(0,12));
 const client=require(path.join(opts.runtime,'text-model.js')),saved=client.profile();
 if(!saved.configured)throw Error('尚未配置模型连接');
 fs.mkdirSync(path.dirname(opts.output),{recursive:true});fs.closeSync(fs.openSync(opts.output,'wx'));snapshot(root,sourceDirectory,files);
 if(sourceHash!==score.hash(files.map(file=>file+'\n'+fs.readFileSync(path.join(sourceDirectory,file),'utf8')).join('\n')))throw Error('冻结时源码变化');
 const {BUDGET,methods,budgeted,hash,inputFor}=require(path.join(sourceDirectory,'evaluation/writing-evaluation')),cases=require(path.join(sourceDirectory,'evaluation/discovery-writing-cases')).cases;
 const profile={...saved,...(saved.provider==='deepseek'?{thinkingMode:'disabled'}:{}),configuredSignature:saved.signature,signature:hash([saved.signature,BUDGET,'non-thinking'])};
 const report={manifest:{kind:'chapter-writing-evaluation',version:1,sourceHash,sourceDirectory,corpusHash:hash(cases),materialHashes:Object.fromEntries(cases.map(c=>[c.id,hash(inputFor(c))])),inputAudits:Object.fromEntries(cases.map(c=>[c.id,require(path.join(sourceDirectory,'story-domain/model/chapter-draft')).prepare(c.draft).audit])),profile,budget:BUDGET,methods,format:'native-json-chapter-and-same-response-introductions',thinking:profile.provider==='deepseek'?'disabled':'provider-default',policy:'相同作者材料，直接写作与轻计划两种方式；不修正、不重试、不采用；独立全文评分，流程状态不是质量分数',primaryMetric:'完整正文的连续性、文学质量及实际成本；草稿声明与引用绑定仅为附加诊断'},createdAt:new Date().toISOString(),cells:[]};
 const save=()=>{
  report.updatedAt=new Date().toISOString();
  report.cost=report.cells.reduce((total,row)=>{for(const call of row.requests||[]){total.calls++;total.input+=call.usage?.input||0;total.output+=call.usage?.output||0;if(!call.usage)total.unknown++;}return total;},{calls:0,input:0,output:0,unknown:0});
  fs.writeFileSync(opts.output,JSON.stringify(report,null,2));
 };
 save();
 for(let index=0;index<cases.length;index++){
  const example=cases[index],order=index%2?[...methods].reverse():methods;
  for(const method of order){
   const row={id:example.id+'--'+method,caseId:example.id,method,materialHash:report.manifest.materialHashes[example.id],status:'running',requests:[],startedAt:new Date().toISOString()},start=Date.now();report.cells.push(row);
   const observer={chatCompletion:request=>{if(client.profile().signature!==saved.signature)throw Error('模型配置发生变化，未发送请求');return client.chatCompletion(request);}};
   const meter=budgeted(observer,profile,()=>{row.requests=meter.calls;row.accounting=meter.accounting;save();});
   const complete=require(path.join(sourceDirectory,'model-adapters/novel')).createNovelModel({chatCompletion:request=>meter.chatCompletion(request),allocation:stage=>meter.allocation(stage),profile:()=>profile,parameters:()=>({temperature:BUDGET.proseTemperature,maxTokens:BUDGET.proseTokens,timeoutMs:BUDGET.timeoutMs})},{capabilities:{structuredFormat:'json_object'}});
   try{
    Object.assign(row,await require(path.join(sourceDirectory,'application/chapter-writing')).generate(example.draft,complete,{planning:method==='light-plan',onSegment:segments=>{row.partialSegments=segments;save();}}));
    row.status='completed';
   }catch(error){row.status=error.budgetExceeded?'budget-exhausted':'failed';row.error=scrub(error);}
   row.elapsedMs=Date.now()-start;row.bodyHash=hash(row.content||'');row.characters=[...(row.content||'')].filter(c=>!/\s/u.test(c)).length;row.accounting=meter.accounting;row.requests=meter.calls;save();
   console.log(JSON.stringify({id:row.id,status:row.status,characters:row.characters,cost:row.accounting.usage,calls:row.requests.length,error:row.error}));
   if(row.requests.some(request=>request.status==='failed')){report.stoppedReason='供应商调用失败，保留本次结果，未自动重试';report.finishedAt=new Date().toISOString();save();return;}
  }
 }
 report.finishedAt=new Date().toISOString();save();console.log(JSON.stringify({cost:report.cost,output:opts.output}));
}
main().catch(error=>{console.error(scrub(error));process.exitCode=1;});
