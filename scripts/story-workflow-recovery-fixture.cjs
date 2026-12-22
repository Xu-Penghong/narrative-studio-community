// Only used by isolated unit tests. No HTTP server, provider or runtime config.
const fs=require('node:fs'),path=require('node:path');
const repo=require('../project-repository'),jobs=require('../novel-jobs'),novel=require('../novel-domain');
const {base}=require('../story-state-cases'),{digest}=require('../story-state');
const {generateStoryChapter}=require('../story-workflow');
const [mode,directory,projectId,jobId,sceneMode]=process.argv.slice(2);repo.setDirectory(directory);
const countsFile=path.join(directory,'fixture-calls.json');
function record(stage){const counts=fs.existsSync(countsFile)?JSON.parse(fs.readFileSync(countsFile)):{};counts[stage]=(counts[stage]||0)+1;fs.writeFileSync(countsFile,JSON.stringify(counts));}
const content='安禾把铜钥匙递给陆青，陆青接过钥匙。陆青在安禾保管的交接单上签字，未接收原件。'+('大厅的风吹动纸页，纪遥始终留在机房。').repeat(8);
const events=[{id:'handover',type:'transfer',objectId:'object-key',fromId:'person-a',toId:'person-b'},{id:'signature',type:'sign',actorId:'person-b',documentId:'object-form'}];
let activeEvents=events,activeContent=content;const sceneOne='安禾把铜钥匙递给陆青，陆青接过钥匙。'+'窗外的雨一直下。'.repeat(12),sceneTwo='陆青在安禾保管的交接单上签字，未接收原件。'+'灯光照亮文书边沿。'.repeat(12);
const complete={
 plan:async()=>{record('plan');return JSON.stringify({decision:'propose',reason:'安排交接与临时签署',title:'交接',events});},
 prose:async prompt=>{if(sceneMode){const n=prompt.user.includes('"sceneNumber":1')?1:2;record('prose-scene-'+n);return n===1?sceneOne:sceneTwo;}record('prose');return content;},
 align:async()=>{record('align');if(mode==='start'){process.send({phase:'prose-checkpoint-saved',jobId:jobs.context().job.id,projectId:repo.currentId(),contentHash:digest(activeContent)});await new Promise(()=>{});}return JSON.stringify({goalStatus:'satisfied',summary:'钥匙交给陆青，文件仍由安禾保管。',events:activeEvents.map(e=>({id:e.id,status:'supported',evidence:e.type==='transfer'?'安禾把铜钥匙递给陆青，陆青接过钥匙。':'陆青在安禾保管的交接单上签字，未接收原件。'})),unplannedChanges:[],notes:[]});}
};
const runner={fingerprint:novel.fingerprint,generate:async()=>{
 const state=base();state.projectId=repo.currentId();
 let preparedPlan;if(sceneMode){const empty=()=>({take:[],handover:[],storage:[],lose:[]}),one={goalRefs:['G1'],intent:'交接钥匙',setting:'L2',onStage:['P1','P2'],viewpoint:'P1',journeys:[],objects:empty(),information:{readSilently:[],notice:[],send:[]},signatures:[],timeline:[],innerChange:null,threadActions:[]},two=structuredClone(one);one.objects.handover=[{fromCustodian:'P1',toCustodian:'P2',object:'O4'}];one.timeline=['handover:1'];two.timeline=['signatures:1'];two.goalRefs=['G2'];two.intent='签署';two.signatures=[{signer:'P2',document:'O3'}];const plan=require('../story-domain/model/scene-plan').compile({decision:'propose',title:'交接',scenes:[one,two]},state,{expectedGoals:['G1','G2']});preparedPlan={sourceDigest:digest(state),plan};activeEvents=plan.events;activeContent=sceneOne+'\n\n'+sceneTwo;}
 const draft=await generateStoryChapter({state,goal:'交接钥匙，临时签署文件，纪遥不知情。',minCharacters:100,batchId:'chapter-one',...(preparedPlan?{preparedPlan}:{})},complete);
 const current=repo.readState();current.drafts.chapter=[{id:'synthetic-result',data:{content:draft.content},workflow:draft,generation:jobs.metrics()}];repo.writeState(current);return {drafts:current.drafts.chapter};
}};
async function run(){
 const pid=mode==='start'?repo.createProject('合成恢复夹具','钥匙交接').project.id:projectId;
 await repo.withProject(pid,async()=>{const job=mode==='start'?jobs.start({step:'chapter',maxCalls:5},runner,{},'fixture-model'):jobs.resume(jobId,5,runner,{},'fixture-model');const result=await jobs.wait(job.id);if(mode!=='start'){fs.writeFileSync(path.join(directory,'fixture-result.json'),JSON.stringify(result));process.disconnect();}});
}
run().catch(error=>{process.stderr.write(error.stack);process.exitCode=1;process.disconnect?.();});
