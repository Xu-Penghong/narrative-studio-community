// Primary evaluation: actual project/job/draft/adoption use cases, not prebuilt writer specs.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {evaluationSourceFiles,snapshot}=require('./source-snapshot.cjs');
const {hash}=require('../evaluation/writing-evaluation');
const scrub=e=>String(e?.message??e??'').replace(/\s*\(\s*request[\s_-]*id\s*:[^)]*\)/ig,'').slice(0,700);
function options(args){
 const result={},valued=new Set(['runtime','output','assess','annotations','assessment-output']);
 for(let i=0;i<args.length;i++){const key=args[i].replace(/^--/,'');if(args[i]==='--live'){if(result.live)throw Error('选项重复');result.live=true;continue;}if(!args[i].startsWith('--')||!valued.has(key)||Object.hasOwn(result,key)||!args[i+1]||args[i+1].startsWith('--'))throw Error('未知选项、缺少值或重复：'+args[i]);result[key]=args[++i];}return result;
}
function assess(opts){
 if(opts.live||opts.runtime||opts.output||!opts.annotations)throw Error('读稿须指定 --assess 和 --annotations');
 const raw=fs.readFileSync(opts.assess,'utf8'),report=JSON.parse(raw),notes=JSON.parse(fs.readFileSync(opts.annotations,'utf8'));
 const project=report.manifest?.kind==='project-writing-evaluation';
 if(!project&&report.manifest?.kind!=='chapter-writing-evaluation')throw Error('评测报告类型无效');
 const cases=require(project?'../evaluation/project-writing-cases':'../evaluation/discovery-writing-cases').cases,score=require('../evaluation/writing-evaluation');
 const projectEvaluation=require('../evaluation/project-writing');
 const allowed=project?(report.manifest.version===2?projectEvaluation.methods:projectEvaluation.historicalMethods):score.methods;
 if(report.manifest.corpusHash!==hash(cases)||!Array.isArray(report.cells)||!Array.isArray(report.manifest.methods)||!report.manifest.methods.length||report.manifest.methods.some(m=>!allowed.includes(m)))throw Error('报告与冻结语料或方式不一致');
 const results=report.cells.map(row=>{const example=cases.find(c=>c.id===row.caseId);if(!example||!report.manifest.methods.includes(row.method))throw Error('评测单元无效');
  const chapter=project?example.chapters.find(c=>c.number===row.chapterNumber):null;if(project&&!chapter)throw Error('评测章号无效');
  const material=project?{checkpoints:chapter.checkpoints,draft:{minimumCharacters:Math.ceil(example.settings.wordsPerChapter*.8)}}:example;
  return {id:row.id,caseId:row.caseId,...(project?{chapterNumber:row.chapterNumber}:{}),method:row.method,...score.grade(material,row,notes[row.id])};
 });
 const result={at:new Date().toISOString(),reportHash:hash(raw),results};fs.writeFileSync(opts['assessment-output']||opts.assess+'.assessment.json',JSON.stringify(result,null,2),{flag:'wx'});console.log(JSON.stringify(results.map(r=>({id:r.id,passed:r.passed,manualPending:r.manualPending}))));
}
async function main(){
 const opts=options(process.argv.slice(2));if(opts.assess){assess(opts);return;}
 if(!opts.live||!opts.runtime||!opts.output||!path.isAbsolute(opts.runtime)||!path.isAbsolute(opts.output)||opts.annotations||opts['assessment-output'])throw Error('须显式指定 --live、绝对路径 --runtime 与新的 --output');
 const root=path.resolve(__dirname,'..'),files=evaluationSourceFiles(root),sourceHash=hash(files.map(f=>f+'\n'+fs.readFileSync(path.join(root,f),'utf8')).join('\n'));
 const client=require(path.join(opts.runtime,'text-model.js')),saved=client.profile();if(!saved.configured)throw Error('尚未配置模型连接');
 fs.mkdirSync(path.dirname(opts.output),{recursive:true});fs.closeSync(fs.openSync(opts.output,'wx'));
 const source=path.join(path.dirname(opts.output),'project-source-'+sourceHash.slice(0,12));snapshot(root,source,files);
 if(sourceHash!==hash(files.map(f=>f+'\n'+fs.readFileSync(path.join(source,f),'utf8')).join('\n')))throw Error('冻结时源码变化');
 const repo=require(path.join(source,'project-repository')),evaluation=require(path.join(source,'evaluation/project-writing')),cases=require(path.join(source,'evaluation/project-writing-cases')).cases;
 const {BUDGET,budgeted}=require(path.join(source,'evaluation/writing-evaluation')),{methods}=evaluation;
 const parameters={temperature:.3,maxTokens:4096,timeoutMs:180000,...client.parameters?.()},budget={...BUDGET,proseTokens:parameters.maxTokens,structuredTokens:parameters.maxTokens,outputTokens:parameters.maxTokens*BUDGET.calls,inputCharacters:100000*BUDGET.calls,proseTemperature:parameters.temperature,timeoutMs:parameters.timeoutMs};
 const profile={provider:saved.provider,model:saved.model,signature:saved.signature};
 const report={manifest:{kind:'project-writing-evaluation',version:2,entry:'application/chapter-service',effectiveStrategy:'project-scenes',sourceHash,sourceDirectory:source,corpusHash:hash(cases),methods,budget,profile,materialHashes:Object.fromEntries(cases.map(c=>[c.id,hash(c)])),policy:'已采用资料为明确标注的人工编写测试夹具；只评测当前项目写作流程，不把旧direct/light-plan别名当作不同策略。章节走与HTTP相同的项目级入口、持久任务、草稿和采用。仅在隔离评测项目采用以继续诊断，不代表语义或文学质量通过。无补正文、无重抽、无审阅。'},verification:{software:{status:'not-run',reason:'本报告不执行npm test；软件检查须绑定相同源码另行记录。'},protocol:{status:'pending'},continuity:{status:'manual-pending'},literature:{status:'manual-pending'}},createdAt:new Date().toISOString(),projects:[],cells:[]};
 function save(){report.cost=report.cells.flatMap(c=>c.requests).reduce((s,r)=>({calls:s.calls+1,input:s.input+(r.usage?.input||0),output:s.output+(r.usage?.output||0),unknown:s.unknown+(r.usage?0:1)}),{calls:0,input:0,output:0,unknown:0});fs.writeFileSync(opts.output,JSON.stringify(report,null,2));}save();
 const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'project-writing-eval-'));repo.setDirectory(temporary);
 try{
  run:for(let i=0;i<cases.length;i++){const example=cases[i],order=i%2?[...methods].reverse():methods;
   for(const method of order){const pid=evaluation.createFixture(example),stateFile=opts.output+'.'+example.id+'-'+method+'.project.json';report.projects.push({caseId:example.id,method,projectId:pid,stateFile});
    for(const chapter of example.chapters){const row={id:example.id+'--'+method+'--'+chapter.number,caseId:example.id,chapterNumber:chapter.number,method,projectId:pid,status:'running',requests:[],materialHash:hash(example)};report.cells.push(row);save();
     const observer={chatCompletion:async request=>{if(client.profile().signature!==saved.signature)throw Error('模型配置变化');try{return await client.chatCompletion(request);}catch(e){throw Object.assign(Error(scrub(e)),{status:e.status,retryable:e.retryable});}}};
     const meter=budgeted(observer,profile,()=>{row.requests=meter.calls;row.accounting=meter.accounting;save();},budget);
     const complete=require(path.join(source,'model-adapters/novel')).createNovelModel({chatCompletion:r=>meter.chatCompletion(r),allocation:s=>meter.allocation(s),profile:()=>profile,parameters:()=>parameters});
     try{Object.assign(row,await evaluation.runChapter(pid,complete,{method,maxCalls:budget.calls,signature:hash([saved.signature,parameters]),note:chapter.note,acceptForContinuity:true}));}
     catch(e){row.status=e.job?.status||'failed';row.error=scrub(e);if(e.job)row.job={...e.job,error:scrub(e.job.error)};}
     row.requests=meter.calls;row.accounting=meter.accounting;row.bodyHash=hash(row.content||'');row.characters=[...(row.content||'').replace(/\s/gu,'')].length;
     save();fs.writeFileSync(stateFile,JSON.stringify(repo.withProject(pid,()=>repo.readState()),null,2));
     console.log(JSON.stringify({id:row.id,status:row.status,characters:row.characters,calls:row.requests.length,error:row.error}));
     if(row.status!=='completed'){report.stoppedReason=row.error||'项目章节未完成';break run;}
    }
   }
  }
 }finally{
  report.finishedAt=new Date().toISOString();report.qualityStatus='manual-pending';report.verification.protocol.status=report.stoppedReason?'failed':report.cells.length?'completed':'not-run';save();
  const resolved=path.resolve(temporary);if(path.dirname(resolved)===path.resolve(os.tmpdir())&&path.basename(resolved).startsWith('project-writing-eval-'))fs.rmSync(resolved,{recursive:true,force:true});
 }
}
main().catch(e=>{console.error(scrub(e));process.exitCode=1;});
