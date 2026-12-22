const {test}=require('node:test'),assert=require('node:assert/strict');
const {base}=require('./story-state-cases'),{references}=require('./story-context'),{compileCharacterChanges,characterCards,projectCharacterStates}=require('./story-character-plan');
test('subjective character changes persist through absence without granting knowledge or reciprocal trust',()=>{
 const state=base(),{forward:f}=references(state),before=structuredClone(state),changes=compileCharacterChanges([{person:f.get('person-a'),emotion:'谨慎',goal:'核对记录',relationships:[{person:f.get('person-b'),description:'开始愿意合作'}]}],state),body='安禾决定先核对记录，对陆青的戒心略微松动。',alignment={events:[{id:changes[0].cardId,status:'supported',evidence:body}]},result=projectCharacterStates([],changes,alignment,body);
 assert.equal(characterCards(changes,state).length,1);assert.equal(result[0].characterId,'person-a');assert.equal(result[0].relationships['person-b'],'开始愿意合作');assert.ok(!result.some(p=>p.characterId==='person-b'));assert.deepEqual(state,before);assert.deepEqual(projectCharacterStates(result,[],{events:[]},'其他章节正文'),result);
 assert.throws(()=>projectCharacterStates([],changes,{events:[{id:changes[0].cardId,status:'uncertain',evidence:null}]},body),/尚未获得正文支持/);
});
test('character changes cannot refer to another project, change unnamed people or fabricate missing fields',()=>{
 const state=base();for(const row of [{person:'foreign',emotion:'愤怒',goal:null,relationships:[]},{person:'P1',emotion:'',goal:null,relationships:[]},{person:'P1',emotion:'紧张',relationships:[]}])assert.throws(()=>compileCharacterChanges([row],state));
});
