const {test}=require('node:test'),assert=require('node:assert/strict');
const {compileThreadActions,projectThreads,threadCards}=require('./story-thread-plan');
const planted={action:'plant',threadRef:'red-mark',description:'红印来自哪里',development:'发现红印，暂未查明来源',resolution:null};
test('thread plans preserve original questions and history and only close with supported literal evidence',()=>{
 const ops=compileThreadActions([planted],[],'fixture',1),cards=threadCards(ops),body='红印来自哪里，此时没有人能解释。';assert.equal(cards.length,1);
 const one=projectThreads([],ops,1,{events:[{id:ops[0].cardId,status:'supported',evidence:body}]},body),before=structuredClone(one),advance=compileThreadActions([{action:'develop',threadRef:'T1',description:null,development:'找到另一本未核实记录',resolution:null}],one,'fixture',2);
 assert.throws(()=>projectThreads(one,advance,2,{events:[{id:advance[0].cardId,status:'uncertain',evidence:null}]},body),/尚无正文支持/);assert.deepEqual(one,before);
 const two=projectThreads(one,advance,2,{events:[{id:advance[0].cardId,status:'supported',evidence:body}]},body);assert.equal(two[0].description,one[0].description);assert.deepEqual(two[0].developments[0],one[0].developments[0]);assert.equal(two[0].status,'open');
 const resolved=compileThreadActions([{action:'resolve',threadRef:'T1',description:null,development:'核对来源',resolution:'红印由印章留下'}],two,'fixture',3),three=projectThreads(two,resolved,3,{events:[{id:resolved[0].cardId,status:'supported',evidence:body}]},body);assert.equal(three[0].status,'resolved');assert.equal(three[0].resolvedChapter,3);assert.throws(()=>compileThreadActions([{...planted,action:'develop',threadRef:'T1',description:null}],three,'fixture',4),/未解伏笔/);
});
test('foreign thread references, conflicting duplicates and question replacement are rejected',()=>{
 const op=compileThreadActions([planted],[],'fixture',1),body='发现红印。',prior=projectThreads([],op,1,{events:[{id:op[0].cardId,status:'supported',evidence:body}]},body);
 for(const row of [{action:'develop',threadRef:'foreign-thread',description:null,development:'错误引用',resolution:null},{action:'resolve',threadRef:'T1',description:'偷偷换题',development:'换题',resolution:'答案'}])assert.throws(()=>compileThreadActions([row],prior,'fixture',2));
 assert.throws(()=>compileThreadActions([planted,planted],[],'fixture',1),/重复/);assert.notEqual(compileThreadActions([planted],[],'other-project',1)[0].id,op[0].id);
});
