// Synthetic recall pressure, not a semantic score for generated manuscripts.
const {test}=require('node:test'),assert=require('node:assert/strict');
const memory=require('./story-domain/model/story-snapshots');
const {createState}=require('./story-domain/kernel/state');
const row=(key,kind,value,quote,subjectIds=[],status='established')=>({key,kind,value,quote,subjectIds,status});
function recalled(selection,keys){const found=new Set(Object.values(selection.snapshots).flat().map(r=>r.key));return keys.filter(key=>found.has(key)).length/keys.length;}
test('active obligations for the current person survive a crowded recent-state selection',()=>{
 const quote='甲答应周五交件。',snapshot=memory.merge(memory.empty(),{world:[row('delivery','deadline','周五交件',quote,['a'],'open')],characters:[],chapter:[]},{assetId:'old',revision:1,number:1});
 for(let i=0;i<30;i++)snapshot.characters.push({...row('mood-'+i,'condition','甲当下的情绪和衣着状态'+i,quote,['a']),source:{assetId:'recent',revision:1,number:8,quote},origin:{assetId:'recent',revision:1,number:8,quote}});
 const context=memory.select({snapshots:snapshot,covered:[1,8],uncovered:[]},{people:['a'],limit:900});
 assert.equal(recalled(context,['delivery']),1,'a still-open obligation must precede incidental recent condition records');
 assert.ok(context.coverage.omitted>0);
});
test('selected historical evidence is not crowded out by the whole latest chapter',()=>{
 const old='甲答应周五交件。',tail='乙关灯。',chapters=[{id:'old',revision:1,data:{chapterNumber:1,content:old}},{id:'recent',revision:1,data:{chapterNumber:2,content:'近期环境描写。'.repeat(12)+'\n\n'+tail}}];
 const snapshots=memory.merge(memory.empty(),{world:[row('delivery','deadline','周五交件',old,['a'],'open')],characters:[],chapter:[]},{assetId:'old',revision:1,number:1});
 const passages=memory.passages(chapters,{snapshots},{limit:95});
 assert.ok(passages.some(p=>p.sourceId==='chapter:old'&&p.text===old));assert.ok(passages.some(p=>p.text===tail));
 assert.ok(passages.reduce((n,p)=>n+p.text.length,0)<=95);assert.equal(chapters[1].data.content.endsWith(tail),true);
 const crowded='旧依据。'.repeat(10),trailing=[{id:'old',revision:1,data:{chapterNumber:1,content:crowded}},{id:'recent',revision:1,data:{chapterNumber:2,content:'最近落点。\n\n'}}];
 const selected={snapshots:memory.merge(memory.empty(),{world:[row('old-fact','fact','旧事实',crowded)],characters:[],chapter:[]},{assetId:'old',revision:1,number:1})};
 assert.ok(memory.passages(trailing,selected,{limit:42}).some(p=>p.text==='最近落点。'),'trailing blank paragraphs cannot displace the last actual landing');
});
test('evidence coverage reports an unavailable full paragraph without inventing or trimming it',()=>{
 const large='甲说明原件仍锁在柜中。'.repeat(1500),chapters=[{id:'old',revision:1,data:{chapterNumber:1,content:large}},{id:'recent',revision:1,data:{chapterNumber:2,content:'乙离开。'}}];
 const snapshots=memory.merge(memory.empty(),{world:[row('bag','object','原件在柜中',large.slice(0,11))],characters:[],chapter:[]},{assetId:'old',revision:1,number:1});
 const context=memory.evidence(chapters,{snapshots},{limit:30});
 assert.equal(context.coverage.required,1);assert.equal(context.coverage.included,0);assert.equal(context.coverage.omitted[0].reason,'budget');
 assert.equal(context.passages.some(p=>p.sourceId==='chapter:old'),false);assert.equal(chapters[0].data.content,large);
});
test('identity and quote validation preserve uncertainty but cannot certify the meaning of a model summary',()=>{
 const quote='甲说：“听说原件丢了，我还没核实。”';
 const changes={world:[],characters:[row('heard','knowledge','甲听说原件丢失，未核实',quote,['a'],'reported')],chapter:[]};
 const snapshots=memory.merge(memory.empty(),memory.compile(memory.empty(),[{content:quote,stateChanges:changes}],['a','b']),{assetId:'one',revision:1,number:1});
 const kernel=memory.projectKnowledge(createState({projectId:'synthetic',characters:['a','b'].map(id=>({id,name:id,locationId:null,destinationId:null,knownFactIds:[]})),facts:[],objects:[],locations:[]}),snapshots);
 assert.equal(kernel.facts[0].kind,'claim');assert.equal(kernel.characters[1].knownFactIds.length,0);
 const wrong=structuredClone(changes);wrong.characters[0].value='甲已经亲手找回原件。';
 assert.doesNotThrow(()=>memory.changes(wrong,quote,['a','b']),'a matching quote is provenance, not semantic entailment; model quality needs a separate read');
});
