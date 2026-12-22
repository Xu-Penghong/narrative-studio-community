const {test}=require('node:test'),assert=require('node:assert/strict');
const {allocate}=require('./story-domain/kernel/writing-budget');
test('actual prior length reduces later references without padding short chapters or changing the book target',()=>{
 const first=allocate({totalChapters:3,charactersPerChapter:1000,priorCharacters:[]});assert.deepEqual(first.chapterReferences.map(c=>c.referenceCharacters),[1000,1000,1000]);
 const afterLong=allocate({totalChapters:3,charactersPerChapter:1000,priorCharacters:[1600]});assert.equal(afterLong.targetCharacters,3000);assert.equal(afterLong.remainingReferenceCharacters,1400);assert.deepEqual(afterLong.chapterReferences,[{number:2,referenceCharacters:700},{number:3,referenceCharacters:700}]);
 const final=allocate({totalChapters:3,charactersPerChapter:1000,priorCharacters:[1600,700]});assert.equal(final.chapterReferences[0].number,3);assert.equal(final.chapterReferences[0].referenceCharacters,700);
 const short=allocate({totalChapters:3,charactersPerChapter:1000,priorCharacters:[100]});assert.deepEqual(short.chapterReferences.map(c=>c.referenceCharacters),[1000,1000],'unused reference is not a quota to fill');
});
test('exhausted length remains explicit and never becomes a fabricated completion or raised provider budget',()=>{
 const result=allocate({totalChapters:3,charactersPerChapter:1000,priorCharacters:[3100]});assert.equal(result.referenceExhausted,true);assert.equal(result.remainingReferenceCharacters,0);assert.equal(result.writtenCharacters,3100);assert.deepEqual(result.chapterReferences.map(c=>c.referenceCharacters),[200,200]);
 for(const field of ['chapterComplete','nextScene','maxCalls','maxTokens'])assert.equal(Object.hasOwn(result,field),false);
 for(const options of [{totalChapters:1,charactersPerChapter:1000,priorCharacters:[100]},{totalChapters:3,charactersPerChapter:1000,priorCharacters:[-1]}])assert.throws(()=>allocate(options),/输入无效/);
});
test('chapter task consumes the same book allocation while revisions preserve their existing full-chapter scope',()=>{
 const example=structuredClone(require('./evaluation/project-writing-cases').cases[0]),{build}=require('./application/chapter-context'),protocol=require('./story-domain/model/chapter-draft');
 const text='甲'.repeat(1600),prior={id:'chapter-one',type:'chapter',revision:1,fields:{title:'合成首章',content:text},data:{schemaVersion:3,chapterNumber:1,title:'合成首章',content:text}};
 const state={project:{id:'synthetic-budget',idea:example.idea},assets:[...example.assets,prior],novelSettings:{...example.settings,wordsPerChapter:1000,storyDirection:true}};
 const before=structuredClone(state),context=build(state,2),body=JSON.parse(protocol.draftPrompt(protocol.prepare(context.spec),null).user);
 assert.equal(context.spec.targetCharacters,700);assert.equal(context.spec.minimumCharacters,560);assert.equal(body.task.chapter.approximateCharacters,700);assert.equal(body.task.chapter.lengthBudget.remainingReferenceCharacters,1400);assert.equal(body.scene.approximateCharacters,455);assert.deepEqual(state,before);
 const revision=build(state,1,{target:prior,chapterOperation:'revise',note:'只改语气'});assert.equal(revision.spec.targetCharacters,1000);assert.equal(revision.spec.chapterScope.lengthBudget,undefined);assert.equal(revision.spec.revision.content,text);
 const content='乙'.repeat(600),candidate={data:{schemaVersion:3,chapterNumber:2,title:'合成待审',content,viewpointId:peopleId(state),draftIntroductions:[],introductionBindings:[],openQuestions:[],continuity:{mode:'accepted-prose',sourceChapters:context.sourceChapters,contentHash:require('./story-domain/kernel/state').digest(content)}},generation:{operation:'create'}};
 assert.doesNotThrow(()=>require('./application/manuscript').validate(state,candidate));
 for(const operation of ['revise','rewrite'])assert.throws(()=>require('./application/manuscript').validate(state,{...candidate,generation:{operation}}),/正文|字数|篇幅/,'new-chapter allocation must not relax edited-draft adoption');
});
function peopleId(state){return state.assets.find(a=>a.type==='character').id;}
