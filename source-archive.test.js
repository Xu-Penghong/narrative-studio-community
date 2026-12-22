const {test}=require('node:test'),assert=require('node:assert/strict');
const {createState,digest}=require('./story-domain/kernel/state'),D=require('./story-domain/model/chapter-draft'),A=require('./story-domain/model/source-archive'),{generate}=require('./application/chapter-writing');
function spec(projectId='archive-fixture'){
 return {version:1,state:createState({projectId,characters:[{id:'a',name:'林川',locationId:null,destinationId:null,knownFactIds:[]}],locations:[],objects:[],facts:[]}),viewpointId:'a',setting:'测试档案。',chapterIntent:'讨论下一步，尚不交还。',minimumCharacters:5,targetCharacters:30,authorContext:{world:[],acceptedChapters:[{assetId:'one',revision:2,number:1,title:'原约定',content:'第一天夜里。\n\n林川说：“明日交还。”\n\n过了午夜，他改口：“后日才给你答复，交还期限不变。”'},{assetId:'two',revision:1,number:2,title:'提议',content:'第二天清晨。\n\n林川把蓝袋放进柜子，钥匙留在自己口袋。'}]}};
}
const seed=()=>JSON.stringify({anchors:[],clock:{epochDate:null,deadlines:[]}});
test('the shared document projection retains exact paragraphs and agrees with archive reads',()=>{
 const s=spec(),before=structuredClone(s),prepared=D.prepare(s),docs=A.documents(prepared),archive=A.create(prepared);assert.equal(docs.length,2);assert.equal(docs[0].sourceId,'chapter:one');assert.equal(docs[0].revision,2);assert.equal(docs[0].contentHash,digest(s.authorContext.acceptedChapters[0].content));assert.deepEqual(docs[0].paragraphs,['第一天夜里。','林川说：“明日交还。”','过了午夜，他改口：“后日才给你答复，交还期限不变。”']);
 const read=archive.execute({read:{sourceId:'chapter:one',paragraph:2}},archive.scope);assert.equal(read.passage.paragraphs[0].text,docs[0].paragraphs[1]);docs[0].paragraphs[1]='外部篡改';assert.equal(A.documents(prepared)[0].paragraphs[1],'林川说：“明日交还。”');assert.equal(archive.execute({read:{sourceId:'chapter:one',paragraph:2}},archive.scope).passage.paragraphs[0].text,'林川说：“明日交还。”');assert.deepEqual(s,before);
});
test('source reads bind project and version, return exact paragraphs, and cannot mutate archives',()=>{
 const s=spec(),p=D.prepare(s),a=A.create(p),before=structuredClone(s),command={read:{sourceId:'chapter:one',paragraph:2}};
 const result=a.execute(command,a.scope);assert.equal(result.passage.paragraphs[0].text,'林川说：“明日交还。”');assert.equal(result.passage.revision,2);assert.equal(result.passage.contentHash,digest(s.authorContext.acceptedChapters[0].content));
 result.passage.paragraphs[0].text='篡改';assert.equal(a.execute(command,a.scope).passage.paragraphs[0].text,'林川说：“明日交还。”');assert.deepEqual(s,before);
 for(const scope of [{...a.scope,projectId:'other'},{...a.scope,sourceDigest:'stale'}])assert.throws(()=>a.execute(command,scope),/项目或版本/);
 for(const c of [{read:{sourceId:'chapter:foreign',paragraph:1}},{read:{sourceId:'../secret',paragraph:1}},{read:{sourceId:'chapter:one',paragraph:0}},{read:{sourceId:'chapter:one',paragraph:1},content:'额外正文'},{search:'',read:{}}])assert.throws(()=>a.execute(c,a.scope));
});
test('keyword search supplies original context and never turns a quote into an inferred state',()=>{
 const a=A.create(D.prepare(spec())),result=a.execute({search:'交还'},a.scope);
 assert.ok(result.hits.some(h=>h.paragraphs.some(p=>p.text.includes('过了午夜'))));assert.ok(result.hits.some(h=>h.paragraphs.some(p=>p.text.includes('第一天夜里'))));assert.equal(result.hits[0].currentState,undefined);
 assert.deepEqual(a.execute({search:'并不存在的原文'},a.scope).hits,[]);
 const changed=spec();changed.authorContext.acceptedChapters[0].content='编辑后的原文';const newer=A.create(D.prepare(changed));assert.notEqual(a.scope.sourceDigest,newer.scope.sourceDigest);assert.throws(()=>newer.execute({search:'原文'},a.scope));
});
test('lookup executes within the shared draft lifecycle, keeps raw prose, and is disabled by default',async()=>{
 const s=spec(),before=structuredClone(s),seen=[],stages=[];
 const model={story:async()=>seed(),draft:async p=>{seen.push(p);return seen.length===1?JSON.stringify({read:{sourceId:'chapter:two',paragraph:1}}):JSON.stringify({content:'  林川还没交出蓝袋。\n他把钥匙握在手里。  ',chapterComplete:true});}};
 const r=await generate(s,model,{planning:false,sourceAccess:true,invoke:(fn,p,stage)=>{stages.push(stage);return fn(p);}});
 assert.equal(r.content,'  林川还没交出蓝袋。\n他把钥匙握在手里。  ');assert.equal(r.sourceLookups.length,1);assert.equal(r.segments.length,1);assert.equal(JSON.parse(seen[1].user).sourceArchive.results[0].result.passage.paragraphs[1].text,s.authorContext.acceptedChapters[1].content.split('\n\n')[1]);assert.deepEqual(s,before);assert.ok(stages.includes('chapter-scene-1-lookup-1'));
 await generate(s,{story:async()=>seed(),draft:async p=>{assert.equal(JSON.parse(p.user).sourceArchive,undefined);return JSON.stringify({content:'林川继续等候。',chapterComplete:true});}},{planning:false});
});
test('lookup limit, input drift and cross-project identifiers fail without hidden retry or partial adoption',async()=>{
 let calls=0,saved=0;
 await assert.rejects(generate(spec(),{story:async()=>seed(),draft:async()=>{calls++;return JSON.stringify({search:'交还'});}},{planning:false,sourceAccess:true,onSegment:()=>saved++}),/查阅次数/);assert.equal(calls,3);assert.equal(saved,0);
 const s=spec();calls=0;await assert.rejects(generate(s,{story:async()=>seed(),draft:async()=>{calls++;s.authorContext.acceptedChapters[0].content='途中变更';return JSON.stringify({read:{sourceId:'chapter:one',paragraph:1}});}},{planning:false,sourceAccess:true}),/输入已变化/);assert.equal(calls,1);
 await assert.rejects(generate(spec(),{story:async()=>seed(),draft:async()=>JSON.stringify({read:{sourceId:'chapter:foreign',paragraph:1}})},{planning:false,sourceAccess:true}),/不存在/);
});
test('no-source tasks keep the exact original writing prompt and oversized passages are never silently truncated',()=>{
 const s=spec();s.authorContext.acceptedChapters=[];const p=D.prepare(s),a=A.create(p),prompt=D.draftPrompt(p,null);assert.strictEqual(A.offer(prompt,a,[],2),prompt);
 const huge=spec();huge.authorContext.acceptedChapters[0].content='字'.repeat(12001);const h=A.create(D.prepare(huge));assert.throws(()=>h.execute({read:{sourceId:'chapter:one',paragraph:1}},h.scope),/未截断/);
});
