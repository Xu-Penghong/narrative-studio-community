const {test}=require('node:test'),assert=require('node:assert/strict');
const C=require('./story-domain/model/scene-continuity'),Clock=require('./story-domain/kernel/clock');

// Authored synthetic fixtures, never user projects or generated failure repairs.
function prepared(){return {projectId:'projection-fixture',material:{setting:'合成资料投影测试。',canon:{characters:[{ref:'a',name:'林川'}]},authorContext:{world:[],acceptedChapters:[
 {assetId:'first',number:1,content:'五月三十一日晚八点，林川借来蓝盒。\n\n原答复期限是次日晚八点，写在借用单背面。\n\n周禾看见原约定后离开。'},
 {assetId:'second',number:2,content:'六月一日零点十分，两人同意从原期限顺延一天。\n\n林川把蓝盒锁进柜里。\n\n他想起三十年前的旧事，具体日期已记不清。\n\n回过神时已是六月一日上午九点，周禾推门进来。'}
 ]}}};}
function reference(p,id){const u=C.units(p).find(u=>u.id===id);return {sourceId:u.sourceId,quote:u.text};}
function clock(p){
 const first=reference(p,'chapter:first#1'),original=reference(p,'chapter:first#2'),changed=reference(p,'chapter:second#1'),now=reference(p,'chapter:second#4');
 const base=Clock.create({epochDate:'2040-05-31',anchors:[{id:'start',label:'原借用',day:0,minute:1200,source:first},{id:'change',label:'同意',day:1,minute:10,source:changed},{id:'now',label:'当前',day:1,minute:540,source:now}],currentId:'now',commitments:[{id:'reply',label:'答复',kind:'promise',originId:'start',afterDays:1,mutable:true,source:original}]},p.projectId);
 return Clock.postpone(base,{id:'reply',days:1,at:base.anchors[1],source:changed});
}
const prose=r=>r.startingEvidence.passages.filter(p=>p.kind==='prose');

test('clock evidence dependencies include omitted original agreement without rewriting source text',()=>{
 const p=prepared(),c=clock(p),before=structuredClone({p,c});
 const r=C.project([reference(p,'chapter:second#2')],p,[],c),rows=prose(r);
 assert.ok(rows.some(r=>r.unitId==='chapter:first#2'&&r.quote==='原答复期限是次日晚八点，写在借用单背面。'));
 assert.deepEqual(rows.map(r=>r.unitId),['chapter:first#1','chapter:first#2','chapter:second#1','chapter:second#2','chapter:second#3','chapter:second#4']);
 for(const row of rows){const source=C.sources(p).find(s=>s.id===row.sourceId);assert.equal(source.content.slice(row.offset,row.offset+row.quote.length),row.quote);}
 assert.deepEqual({p,c},before);
});

test('shuffled selected records retain original narrative order including flashbacks',()=>{
 const p=prepared(),refs=['chapter:second#4','chapter:first#3','chapter:second#3','chapter:second#2'].map(id=>reference(p,id));
 const result=C.project(refs,p),reverse=C.project([...refs].reverse(),p);
 assert.deepEqual(result,reverse);
 assert.deepEqual(prose(result).map(r=>r.unitId),['chapter:first#1','chapter:first#3','chapter:second#1','chapter:second#2','chapter:second#3','chapter:second#4']);
 assert.match(prose(result).at(-2).quote,/三十年前/);assert.match(prose(result).at(-1).quote,/回过神/);
});

test('chapter continuation retains every latest-chapter paragraph even when the reader selects no prose',()=>{
 const p=prepared(),last=p.material.authorContext.acceptedChapters.at(-1).content.split('\n\n').at(-1);
 const result=C.project([],p);assert.equal(result.startingEvidence.asOf,'chapter:second');
 assert.deepEqual(prose(result).map(r=>r.unitId),['chapter:second#1','chapter:second#2','chapter:second#3','chapter:second#4']);assert.equal(prose(result).at(-1).quote,last);
 const segment={content:'  本章新写原文。\n继续。  '},continued=C.project([],p,[segment]);
 assert.equal(continued.liveScene.content,segment.content);assert.deepEqual(continued.startingEvidence,result.startingEvidence);
});

