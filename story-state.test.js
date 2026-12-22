const {test}=require('node:test'),assert=require('node:assert/strict');
const {base,cases}=require('./story-state-cases');
const {validateState,projectBatch,makeBatch,entityId,semanticState,digest}=require('./story-state');
const run=(state,events,extra={})=>projectBatch(state,makeBatch(state,'test-batch-'+state.revision,events),{projectId:state.projectId,...extra});
test('rooms can belong to one building without sharing physical presence or private knowledge',()=>{
 const state=base();state.locations.push({id:'building',name:'站房',kind:'scene',parentId:null});for(const room of state.locations.filter(l=>l.kind==='scene'&&l.id!=='building'))room.parentId='building';validateState(state);
 assert.throws(()=>run(state,[{id:'handover',type:'transfer',fromId:'person-a',toId:'person-c',objectId:'object-key'}]),/同场/);
 assert.throws(()=>run(state,[{id:'read',type:'observe',actorId:'person-a',factId:'fact-trace'}]),/离场/);
 const rooms=state.locations.filter(l=>l.kind==='scene'&&l.id!=='building');rooms[0].parentId=rooms[1].id;rooms[1].parentId=rooms[0].id;assert.throws(()=>validateState(state),/循环/);
});
for(const example of cases)test('annotated story transition '+example.id+' agrees with its independently specified final state',()=>{
  const before=structuredClone(example.input.state);validateState(example.expected.state);if(example.expected.decision==='propose')assert.deepEqual(semanticState(run(example.input.state,example.referenceEvents,{sourceText:example.input.text})),semanticState(example.expected.state));assert.deepEqual(example.input.state,before);
});
test('object identity survives actor changes, storage, input ordering and names; namespaces isolate projects',()=>{
  const a=entityId('project-one','object','key-origin');assert.equal(a,entityId('project-one','object','key-origin'));assert.notEqual(a,entityId('project-two','object','key-origin'));assert.notEqual(a,entityId('project-one','fact','key-origin'));
  const s=base(),transfer=run(s,[{id:'e1',type:'transfer',objectId:'object-key',fromId:'person-a',toId:'person-b'}]);assert.equal(transfer.objects.find(o=>o.id==='object-key').custody.characterId,'person-b');assert.equal(s.objects.find(o=>o.id==='object-key').custody.characterId,'person-a');
  const reordered=structuredClone(s);reordered.objects.reverse();assert.deepEqual(semanticState(reordered),semanticState(s));
});
test('same batch replays once, conflicting same IDs and stale sources never change canonical input',()=>{
  const s=base(),before=digest(s),b=makeBatch(s,'batch-one',[{id:'e1',type:'store',actorId:'person-a',objectId:'object-key',locationId:'cabinet'}]),next=projectBatch(s,b);
  assert.deepEqual(projectBatch(next,b),next);assert.equal(next.batches.length,1);assert.equal(next.revision,1);assert.equal(digest(s),before);
  assert.throws(()=>projectBatch(next,{...b,events:[]}),/同号/);assert.throws(()=>projectBatch(next,{...b,id:'another-batch'}),/来源状态/);
  const changed=structuredClone(s);changed.objects[0].name='新标签';assert.throws(()=>projectBatch(changed,b),/来源状态/);
});
test('project and typed entity references cannot cross boundaries or manufacture entities',()=>{
  const s=base(),b=makeBatch(s,'b',[]);assert.throws(()=>projectBatch(s,b,{projectId:'other-project'}),/当前项目/);assert.throws(()=>projectBatch(s,{...b,projectId:'other-project'}),/当前项目/);
  for(const event of [{id:'e1',type:'take',actorId:'foreign-person',objectId:'object-bag'},{id:'e1',type:'take',actorId:'person-a',objectId:'private-phone'},{id:'e1',type:'take',actorId:'object-key',objectId:'object-bag'}])assert.throws(()=>run(s,[event]),/不属于当前项目/);
});
test('remote transfers, taking another custodian object and converting controls to possessions are rejected',()=>{
  const s=base();assert.throws(()=>run(s,[{id:'e1',type:'transfer',objectId:'object-key',fromId:'person-a',toId:'person-c'}]),/同场/);
  assert.throws(()=>run(s,[{id:'e1',type:'take',actorId:'person-b',objectId:'object-key'}]),/须有实际移交/);
  assert.throws(()=>run(s,[{id:'e1',type:'take',actorId:'person-a',objectId:'object-button'}]),/独立|随身器物/);
  const unknown=structuredClone(s);unknown.objects[0].custody={status:'unknown',characterId:null};unknown.objects[0].placement={kind:'stored',characterId:null,locationId:'cabinet'};assert.throws(()=>run(unknown,[{id:'e1',type:'take',actorId:'person-a',objectId:'object-key'}]),/未知不等于无人/);
});
test('no events preserve offstage objects and unknown status without claiming a complete inventory',()=>{
  const s=cases.find(c=>c.id==='h04').input.state,next=run(s,[]);assert.deepEqual(next.objects,s.objects);assert.deepEqual(next.characters,s.characters);assert.equal(next.objects[0].custody.status,'unknown');assert.equal(next.coverage.objects,'tracked-only');
});
test('knowledge follows observed facts and actual channels, not narrator presence or author guesses',()=>{
  const s=base();assert.throws(()=>run(s,[{id:'e1',type:'observe',actorId:'person-a',factId:'fact-trace'}]),/离场/);
  assert.throws(()=>run(s,[{id:'e1',type:'communicate',fromId:'person-a',toIds:['person-b'],factIds:['fact-trace'],channel:'radio'}]),/尚未得知/);
  assert.throws(()=>run(s,[{id:'e1',type:'communicate',fromId:'person-c',toIds:['person-a'],factIds:['fact-trace'],channel:'direct'}]),/跨场景/);
  const next=run(s,[{id:'e1',type:'communicate',fromId:'person-c',toIds:['person-a'],factIds:['fact-guess'],channel:'radio'}]);assert.equal(next.facts.find(f=>f.id==='fact-guess').kind,'hypothesis');assert.deepEqual(next.characters[0].knownFactIds,['fact-guess']);
});
test('in-transit is different from arrival, carried items follow their person and stored custody persists',()=>{
  const s=base(),next=run(s,[{id:'e1',type:'depart',actorId:'person-b',destinationId:'machine-room'},{id:'e2',type:'use',actorId:'person-b',objectId:'object-torch',mode:'operate'}]);assert.equal(next.characters[1].locationId,null);assert.equal(next.characters[1].destinationId,'machine-room');assert.equal(next.objects.find(o=>o.id==='object-torch').placement.characterId,'person-b');
  assert.throws(()=>run(next,[{id:'e1',type:'arrive',actorId:'person-b',locationId:'hall'}]),/行程不符/);
});
test('evidence is literal and source-bound, while a plausible quote alone is not treated as semantic proof',()=>{
  const s=base(),event={id:'e1',type:'transfer',objectId:'object-key',fromId:'person-a',toId:'person-b',evidence:'并未出现在正文'};assert.throws(()=>run(s,[event],{sourceText:'安禾望向窗外。'}),/逐字/);
  const falseEvent={...event,evidence:'安禾望向窗外。'};const projected=run(s,[falseEvent],{sourceText:falseEvent.evidence});assert.equal(projected.objects[0].custody.characterId,'person-b','semantic correctness is measured against labeled scenes, never asserted by quote matching');
});
test('failed batches are atomic and cannot leave earlier transitions applied',()=>{
  const s=base(),before=structuredClone(s);assert.throws(()=>run(s,[{id:'e1',type:'transfer',objectId:'object-key',fromId:'person-a',toId:'person-b'},{id:'e2',type:'transfer',objectId:'object-key',fromId:'person-a',toId:'person-b'}]),/不是此物当前保管人/);assert.deepEqual(s,before);
  assert.throws(()=>run(s,[{id:'e1',type:'lose',actorId:'person-a',objectId:'object-key'},{id:'e1',type:'use',actorId:'person-b',objectId:'object-torch',mode:'operate'}]),/编号重复/);
});
