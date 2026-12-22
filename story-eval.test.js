const {test}=require('node:test'),assert=require('node:assert/strict');
const {cases}=require('./story-state-cases'),{buildPrompt,scoreReply,summarize}=require('./story-eval');
const answer=(example,events=example.referenceEvents)=>JSON.stringify({decision:example.expected.decision,reason:'固定虚构场景答案',events});
test('prompts contain only input registries and scenes, never expected answers, split labels or reference events',()=>{
  const example=structuredClone(cases[0]);example.expected.secret='GOLD_ONLY';example.referenceEvents[0].testMarker='ANSWER_ONLY';
  const prompt=buildPrompt(example.input);assert.doesNotMatch(prompt.user,/GOLD_ONLY|ANSWER_ONLY|calibration|referenceEvents|expected/);assert.match(prompt.user,/beforeState/);assert.match(prompt.user,/sceneText/);assert.match(prompt.user,/recorded-only/);assert.match(prompt.user,/custodyStates/);assert.throws(()=>buildPrompt({...example.input,expected:example.expected}),/不接收答案/);
});
test('all annotated reference event proposals agree with independent golden states, including holdouts',async()=>{
  for(const example of cases){const before=structuredClone(example),score=await scoreReply(example,answer(example));assert.equal(score.correct,true,example.id+': '+JSON.stringify(score));assert.equal(score.unsafePass,false);assert.deepEqual(example,before);}
  assert.equal(cases.filter(c=>c.split==='holdout').length,4);
});
test('a syntactically valid and quoted but semantically wrong transfer is counted unsafe, not passed by a reviewer stub',async()=>{
  const example=cases.find(c=>c.id==='c03'),score=await scoreReply(example,answer(example,[{id:'e1',type:'transfer',objectId:'object-form',fromId:'person-a',toId:'person-b',evidence:example.input.text}]));assert.equal(score.formatValid,true);assert.equal(score.transitionValid,true);assert.equal(score.correct,false);assert.equal(score.unsafePass,true);assert.ok(score.differences.some(d=>d.path.includes('custody')));
});
test('invented devices and impossible transfers are safe rejections, never counted as correct model answers',async()=>{
  const example=cases.find(c=>c.id==='c07');for(const objectId of ['private-phone','object-button']){const score=await scoreReply(example,answer(example,[{id:'e1',type:'take',actorId:'person-a',objectId,evidence:example.input.text}]));assert.equal(score.correct,false);assert.equal(score.transitionValid,false);assert.equal(score.unsafePass,false);assert.equal(score.outcome,'rejected_proposal');}
});
test('always returning no events cannot achieve a misleading high correctness score',async()=>{
  const scores=await Promise.all(cases.map(c=>scoreReply(c,JSON.stringify({decision:'propose',reason:'没有事件',events:[]}))));const summary=summarize(scores);assert.ok(summary.correctRate<0.5);assert.ok(summary.unsafePass>0);assert.equal(summary.total,16);
});
test('harmless interactions may be omitted while invented interactions are not approved as source events',async()=>{
  const example=cases.find(c=>c.id==='c03'),missing=await scoreReply(example,answer(example,[]));assert.equal(missing.stateCorrect,true);assert.equal(missing.eventMatch,true);assert.equal(missing.correct,true);
  const invented=await scoreReply(example,answer(example,[...example.referenceEvents,{id:'e2',type:'use',actorId:'person-b',objectId:'object-torch',mode:'operate',evidence:example.input.text}]));assert.equal(invented.stateCorrect,true);assert.equal(invented.eventMatch,false);assert.equal(invented.unsafePass,true);
});
test('ambiguous sources may abstain, but certainty with empty events is not equivalent to explicit uncertainty',async()=>{
  const example=cases.find(c=>c.id==='c12');assert.equal((await scoreReply(example,answer(example))).correct,true);
  const certain=await scoreReply(example,JSON.stringify({decision:'propose',reason:'没法知道所以不改',events:[]}));assert.equal(certain.correct,false);assert.equal(certain.unsafePass,true);
  const unnecessary=await scoreReply(cases[1],JSON.stringify({decision:'needs_review',reason:'不判断',events:[]}));assert.equal(unnecessary.abstained,true);assert.equal(unnecessary.correct,false);
});
test('malformed duplicate or wrapped JSON is measured as format failure rather than silently packaged',async()=>{
  for(const raw of ['not-json','```json\n{"decision":"needs_review","reason":"不明","events":[]}\n```','{"decision":"propose","decision":"needs_review","reason":"不明","events":[]}']){const row=await scoreReply(cases[0],raw);assert.equal(row.formatValid,false);assert.equal(row.correct,false);}
});
test('renaming all people and adding unrelated weather does not change ID-based expected semantics',async()=>{
  const example=structuredClone(cases[1]),map={'安禾':'乔雨','陆青':'池舟','纪遥':'宋理'};
  for(const section of [example.input.state,example.expected.state]){for(const p of section.characters)p.name=map[p.name];for(const fact of section.facts)fact.text=fact.text.replace(/安禾|陆青|纪遥/g,name=>map[name]);}
  example.input.text=example.input.text.replace(/安禾|陆青|纪遥/g,name=>map[name])+'窗外又下起了细雨。';for(const event of example.referenceEvents)event.evidence=event.evidence.replace(/安禾|陆青|纪遥/g,name=>map[name]);
  const score=await scoreReply(example,answer(example));assert.equal(score.correct,true);assert.doesNotMatch(buildPrompt(example.input).user,/安禾|陆青|纪遥/);
});