test('same source quotes are deduplicated across regular and clock references but not across chapters',()=>{
 const p=prepared(),c=clock(p),ref=reference(p,'chapter:first#2');
 const rows=prose(C.project([ref,ref,{...ref,origin:ref}],p,[],c));assert.equal(rows.filter(r=>r.quote===ref.quote&&r.sourceId===ref.sourceId).length,1);
 p.material.authorContext.acceptedChapters[1].content+='\n\n'+ref.quote;
 const other=reference(p,'chapter:second#5'),repeated=prose(C.project([ref,other],p));assert.equal(repeated.filter(r=>r.quote===ref.quote).length,2);
});

test('an exact paragraph keeps its own position when the same words also occur inside an earlier paragraph',()=>{
 const p=prepared();p.material.authorContext.acceptedChapters[1].content='他想起旧话：“门开了。”那还是昨天。\n\n他等到上午九点。\n\n门开了。';
 const result=prose(C.project([reference(p,'chapter:second#3'),reference(p,'chapter:second#2')],p));
 assert.deepEqual(result.map(r=>r.unitId),['chapter:second#1','chapter:second#2','chapter:second#3']);
 assert.equal(result.at(-1).offset,p.material.authorContext.acceptedChapters[1].content.lastIndexOf('门开了。'));
});

test('foreign or altered ordinary and clock evidence is rejected rather than silently omitted',()=>{
 const p=prepared(),ref=reference(p,'chapter:first#1');
 assert.throws(()=>C.project([{...ref,sourceId:'chapter:foreign'}],p),/本项目原文/);
 assert.throws(()=>C.project([{...ref,quote:'不同原文'}],p),/本项目原文/);
 assert.throws(()=>C.project([{...ref,origin:{...ref,quote:'伪造原起点'}}],p),/本项目原文/);
 const bad=clock(p);bad.commitments[0].revisions[0].source.sourceId='chapter:foreign';assert.throws(()=>C.project([],p,[],bad),/本项目原文/);
 const foreign=clock(p);foreign.projectId='other-project';assert.throws(()=>C.project([],p,[],foreign),/不属于本项目/);
 const missing=clock(p);delete missing.anchors[0].source;assert.throws(()=>C.project([],p,[],missing),/本项目原文/);
});

test('author documents remain whole and explicit source-less clocks do not manufacture archive excerpts',()=>{
 const p=prepared();p.material.authorContext.world=[{assetId:'world',data:{premise:p.material.setting,calendar:'四季流转',private:'未知年代'}}];
 const worldRef={sourceId:'world:world',quote:'四季流转'},result=C.project([worldRef],p);
 assert.deepEqual(JSON.parse(result.world[0].content),p.material.authorContext.world[0].data);assert.ok(!result.startingEvidence.passages.some(r=>r.sourceId==='world:world'||r.sourceId==='brief'));
 const direct=prepared(),c=clock(direct);delete direct.material.authorContext;
 const empty=C.project([],direct,[],c);assert.equal(empty.startingEvidence.passages.length,0);assert.equal(empty.world.length,0);
});

