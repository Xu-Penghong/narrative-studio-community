const {test}=require('node:test'),assert=require('node:assert/strict');
const {reviewCandidates}=require('./novel-review');
test('alternative identities never enter each other review while accepted canon remains present',async()=>{
 const source={user:JSON.stringify({step:'character',context:{confirmedAssets:[{data:{name:'林晚'}}]}})},rows=[{data:{name:'陈甲',age:'六十二岁'}},{data:{name:'陈乙',age:'六十三岁'}}],seen=[];
 const issues=await reviewCandidates(source,rows,async p=>{seen.push(p.user);return '{"issues":[]}';});
 assert.equal(seen.length,2);assert.ok(seen.every(x=>x.includes('林晚')));assert.ok(seen[0].includes('陈甲')&&!seen[0].includes('陈乙'));assert.ok(seen[1].includes('陈乙')&&!seen[1].includes('陈甲'));assert.deepEqual(issues,[]);
});
test('isolated candidate issues retain the global index and cannot cite another alternative',async()=>{
 const p={user:JSON.stringify({step:'character',context:{fact:'母亲已去世'}})},rows=[{data:{text:'甲仍独居'}},{data:{text:'母亲正在上班'}}];let n=0;
 const r=await reviewCandidates(p,rows,async()=>++n===1?'{"issues":[]}':JSON.stringify({issues:[{candidateIndex:0,type:'continuity',evidence:'母亲正在上班',canonEvidence:'母亲已去世',message:'在世与既定死亡冲突'}]}));assert.equal(r[0].candidateIndex,1);
});
