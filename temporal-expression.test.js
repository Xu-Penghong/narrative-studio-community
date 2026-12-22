const {test}=require('node:test'),assert=require('node:assert/strict');
const Clock=require('./story-domain/kernel/clock'),P=require('./evaluation/temporal-expression');
function clock(){const source={sourceId:'fixture',quote:'合成时序依据'};return Clock.create({epochDate:'1999-12-31',anchors:[{id:'start',day:0,minute:1430,label:'合成开场',source}],currentId:'start',commitments:[{id:'hard',label:'归还',kind:'deadline',originId:'start',afterDays:3,mutable:false,source},{id:'reply',label:'答复',kind:'promise',originId:'start',afterDays:1,mutable:true,source}]},'synthetic');}
test('scene reference fixes midnight without restarting deadlines or committing a proposal',()=>{
 const input=clock(),before=structuredClone(input),card=P.reference(input,'synthetic',{day:1,minute:0},{id:'reply',days:1});
 assert.equal(card.current,'2000-01-01 00:00');assert.equal(card.agreements[0].due,'2000-01-03 23:50');assert.equal(card.agreements[0].phrase,'一月三日夜里十一点五十分');
 assert.equal(card.proposal.due,'2000-01-02 23:50');assert.match(card.proposal.condition,/只有正文实际写出双方同意/);assert.deepEqual(input,before);
 assert.throws(()=>P.reference(input,'foreign',{day:1,minute:0}));assert.throws(()=>P.reference(input,'synthetic',{day:1,minute:0},{id:'hard',days:1}));
});
test('flashback, return, leap year and unknown hours preserve precision and original agreements',()=>{
 const input=clock(),current={day:1,minute:0};
 const past=Clock.shift(input.current,{years:-40},input.epochDate),back=P.reference(input,'synthetic',past);
 assert.equal(back.agreements[0].due,'2000-01-03 23:50');assert.match(back.agreements[0].phrase,/二零零零年/);
 assert.equal(P.reference(input,'synthetic',current).agreements[0].due,'2000-01-03 23:50');
 const source={sourceId:'fixture',quote:'合成模糊时间'},v=Clock.create({epochDate:'2024-02-29',anchors:[{id:'start',day:0,minute:null,label:'小时未知',source}],currentId:'start',commitments:[{id:'r',label:'答复',kind:'promise',originId:'start',afterDays:1,mutable:true,source}]},'synthetic');
 const card=P.reference(v,'synthetic',{day:1,minute:null},{id:'r',days:1});assert.equal(card.agreements[0].phrase,'三月一日');assert.equal(card.proposal.phrase,'三月二日');assert.equal(P.reference(v,'synthetic',{day:null,minute:null}).current,null);
});
test('both groups share all facts and scope; controlled copy is never rendered or repaired after generation',()=>{
 const spec={version:1,state:require('./story-domain/kernel/state').createState({projectId:'synthetic',characters:[{id:'a',name:'甲',locationId:null,destinationId:null,knownFactIds:[]}],locations:[],objects:[],facts:[]}),viewpointId:'a',setting:'合成资料',chapterIntent:'讨论是否延期，结果未定',creativeScope:'人物选择开放',minimumCharacters:1,targetCharacters:600};
 const args={spec,anchors:[],clock:clock(),frame:{day:1,minute:0},proposal:{id:'reply',days:1},request:spec.chapterIntent};
 const free=P.prompt({...args,mode:'free'}),controlled=P.prompt({...args,mode:'controlled'}),a=JSON.parse(free.user),b=JSON.parse(controlled.user);
 delete a.deadlineExpression;delete b.deadlineExpression;assert.deepEqual(a,b);assert.deepEqual(free.schema,controlled.schema);
 for(const content of ['甲没有答应。他把纸收起。','错误样本：期限变成三号早上。','  原样的\n换行和空格。  ']){const result=P.read(JSON.stringify({content,chapterComplete:true}),controlled);assert.equal(result.content,content);assert.equal(result.qualityPassed,null);}
});
