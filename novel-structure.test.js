const {test}=require('node:test');
const assert=require('node:assert/strict');
const {structureSchema}=require('./novel-structure');
const {checkPlanningContent}=require('./novel-structure');
test('compatible string schemas leave nonblank and length validation to the worker',async()=>{
  assert.doesNotMatch(JSON.stringify(structureSchema('world')),/"pattern"|"minLength"|"maxLength"/);
  for(const era of ['  ','长'.repeat(120001)])await assert.rejects(novel.worker({action:'parse',step:'world',raw:JSON.stringify(wrap({...world,era})),characterIds:[],characters:[]}),/不能为空|超出长度/);
});
test('degenerate one-character explanations are rejected without forbidding a legitimate short title',()=>{
  const bad=structuredClone(outline);bad.summary='在';for(const a of bad.arcs)for(const u of a.units)for(const c of u.chapters){c.goal='仅';c.plotPoints=['许'];}
  assert.throws(()=>checkPlanningContent('outline',[{data:bad}]),/退化为单字/);
  const good=structuredClone(outline);good.title='雾';assert.doesNotThrow(()=>checkPlanningContent('outline',[{data:good}]));assert.deepEqual(bad.summary,'在');
});
const novel=require('./novel-domain');
const registry=[{assetId:'person-a',name:'安禾'},{assetId:'person-b',name:'陆青'}];
const prepared={settings:{totalChapters:3,wordsPerChapter:800},context:{characterRegistry:registry}};
const world={era:'当代',geography:'海边渡站',tone:'克制',conflict:'通讯中断后的交接责任',rules:[{id:'r-1',rule:'旧纸档由值班员保管',explanation:'调阅须登记'}],factions:[{name:'渡站',goal:'恢复交通'}]};
const character={name:'安禾',role:'值班员',appearance:'工作服',voice:'简洁',personality:'细致',values:'可信',desires:'恢复交接',fears:'漏记',blindSpot:'过度谨慎',nonNegotiable:'不伪造记录',sacrifice:'休息时间',startBelief:'先留痕才行动',endBelief:'记录与行动并重',secret:'错过一次交接',backstory:'长期值夜班',arc:'承担并改进',relationships:[{characterId:'person-b',description:'同事'}]};
const chapter=number=>({number,title:'交接'+number,goal:'核对当日记录',characterIds:['person-a','person-b'],plotPoints:['比较纸档'],wordTarget:800});
const outline={title:'渡站交接',summary:'同事合作核对记录',arcs:[{id:'arc-a',title:'交接',units:[{id:'unit-a',title:'初查',chapters:[chapter(1)]},{id:'unit-b',title:'核验',chapters:[chapter(2),chapter(3)]}]}]};
const wrap=data=>{const copy=structuredClone(data);if(copy.arcs)for(const a of copy.arcs)for(const u of a.units)for(const c of u.chapters)delete c.wordTarget;return {candidates:[{label:'待审候选',data:copy}]};};
// A small independent JSON Schema evaluator for the standard keywords emitted
// here. Tests use actual accepted/rejected document shapes, including the two
// malformed outline structures observed in provider output.
function accepts(schema,value){
  if(schema.type==='object'){
    if(!value||Array.isArray(value)||typeof value!=='object')return false;
    if(schema.required.some(k=>!Object.hasOwn(value,k)))return false;
    if(schema.additionalProperties===false&&Object.keys(value).some(k=>!Object.hasOwn(schema.properties,k)))return false;
    return Object.entries(value).every(([k,v])=>!schema.properties[k]||accepts(schema.properties[k],v));
  }
  if(schema.type==='array')return Array.isArray(value)&&value.length>=(schema.minItems??0)&&value.length<=(schema.maxItems??Infinity)&&value.every(v=>accepts(schema.items,v));
  if(schema.type==='integer')return Number.isInteger(value)&&(!schema.enum||schema.enum.includes(value));
  if(schema.type==='string')return typeof value==='string'&&(!schema.enum||schema.enum.includes(value))&&value.length>=(schema.minLength??0)&&value.length<=(schema.maxLength??Infinity)&&(!schema.pattern||new RegExp(schema.pattern,'u').test(value));
  throw new Error('Unknown schema keyword/type in fixture validator: '+schema.type);
}
test('planning schemas accept real worker-compatible worlds, people and flexible layered outlines',async()=>{
  for(const[step,data]of [['world',world],['character',character],['outline',outline]]){
    const config=structureSchema(step,prepared),raw=wrap(data);assert.equal(config.strict,true);assert.equal(accepts(config.schema,raw),true);
    const parsed=await novel.worker({action:'parse',step,raw:JSON.stringify(raw),chapterNumber:1,settings:prepared.settings,characterIds:registry.map(c=>c.assetId),characters:registry});
    assert.equal(parsed.candidates.length,1);assert.equal(parsed.candidates[0].data.schemaVersion,1);
  }
});