test('complete latest prose retains dialogue, fulfilled handoffs and flashbacks while old chapters stay selective',()=>{
 const p=prepared(),paragraphs=['晚上，两人在门口说话。','林川问：“明天你什么时候来？”','“早上八点。”周禾说。','“我七点半到。”林川收好登记本。','周禾提前把钥匙递还林川，林川接过并放进口袋。','他想起三十年前的一次迟到，具体日期已经忘记。','回过神，两人仍站在门口，没有再报钟点。'];
 p.material.authorContext.acceptedChapters[0].content+='\n\n这是旧章中没有被选中的旁支段落。';
 p.material.authorContext.acceptedChapters[1].content=paragraphs.join('\n\n');
 const before=structuredClone(p),selected=reference(p,'chapter:first#2'),result=prose(C.project([selected,selected],p));
 const older=result.filter(r=>r.sourceId==='chapter:first'),latest=result.filter(r=>r.sourceId==='chapter:second');
 assert.deepEqual(older.map(r=>r.unitId),['chapter:first#1','chapter:first#2']);
 assert.deepEqual(latest.map(r=>r.quote),paragraphs);
 assert.equal(latest.map(r=>r.quote).join('\n\n'),p.material.authorContext.acceptedChapters[1].content);
 assert.ok(!result.some(r=>r.quote.includes('旁支段落')));
 assert.deepEqual(p,before);
});

test('repeated references deduplicate without deleting identical paragraphs at different source positions',()=>{
 const p=prepared(),paragraphs=['“知道了。”','他把钥匙还给她。','“知道了。”'];p.material.authorContext.acceptedChapters[1].content=paragraphs.join('\n\n');
 const selected=reference(p,'chapter:second#1'),rows=prose(C.project([selected,selected],p));
 assert.deepEqual(rows.map(r=>r.quote),paragraphs);
 assert.deepEqual(rows.map(r=>r.unitId),['chapter:second#1','chapter:second#2','chapter:second#3']);
 assert.equal(rows[0].offset,0);assert.equal(rows[2].offset,p.material.authorContext.acceptedChapters[1].content.lastIndexOf(paragraphs[2]));
});

test('project full-prose projection preserves each entire chapter once with its source while still rejecting foreign references',()=>{
 const p=prepared();p.material.authorContext.sourceProjection='all-accepted-prose';
 p.material.authorContext.acceptedChapters[0].content+='\n \n“知道了。”\r\n\r\n“知道了。”  ';
 p.material.authorContext.acceptedChapters[1].content+='\n\n“知道了。”';
 const before=structuredClone(p),c=clock(p),ref=reference(p,'chapter:first#2'),segments=[{content:'本章更早的一场实际原文。'},{content:'刚完成的一场：人物仍在原地等待。'}];
 const result=C.project([ref,ref,{...ref,origin:ref}],p,segments,c),rows=prose(result);
 assert.equal(rows.length,2,'complete chapters replace per-paragraph writer wrappers, not their contents');
 for(const [i,row]of rows.entries()){
  const chapter=p.material.authorContext.acceptedChapters[i];
  assert.equal(row.sourceId,'chapter:'+chapter.assetId);assert.equal(row.chapterNumber,chapter.number);
  assert.equal(row.offset,0);assert.equal(row.quote,chapter.content);assert.equal(Object.hasOwn(row,'unitId'),false,'a complete chapter must not claim a single paragraph identity');
 }
 assert.equal(result.startingEvidence.asOf,'chapter:second');
 assert.deepEqual(result.history.sources.map(s=>s.content),[segments[0].content]);assert.equal(result.liveScene.content,segments[1].content);
 assert.ok(rows[0].quote.includes(ref.quote));assert.ok(rows[0].quote.includes(c.commitments[0].source.quote));
 assert.equal(rows[0].quote.split('“知道了。”').length-1,2);assert.equal(rows[1].quote.split('“知道了。”').length-1,1);
 for(const bad of [{...ref,sourceId:'chapter:another-project'},{...ref,quote:'本项目未写出的伪造引文'}])assert.throws(()=>C.project([bad],p,[],c),/本项目原文/);
 const foreign=structuredClone(c);foreign.projectId='another-project';assert.throws(()=>C.project([],p,[],foreign),/不属于本项目/);
 const altered=structuredClone(c);altered.commitments[0].revisions[0].source.sourceId='chapter:another-project';assert.throws(()=>C.project([],p,[],altered),/本项目原文/);
 assert.deepEqual(p,before);
});

