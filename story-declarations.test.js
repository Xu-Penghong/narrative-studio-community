const {test}=require('node:test'),assert=require('node:assert/strict');
const {createState,makeBatch,projectBatch,digest}=require('./story-state'),{compileDeclarations}=require('./story-declarations'),{writingCards,planningSchema}=require('./story-context');
const base=()=>createState({projectId:'declaration-fixture',characters:[{id:'person-a',name:'江弦',locationId:null,destinationId:null,knownFactIds:[]}],locations:[],objects:[],facts:[]});
const proposal=()=>({locations:[{key:'desk',name:'值班桌',kind:'storage',parent:'hall'},{key:'hall',name:'门厅',kind:'scene',parent:null}],positions:[{person:'P1',location:'hall'}],objects:[{key:'paper',name:'封存单',kind:'document',custody:{status:'known',person:'P1'},placement:{kind:'carried',person:'P1',location:null}}],facts:[{key:'stamp',text:'封存单上有一枚红印',kind:'verified',location:'hall'}]});
test('model-authored declarations are projected atomically with stable project IDs and stay out of the original state',()=>{
 const state=base(),before=digest(state),events=compileDeclarations(proposal(),state,1),projected=projectBatch(state,makeBatch(state,'chapter-1',events));assert.equal(digest(state),before);assert.equal(state.objects.length,0);assert.equal(projected.objects[0].name,'封存单');assert.equal(projected.objects[0].custody.characterId,'person-a');assert.deepEqual(projected.characters[0].knownFactIds,[]);assert.equal(projected.characters[0].locationId,projected.locations.find(l=>l.name==='门厅').id);
 const reordered=proposal();reordered.locations.reverse();assert.equal(compileDeclarations(reordered,state,1).find(e=>e.type==='register-object').object.id,projected.objects[0].id);const foreign=base();foreign.projectId='other-project';assert.notEqual(compileDeclarations(proposal(),foreign,1).find(e=>e.type==='register-object').object.id,projected.objects[0].id);
 const cards=writingCards(state,events);assert.ok(cards.every(card=>card.action&&!card.action.includes('undefined')));assert.throws(()=>projectBatch(projected,makeBatch(projected,'again',events)),/编号已登记/);
});
test('cyclic places, duplicate identities, invented people and interface custody cannot be silently repaired',()=>{
 for(const mutate of [p=>p.locations[1].parent='desk',p=>p.objects[0].key='hall',p=>p.positions[0].person='P9',p=>p.objects[0].kind='interface']){const p=proposal();mutate(p);const state=base(),before=digest(state);assert.throws(()=>compileDeclarations(p,state,1));assert.equal(digest(state),before);}
 const state=base(),events=compileDeclarations(proposal(),state,1),next=projectBatch(state,makeBatch(state,'first',events));assert.throws(()=>compileDeclarations(proposal(),next,2),/同名实体/);
});
test('new entities require the same literal body grounding as all other adopted events',()=>{
 const state=base(),events=compileDeclarations(proposal(),state,1);assert.throws(()=>projectBatch(state,makeBatch(state,'one',events),{sourceText:'只有空荡荡的走廊。'}),/凭据/);
 const prose='门厅里，江弦坐在值班桌旁，随身保管封存单，纸上有一枚红印。',grounded=events.map(e=>({...e,evidence:prose}));assert.equal(projectBatch(state,makeBatch(state,'one',grounded),{sourceText:prose}).objects.length,1);
 const schema=planningSchema(state);assert.ok(schema.schema.properties.events.items.anyOf===undefined||schema.schema.properties.events.items.anyOf.every(branch=>!branch.properties.type.enum[0].startsWith('register-')));
});
test('full long chapter sources are accepted intact while oversized prose is explicitly rejected',()=>{
 const state=base(),body='长篇正文。'.repeat(4000)+'结尾标记',batch=makeBatch(state,'long',[]);assert.equal(projectBatch(state,batch,{sourceText:body}).revision,1);assert.ok(body.endsWith('结尾标记'));assert.throws(()=>projectBatch(state,batch,{sourceText:'文'.repeat(120001)}),/最多120000/);
});
test('compact declarations explicitly encode carried, stored and unknown without filling missing story values',()=>{
 const proposalValue=proposal();proposalValue.objects=[{key:'paper',name:'封存单',kind:'document',custodian:'P1',at:'desk'},{key:'key',name:'铜钥匙',kind:'physical',custodian:'unknown',at:'unknown'}];const state=projectBatch(base(),makeBatch(base(),'one',compileDeclarations(proposalValue,base(),1)));assert.equal(state.objects[0].custody.characterId,'person-a');assert.equal(state.objects[0].placement.kind,'stored');assert.equal(state.objects[1].custody.status,'unknown');
 delete proposalValue.objects[0].at;assert.throws(()=>compileDeclarations(proposalValue,base(),1),/字段/);
});
test('a declared personal recognition belongs only to its named source, while physical facts still need acquisition',()=>{
 const input=proposal();input.facts=[{key:'private',text:'封存单可能被改过，尚无验证',kind:'hypothesis',source:'P1'},{key:'mark',text:'封存单上有红印',kind:'verified',source:'hall'}];const original=base(),projected=projectBatch(original,makeBatch(original,'one',compileDeclarations(input,original,1))),personal=projected.facts.find(f=>f.sourceActorId==='person-a'),physical=projected.facts.find(f=>f.sourceActorId===null);assert.deepEqual(projected.characters[0].knownFactIds,[]);const thought=projectBatch(projected,makeBatch(projected,'think',[{id:'thought',type:'observe',actorId:'person-a',factId:personal.id}]));assert.deepEqual(thought.characters[0].knownFactIds,[personal.id]);assert.ok(!thought.characters[0].knownFactIds.includes(physical.id));assert.equal(personal.kind,'hypothesis');
 const other=structuredClone(projected);other.characters.push({id:'person-b',name:'外来者',locationId:other.characters[0].locationId,destinationId:null,knownFactIds:[]});assert.throws(()=>projectBatch(other,makeBatch(other,'mind-reading',[{id:'read',type:'observe',actorId:'person-b',factId:personal.id}])),/不能被他人直接读取/);
 assert.equal(original.facts.length,0);
});