test('outline length is compiled from project settings without changing model text or creative fields',async()=>{
 for(const wordsPerChapter of [400,1600,6000]){
  const raw=JSON.stringify(wrap(outline)),settings={totalChapters:3,wordsPerChapter},parsed=await novel.worker({action:'parse',step:'outline',raw,settings,characterIds:registry.map(c=>c.assetId),characters:registry});
  const plans=parsed.candidates[0].data.arcs.flatMap(a=>a.units.flatMap(u=>u.chapters));assert.ok(plans.every(c=>c.wordTarget===wordsPerChapter));
  const expected=JSON.parse(raw).candidates[0].data,actual=structuredClone(parsed.candidates[0].data);delete actual.schemaVersion;for(const a of actual.arcs)for(const u of a.units)for(const c of u.chapters)delete c.wordTarget;assert.deepEqual(actual,expected);assert.ok(!raw.includes('wordTarget'));
 }
 const conflict=wrap(outline);conflict.candidates[0].data.arcs[0].units[0].chapters[0].wordTarget=400;
 await assert.rejects(novel.worker({action:'parse',step:'outline',raw:JSON.stringify(conflict),settings:prepared.settings,characterIds:registry.map(c=>c.assetId),characters:registry}),/目标字数与设定不一致/);
});
test('closed candidate and arc shapes reject stray strings, nested candidates and arcs missing IDs',()=>{
  const schema=structureSchema('outline',prepared).schema;
  const stringItem=wrap(outline);stringItem.candidates.push('多出的说明');assert.equal(accepts(schema,stringItem),false);
  const nested=wrap(outline);nested.candidates[0].candidates=[];assert.equal(accepts(schema,nested),false);
  const missing=wrap(outline);missing.candidates[0].data.arcs.push({title:'没有编号的卷',units:[]});assert.equal(accepts(schema,missing),false);
  const extra=wrap(outline);extra.candidates[0].data.arcs[0].units[0].chapters[0].extra='越界字段';assert.equal(accepts(schema,extra),false);
});
test('outline schema binds chapter range, word target and local character IDs without assigning story text',()=>{
  const schema=structureSchema('outline',prepared).schema;
  for(const[key,value]of [['number',4],['number',1.5],['wordTarget',600],['characterIds',['other-project-person']],['plotPoints','错误字符串']]){
    const bad=wrap(outline);bad.candidates[0].data.arcs[0].units[0].chapters[0][key]=value;assert.equal(accepts(schema,bad),false,key);
  }
  const result=structureSchema('outline',prepared),serialized=JSON.stringify(result);
  assert.doesNotMatch(serialized,/"default"|渡站交接|安禾|陆青/);
  assert.equal(result.schema.properties.candidates.items.properties.data.properties.title.enum,undefined);
});
test('first-person relationship arrays must be empty and later people may only reference registered IDs',()=>{
  const first={...character,relationships:[]},emptySchema=structureSchema('character',{context:{characterRegistry:[]}}).schema;
  assert.equal(accepts(emptySchema,wrap(first)),true);assert.equal(accepts(emptySchema,wrap(character)),false);
  assert.doesNotMatch(JSON.stringify(emptySchema),/"enum":\[\]/);
  const schema=structureSchema('character',prepared).schema,foreign=structuredClone(character);foreign.relationships[0].characterId='外部人物';assert.equal(accepts(schema,wrap(foreign)),false);
});
test('schema builders do not mutate registry, settings or another generated schema',()=>{
  const before=structuredClone(prepared),a=structureSchema('outline',prepared),b=structureSchema('outline',prepared);
  a.schema.properties.candidates.items.properties.data.properties.arcs.items.properties.units.items.properties.chapters.items.properties.characterIds.items.enum.push('mutated');
  assert.deepEqual(prepared,before);assert.equal(JSON.stringify(b).includes('mutated'),false);
  assert.throws(()=>structureSchema('chapter',prepared),/仅支持/);
  assert.throws(()=>structureSchema('outline',{...prepared,settings:{totalChapters:0,wordsPerChapter:800}}),/章数/);
  assert.throws(()=>structureSchema('outline',{settings:prepared.settings,context:{characterRegistry:[]}}),/已确认的人物/);
  assert.throws(()=>structureSchema('character',{context:{characterRegistry:[{assetId:'a'},{assetId:'a'}]}}),/不能重复/);
});
test('global cross-unit chapter ordering remains enforced by the worker instead of replacing the hierarchy with a fixed template',async()=>{
  const schema=structureSchema('outline',prepared).schema,bad=wrap(outline);
  bad.candidates[0].data.arcs[0].units[1].chapters[0].number=1;
  assert.equal(accepts(schema,bad),true,'individual chapter IDs are in range; global ordering is deliberately checked by the worker');
  await assert.rejects(novel.worker({action:'parse',step:'outline',raw:JSON.stringify(bad),chapterNumber:1,settings:prepared.settings,characterIds:registry.map(c=>c.assetId),characters:registry}),/大纲章数或章号/);
});