test('a real chapter run carries thirty thousand characters of short-paragraph prose through reader and writer within the unchanged request limit',async()=>{
 const D=require('./story-domain/model/chapter-draft'),P=require('./story-domain/model/story-clock'),{createState}=require('./story-domain/kernel/state'),{generate}=require('./application/chapter-writing');
 const chapters=Array.from({length:10},(_,n)=>({assetId:'00000000-0000-4000-8000-'+String(n+1).padStart(12,'0'),number:n+1,revision:1,title:'合成来源章'+(n+1),content:Array.from({length:75},(_,i)=>(`合成第${n+1}章第${i+1}段，未推定的新事实。`+'甲'.repeat(40)).slice(0,40)).join('\n\n')}));
 const characters=['a','b','c','d'].map(id=>({id,name:'合成人物'+id,locationId:null,destinationId:null,knownFactIds:[]}));
 const input={version:1,state:createState({projectId:'thirty-thousand-synthetic',characters,locations:[],objects:[],facts:[]}),viewpointId:'a',setting:'离线合成容量验证，无真实作品或凭据。',minimumCharacters:2400,targetCharacters:3000,maximumCharacters:4500,authorContext:{sourceProjection:'all-accepted-prose',world:[{assetId:'synthetic-world',data:{era:'合成时代',rules:['完整资料保留。','不把角色说法当作事实。']}}],characters:characters.map(p=>({assetId:p.id,revision:1,authorProfile:{name:p.name,backstory:'仅作为作者人物资料。'.repeat(25)},scope:'不自动授予其他人物知情'})),acceptedChapters:chapters},chapterScope:{number:11,totalChapters:11,title:'合成终章',goal:'验证完整原文传递，不宣称文学质量。',plotPoints:[],policy:'建议'}};
 assert.equal(chapters.reduce((n,c)=>n+c.content.replace(/\s/gu,'').length,0),30000);
 const original=structuredClone(input),prepared=D.prepare(input),reader=P.seedPrompt(prepared),size=q=>q.sys.length+q.user.length+JSON.stringify(q.schema).length;
 assert.ok(size(reader)<100000,'reader keeps every exact forty-character paragraph at realistic UUID size');
 let reads=0,writes=0;const prompts=[],content='合成完整正文，不表示真实小说成篇。'+'乙'.repeat(3000);
 const result=await generate(input,{settings:{maxTokens:8192},story:async prompt=>{
  reads++;prompts.push(prompt);const docs=JSON.parse(prompt.user).documents.filter(d=>d.kind==='prose');
  assert.deepEqual(docs.map(d=>d.sourceId),chapters.map(c=>'chapter:'+c.assetId));
  for(const [i,doc]of docs.entries())assert.equal(doc.passages.map(p=>p.text).join('\n\n'),chapters[i].content);
  return JSON.stringify({clock:{epochDate:null,deadlines:[]}});
 },draft:async prompt=>{
  writes++;prompts.push(prompt);const body=JSON.parse(prompt.user),rows=prose(body.continuity);
  assert.equal(rows.length,10);assert.deepEqual(rows.map(r=>r.sourceId),chapters.map(c=>'chapter:'+c.assetId));assert.deepEqual(rows.map(r=>r.quote),chapters.map(c=>c.content));
  for(const row of rows)assert.equal(Object.hasOwn(row,'unitId'),false);
  assert.ok(size(prompt)<100000,'writer must fit before a provider call without dropping or summarizing a chapter');
  return JSON.stringify({content,nextScene:null});
 }});
 assert.equal(reads,1);assert.equal(writes,1);assert.equal(prompts.length,2);assert.ok(prompts.every(p=>size(p)<100000));assert.equal(result.content,content);assert.equal(result.nativeNextScene,null);assert.deepEqual(input,original);
});

