const {test}=require('node:test'),assert=require('node:assert/strict');
const {BUDGET,methods,budgeted,grade,hash,inputFor}=require('./evaluation/writing-evaluation');
const {cases}=require('./evaluation/discovery-writing-cases');

test('writing evaluation accepts only independent chapter briefs and two modes',()=>{
 assert.deepEqual(methods,['direct','light-plan']);
 assert.deepEqual(BUDGET,{calls:5,outputTokens:12288,inputCharacters:100000,timeoutMs:180000,proseTemperature:0.3,topP:1,proseTokens:4096,structuredTokens:2048,automaticCorrections:0});
 for(const example of cases){
  const before=structuredClone(example),material=inputFor(example);
  assert.equal(example.checkpoints.length,5);assert.equal(Object.hasOwn(example.draft,'writingVersion'),false);
  assert.equal(material.narration.viewpointRef,example.draft.viewpointId);
  assert.equal(Object.hasOwn(material,'checkpoints'),false);assert.equal(Object.hasOwn(material,'writingFrames'),false);
  assert.deepEqual(example,before);
 }
 assert.throws(()=>inputFor({perspective:{}}),/章节写作输入/);
});

test('call, output and input ceilings stop before another provider request',async()=>{
 let sent=0;const limited=budgeted({chatCompletion:async request=>{sent++;request.onUsage({input:10,output:400});return 'synthetic';}},{model:'fixture'},null,{...BUDGET,calls:2,outputTokens:1000,proseTokens:600});
 await limited.chatCompletion({system:'CHAPTER_WRITING_DRAFT',user:'x'});
 await limited.chatCompletion({system:'CHAPTER_WRITING_DRAFT',user:'x'});
 await assert.rejects(limited.chatCompletion({system:'CHAPTER_WRITING_DRAFT',user:'x'}),error=>error.budgetExceeded===true);
 assert.equal(sent,2);assert.equal(limited.accounting.outputCharged,800);
 const inputLimited=budgeted({chatCompletion:async()=>{throw Error('must not send');}},{model:'fixture'},null,{...BUDGET,inputCharacters:5});
 await assert.rejects(inputLimited.chatCompletion({system:'CHAPTER_WRITING_PLAN',user:'long input'}),/共同预算/);
 assert.equal(inputLimited.calls.length,0);
});

test('unknown usage reserves the entire allowance and a failed request is never retried',async()=>{
 let sent=0;const unknown=budgeted({chatCompletion:async()=>{sent++;throw Error('upstream (request id: synthetic-trace)');}},{model:'fixture'},null,{...BUDGET,outputTokens:512,structuredTokens:512});
 await assert.rejects(unknown.chatCompletion({system:'CHAPTER_WRITING_PLAN',user:'x'}),/upstream/);
 await assert.rejects(unknown.chatCompletion({system:'CHAPTER_WRITING_PLAN',user:'x'}),/共同预算/);
 assert.equal(sent,1);assert.equal(unknown.accounting.outputCharged,512);assert.equal(unknown.accounting.usage.unknown,1);
 assert.equal(unknown.calls[0].status,'failed');assert.equal(unknown.calls[0].error,'upstream');
});

test('allocation reports paid calls and reconciled output before each prompt without raising caller caps',async()=>{
 const sent=[],meter=budgeted({chatCompletion:async request=>{
  sent.push(request.maxTokens);if(sent.length!==2)request.onUsage({input:10,output:100});return '{}';
 }},{model:'fixture'},null,{...BUDGET,calls:3,outputTokens:1000,proseTokens:700,structuredTokens:600});
 assert.deepEqual(meter.allocation('chapter-context'),{callsRemaining:3,maxTokens:600,outputTokensRemaining:1000});
 await meter.chatCompletion({system:'CHAPTER_WRITING_CONTEXT',user:'x',maxTokens:550});
 assert.deepEqual(meter.allocation('chapter-scene-1'),{callsRemaining:2,maxTokens:700,outputTokensRemaining:900});
 await meter.chatCompletion({system:'CHAPTER_WRITING_DRAFT',user:'x',maxTokens:300});
 assert.deepEqual(meter.allocation('chapter-scene-1-lookup-1'),{callsRemaining:1,maxTokens:600,outputTokensRemaining:600});
 await meter.chatCompletion({system:'CHAPTER_WRITING_DRAFT',user:'x',maxTokens:9999});
 assert.deepEqual(sent,[550,300,600]);
 assert.equal(meter.accounting.outputCharged,500);assert.equal(meter.accounting.usage.unknown,1);
 assert.equal(meter.allocation('chapter-scene-2').callsRemaining,0);
 await assert.rejects(meter.chatCompletion({system:'CHAPTER_WRITING_DRAFT',user:'x'}),error=>error.budgetExceeded===true);
 assert.equal(sent.length,3);
});

