const {test}=require('node:test'),assert=require('node:assert/strict');
const memory=require('./story-domain/model/story-snapshots');
const prepared={projectId:'synthetic-project',material:{chapterScope:{number:1},canon:{characters:[{ref:'a',name:'甲'}]},authorContext:{snapshotContext:{snapshots:memory.empty()}}}};
const row=(paragraph,overrides={})=>({key:'delivery',kind:'deadline',subjectIds:['a'],status:'open',value:'约定下周交付。',paragraph,...overrides});

test('story keys are opaque identities with one length contract, not implicit English filename slugs',()=>{
 const content='合成的同一事项改变了。',schema=memory.registrationPrompt(prepared,content).schema.properties.world.items.properties.key;
 assert.deepEqual(schema,{type:'string',minLength:1,maxLength:96,pattern:'\\S'});
 for(const key of ['opaque_key','期限·甲','item 7','__proto__','🗝'.repeat(96)]){
  const delta=memory.register({...memory.empty(),world:[row(1,{key}),row(1,{key,value:'同一事项的最新状态。'})]},prepared,content);
  assert.equal(delta.world.length,1);assert.equal(delta.world[0].key,key);assert.equal(delta.world[0].value,'同一事项的最新状态。');
  const merged=memory.merge(memory.empty(),delta,{});assert.equal(merged.world[0].key,key);
 }
 for(const key of ['', ' \n ', 'a'.repeat(97),null,7])assert.throws(()=>memory.register({...memory.empty(),world:[row(1,{key})]},prepared,content),/身份键/);
});

test('registration binds exact original paragraphs without asking the model to reproduce dialogue punctuation',()=>{
 const content='甲说：“约定下周交付。明天先看样件。”\n\n甲补充：“以周二为起算点。”';
 const prompt=memory.registrationPrompt(prepared,content),input=JSON.parse(prompt.user);
 assert.equal(input.chapter.paragraphs[0].text,'甲说：“约定下周交付。明天先看样件。”');
 assert.equal(prompt.schema.properties.world.items.properties.quote,undefined);
 assert.equal(prompt.schema.properties.world.items.properties.paragraph.maximum,2);
 const result=memory.register({...memory.empty(),world:[row(1),row(2,{value:'以周二起算，下周交付。'})]},prepared,content);
 assert.equal(result.world.length,1);assert.equal(result.world[0].quote,input.chapter.paragraphs[1].text);assert.equal(result.world[0].originQuote,input.chapter.paragraphs[0].text);
 assert.equal(result.world[0].value,'以周二起算，下周交付。');
 assert.equal(JSON.stringify(prepared.material.authorContext.snapshotContext.snapshots),JSON.stringify(memory.empty()));
});

test('registration never fuzzy-matches evidence, rewrites prose, accepts unknown paragraph or foreign people',()=>{
 const content='合成原文。',reply={...memory.empty(),world:[row(1)]};
 for(const paragraph of [0,2,1.5,'1',null])assert.throws(()=>memory.register({...memory.empty(),world:[row(paragraph)]},prepared,content),/段落不存在/);
 assert.throws(()=>memory.register({...reply,content:'替代正文'},prepared,content),/登记须分/);
 assert.throws(()=>memory.register({...memory.empty(),world:[{...row(1),quote:'合成原文'}]},prepared,content),/字段无效/);
 assert.throws(()=>memory.register({...memory.empty(),world:[row(1,{subjectIds:['foreign']})]},prepared,content),/本项目/);
 assert.throws(()=>memory.register({...memory.empty(),world:[row(1),row(1,{kind:'object'})]},prepared,content),/同一身份/);
});

test('long native paragraphs bind intact and reported knowledge does not turn into verified fact',()=>{
 const content='甲听说原件被送走，尚未确认。'+'合成的自然原段，不裁剪证据。'.repeat(150);
 const delta=memory.register({...memory.empty(),characters:[row(1,{key:'a-heard',kind:'knowledge',status:'reported',value:'听说原件被送走，尚未确认。'})]},prepared,content);
 assert.equal(delta.characters[0].quote,content);assert.equal(delta.characters[0].status,'reported');
 assert.deepEqual(memory.register(memory.empty(),prepared,content),memory.empty());
});