test('a fifty-thousand-character project reader compacts only wire indentation and keeps all 648 source passages within the same request budget',async()=>{
 const D=require('./story-domain/model/chapter-draft'),P=require('./story-domain/model/story-clock'),T=require('./story-domain/model/prompt-templates'),{createState,digest}=require('./story-domain/kernel/state'),{generate}=require('./application/chapter-writing');
 const chapters=Array.from({length:9},(_,n)=>({assetId:'00000000-0000-4000-8000-'+String(n+1).padStart(12,'0'),number:n+1,revision:1,title:'合成容量章'+(n+1),content:Array.from({length:72},(_,i)=>(`  合成第${n+1}章第${i+1}段：“原话  未变”。\n  内部换行\t与\\路径保留。`+'甲'.repeat(76)).slice(0,76)).join('\n\n')}));
 const people=['a','b','c'].map(id=>({id,name:'合成人物'+id,locationId:null,destinationId:null,knownFactIds:[]}));
 const input={version:1,state:createState({projectId:'large-clock-synthetic',characters:people,locations:[],objects:[],facts:[]}),viewpointId:'a',setting:'合成容量故事，不读取真实作品。\n  作者要求仍保留原始空白。',minimumCharacters:2400,targetCharacters:3000,maximumCharacters:4500,authorContext:{sourceProjection:'all-accepted-prose',world:[{assetId:'synthetic-world',data:{era:'合成时代',geography:'河港\n  地下室',rules:['已有事实须沿原文承接。'.repeat(90)]}}],characters:people.map(p=>({assetId:p.id,revision:1,authorProfile:{name:p.name,backstory:'这是作者资料，不授予角色知情。'.repeat(20)}})),acceptedChapters:chapters},chapterScope:{number:10,totalChapters:10,title:'合成终章',goal:'仅验证完整上下文传递。',plotPoints:[],policy:'建议'}};
 const before=structuredClone(input),prepared=D.prepare(input),prompt=P.seedPrompt(prepared),size=q=>q.sys.length+q.user.length+JSON.stringify(q.schema).length;
 const documents=JSON.parse(C.seedPrompt(prepared).user).documents,prefix='u'+digest([prepared.projectId,prepared.sourceDigest]).slice(0,8)+'-';let index=0;
 for(const doc of documents)for(const passage of doc.passages)passage.unitId=prefix+(++index);
 const expected={clockTask:T.instructions.readClock,documents},pretty=T.build('clock',expected,prompt.schema),body=JSON.parse(prompt.user),proseDocs=body.documents.filter(d=>d.kind==='prose');
 assert.equal(proseDocs.reduce((n,d)=>n+d.passages.length,0),648);assert.ok(chapters.reduce((n,c)=>n+c.content.length,0)>49000);
 assert.ok(size(pretty)>100000,'the fixture reproduces a request rejected only because of JSON indentation');assert.ok(size(prompt)<100000,'compact transport fits without raising the application limit');
 assert.equal(prompt.user,JSON.stringify(expected));assert.deepEqual(body,JSON.parse(pretty.user));assert.equal(prompt.sys,pretty.sys);assert.deepEqual(prompt.schema,pretty.schema);assert.deepEqual(prompt.template,{id:'clock',version:4});
 for(const [n,doc]of proseDocs.entries()){assert.equal(doc.sourceId,'chapter:'+chapters[n].assetId);assert.equal(doc.chapterNumber,chapters[n].number);assert.equal(doc.passages.map(p=>p.text).join('\n\n'),chapters[n].content);}
 let reads=0,writes=0;const content='合成结束场面。'+'乙'.repeat(3000),result=await generate(input,{settings:{maxTokens:8192},story:async p=>{reads++;assert.ok(size(p)<100000);assert.deepEqual(JSON.parse(p.user),expected);return JSON.stringify({clock:{epochDate:null,deadlines:[]}});},draft:async p=>{writes++;assert.ok(size(p)<100000);assert.deepEqual(prose(JSON.parse(p.user).continuity).map(r=>r.quote),chapters.map(c=>c.content));return JSON.stringify({content,nextScene:null});}});
 assert.equal(reads,1);assert.equal(writes,1);assert.equal(result.content,content);assert.deepEqual(input,before);
});