test('canonical JSON writer keeps prose sampling while reasoning usage is not charged twice',async()=>{
 const requests=[],meter=budgeted({chatCompletion:async request=>{requests.push(request);request.onUsage({input:15,output:30,reasoning:20});return '{}';}},{provider:'deepseek',model:'fixture',thinkingMode:'enabled'});
 await meter.chatCompletion({system:'CHAPTER_WRITING_PLAN。合成',user:'x',jsonObject:true});
 await meter.chatCompletion({system:'CHAPTER_WRITING_DRAFT。合成',user:'x',jsonObject:true});
 assert.equal(requests[0].maxTokens,2048);assert.equal(requests[0].temperature,0);
 assert.equal(requests[1].maxTokens,4096);assert.equal(requests[1].temperature,0.3);
 assert.deepEqual(requests[1].thinking,{type:'disabled'});assert.equal(requests[1].reasoningEffort,undefined);
 assert.equal(meter.accounting.outputCharged,60);assert.equal(meter.accounting.usage.output,60);
 assert.equal(meter.calls[0].usage.reasoning,20);assert.equal(meter.calls[1].raw,'{}');
});

function annotation(content){return {bodyHash:hash(content),checkedCheckpoints:[1,2,3,4,5],omissions:[],contradictions:[],unsupportedFacts:[],literature:Object.fromEntries(['character','conflict','prose','pacing'].map(key=>[key,{score:3,quote:'真实正文',reason:'合成评分，仅验证原文绑定'}]))};}

test('independent grades bind the original body and all five checkpoints',()=>{
 const example=cases[0],content='真实正文'.repeat(400),row={content},notes=annotation(content);
 assert.equal(grade(example,row).manualPending,true);assert.equal(grade(example,row,notes).passed,true);
 for(const changed of [{...notes,bodyHash:'other'},{...notes,checkedCheckpoints:[1,2,3,4]},{...notes,checkedCheckpoints:[1,2,3,4,4]}])assert.throws(()=>grade(example,row,changed),/绑定原文并覆盖全部检查点/);
 const falseQuote=structuredClone(notes);falseQuote.contradictions=[{quote:'未出现在正文中',reason:'合成错误'}];assert.throws(()=>grade(example,row,falseQuote),/逐字引文/);
 const wrongLiterature=structuredClone(notes);wrongLiterature.literature.prose.quote='伪造文学引文';assert.throws(()=>grade(example,row,wrongLiterature),/文学评分/);
 notes.unsupportedFacts=[{quote:'真实正文',reason:'改变既有正典的合成示例'}];assert.equal(grade(example,row,notes).passed,false);
});

test('partial evidence is not promoted to a completed chapter and unbound notes do not become continuity judgements',()=>{
 const example=cases[0],partial={status:'failed',partialSegments:[{id:'chapter',content:'真实正文'.repeat(400)}]};
 assert.deepEqual(grade(example,partial),{generated:false,passed:false,bodyHash:hash(''),length:0});
 const content='真实正文'.repeat(400),row={content,introductionBindings:[{key:'note',evidenceStatus:'unbound',semanticStatus:'unverified'}]};
 assert.equal(grade(example,row,annotation(content)).passed,true,'independent prose reading, not metadata binding, determines quality');
 const failed=grade(example,{...row,status:'failed'},annotation(content));assert.equal(failed.protocolPassed,false);assert.equal(failed.continuity,true);assert.equal(failed.literaturePassed,true);assert.equal(failed.passed,false,'good prose cannot turn a failed protocol into a completed run');
});
